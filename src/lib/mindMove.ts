import type { Edge, Node } from '@xyflow/react'

/** 拖拽主题到目标主题上方 / 下方（落到中心主题上时表示作为其子主题追加到末尾） */
export type MindDropPosition = 'before' | 'after'

export interface MindMovePlan {
  /** 调整后的连线顺序：被移动主题的入边改挂到新父主题，并插到目标主题的相邻位置 */
  edges: Edge[]
  /** 被移动主题及其全部后代（它们会跟着换层级） */
  movedIds: string[]
  /** 新的父子关系：被移动主题挂到哪个父主题下 */
  parentId: string
  /** 被移动子树各节点的新层级（depth），只包含 movedIds 中的节点 */
  levels: Record<string, number>
}

function childMapOf(edges: Edge[]): Map<string, string[]> {
  const map = new Map<string, string[]>()
  edges.forEach((e) => {
    const list = map.get(e.source) || []
    list.push(e.target)
    map.set(e.source, list)
  })
  return map
}

/**
 * 规划主题拖拽移动（纯函数，不改入参）：
 * - 同级拖拽：把主题插到目标主题前 / 后，其余同级顺序不变；
 * - 跨父拖拽：挂到目标主题的父主题下，插到目标主题前 / 后；
 * - 拖到中心主题上：作为中心主题的一级分支（before 放最前、after 放最后）；
 * - 中心主题本身不能移动；不能把主题拖进自己的后代（会成环）。
 */
export function planMindMove(
  nodes: Node[],
  edges: Edge[],
  dragId: string,
  targetId: string,
  position: MindDropPosition,
): MindMovePlan | null {
  if (!dragId || !targetId || dragId === targetId) return null
  const dragEdgeIndex = edges.findIndex((e) => e.target === dragId)
  // 没有入边说明是中心主题（或不存在），不允许移动
  if (dragEdgeIndex < 0) return null
  if (!nodes.some((n) => n.id === dragId) || !nodes.some((n) => n.id === targetId)) return null

  // 被移动主题的后代：目标不能落在自己的子树里
  const beforeChildren = childMapOf(edges)
  const movedIds: string[] = []
  const seen = new Set<string>()
  const stack = [dragId]
  while (stack.length) {
    const cur = stack.pop()!
    if (seen.has(cur)) continue
    seen.add(cur)
    movedIds.push(cur)
    for (const child of beforeChildren.get(cur) || []) stack.push(child)
  }
  if (seen.has(targetId)) return null

  const dragEdge = edges[dragEdgeIndex]
  const remaining = edges.slice()
  remaining.splice(dragEdgeIndex, 1)

  const targetEdgeIndex = remaining.findIndex((e) => e.target === targetId)
  let parentId: string
  let insertIndex: number
  if (targetEdgeIndex >= 0) {
    // 普通主题：挂到目标主题的父主题下，紧邻目标主题前 / 后
    parentId = remaining[targetEdgeIndex].source
    insertIndex = targetEdgeIndex + (position === 'after' ? 1 : 0)
  } else {
    // 目标没有入边（中心主题）：成为它的一级分支
    parentId = targetId
    const rootChildIdx: number[] = []
    remaining.forEach((e, i) => {
      if (e.source === targetId) rootChildIdx.push(i)
    })
    if (!rootChildIdx.length) {
      insertIndex = remaining.length
    } else if (position === 'before') {
      insertIndex = rootChildIdx[0]
    } else {
      insertIndex = rootChildIdx[rootChildIdx.length - 1] + 1
    }
  }

  const nextEdges = remaining.slice()
  nextEdges.splice(insertIndex, 0, { ...dragEdge, source: parentId, target: dragId })

  // 同一父主题下顺序没变（拖到自身原来相邻的空位置）时无需产生改动
  if (dragEdge.source === parentId) {
    const before = edges.filter((e) => e.source === parentId).map((e) => e.target)
    const after = nextEdges.filter((e) => e.source === parentId).map((e) => e.target)
    if (before.length === after.length && before.every((v, i) => v === after[i])) return null
  }

  // 按新连线计算层级（从根深度优先遍历）
  const hasParent = new Set(nextEdges.map((e) => e.target))
  const rootId = nodes.find((n) => !hasParent.has(n.id))?.id
  const afterChildren = childMapOf(nextEdges)
  const levels: Record<string, number> = {}
  const visited = new Set<string>()
  const walk = (id: string, depth: number) => {
    if (visited.has(id)) return
    visited.add(id)
    if (seen.has(id)) levels[id] = depth
    for (const child of afterChildren.get(id) || []) walk(child, depth + 1)
  }
  if (rootId) walk(rootId, 0)

  return { edges: nextEdges, movedIds, parentId, levels }
}
