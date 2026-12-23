import dagre from 'dagre'
import { hierarchy, tree, type HierarchyPointNode } from 'd3-hierarchy'
import type { Edge, Node } from '@xyflow/react'
import type { MindStructure } from '../types'

export type LayoutDirection = 'TB' | 'LR' | 'BT' | 'RL'

/** 流程图自动布局（dagre） */
export function layoutFlow<T extends Node>(nodes: T[], edges: Edge[], direction: LayoutDirection = 'TB'): T[] {
  if (!nodes.length) return nodes

  const g = new dagre.graphlib.Graph()
  g.setDefaultEdgeLabel(() => ({}))
  g.setGraph({ rankdir: direction, nodesep: 70, ranksep: 90, marginx: 40, marginy: 40 })

  nodes.forEach((n) => {
    g.setNode(n.id, {
      width: n.width ?? n.measured?.width ?? 160,
      height: n.height ?? n.measured?.height ?? 60,
    })
  })
  edges.forEach((e) => {
    if (g.hasNode(e.source) && g.hasNode(e.target)) g.setEdge(e.source, e.target)
  })
  dagre.layout(g)

  return nodes.map((n) => {
    const p = g.node(n.id)
    if (!p) return n
    const w = n.width ?? n.measured?.width ?? 160
    const h = n.height ?? n.measured?.height ?? 60
    return { ...n, position: { x: p.x - w / 2, y: p.y - h / 2 } }
  })
}

export interface MindTreeNode {
  id: string
  children?: MindTreeNode[]
}

import { resolveMindNodeWidth } from './mindSizing'

/** 思维导图相邻主题边缘之间的纵向空隙 */
const MIND_ROW_GAP = 18
/** 不同父分支之间的额外空隙 */
const MIND_BRANCH_GAP = 12
/** 父子主题之间的横向空隙（按各自父主题的边缘逐个排布，见 layoutMind） */
const MIND_COL_GAP = 30
/** 尚未测量到高度时的兜底节点高度 */
const MIND_FALLBACK_HEIGHT = 44

/** 思维导图布局：根节点居中，一级分支可左右对称或仅向右 */
export function layoutMind<T extends Node>(
  nodes: T[],
  edges: Edge[],
  structure: MindStructure = 'both',
): T[] {
  if (!nodes.length) return nodes

  const byId = new Map(nodes.map((n) => [n.id, n]))
  // 每个主题各自的实际高度（浏览器测量值优先）
  const heightOf = (id: string) => {
    const node = byId.get(id)
    const h = node?.measured?.height ?? node?.height
    return typeof h === 'number' && Number.isFinite(h) && h > 0 ? h : MIND_FALLBACK_HEIGHT
  }

  const childMap = new Map<string, string[]>()
  const hasParent = new Set<string>()
  edges.forEach((e) => {
    hasParent.add(e.target)
    // 折叠分支下的主题不参与布局（否则不可见的整棵子树仍会占位，把可见主题撑开巨大空隙）
    if (byId.get(e.source)?.data?.collapsed) return
    const list = childMap.get(e.source) || []
    list.push(e.target)
    childMap.set(e.source, list)
  })

  const rootId = nodes.find((n) => !hasParent.has(n.id))?.id || nodes[0].id
  const seen = new Set<string>()
  const build = (id: string): MindTreeNode => {
    if (seen.has(id)) return { id }
    seen.add(id)
    const kids = (childMap.get(id) || []).filter((k) => !seen.has(k))
    return { id, children: kids.map(build) }
  }
  const root = build(rootId)

  const positions = new Map<string, { x: number; y: number; level: number; side: string }>()
  positions.set(rootId, { x: 0, y: 0, level: 0, side: 'root' })

  // 横向按「同级同列、边缘对齐」排布：右侧每级主题左边缘对齐，左侧主题右边缘对齐（镜像）。
  // 调整某个主题的宽度时，它自己沿对齐边缘伸缩，同层级其它主题的宽度和位置都不受影响；
  // 只有它的宽度超过本层最宽主题时，才会把更深层的列整体推开（保证不同层级不重叠）。
  type PendingSpot = { id: string; level: number; side: 'left' | 'right'; y: number; width: number }
  const pending: PendingSpot[] = []
  const maxWidthByLevel = new Map<number, number>()
  const recordWidth = (level: number, width: number) => {
    maxWidthByLevel.set(level, Math.max(maxWidthByLevel.get(level) ?? 0, width))
  }
  const rootWidth = resolveMindNodeWidth(byId.get(rootId) || {}, 180)
  recordWidth(0, rootWidth)

  const firstLevel = root.children || []
  const groups: { side: 'left' | 'right'; children: MindTreeNode[] }[] =
    structure === 'right'
      ? [{ side: 'right', children: firstLevel }]
      : [
          { side: 'right', children: firstLevel.filter((_, i) => i % 2 === 0) },
          { side: 'left', children: firstLevel.filter((_, i) => i % 2 === 1) },
        ]

  for (const group of groups) {
    if (!group.children.length) continue
    const fakeRoot: MindTreeNode = { id: '__layout_root__', children: group.children }
    const laidOut = tree<MindTreeNode>()
      .nodeSize([1, 1])
      .separation((a: HierarchyPointNode<MindTreeNode>, b: HierarchyPointNode<MindTreeNode>) => {
        // 按两个主题各自的半高 + 固定间隙排布：再高的主题也只占自己那一行，不放大全图行距
        const halfA = a.data.id === '__layout_root__' ? 0 : heightOf(a.data.id) / 2
        const halfB = b.data.id === '__layout_root__' ? 0 : heightOf(b.data.id) / 2
        return halfA + halfB + MIND_ROW_GAP + (a.parent === b.parent ? 0 : MIND_BRANCH_GAP)
      })(hierarchy(fakeRoot))
    laidOut.each((d: HierarchyPointNode<MindTreeNode>) => {
      if (d.data.id === '__layout_root__') return
      // 虚拟根不计入层级：中心主题为 0 级，一级分支 depth=1 对应 level=1
      const level = d.depth
      const node = byId.get(d.data.id)
      const width = resolveMindNodeWidth(node || {}, level === 1 ? 132 : 118)
      recordWidth(level, width)
      pending.push({ id: d.data.id, level, side: group.side, y: d.x, width })
    })
  }

  // 右侧第 L 层的左边缘 = 第 L-1 层左边缘 + 第 L-1 层最宽主题 + 横向空隙（左侧镜像取负）
  const maxLevel = pending.reduce((max, p) => Math.max(max, p.level), 0)
  const colEdge: number[] = [0]
  let nextEdge = rootWidth / 2 + MIND_COL_GAP
  for (let level = 1; level <= maxLevel; level++) {
    colEdge[level] = nextEdge
    nextEdge += (maxWidthByLevel.get(level) ?? 0) + MIND_COL_GAP
  }
  pending.forEach((p) => {
    // 存的是主题中心横坐标：右侧中心 = 列左边缘 + 半宽；左侧中心 = -(列左边缘 + 半宽)
    const center =
      p.side === 'right' ? colEdge[p.level] + p.width / 2 : -(colEdge[p.level] + p.width / 2)
    positions.set(p.id, { x: center, y: p.y, level: p.level, side: p.side })
  })

  return nodes.map((n) => {
    const p = positions.get(n.id)
    // 折叠分支内被隐藏的主题不参与本次布局，保持原样（展开时会重新布局）
    if (!p) return n
    const w = resolveMindNodeWidth(n, p.level === 0 ? 180 : p.level === 1 ? 132 : 118)
    const h = n.measured?.height ?? n.height ?? (p.level === 0 ? 58 : 40)
    return {
      ...n,
      position: { x: p.x - w / 2, y: p.y - h / 2 },
      data: { ...n.data, level: p.level, side: p.side },
    } as T
  })
}

/** 布局完成后，按节点所在侧修正连线锚点；思维导图边统一走共用主干的分支连线 */
export function syncMindEdgeHandles<T extends Node>(nodes: T[], edges: Edge[]): Edge[] {
  const byId = new Map(nodes.map((n) => [n.id, n]))
  return edges.map((e) => {
    const targetSide = byId.get(e.target)?.data?.side
    const sourceSide = byId.get(e.source)?.data?.side
    const goLeft = targetSide === 'left' || sourceSide === 'left'
    // 思维导图连线不用箭头，样式由自定义分支边统一绘制
    const { markerEnd: _markerEnd, ...rest } = e
    return {
      ...rest,
      type: 'mindBranch',
      ...(goLeft
        ? { sourceHandle: 'left-source', targetHandle: 'right-target' }
        : { sourceHandle: 'right-source', targetHandle: 'left-target' }),
    } as Edge
  })
}

/** 根据 collapsed 标记重新计算思维导图节点的可见性 */
export function applyMindVisibility<T extends Node>(nodes: T[], edges: Edge[]): { nodes: T[]; edges: Edge[] } {
  const childMap = new Map<string, string[]>()
  const hasParent = new Set<string>()
  edges.forEach((e) => {
    const list = childMap.get(e.source) || []
    list.push(e.target)
    childMap.set(e.source, list)
    hasParent.add(e.target)
  })
  const rootId = nodes.find((n) => !hasParent.has(n.id))?.id || nodes[0]?.id
  if (!rootId) return { nodes, edges }

  const visible = new Set<string>()
  const walk = (id: string) => {
    if (visible.has(id)) return
    visible.add(id)
    const node = nodes.find((n) => n.id === id)
    if (node?.data?.collapsed) return
    ;(childMap.get(id) || []).forEach(walk)
  }
  walk(rootId)

  return {
    nodes: nodes.map((n) => ({ ...n, hidden: !visible.has(n.id) })),
    edges: edges.map((e) => ({ ...e, hidden: !(visible.has(e.source) && visible.has(e.target)) })),
  }
}

/** 思维导图布局流水线：布局 + 可见性 + 锚点修正 */
export function mindLayoutPipeline<T extends Node>(
  nodes: T[],
  edges: Edge[],
  structure: MindStructure = 'both',
): { nodes: T[]; edges: Edge[] } {
  const laid = layoutMind(nodes, edges, structure)
  const vis = applyMindVisibility(laid, edges)
  return { nodes: vis.nodes, edges: syncMindEdgeHandles(vis.nodes, vis.edges) }
}
