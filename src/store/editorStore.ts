import { create } from 'zustand'
import {
  addEdge,
  applyEdgeChanges,
  applyNodeChanges,
  MarkerType,
  type Connection,
  type Edge,
  type EdgeChange,
  type Node,
  type NodeChange,
  type Viewport,
} from '@xyflow/react'
import type {
  AnyDiagramNode,
  DiagramDoc,
  MindBlock,
  MindCodeBlock,
  MindImageBlock,
  MindLink,
  MindLinkAnchor,
  MindStructure,
  MindTableBlock,
  MindTheme,
  NodeShape,
} from '../types'
import { uid } from '../lib/id'
import { mindLayoutPipeline, layoutFlow, type LayoutDirection } from '../lib/layout'
import { createFlowNode, createMindNode } from '../lib/factory'
import { MIND_THEMES, paletteForLevel } from '../lib/mindTheme'
import { nextSiblingLabel } from '../lib/mindNaming'
import { applyNumberPrefix, stripNumberPrefix, type MindNumberFormat } from '../lib/mindNumbering'
import { clampMindNodeWidth, clampMindWidth, minMindNodeWidth, resolveMindNodeWidth } from '../lib/mindSizing'
import { planMindMove, type MindDropPosition } from '../lib/mindMove'
import {
  createDefaultCodeBlock,
  createDefaultTableBlock,
  getMindBlocks,
  normalizeTableRows,
} from '../lib/mindBlocks'
import { buildMindOutline, sanitizeMindOutlineData, type MindOutline } from '../lib/mindOutline'
import {
  createMindLink,
  normalizeKeyword,
  sanitizeMindLinks,
  shortNodeTitle,
  type LinkFlashState,
  type LinkJumpRequest,
} from '../lib/mindLinks'

// 主题所在层级（中心主题为 0 级）
function nodeLevel(node: Node): number {
  const level = node.data?.level
  return typeof level === 'number' ? level : 0
}

/** 某一层级当前生效的手动宽度（同层级主题共用；从未设置过时为 undefined） */
function levelManualWidth(nodes: Node[], level: number): number | undefined {
  for (const n of nodes) {
    if (nodeLevel(n) !== level) continue
    const w = n.data?.width
    if (typeof w === 'number' && Number.isFinite(w)) return w
  }
  return undefined
}

interface Snapshot {
  nodes: Node[]
  edges: Edge[]
}

type NodePatch = Record<string, unknown>

export type AlignType =
  | 'left'
  | 'hcenter'
  | 'right'
  | 'top'
  | 'vcenter'
  | 'bottom'
  | 'distributeH'
  | 'distributeV'

/** 内部剪贴板（不走系统剪贴板，避免权限问题） */
let clipboard: { nodes: Node[]; edges: Edge[] } | null = null

/** 双向链接跳转 / 高亮的递增令牌（用于连续触发同一目标时也能重新响应） */
let linkSeq = 0

function mindEdge(theme: MindTheme, source: string, target: string): Edge {
  const color = MIND_THEMES[theme].edge
  return {
    id: uid('e'),
    source,
    target,
    type: 'mindBranch',
    style: { stroke: color, strokeWidth: 2 },
  }
}

function findMindRoot(nodes: Node[], edges: Edge[]): string | undefined {
  return nodes.find((n) => !edges.some((e) => e.target === n.id))?.id
}

function collectDescendants(nodes: Node[], edges: Edge[], id: string): string[] {
  const children = new Map<string, string[]>()
  edges.forEach((e) => {
    const list = children.get(e.source) || []
    list.push(e.target)
    children.set(e.source, list)
  })
  const out: string[] = []
  const stack = [id]
  while (stack.length) {
    const cur = stack.pop()!
    out.push(cur)
    ;(children.get(cur) || []).forEach((c) => stack.push(c))
  }
  return out
}

/** 写入节点内容块（不改手动宽度，保持同层级宽度一致；内容块随容器宽度自适应） */
function withMindBlocks(node: Node, blocks: MindBlock[]): Node {
  return { ...node, data: { ...node.data, blocks } }
}

/** 写入正文标题折叠状态；空数组时删除字段，保持节点数据干净 */
function withFoldedHeadings<T extends Node>(node: T, foldedKeys: string[]): T {
  const data: Record<string, unknown> = { ...node.data }
  if (foldedKeys.length) data.foldedHeadings = foldedKeys
  else delete data.foldedHeadings
  return { ...node, data }
}

function outlineOfNode(node: Node): MindOutline {
  return buildMindOutline({
    label: node.data?.label,
    headingOverrides: node.data?.headingOverrides,
    foldedHeadings: node.data?.foldedHeadings,
  })
}

function nodeSize(n: Node): { w: number; h: number } {
  return {
    w: n.width ?? n.measured?.width ?? 140,
    h: n.height ?? n.measured?.height ?? 56,
  }
}

interface EditorState {
  doc: DiagramDoc | null
  nodes: Node[]
  edges: Edge[]
  past: Snapshot[]
  future: Snapshot[]
  selectedNodeId: string | null
  selectedEdgeId: string | null
  editingNodeId: string | null
  savedAt: number | null
  dirty: boolean
  /** 思维导图双向链接（主题 / 标题锚点），随文档自动保存 */
  links: MindLink[]
  /** 待导航器消费的链接跳转请求 */
  pendingLinkJump: LinkJumpRequest | null
  /** 跳转后的短暂高亮状态 */
  linkFlash: LinkFlashState | null

  loadDoc: (doc: DiagramDoc) => void
  onNodesChange: (changes: NodeChange[]) => void
  onEdgesChange: (changes: EdgeChange[]) => void
  onConnect: (connection: Connection) => void
  commit: () => void
  undo: () => void
  redo: () => void
  setSelected: (nodeId: string | null, edgeId?: string | null) => void
  setEditingNode: (nodeId: string | null) => void
  addFlowNode: (shape: NodeShape, position: { x: number; y: number }, label?: string) => void
  addNode: (node: Node) => void
  updateNode: (id: string, patch: NodePatch) => void
  updateEdge: (id: string, patch: NodePatch) => void
  deleteNode: (id: string) => void
  deleteEdge: (id: string) => void
  deleteSelected: () => void
  duplicateNode: (id: string) => void
  copySelected: () => void
  cutSelected: () => void
  paste: () => void
  selectAll: () => void
  alignNodes: (type: AlignType) => void
  autoLayout: (direction?: LayoutDirection) => void
  setTitle: (title: string) => void
  markSaved: (at: number) => void
  getDoc: (viewport?: Viewport) => DiagramDoc | null

  addMindChild: (parentId: string) => void
  addMindSibling: (nodeId: string) => void
  /** 拖拽重排 / 跨父移动主题：把 nodeId 插到 targetId 前或后（targetId 为中心主题时成为其一级分支） */
  moveMindNode: (nodeId: string, targetId: string, position: MindDropPosition) => void
  /** 在指定主题末尾插入代码块（空内容，插入后双击或点击编辑按钮填写代码） */
  addMindCodeBlock: (nodeId: string) => void
  /** 在指定主题末尾插入图片块（src 为 data URL） */
  addMindImageBlock: (
    nodeId: string,
    image: { src: string; name?: string; width?: number; height?: number },
  ) => void
  /** 在指定主题末尾插入表格块（默认 2 行 2 列、首行表头） */
  addMindTableBlock: (nodeId: string) => void
  /** 修改内容块（代码文本/语言、图片替换、表格行列等） */
  updateMindBlock: (nodeId: string, blockId: string, patch: Record<string, unknown>) => void
  /** 删除内容块 */
  removeMindBlock: (nodeId: string, blockId: string) => void
  /** 开启 / 关闭某主题的「分支搜索」（可撤销）：开启后主题左上角显示搜索徽章，并出现在搜索范围下拉中 */
  setMindSearchEnabled: (nodeId: string, enabled: boolean) => void
  /** 展开 nodeId 的折叠祖先并重排（搜索定位用，不记撤销快照）；返回是否发生了展开 */
  expandMindAncestors: (nodeId: string) => boolean
  /** 折叠 / 展开主题正文内的某个标题（不记撤销快照；状态随文档保存） */
  toggleMindHeadingFold: (nodeId: string, headingKey: string) => void
  /** 展开主题正文内指定的折叠标题（搜索定位自动展开用，不记撤销快照） */
  expandFoldedHeadings: (nodeId: string, headingKeys: string[]) => void
  /** 折叠全部最外层可折叠标题（不记撤销快照） */
  collapseAllMindHeadings: (nodeId: string) => void
  /** 展开主题正文内所有已折叠标题（不记撤销快照） */
  expandAllMindHeadings: (nodeId: string) => void
  /** 新建双向链接（own ⇄ target）；两端相同或已存在时返回 false */
  addMindLink: (own: MindLinkAnchor, target: MindLinkAnchor) => boolean
  /** 解除一条双向链接（两端同时解除） */
  removeMindLink: (linkId: string) => void
  /** 请求跳转到某主题 / 标题（由画布导航器统一处理展开、居中、高亮与返回栈） */
  requestLinkJump: (target: MindLinkAnchor, fromLabel: string) => void
  /** 导航器消费完跳转请求后清除 */
  consumeLinkJump: (token: number) => void
  /** 高亮链接目标（传 headingKey 高亮对应标题行；传 keyword 高亮正文中的关键字；都不传高亮整个主题）；返回令牌 */
  flashLinkTarget: (nodeId: string, headingKey?: string, keyword?: string) => number
  /** 清除高亮；传 token 时仅清除对应的那次高亮 */
  clearLinkFlash: (token?: number) => void
  /** 给指定主题的直接子主题添加序号；format 传 null 表示清除已有编号 */
  numberMindChildren: (nodeId: string, format: MindNumberFormat | null) => void
  /** 实时调整主题宽度（不记撤销快照，拖拽过程中调用）；按层级生效，同层级主题共用宽度；anchor 表示保持哪条边不动 */
  resizeMindNodeWidth: (nodeId: string, width: number, anchor?: 'left' | 'right') => void
  /** 设置/清除某层级的主题宽度（自动记撤销快照）：同层级所有主题一起变化；width 传 null 整层恢复自适应 */
  setMindNodeWidth: (nodeId: string, width: number | null) => void
  /** 主题宽度变化后重新布局，让列间距与节点居中随之更新 */
  finishMindResize: () => void
  toggleMindNode: (id: string) => void
  setMindTheme: (theme: MindTheme) => void
  setMindStructure: (structure: MindStructure) => void
}

export const useEditorStore = create<EditorState>((set, get) => ({
  doc: null,
  nodes: [],
  edges: [],
  past: [],
  future: [],
  selectedNodeId: null,
  selectedEdgeId: null,
  editingNodeId: null,
  savedAt: null,
  dirty: false,
  links: [],
  pendingLinkJump: null,
  linkFlash: null,

  loadDoc: (doc) => {
    let nodes = doc.nodes as Node[]
    let edges = doc.edges
    if (doc.type === 'mind') {
      const result = mindLayoutPipeline(nodes, edges, doc.mindStructure ?? 'both')
      nodes = result.nodes
      edges = result.edges
    }
    set({
      doc,
      nodes,
      edges,
      past: [],
      future: [],
      selectedNodeId: null,
      selectedEdgeId: null,
      editingNodeId: null,
      savedAt: doc.updatedAt,
      dirty: false,
      links: doc.type === 'mind' ? sanitizeMindLinks(doc.links, nodes) : [],
      pendingLinkJump: null,
      linkFlash: null,
    })
  },

  onNodesChange: (changes) => {
    if (changes.some((c) => c.type === 'remove')) get().commit()
    const prevNodes = get().nodes
    const nodes = applyNodeChanges(changes, prevNodes) as Node[]
    const patch: Partial<EditorState> = { nodes, dirty: true }
    // 思维导图节点实际尺寸变化（长文本换行、字号/宽度变化）后按真实高度重排，
    // 防止高大主题与相邻主题间距错位或整张图被一起撑开
    const doc = get().doc
    if (
      doc?.type === 'mind' &&
      !get().editingNodeId &&
      changes.some((c) => {
        if (c.type !== 'dimensions' || !c.dimensions) return false
        const prev = prevNodes.find((n) => n.id === c.id)
        if (!prev) return false
        return (
          prev.measured?.width !== c.dimensions.width || prev.measured?.height !== c.dimensions.height
        )
      })
    ) {
      const result = mindLayoutPipeline(nodes, get().edges, doc.mindStructure ?? 'both')
      patch.nodes = result.nodes
      patch.edges = result.edges
    }
    const selectOn = changes.find((c) => c.type === 'select' && c.selected) as { id: string } | undefined
    const selectOff = changes.find((c) => c.type === 'select' && !c.selected) as { id: string } | undefined
    if (selectOn) {
      patch.selectedNodeId = selectOn.id
      patch.selectedEdgeId = null
    } else if (selectOff && selectOff.id === get().selectedNodeId) {
      patch.selectedNodeId = null
    }
    if (get().editingNodeId && !nodes.some((n) => n.id === get().editingNodeId)) {
      patch.editingNodeId = null
    }
    set(patch)
  },

  onEdgesChange: (changes) => {
    if (changes.some((c) => c.type === 'remove')) get().commit()
    const edges = applyEdgeChanges(changes, get().edges)
    const patch: Partial<EditorState> = { edges, dirty: true }
    const selectOn = changes.find((c) => c.type === 'select' && c.selected) as { id: string } | undefined
    if (selectOn) {
      patch.selectedEdgeId = selectOn.id
      patch.selectedNodeId = null
    }
    set(patch)
  },

  onConnect: (connection) => {
    if (!connection.source || !connection.target || connection.source === connection.target) return
    get().commit()
    const { doc, nodes, edges } = get()
    if (doc?.type === 'mind') {
      const theme = doc.theme || 'classic'
      const nextEdges = [...edges, mindEdge(theme, connection.source, connection.target)]
      const result = mindLayoutPipeline(nodes, nextEdges, doc.mindStructure ?? 'both')
      set({ nodes: result.nodes, edges: result.edges, dirty: true })
      return
    }
    const color = '#64748b'
    const edge: Edge = {
      ...connection,
      id: uid('e'),
      type: 'smoothstep',
      style: { stroke: color, strokeWidth: 2 },
      markerEnd: { type: MarkerType.ArrowClosed, color, width: 18, height: 18 },
    }
    set({ edges: addEdge(edge, edges), dirty: true })
  },

  commit: () => {
    const { nodes, edges, past } = get()
    set({
      past: [...past, { nodes: structuredClone(nodes), edges: structuredClone(edges) }].slice(-60),
      future: [],
      dirty: true,
    })
  },

  undo: () => {
    const { past, future, nodes, edges } = get()
    if (!past.length) return
    const previous = past[past.length - 1]
    set({
      nodes: previous.nodes,
      edges: previous.edges,
      past: past.slice(0, -1),
      future: [...future, { nodes: structuredClone(nodes), edges: structuredClone(edges) }].slice(-60),
      dirty: true,
      selectedNodeId: null,
      selectedEdgeId: null,
      editingNodeId: null,
    })
  },

  redo: () => {
    const { past, future, nodes, edges } = get()
    if (!future.length) return
    const next = future[future.length - 1]
    set({
      nodes: next.nodes,
      edges: next.edges,
      future: future.slice(0, -1),
      past: [...past, { nodes: structuredClone(nodes), edges: structuredClone(edges) }].slice(-60),
      dirty: true,
      selectedNodeId: null,
      selectedEdgeId: null,
      editingNodeId: null,
    })
  },

  setSelected: (nodeId, edgeId = null) => set({ selectedNodeId: nodeId, selectedEdgeId: edgeId }),

  setEditingNode: (nodeId) => {
    const prev = get().editingNodeId
    if (prev === nodeId) return
    const patch: Partial<EditorState> = { editingNodeId: nodeId }
    // 结束编辑后按节点真实尺寸重排一次（编辑期间会暂缓尺寸变化重排，避免编辑时整图错位）
    if (prev && nodeId === null) {
      const { doc, nodes, edges } = get()
      if (doc?.type === 'mind') {
        const result = mindLayoutPipeline(nodes, edges, doc.mindStructure ?? 'both')
        patch.nodes = result.nodes
        patch.edges = result.edges
      }
    }
    set(patch)
  },

  addFlowNode: (shape, position, label) => {
    get().commit()
    const node = createFlowNode(shape, position, label)
    set({
      nodes: [...get().nodes, node],
      selectedNodeId: node.id,
      selectedEdgeId: null,
      editingNodeId: node.id,
      dirty: true,
    })
  },

  addNode: (node) => {
    get().commit()
    set({ nodes: [...get().nodes, node], selectedNodeId: node.id, selectedEdgeId: null, dirty: true })
  },

  updateNode: (id, patch) => {
    get().commit()
    const isMind = get().doc?.type === 'mind'
    set({
      nodes: get().nodes.map((n) => {
        if (n.id !== id) return n
        const nextData = { ...n.data, ...patch }
        // 外部整体改写文字（未同时传入 rich）时，旧的局部富文本片段已对不上，直接清掉
        if (patch.label !== undefined && patch.rich === undefined) {
          delete nextData.rich
        }
        // 思维导图：文字或字号变化后内容变宽时，手动宽度自动抬到新的内容宽度，不会窄于内容
        if (
          isMind &&
          typeof nextData.width === 'number' &&
          (patch.label !== undefined || patch.fontSize !== undefined)
        ) {
          nextData.width = clampMindNodeWidth({ data: nextData }, nextData.width)
        }
        // 标题覆盖 / 折叠状态以段落文字 + 序号定位：文字改动后自动剔除失效项
        if (n.type === 'mindNode') sanitizeMindOutlineData(nextData)
        return { ...n, data: nextData }
      }),
      dirty: true,
    })
  },

  updateEdge: (id, patch) => {
    get().commit()
    set({
      edges: get().edges.map((e) => (e.id === id ? { ...e, ...patch } : e)),
      dirty: true,
    })
  },

  addMindCodeBlock: (nodeId) => {
    const { nodes } = get()
    const node = nodes.find((n) => n.id === nodeId)
    if (!node) return
    get().commit()
    const blocks = [...getMindBlocks(node.data), createDefaultCodeBlock(uid('blk'))]
    set({
      nodes: nodes.map((n) => (n.id === nodeId ? withMindBlocks(n, blocks) : n)),
      dirty: true,
    })
  },

  addMindImageBlock: (nodeId, image) => {
    const { nodes } = get()
    const node = nodes.find((n) => n.id === nodeId)
    if (!node) return
    const block: MindImageBlock = { id: uid('blk'), type: 'image', src: image.src }
    if (image.name) block.name = image.name
    if (typeof image.width === 'number' && Number.isFinite(image.width) && image.width > 0) {
      block.width = Math.round(image.width)
    }
    if (typeof image.height === 'number' && Number.isFinite(image.height) && image.height > 0) {
      block.height = Math.round(image.height)
    }
    get().commit()
    const blocks = [...getMindBlocks(node.data), block]
    set({
      nodes: nodes.map((n) => (n.id === nodeId ? withMindBlocks(n, blocks) : n)),
      dirty: true,
    })
  },

  addMindTableBlock: (nodeId) => {
    const { nodes } = get()
    const node = nodes.find((n) => n.id === nodeId)
    if (!node) return
    get().commit()
    const blocks = [...getMindBlocks(node.data), createDefaultTableBlock(uid('blk'))]
    set({
      nodes: nodes.map((n) => (n.id === nodeId ? withMindBlocks(n, blocks) : n)),
      dirty: true,
    })
  },

  updateMindBlock: (nodeId, blockId, patch) => {
    const { nodes } = get()
    const node = nodes.find((n) => n.id === nodeId)
    if (!node) return
    const blocks = getMindBlocks(node.data)
    if (!blocks.some((b) => b.id === blockId)) return
    get().commit()
    const nextBlocks: MindBlock[] = blocks.map((block) => {
      if (block.id !== blockId) return block
      const merged = { ...block, ...patch, id: block.id, type: block.type } as MindBlock
      if (merged.type === 'code') {
        const next: MindCodeBlock = { id: merged.id, type: 'code', text: merged.text ?? '' }
        const language = typeof merged.language === 'string' ? merged.language.trim() : ''
        if (language) next.language = language
        return next
      }
      if (merged.type === 'table') {
        const rows = normalizeTableRows(merged.rows)
        const cols = rows[0].length
        const next: MindTableBlock = { id: merged.id, type: 'table', rows, header: merged.header === true }
        if (Array.isArray(merged.colWidths)) next.colWidths = merged.colWidths.slice(0, cols)
        return next
      }
      return merged
    })
    set({
      nodes: nodes.map((n) => (n.id === nodeId ? withMindBlocks(n, nextBlocks) : n)),
      dirty: true,
    })
  },

  removeMindBlock: (nodeId, blockId) => {
    const { nodes } = get()
    const node = nodes.find((n) => n.id === nodeId)
    if (!node) return
    const blocks = getMindBlocks(node.data)
    const nextBlocks = blocks.filter((b) => b.id !== blockId)
    if (nextBlocks.length === blocks.length) return
    get().commit()
    set({
      nodes: nodes.map((n) => {
        if (n.id !== nodeId) return n
        const data: Record<string, unknown> = { ...n.data }
        if (nextBlocks.length) data.blocks = nextBlocks
        else delete data.blocks
        return { ...n, data }
      }),
      dirty: true,
    })
  },

  resizeMindNodeWidth: (id, width, anchor = 'left') => {
    const { nodes } = get()
    const node = nodes.find((n) => n.id === id)
    if (!node) return
    const level = nodeLevel(node)
    const nextWidth = clampMindNodeWidth(node, width)
    const currentWidth = resolveMindNodeWidth(node)
    // 宽度按层级生效：同层级的其他主题跟随同样的宽度；anchor 表示保持左边缘或右边缘不动
    set({
      nodes: nodes.map((n) => {
        const isTarget = n.id === id
        if (!isTarget && nodeLevel(n) !== level) return n
        const prevWidth = isTarget ? currentWidth : resolveMindNodeWidth(n)
        const target = isTarget ? nextWidth : clampMindNodeWidth(n, nextWidth)
        const x = anchor === 'right' ? n.position.x + prevWidth - target : n.position.x
        return { ...n, position: { ...n.position, x }, data: { ...n.data, width: target } }
      }),
      dirty: true,
    })
  },

  setMindNodeWidth: (id, width) => {
    const { nodes } = get()
    const node = nodes.find((n) => n.id === id)
    if (!node) return
    const level = nodeLevel(node)
    const inLevel = (n: Node) => nodeLevel(n) === level

    if (width == null) {
      if (!nodes.some((n) => inLevel(n) && n.data.width != null)) return
      get().commit()
      set({
        nodes: nodes.map((n) => {
          if (!inLevel(n) || n.data.width == null) return n
          const nextData = { ...n.data }
          delete nextData.width
          return { ...n, data: nextData }
        }),
        dirty: true,
      })
      // 自动宽度要等浏览器按文字重新测量后再重排，否则会用旧的手动宽度定位
      const reflow = () => {
        const s = get()
        if (s.doc?.type !== 'mind') return
        const result = mindLayoutPipeline(s.nodes, s.edges, s.doc.mindStructure ?? 'both')
        set({ nodes: result.nodes, edges: result.edges })
      }
      if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
        window.requestAnimationFrame(() => window.requestAnimationFrame(reflow))
      } else {
        reflow()
      }
      return
    }

    // 手动宽度按层级统一：下限取本层所有主题中最大的内容宽度，保证整层等宽且不窄于任何主题的内容
    const levelMin = nodes
      .filter(inLevel)
      .reduce(
        (max, n) => Math.max(max, minMindNodeWidth({ data: { ...(n.data as Record<string, unknown>), level } })),
        0,
      )
    const next = clampMindWidth(width, levelMin)
    const levelNodes = nodes.filter(inLevel)
    if (levelNodes.every((n) => n.data.width === next)) return
    get().commit()
    set({
      nodes: nodes.map((n) => (inLevel(n) ? { ...n, data: { ...n.data, width: next } } : n)),
      dirty: true,
    })
    get().finishMindResize()
  },

  finishMindResize: () => {
    const { doc, nodes, edges } = get()
    if (doc?.type !== 'mind') return
    const result = mindLayoutPipeline(nodes, edges, doc.mindStructure ?? 'both')
    set({ nodes: result.nodes, edges: result.edges, dirty: true })
  },

  deleteNode: (id) => {
    const { doc, nodes, edges } = get()
    if (doc?.type === 'mind') {
      const rootId = findMindRoot(nodes, edges)
      if (id === rootId) return
      const remove = new Set(collectDescendants(nodes, edges, id))
      get().commit()
      const nextNodes = nodes.filter((n) => !remove.has(n.id))
      const nextEdges = edges.filter((e) => !remove.has(e.source) && !remove.has(e.target))
      const result = mindLayoutPipeline(nextNodes, nextEdges, doc.mindStructure ?? 'both')
      set({
        nodes: result.nodes,
        edges: result.edges,
        links: sanitizeMindLinks(get().links, result.nodes),
        selectedNodeId: null,
        dirty: true,
      })
      return
    }
    get().commit()
    set({
      nodes: nodes.filter((n) => n.id !== id),
      edges: edges.filter((e) => e.source !== id && e.target !== id),
      selectedNodeId: null,
      dirty: true,
    })
  },

  deleteEdge: (id) => {
    get().commit()
    set({
      edges: get().edges.filter((e) => e.id !== id),
      selectedEdgeId: null,
      dirty: true,
    })
  },

  deleteSelected: () => {
    const state = get()
    const { doc, nodes, edges, selectedNodeId, selectedEdgeId } = state
    if (!nodes.length && !edges.length) return

    const nodeIds = new Set(nodes.filter((n) => n.selected || n.id === selectedNodeId).map((n) => n.id))
    const edgeIds = new Set(edges.filter((e) => e.selected || e.id === selectedEdgeId).map((e) => e.id))
    if (!nodeIds.size && !edgeIds.size) return

    state.commit()

    if (doc?.type === 'mind') {
      const rootId = findMindRoot(nodes, edges)
      nodeIds.delete(rootId || '')
      nodeIds.forEach((id) => collectDescendants(nodes, edges, id).forEach((d) => nodeIds.add(d)))
      const nextNodes = nodes.filter((n) => !nodeIds.has(n.id))
      const nextEdges = edges.filter(
        (e) => !nodeIds.has(e.source) && !nodeIds.has(e.target) && !edgeIds.has(e.id),
      )
      const result = mindLayoutPipeline(nextNodes, nextEdges, doc.mindStructure ?? 'both')
      set({
        nodes: result.nodes,
        edges: result.edges,
        links: sanitizeMindLinks(get().links, result.nodes),
        selectedNodeId: null,
        selectedEdgeId: null,
        editingNodeId: null,
        dirty: true,
      })
      return
    }

    set({
      nodes: nodes.filter((n) => !nodeIds.has(n.id)),
      edges: edges.filter(
        (e) => !edgeIds.has(e.id) && !nodeIds.has(e.source) && !nodeIds.has(e.target),
      ),
      selectedNodeId: null,
      selectedEdgeId: null,
      editingNodeId: null,
      dirty: true,
    })
  },

  duplicateNode: (id) => {
    const source = get().nodes.find((n) => n.id === id)
    if (!source) return
    get().commit()
    const copy: Node = {
      ...structuredClone(source),
      id: uid(source.type === 'mindNode' ? 'mn' : 'fn'),
      position: { x: source.position.x + 36, y: source.position.y + 36 },
      selected: false,
    }
    set({ nodes: [...get().nodes, copy], selectedNodeId: copy.id, dirty: true })
  },

  copySelected: () => {
    const { nodes, edges, selectedNodeId } = get()
    const selected = nodes.filter((n) => n.selected || n.id === selectedNodeId)
    if (!selected.length) return
    const ids = new Set(selected.map((n) => n.id))
    clipboard = {
      nodes: structuredClone(selected),
      edges: structuredClone(edges.filter((e) => ids.has(e.source) && ids.has(e.target))),
    }
  },

  cutSelected: () => {
    get().copySelected()
    get().deleteSelected()
  },

  paste: () => {
    if (!clipboard || !clipboard.nodes.length) return
    const { doc, nodes, edges } = get()
    get().commit()

    const idMap = new Map<string, string>()
    const newNodes: Node[] = clipboard.nodes.map((n) => {
      const id = uid(n.type === 'mindNode' ? 'mn' : 'fn')
      idMap.set(n.id, id)
      return {
        ...structuredClone(n),
        id,
        position: { x: n.position.x + 36, y: n.position.y + 36 },
        selected: true,
      }
    })
    const newEdges: Edge[] = clipboard.edges.map((e) => ({
      ...structuredClone(e),
      id: uid('e'),
      source: idMap.get(e.source)!,
      target: idMap.get(e.target)!,
      selected: false,
    }))

    // 下次粘贴继续错开
    clipboard = {
      nodes: clipboard.nodes.map((n) => ({ ...n, position: { x: n.position.x + 36, y: n.position.y + 36 } })),
      edges: clipboard.edges,
    }

    const clearedNodes = nodes.map((n) => (n.selected ? { ...n, selected: false } : n))
    const clearedEdges = edges.map((e) => (e.selected ? { ...e, selected: false } : e))

    if (doc?.type === 'mind') {
      const mergedNodes = [...clearedNodes, ...newNodes]
      const mergedEdges = [...clearedEdges, ...newEdges]
      const result = mindLayoutPipeline(mergedNodes, mergedEdges, doc.mindStructure ?? 'both')
      set({
        nodes: result.nodes,
        edges: result.edges,
        selectedNodeId: newNodes[0]?.id ?? null,
        selectedEdgeId: null,
        dirty: true,
      })
      return
    }

    set({
      nodes: [...clearedNodes, ...newNodes],
      edges: [...clearedEdges, ...newEdges],
      selectedNodeId: newNodes[0]?.id ?? null,
      selectedEdgeId: null,
      dirty: true,
    })
  },

  selectAll: () => {
    set({
      nodes: get().nodes.map((n) => ({ ...n, selected: true })),
      edges: get().edges.map((e) => ({ ...e, selected: false })),
      selectedNodeId: null,
      selectedEdgeId: null,
    })
  },

  alignNodes: (type) => {
    const { nodes, selectedNodeId } = get()
    const selected = nodes.filter((n) => n.selected || n.id === selectedNodeId)
    if (selected.length < 2) return

    const nextPos = new Map<string, { x: number; y: number }>()

    if (type === 'left' || type === 'hcenter' || type === 'right') {
      const left = Math.min(...selected.map((n) => n.position.x))
      const right = Math.max(...selected.map((n) => n.position.x + nodeSize(n).w))
      const center = selected.reduce((sum, n) => sum + n.position.x + nodeSize(n).w / 2, 0) / selected.length
      selected.forEach((n) => {
        const { w } = nodeSize(n)
        const x = type === 'left' ? left : type === 'right' ? right - w : center - w / 2
        nextPos.set(n.id, { x, y: n.position.y })
      })
    } else if (type === 'top' || type === 'vcenter' || type === 'bottom') {
      const top = Math.min(...selected.map((n) => n.position.y))
      const bottom = Math.max(...selected.map((n) => n.position.y + nodeSize(n).h))
      const middle = selected.reduce((sum, n) => sum + n.position.y + nodeSize(n).h / 2, 0) / selected.length
      selected.forEach((n) => {
        const { h } = nodeSize(n)
        const y = type === 'top' ? top : type === 'bottom' ? bottom - h : middle - h / 2
        nextPos.set(n.id, { x: n.position.x, y })
      })
    } else if (type === 'distributeH') {
      const sorted = [...selected].sort((a, b) => a.position.x - b.position.x)
      const first = sorted[0]
      const last = sorted[sorted.length - 1]
      const start = first.position.x
      const end = last.position.x + nodeSize(last).w
      const totalWidth = sorted.reduce((sum, n) => sum + nodeSize(n).w, 0)
      const gap = (end - start - totalWidth) / (sorted.length - 1)
      let cursor = start
      sorted.forEach((n) => {
        nextPos.set(n.id, { x: cursor, y: n.position.y })
        cursor += nodeSize(n).w + gap
      })
    } else if (type === 'distributeV') {
      const sorted = [...selected].sort((a, b) => a.position.y - b.position.y)
      const first = sorted[0]
      const last = sorted[sorted.length - 1]
      const start = first.position.y
      const end = last.position.y + nodeSize(last).h
      const totalHeight = sorted.reduce((sum, n) => sum + nodeSize(n).h, 0)
      const gap = (end - start - totalHeight) / (sorted.length - 1)
      let cursor = start
      sorted.forEach((n) => {
        nextPos.set(n.id, { x: n.position.x, y: cursor })
        cursor += nodeSize(n).h + gap
      })
    }

    get().commit()
    set({
      nodes: nodes.map((n) => (nextPos.has(n.id) ? { ...n, position: nextPos.get(n.id)! } : n)),
      dirty: true,
    })
  },

  autoLayout: (direction = 'TB') => {
    const { doc, nodes, edges } = get()
    if (!nodes.length) return
    get().commit()
    if (doc?.type === 'mind') {
      const result = mindLayoutPipeline(nodes, edges, doc.mindStructure ?? 'both')
      set({ nodes: result.nodes, edges: result.edges, dirty: true })
    } else {
      set({ nodes: layoutFlow(nodes, edges, direction), dirty: true })
    }
  },

  setTitle: (title) => {
    const { doc } = get()
    if (!doc) return
    set({ doc: { ...doc, title }, dirty: true })
  },

  markSaved: (at) => {
    const { doc } = get()
    set({
      savedAt: at,
      dirty: false,
      doc: doc ? { ...doc, updatedAt: at } : null,
    })
  },

  getDoc: (viewport) => {
    const { doc, nodes, edges, links } = get()
    if (!doc) return null
    const cleanLinks = doc.type === 'mind' ? sanitizeMindLinks(links, nodes) : []
    return {
      ...doc,
      nodes: nodes as AnyDiagramNode[],
      edges,
      links: cleanLinks.length ? cleanLinks : undefined,
      viewport: viewport || doc.viewport,
      updatedAt: Date.now(),
    }
  },

  addMindChild: (parentId) => {
    const { nodes, edges, doc } = get()
    const parent = nodes.find((n) => n.id === parentId)
    if (!parent || doc?.type !== 'mind') return
    get().commit()
    const theme = doc.theme || 'classic'
    const level = ((parent.data.level as number) ?? 0) + 1
    // 新主题继承该层级当前的手动宽度，保持同层级等宽
    const child = createMindNode('子主题', level, theme, levelManualWidth(nodes, level))
    const expanded = nodes.map((n) =>
      n.id === parentId ? { ...n, data: { ...n.data, collapsed: false } } : n,
    )
    const newNodes = [...expanded, child]
    const newEdges = [...edges, mindEdge(theme, parentId, child.id)]
    const result = mindLayoutPipeline(newNodes, newEdges, doc.mindStructure ?? 'both')
    set({
      nodes: result.nodes,
      edges: result.edges,
      selectedNodeId: child.id,
      selectedEdgeId: null,
      editingNodeId: child.id,
      dirty: true,
    })
  },

  addMindSibling: (nodeId) => {
    const { nodes, edges, doc } = get()
    if (doc?.type !== 'mind') return
    const current = nodes.find((n) => n.id === nodeId)
    if (!current) return
    // 找到当前节点指向父节点的连线；中心主题没有同级主题
    const parentEdgeIndex = edges.findIndex((e) => e.target === nodeId)
    if (parentEdgeIndex < 0) return
    const parentId = edges[parentEdgeIndex].source

    get().commit()

    const theme = doc.theme || 'classic'
    const level = (current.data.level as number) ?? 1
    const siblingLabels = edges
      .filter((e) => e.source === parentId)
      .map((e) => String(nodes.find((n) => n.id === e.target)?.data.label ?? ''))
    const label = nextSiblingLabel(String(current.data.label ?? ''), siblingLabels)
    // 新同级主题继承该层级当前的手动宽度
    const sibling = createMindNode(label, level, theme, levelManualWidth(nodes, level))

    // 插到当前节点对应连线之后，保证布局顺序紧跟在选中主题下方
    const newEdges = [...edges]
    newEdges.splice(parentEdgeIndex + 1, 0, mindEdge(theme, parentId, sibling.id))
    const result = mindLayoutPipeline([...nodes, sibling], newEdges, doc.mindStructure ?? 'both')
    set({
      nodes: result.nodes,
      edges: result.edges,
      selectedNodeId: sibling.id,
      selectedEdgeId: null,
      editingNodeId: sibling.id,
      dirty: true,
    })
  },

  moveMindNode: (nodeId, targetId, position) => {
    const { nodes, edges, doc } = get()
    if (doc?.type !== 'mind') return
    const plan = planMindMove(nodes, edges, nodeId, targetId, position)
    if (!plan) return
    get().commit()

    const theme = doc.theme || 'classic'
    const movedSet = new Set(plan.movedIds)
    // 目标层级若设置了整层手动宽度，移入的子树保持同层等宽；否则跟随自适应
    const manualWidthOfLevel = (level: number): number | undefined => {
      const sample = nodes.find(
        (n) =>
          !movedSet.has(n.id) &&
          nodeLevel(n) === level &&
          typeof n.data.width === 'number' &&
          Number.isFinite(n.data.width as number),
      )
      return sample ? (sample.data.width as number) : undefined
    }

    const nextNodes = nodes.map((n) => {
      const newLevel = plan.levels[n.id]
      // 目标父主题若处于折叠状态，移动后自动展开，否则移入的主题会直接消失
      const expandParent = n.id === plan.parentId && Boolean(n.data.collapsed)
      if (newLevel == null) {
        return expandParent ? { ...n, data: { ...n.data, collapsed: false } } : n
      }
      const oldLevel = nodeLevel(n)
      if (newLevel === oldLevel && !expandParent) return n
      const data: Record<string, unknown> = { ...n.data }
      if (expandParent) data.collapsed = false
      if (newLevel !== oldLevel) {
        data.level = newLevel
        if (newLevel === 0) {
          // 正常不会出现（中心主题不可移动），兜底按根节点配色
          const [fill, color] = paletteForLevel(theme, 0)
          data.fill = fill
          data.color = color
          data.stroke = fill
          data.fontSize = 22
        } else {
          const [fill, color] = paletteForLevel(theme, newLevel)
          data.fill = fill
          data.color = color
          data.stroke = MIND_THEMES[theme].edge
          data.fontSize = newLevel === 1 ? 16 : 14
        }
        const levelWidth = manualWidthOfLevel(newLevel)
        if (levelWidth != null) data.width = levelWidth
        else delete data.width
      }
      return { ...n, data }
    })

    const result = mindLayoutPipeline(nextNodes, plan.edges, doc.mindStructure ?? 'both')
    set({
      nodes: result.nodes,
      edges: result.edges,
      selectedNodeId: nodeId,
      selectedEdgeId: null,
      editingNodeId: null,
      dirty: true,
    })
  },

  numberMindChildren: (nodeId, format) => {
    const { nodes, edges, doc } = get()
    if (doc?.type !== 'mind') return
    // 仅处理直接子主题，顺序以连线顺序为准（与思维导图布局顺序一致）
    const childIds = edges.filter((e) => e.source === nodeId).map((e) => e.target)
    if (!childIds.length) return

    get().commit()

    const nextNodes = nodes.map((n) => {
      const index = childIds.indexOf(n.id)
      if (index < 0) return n
      const raw = String(n.data.label ?? '')
      const label = format ? applyNumberPrefix(raw, format, index) : stripNumberPrefix(raw) || raw
      const data: Record<string, unknown> = { ...n.data, label }
      // 编号会改写整段文字，旧的局部富文本片段不再匹配
      delete data.rich
      return { ...n, data }
    })

    // 标题变长后需要重新布局，保证节点间距不重叠
    const result = mindLayoutPipeline(nextNodes, edges, doc.mindStructure ?? 'both')
    set({ nodes: result.nodes, edges: result.edges, dirty: true })
  },

  toggleMindNode: (id) => {
    const { nodes, edges, doc } = get()
    const target = nodes.find((n) => n.id === id)
    if (!target) return
    get().commit()
    const updated = nodes.map((n) =>
      n.id === id ? { ...n, data: { ...n.data, collapsed: !n.data.collapsed } } : n,
    )
    const result = mindLayoutPipeline(updated, edges, doc?.mindStructure ?? 'both')
    set({ nodes: result.nodes, edges: result.edges, dirty: true })
  },

  toggleMindHeadingFold: (nodeId, headingKey) => {
    const { nodes, doc } = get()
    if (doc?.type !== 'mind') return
    const target = nodes.find((n) => n.id === nodeId)
    if (!target) return
    const outline = outlineOfNode(target)
    const heading = outline.headings.find((h) => h.key === headingKey && h.foldable)
    if (!heading) return
    const nextKeys = new Set(outline.foldedKeys)
    if (heading.folded) nextKeys.delete(headingKey)
    else nextKeys.add(headingKey)
    const folded = outline.headings
      .filter((h) => h.foldable && nextKeys.has(h.key))
      .map((h) => h.key)
    set({
      nodes: nodes.map((n) => (n.id === nodeId ? withFoldedHeadings(n, folded) : n)),
      dirty: true,
    })
  },

  expandFoldedHeadings: (nodeId, headingKeys) => {
    if (!headingKeys.length) return
    const { nodes, doc } = get()
    if (doc?.type !== 'mind') return
    const target = nodes.find((n) => n.id === nodeId)
    if (!target) return
    const remove = new Set(headingKeys)
    const outline = outlineOfNode(target)
    const folded = outline.foldedKeys.filter((key) => !remove.has(key))
    if (folded.length === outline.foldedKeys.length) return
    set({
      nodes: nodes.map((n) => (n.id === nodeId ? withFoldedHeadings(n, folded) : n)),
      dirty: true,
    })
  },

  collapseAllMindHeadings: (nodeId) => {
    const { nodes, doc } = get()
    if (doc?.type !== 'mind') return
    const target = nodes.find((n) => n.id === nodeId)
    if (!target) return
    const outline = outlineOfNode(target)
    if (!outline.topLevelFoldableKeys.length) return
    const nextKeys = new Set(outline.foldedKeys)
    for (const key of outline.topLevelFoldableKeys) nextKeys.add(key)
    if (nextKeys.size === outline.foldedKeys.length && outline.foldedKeys.every((k) => nextKeys.has(k))) return
    const folded = outline.headings
      .filter((h) => h.foldable && nextKeys.has(h.key))
      .map((h) => h.key)
    set({
      nodes: nodes.map((n) => (n.id === nodeId ? withFoldedHeadings(n, folded) : n)),
      dirty: true,
    })
  },

  expandAllMindHeadings: (nodeId) => {
    const { nodes, doc } = get()
    if (doc?.type !== 'mind') return
    const target = nodes.find((n) => n.id === nodeId)
    if (!target) return
    const outline = outlineOfNode(target)
    if (!outline.foldedKeys.length && !(Array.isArray(target.data.foldedHeadings) && target.data.foldedHeadings.length)) return
    set({
      nodes: nodes.map((n) => (n.id === nodeId ? withFoldedHeadings(n, []) : n)),
      dirty: true,
    })
  },

  addMindLink: (own, target) => {
    const { doc, nodes, links } = get()
    if (doc?.type !== 'mind') return false
    const mindNodes = nodes.filter((n) => n.type === 'mindNode')
    const findNode = (nodeId: string) => mindNodes.find((n) => n.id === nodeId)
    if (!findNode(own.nodeId) || !findNode(target.nodeId)) return false
    const normalize = (anchor: MindLinkAnchor): MindLinkAnchor => {
      const keyword = anchor.keyword ? normalizeKeyword(anchor.keyword) : ''
      if (keyword) {
        return { nodeId: anchor.nodeId, keyword, label: keyword }
      }
      if (anchor.headingKey) {
        const node = findNode(anchor.nodeId)
        const heading = node
          ? outlineOfNode(node).headings.find((h) => h.key === anchor.headingKey)
          : undefined
        return {
          nodeId: anchor.nodeId,
          headingKey: anchor.headingKey,
          label: (anchor.label || heading?.trimmed || '标题').trim().slice(0, 80),
        }
      }
      const node = findNode(anchor.nodeId)
      return {
        nodeId: anchor.nodeId,
        label: (anchor.label || shortNodeTitle(String(node?.data?.label ?? ''), 24))
          .trim()
          .slice(0, 80),
      }
    }
    const result = createMindLink(links, normalize(own), normalize(target), uid('lk'), nodes)
    if (!result.created) return false
    set({ links: result.links, dirty: true })
    return true
  },

  removeMindLink: (linkId) => {
    const { doc, links } = get()
    if (doc?.type !== 'mind') return
    if (!links.some((link) => link.id === linkId)) return
    set({ links: links.filter((link) => link.id !== linkId), dirty: true })
  },

  requestLinkJump: (target, fromLabel) => {
    if (get().doc?.type !== 'mind') return
    linkSeq += 1
    set({
      pendingLinkJump: { token: linkSeq, target: { ...target }, fromLabel },
    })
  },

  consumeLinkJump: (token) => {
    const pending = get().pendingLinkJump
    if (pending && pending.token === token) set({ pendingLinkJump: null })
  },

  flashLinkTarget: (nodeId, headingKey, keyword) => {
    linkSeq += 1
    const token = linkSeq
    const kw = keyword ? normalizeKeyword(keyword) : ''
    set({
      linkFlash: {
        token,
        nodeId,
        ...(kw ? { keyword: kw } : headingKey ? { headingKey } : {}),
      },
    })
    return token
  },

  clearLinkFlash: (token) => {
    const current = get().linkFlash
    if (!current) return
    if (token !== undefined && current.token !== token) return
    set({ linkFlash: null })
  },

  setMindSearchEnabled: (nodeId, enabled) => {
    const { nodes, doc } = get()
    if (doc?.type !== 'mind') return
    const target = nodes.find((n) => n.id === nodeId)
    if (!target) return
    if (Boolean(target.data.searchEnabled) === enabled) return
    get().commit()
    const nextNodes = nodes.map((n) =>
      n.id === nodeId ? { ...n, data: { ...n.data, searchEnabled: enabled } } : n,
    )
    set({ nodes: nextNodes, dirty: true })
  },

  expandMindAncestors: (nodeId) => {
    const { nodes, edges, doc } = get()
    if (doc?.type !== 'mind') return false
    const nodeById = new Map(nodes.map((n) => [n.id, n]))
    if (!nodeById.has(nodeId)) return false
    const parentOf = new Map<string, string>()
    for (const edge of edges) parentOf.set(edge.target, edge.source)
    const collapsedIds = new Set<string>()
    const seen = new Set<string>([nodeId])
    let cur = parentOf.get(nodeId)
    while (cur && !seen.has(cur)) {
      seen.add(cur)
      if (nodeById.get(cur)?.data.collapsed) collapsedIds.add(cur)
      cur = parentOf.get(cur)
    }
    if (!collapsedIds.size) return false
    const expanded = nodes.map((n) =>
      collapsedIds.has(n.id) ? { ...n, data: { ...n.data, collapsed: false } } : n,
    )
    const result = mindLayoutPipeline(expanded, edges, doc.mindStructure ?? 'both')
    // 搜索定位触发的自动展开不进撤销栈，只标记文档已变更以便自动保存
    set({ nodes: result.nodes, edges: result.edges, dirty: true })
    return true
  },

  setMindTheme: (theme) => {
    const { nodes, edges, doc } = get()
    get().commit()
    const color = MIND_THEMES[theme].edge
    const newNodes = nodes.map((n) => {
      const level = (n.data.level as number) ?? 0
      const [fill, textColor] = paletteForLevel(theme, level)
      return { ...n, data: { ...n.data, fill, color: textColor, stroke: level === 0 ? fill : color } }
    })
    const newEdges = edges.map((e) => ({
      ...e,
      type: 'mindBranch',
      style: { stroke: color, strokeWidth: 2 },
    }))
    set({
      nodes: newNodes,
      edges: newEdges,
      doc: doc ? { ...doc, theme } : null,
      dirty: true,
    })
  },

  setMindStructure: (structure) => {
    const { nodes, edges, doc } = get()
    if (!doc || doc.type !== 'mind') return
    get().commit()
    const result = mindLayoutPipeline(nodes, edges, structure)
    set({
      nodes: result.nodes,
      edges: result.edges,
      doc: { ...doc, mindStructure: structure },
      dirty: true,
    })
  },
}))
