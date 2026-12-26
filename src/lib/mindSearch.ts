import type { Edge, Node } from '@xyflow/react'
import { getMindBlocks, normalizeTableRows } from './mindBlocks'

/**
 * 思维导图分支搜索核心逻辑（纯函数，便于单测与复用）：
 * - 搜索范围可以限定为某个主题的子树（含自身）或仅该主题自身；
 * - 可搜索字段：主题文字、代码块、表格单元格、图片名称 / alt；
 * - 多个关键词用空格分隔，按 AND 匹配（大小写不敏感，可跨字段）；
 * - 结果按导图树的深度优先顺序排列，与画布布局顺序一致。
 */

export type MindSearchKind = 'label' | 'code' | 'table' | 'image'

export interface MindSearchHit {
  nodeId: string
  /** 主题标题：优先第一行文字，没有文字时用首个内容块摘要 */
  title: string
  /** 从根主题到父主题的标题路径（不含当前主题），用于结果列表辨认 */
  path: string[]
  /** 主要命中字段（主题文字优先） */
  kind: MindSearchKind
  /** 所有命中字段类型 */
  kinds: MindSearchKind[]
  /** 命中位置附近的文本片段 */
  snippet: string
  /** 各关键词在节点全部字段中的出现次数之和 */
  count: number
}

export interface MindSearchScopeOption {
  id: string
  title: string
  /** 从根主题到父主题的标题路径（不含当前主题） */
  path: string[]
}

export interface HighlightSegment {
  text: string
  match: boolean
}

interface TreeNodeIndex {
  nodeById: Map<string, Node>
  childrenOf: Map<string, string[]>
  parentOf: Map<string, string>
}

interface SearchField {
  kind: MindSearchKind
  text: string
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** 解析查询词：小写、按空白拆分、去重，保持输入顺序 */
export function parseSearchTerms(query: string): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of String(query ?? '').toLowerCase().split(/\s+/)) {
    if (!raw || seen.has(raw)) continue
    seen.add(raw)
    out.push(raw)
  }
  return out
}

function buildTreeIndex(nodes: Node[], edges: Edge[]): TreeNodeIndex {
  const nodeById = new Map<string, Node>()
  for (const node of nodes) nodeById.set(node.id, node)
  const childrenOf = new Map<string, string[]>()
  const parentOf = new Map<string, string>()
  // 以 edges 的顺序作为同级顺序（与导图布局、编号保持一致）
  for (const edge of edges) {
    if (!nodeById.has(edge.source) || !nodeById.has(edge.target)) continue
    const list = childrenOf.get(edge.source)
    if (list) list.push(edge.target)
    else childrenOf.set(edge.source, [edge.target])
    if (!parentOf.has(edge.target)) parentOf.set(edge.target, edge.source)
  }
  return { nodeById, childrenOf, parentOf }
}

/** 按导图树深度优先顺序返回节点；孤儿节点或成环节点按原始顺序补充在末尾 */
export function getOrderedMindNodes(nodes: Node[], edges: Edge[]): Node[] {
  const { nodeById, childrenOf, parentOf } = buildTreeIndex(nodes, edges)
  const ordered: Node[] = []
  const visited = new Set<string>()
  const visitFrom = (rootIds: string[]) => {
    const stack = [...rootIds].reverse()
    while (stack.length) {
      const id = stack.pop() as string
      if (visited.has(id)) continue
      visited.add(id)
      const node = nodeById.get(id)
      if (node) ordered.push(node)
      const children = childrenOf.get(id) ?? []
      for (let i = children.length - 1; i >= 0; i--) stack.push(children[i])
    }
  }
  visitFrom(nodes.filter((n) => !parentOf.has(n.id)).map((n) => n.id))
  // 兜底：没有入边的孤儿节点，以及环中的节点
  visitFrom(nodes.filter((n) => !visited.has(n.id)).map((n) => n.id))
  return ordered
}

/**
 * 计算搜索范围内的节点 id 集合：
 * - scopeId 为空或对应节点不存在 → 整张导图；
 * - includeChildren=false → 仅 scopeId 自身；
 * - includeChildren=true → scopeId 及全部后代（不忽略折叠状态）。
 */
export function collectScopeNodeIds(
  nodes: Node[],
  edges: Edge[],
  scopeId: string | null | undefined,
  includeChildren: boolean,
): Set<string> {
  const { nodeById, childrenOf } = buildTreeIndex(nodes, edges)
  const ids = new Set<string>()
  if (!scopeId || !nodeById.has(scopeId)) {
    for (const id of nodeById.keys()) ids.add(id)
    return ids
  }
  ids.add(scopeId)
  if (!includeChildren) return ids
  const stack = [...(childrenOf.get(scopeId) ?? [])]
  while (stack.length) {
    const id = stack.pop() as string
    if (ids.has(id)) continue
    ids.add(id)
    const children = childrenOf.get(id)
    if (children) stack.push(...children)
  }
  return ids
}

/** 主题节点在结果列表 / 范围下拉中的标题 */
export function mindSearchNodeTitle(data: unknown): string {
  const record = data && typeof data === 'object' ? (data as Record<string, unknown>) : {}
  const label = typeof record.label === 'string' ? record.label.trim() : ''
  if (label) {
    const firstLine = label.split('\n').find((line) => line.trim()) ?? label
    const text = firstLine.trim()
    return text.length > 48 ? `${text.slice(0, 48)}…` : text
  }
  const blocks = getMindBlocks(record)
  if (!blocks.length) return '未命名主题'
  const first = blocks[0]
  if (first.type === 'code') {
    const firstLine = first.text.split('\n').find((line) => line.trim())?.trim()
    if (firstLine) return firstLine.length > 48 ? `${firstLine.slice(0, 48)}…` : firstLine
    return '代码块'
  }
  if (first.type === 'table') {
    const rows = normalizeTableRows(first.rows)
    const header = rows[0]
      .map((cell) => cell.trim())
      .filter(Boolean)
      .join(' / ')
    if (header) return header.length > 48 ? `${header.slice(0, 48)}…` : header
    return '表格'
  }
  return first.name || first.alt || '图片'
}

function ancestorTitles(index: TreeNodeIndex, nodeId: string): string[] {
  const out: string[] = []
  const seen = new Set<string>([nodeId])
  let cur = index.parentOf.get(nodeId)
  while (cur && !seen.has(cur)) {
    seen.add(cur)
    const node = index.nodeById.get(cur)
    if (!node) break
    out.push(mindSearchNodeTitle(node.data))
    cur = index.parentOf.get(cur)
  }
  return out.reverse()
}

/** 返回从根主题到指定主题（含自身）的标题路径；主题不存在时返回空数组 */
export function getNodeTitlePath(nodes: Node[], edges: Edge[], nodeId: string): string[] {
  const index = buildTreeIndex(nodes, edges)
  const node = index.nodeById.get(nodeId)
  if (!node) return []
  return [...ancestorTitles(index, nodeId), mindSearchNodeTitle(node.data)]
}

/** 列出所有开启了「分支搜索」的主题，按导图树深度优先顺序 */
export function listSearchScopes(nodes: Node[], edges: Edge[]): MindSearchScopeOption[] {
  const index = buildTreeIndex(nodes, edges)
  return getOrderedMindNodes(nodes, edges)
    .filter((node) => node.data?.searchEnabled === true)
    .map((node) => ({
      id: node.id,
      title: mindSearchNodeTitle(node.data),
      path: ancestorTitles(index, node.id),
    }))
}

function collectSearchFields(data: Record<string, unknown>): SearchField[] {
  const fields: SearchField[] = []
  const label = typeof data.label === 'string' ? data.label : ''
  if (label.trim()) fields.push({ kind: 'label', text: label })
  for (const block of getMindBlocks(data)) {
    if (block.type === 'code') {
      if (block.text.trim()) fields.push({ kind: 'code', text: block.text })
    } else if (block.type === 'table') {
      const text = normalizeTableRows(block.rows)
        .map((row) => row.join(' '))
        .join('\n')
      if (text.trim()) fields.push({ kind: 'table', text })
    } else {
      const text = [block.name, block.alt].filter(Boolean).join(' ')
      if (text.trim()) fields.push({ kind: 'image', text })
    }
  }
  return fields
}

function countOccurrences(lowerText: string, term: string): number {
  if (!term) return 0
  let count = 0
  let from = 0
  while (from <= lowerText.length) {
    const idx = lowerText.indexOf(term, from)
    if (idx < 0) break
    count++
    from = idx + term.length
  }
  return count
}

/** 截取匹配位置附近的片段，用于结果列表预览 */
function makeSnippet(text: string, matchIndex: number, matchLength: number, radius = 18): string {
  const flatLength = text.length
  if (matchIndex < 0) {
    const raw = text.slice(0, radius * 3).replace(/\s+/g, ' ').trim()
    return flatLength > radius * 3 ? `${raw}…` : raw
  }
  const start = Math.max(0, matchIndex - radius)
  const end = Math.min(flatLength, matchIndex + Math.max(matchLength, 1) + radius * 2)
  const raw = text.slice(start, end).replace(/\s+/g, ' ').trim()
  return `${start > 0 ? '…' : ''}${raw}${end < flatLength ? '…' : ''}`
}

/**
 * 在指定范围（scopeId 为 null / 无效时搜整张导图）内搜索思维导图主题。
 * 仅返回有命中字段的主题，每个主题一条结果。
 */
export function searchMindNodes(
  nodes: Node[],
  edges: Edge[],
  scopeId: string | null | undefined,
  includeChildren: boolean,
  query: string,
): MindSearchHit[] {
  const terms = parseSearchTerms(query)
  if (!terms.length) return []
  const index = buildTreeIndex(nodes, edges)
  const scope = collectScopeNodeIds(nodes, edges, scopeId, includeChildren)
  const ordered = getOrderedMindNodes(nodes, edges)
  const hits: MindSearchHit[] = []

  for (const node of ordered) {
    if (!scope.has(node.id)) continue
    const data = (node.data ?? {}) as Record<string, unknown>
    const fields = collectSearchFields(data)
    if (!fields.length) continue
    const combined = fields.map((f) => f.text).join('\n').toLowerCase()
    if (!terms.every((term) => combined.includes(term))) continue

    const matchedFields = fields.filter((f) => terms.some((term) => f.text.toLowerCase().includes(term)))
    const kinds: MindSearchKind[] = []
    for (const field of matchedFields) {
      if (!kinds.includes(field.kind)) kinds.push(field.kind)
    }
    const primary =
      matchedFields.find((f) => f.kind === 'label') ?? matchedFields[0] ?? fields[0]

    const source = primary.text
    const lowerSource = source.toLowerCase()
    let matchIndex = -1
    let matchLength = 0
    for (const term of terms) {
      const idx = lowerSource.indexOf(term)
      if (idx >= 0 && (matchIndex < 0 || idx < matchIndex)) {
        matchIndex = idx
        matchLength = term.length
      }
    }

    hits.push({
      nodeId: node.id,
      title: mindSearchNodeTitle(data),
      path: ancestorTitles(index, node.id),
      kind: primary.kind,
      kinds,
      snippet: makeSnippet(source, matchIndex, matchLength),
      count: terms.reduce((sum, term) => sum + countOccurrences(combined, term), 0),
    })
  }
  return hits
}

/**
 * 把一段文字按查询词拆成高亮 / 非高亮片段（大小写不敏感，多词取最长优先，不重叠）。
 * 返回片段按原顺序拼接后与原文完全一致。
 */
export function splitHighlightSegments(text: string, query: string): HighlightSegment[] {
  if (!text) return []
  const terms = parseSearchTerms(query)
  if (!terms.length) return [{ text, match: false }]
  const pattern = [...terms].sort((a, b) => b.length - a.length).map(escapeRegExp).join('|')
  const re = new RegExp(pattern, 'gi')
  const segments: HighlightSegment[] = []
  let last = 0
  let match: RegExpExecArray | null
  while ((match = re.exec(text))) {
    const matched = match[0]
    if (!matched) {
      re.lastIndex++
      continue
    }
    const index = match.index
    if (index > last) segments.push({ text: text.slice(last, index), match: false })
    segments.push({ text: matched, match: true })
    last = index + matched.length
  }
  if (last < text.length) segments.push({ text: text.slice(last), match: false })
  return segments
}
