import type { MindLink, MindLinkAnchor, MindNodeData, MindNodeType } from '../types'
import {
  buildMindOutline,
  foldedKeysHidingIndex,
  type HeadingLevel,
  type MindOutline,
  type MindOutlineNodeData,
} from './mindOutline'

/** 待执行的双向链接跳转请求（由 UI 写入，画布内的导航器消费） */
export interface LinkJumpRequest {
  token: number
  target: MindLinkAnchor
  fromLabel: string
}

/** 跳转后短暂高亮的目标：headingKey / keyword 存在时高亮对应标题行或关键字，否则高亮整个主题 */
export interface LinkFlashState {
  token: number
  nodeId: string
  headingKey?: string
  keyword?: string
}

/** 某个锚点上挂着的链接（指向另一端） */
export interface LinkTargetRef {
  linkId: string
  target: MindLinkAnchor
  targetLabel: string
}

/** 「绑定到」目标选择器的候选项 */
export interface LinkCandidate {
  anchor: MindLinkAnchor
  kind: 'node' | 'heading'
  /** 标题级别（kind === 'heading' 时有值） */
  level?: HeadingLevel
  title: string
  nodeId: string
  nodeTitle: string
  /** 目标主题的父级路径（根 → 父，短名用 › 连接）；根主题为空字符串 */
  path: string
  /** 目标主题正文摘要（跳过首行标题，过长截断）；无正文时为空字符串 */
  excerpt: string
  /** 目标主题的子主题数量 */
  childCount: number
}

/** 主题摘要：用于区分同名主题 */
export interface LinkNodeSummary {
  /** 从根到父主题的路径（短名用 › 连接）；根主题为空字符串 */
  path: string
  /** 正文摘要（跳过首行标题，最多约 46 字） */
  excerpt: string
  /** 子主题数量 */
  childCount: number
}

/** 取主题首行作为短标题（列表 / 提示用）；空内容回退「未命名主题」 */
export function shortNodeTitle(label: string, max = 22): string {
  const raw = String(label ?? '').replace(/\r\n?/g, '\n')
  const first = raw
    .split('\n')
    .map((line) => line.trim())
    .find(Boolean) ?? ''
  const plain = first
    .replace(/^#{1,6}\s*/, '')
    .replace(/^[-*+•]\s+/, '')
    .trim()
  if (!plain) return '未命名主题'
  if (plain.length <= max) return plain
  return `${plain.slice(0, Math.max(1, max - 1))}…`
}

/** 规范化关键字：换行变空格、去首尾空白，过长截断（最多 80 字） */
export function normalizeKeyword(raw: string): string {
  return String(raw ?? '')
    .replace(/\r\n?/g, ' ')
    .replace(/\n/g, ' ')
    .trim()
    .slice(0, 80)
}

/** 是否关键字锚点 */
export function isKeywordAnchor(anchor: MindLinkAnchor): boolean {
  return typeof anchor.keyword === 'string' && anchor.keyword.trim() !== ''
}

/** 锚点身份：主题级为 nodeId；标题级为 nodeId + headingKey；关键字级为 nodeId + keyword */
export function anchorIdentity(anchor: MindLinkAnchor): string {
  const keyword = isKeywordAnchor(anchor) ? anchor.keyword!.trim() : ''
  const headingKey = keyword ? '' : anchor.headingKey ?? ''
  return `${anchor.nodeId}\u0000${headingKey}\u0000${keyword}`
}

export function sameAnchor(a: MindLinkAnchor, b: MindLinkAnchor): boolean {
  return anchorIdentity(a) === anchorIdentity(b)
}

function normalizeAnchor(raw: unknown, validIds: Set<string>): MindLinkAnchor | null {
  if (!raw || typeof raw !== 'object') return null
  const item = raw as Record<string, unknown>
  const nodeId = typeof item.nodeId === 'string' ? item.nodeId : ''
  if (!nodeId || !validIds.has(nodeId)) return null
  const keyword = typeof item.keyword === 'string' ? normalizeKeyword(item.keyword) : ''
  const headingKey =
    !keyword && typeof item.headingKey === 'string' && item.headingKey ? item.headingKey : undefined
  const label =
    typeof item.label === 'string' && item.label.trim()
      ? item.label.trim().slice(0, 80)
      : undefined
  return {
    nodeId,
    ...(headingKey ? { headingKey } : {}),
    ...(keyword ? { keyword } : {}),
    ...(label ? { label } : {}),
  }
}

/**
 * 清洗链接列表：丢弃节点已不存在的端点、自链接与重复绑定（无向去重），保留首次出现的 id。
 * 标题锚点在标题被改写时不在这里删除——跳转时回退定位到所在主题。
 */
export function sanitizeMindLinks(raw: unknown, nodes: Array<{ id: string }>): MindLink[] {
  if (!Array.isArray(raw) || raw.length === 0) return []
  const validIds = new Set(nodes.map((n) => n.id))
  const seen = new Set<string>()
  const usedKeywords = new Set<string>()
  const out: MindLink[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const record = item as Record<string, unknown>
    const a = normalizeAnchor(record.a, validIds)
    const b = normalizeAnchor(record.b, validIds)
    if (!a || !b) continue
    if (sameAnchor(a, b)) continue
    // 关键字锚点只允许绑定主题 / 标题（不能两端都是关键字），且同一关键字只保留一条链接
    if (isKeywordAnchor(a) && isKeywordAnchor(b)) continue
    const keywordKeys = [a, b].filter(isKeywordAnchor).map((anchor) => anchorIdentity(anchor))
    if (keywordKeys.some((key) => usedKeywords.has(key))) continue
    const pairKey = [anchorIdentity(a), anchorIdentity(b)].sort().join('\u0001')
    if (seen.has(pairKey)) continue
    seen.add(pairKey)
    for (const key of keywordKeys) usedKeywords.add(key)
    const id =
      typeof record.id === 'string' && record.id
        ? record.id
        : `link_${pairKey.replace(/[\u0000\u0001]/g, '_')}`
    out.push({ id, a, b })
  }
  return out
}

/** 创建一条无向（双向）链接：相同端点对只保留一条；返回新数组，不修改入参 */
export function createMindLink(
  links: MindLink[],
  a: MindLinkAnchor,
  b: MindLinkAnchor,
  id: string,
  nodes?: Array<{ id: string }>,
): { links: MindLink[]; created: boolean; reason?: 'missing' | 'duplicate' } {
  if (nodes) {
    const ids = new Set(nodes.map((n) => n.id))
    if (!ids.has(a.nodeId) || !ids.has(b.nodeId)) {
      return { links, created: false, reason: 'missing' }
    }
  }
  if (sameAnchor(a, b)) return { links, created: false, reason: 'duplicate' }
  if (isKeywordAnchor(a) && isKeywordAnchor(b)) {
    return { links, created: false, reason: 'duplicate' }
  }
  const keywordBusy = [a, b].some(
    (anchor) =>
      isKeywordAnchor(anchor) &&
      links.some(
        (link) =>
          (isKeywordAnchor(link.a) && sameAnchor(link.a, anchor)) ||
          (isKeywordAnchor(link.b) && sameAnchor(link.b, anchor)),
      ),
  )
  if (keywordBusy) return { links, created: false, reason: 'duplicate' }
  const pairKey = [anchorIdentity(a), anchorIdentity(b)].sort().join('\u0001')
  const exists = links.some(
    (link) => [anchorIdentity(link.a), anchorIdentity(link.b)].sort().join('\u0001') === pairKey,
  )
  if (exists) return { links, created: false, reason: 'duplicate' }
  return { links: [...links, { id, a: { ...a }, b: { ...b } }], created: true }
}

/** 与某个主题相关（任一端点落在该主题或其标题上）的链接 */
export function linksForNode(links: MindLink[], nodeId: string): MindLink[] {
  return links.filter((link) => link.a.nodeId === nodeId || link.b.nodeId === nodeId)
}

/** 无节点上下文时的简短标签（标题文字 / 关键字 / 缓存的主题短名） */
export function anchorQuickLabel(anchor: MindLinkAnchor): string {
  if (isKeywordAnchor(anchor)) return `「${anchor.keyword!.trim()}」`
  if (anchor.headingKey) return anchor.label?.trim() || '标题'
  return anchor.label?.trim() || '整个主题'
}

/** 带主题上下文的完整标签：主题 → 主题短名；标题 → 主题短名 › 标题文字；关键字 → 主题短名 › 「关键字」 */
export function anchorFullLabel(
  anchor: MindLinkAnchor,
  nodeById: Map<string, MindNodeType>,
): string {
  const node = nodeById.get(anchor.nodeId)
  if (isKeywordAnchor(anchor)) {
    const keyword = `「${anchor.keyword!.trim()}」`
    if (!node) return `关键字 ${keyword}`
    return `${shortNodeTitle(String(node.data?.label ?? ''), 12)} › ${keyword}`
  }
  if (!anchor.headingKey) {
    return node
      ? shortNodeTitle(String(node.data?.label ?? ''), 16)
      : anchor.label?.trim() || '已删除主题'
  }
  const heading = anchor.label?.trim() || '标题'
  if (!node) return heading
  return `${shortNodeTitle(String(node.data?.label ?? ''), 12)} › ${heading}`
}

/** 按节点当前内容构建标题大纲（锚点解析、标题候选共用） */
export function outlineForNode(node: { data: MindNodeData }): MindOutline {
  const data = node.data as MindOutlineNodeData
  return buildMindOutline({
    label: data.label,
    headingOverrides: data.headingOverrides,
    foldedHeadings: data.foldedHeadings,
  })
}

/** 某锚点上挂的链接（指向另一端）；传 nodeById 时给出带主题上下文的标签 */
export function linkTargetsAt(  links: MindLink[],
  anchor: MindLinkAnchor,
  nodeById?: Map<string, MindNodeType>,
): LinkTargetRef[] {
  const out: LinkTargetRef[] = []
  const labelOf = (target: MindLinkAnchor) =>
    nodeById ? anchorFullLabel(target, nodeById) : anchorQuickLabel(target)
  for (const link of links) {
    if (sameAnchor(link.a, anchor)) {
      out.push({ linkId: link.id, target: link.b, targetLabel: labelOf(link.b) })
    }
    if (sameAnchor(link.b, anchor)) {
      out.push({ linkId: link.id, target: link.a, targetLabel: labelOf(link.a) })
    }
  }
  return out
}

/** 目标标题若已被折叠标题遮住，返回需要展开的标题 key 列表（不含目标标题自身） */
export function foldedKeysHidingHeading(outline: MindOutline, headingKey: string): string[] {
  const heading = outline.headings.find((h) => h.key === headingKey)
  if (!heading) return []
  return foldedKeysHidingIndex(outline, heading.index)
}

export function headingAnchorExists(outline: MindOutline, headingKey: string): boolean {
  return outline.headings.some((h) => h.key === headingKey)
}

/** 主题正文（含被折叠隐藏的段落）中是否还能找到该关键字（区分大小写，精确包含） */
export function keywordExistsInOutline(outline: MindOutline, keyword: string): boolean {
  const kw = normalizeKeyword(keyword)
  if (!kw) return false
  return outline.paragraphs.some((paragraph) => paragraph.text.includes(kw))
}

/** 遮住含该关键字段落的折叠标题 key（跳转定位前先展开） */
export function foldedKeysHidingKeyword(outline: MindOutline, keyword: string): string[] {
  const kw = normalizeKeyword(keyword)
  if (!kw) return []
  const keys = new Set<string>()
  for (const paragraph of outline.paragraphs) {
    if (!paragraph.text.includes(kw)) continue
    for (const key of foldedKeysHidingIndex(outline, paragraph.index)) keys.add(key)
  }
  return [...keys]
}

/** 关键字所在主题中的首个匹配段落下标；找不到返回 -1 */
export function firstKeywordParagraphIndex(outline: MindOutline, keyword: string): number {
  const kw = normalizeKeyword(keyword)
  if (!kw) return -1
  const hit = outline.paragraphs.find((paragraph) => paragraph.text.includes(kw))
  return hit ? hit.index : -1
}

/** 从主题大纲提取正文摘要：跳过首行标题，优先纯正文（只有标题时退回标题文字），过长截断 */
export function outlineExcerpt(outline: MindOutline, max = 46): string {
  const filled = outline.paragraphs.filter((p) => p.trimmed)
  if (filled.length <= 1) return ''
  const rest = filled.slice(1)
  const body = rest.filter((p) => p.headingLevel === null)
  const source = body.length > 0 ? body : rest
  const text = source
    .map((p) => p.trimmed.replace(/^#{1,6}\s*/, '').replace(/^[-*+•]\s+/, ''))
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (!text) return ''
  return text.length > max ? `${text.slice(0, Math.max(1, max - 1))}…` : text
}

/**
 * 为每个主题生成摘要（父级路径 + 正文摘要 + 子主题数），用于区分同名主题。
 * edges 为父子关系边（source = 父主题，target = 子主题）；缺省时全部视为根主题。
 */
export function buildNodeSummaries(
  nodes: MindNodeType[],
  edges: Array<{ source?: string | null; target?: string | null }> = [],
): Map<string, LinkNodeSummary> {
  const byId = new Map(nodes.map((n) => [n.id, n]))
  const parentById = new Map<string, string>()
  for (const edge of edges) {
    const source = typeof edge.source === 'string' ? edge.source : ''
    const target = typeof edge.target === 'string' ? edge.target : ''
    if (!source || !target || source === target) continue
    if (!byId.has(source) || !byId.has(target)) continue
    if (!parentById.has(target)) parentById.set(target, source)
  }
  const childCount = new Map<string, number>()
  for (const parent of parentById.values()) {
    childCount.set(parent, (childCount.get(parent) ?? 0) + 1)
  }
  const MAX_PATH = 4
  const out = new Map<string, LinkNodeSummary>()
  for (const node of nodes) {
    const ancestors: string[] = []
    const seen = new Set<string>([node.id])
    let cursor = parentById.get(node.id)
    while (cursor && !seen.has(cursor)) {
      seen.add(cursor)
      ancestors.push(cursor)
      cursor = parentById.get(cursor)
    }
    ancestors.reverse()
    const shown = ancestors.slice(-MAX_PATH)
    const pathParts = shown.map((id) => {
      const ancestor = byId.get(id)
      return shortNodeTitle(String(ancestor?.data?.label ?? ''), 14)
    })
    const path = `${ancestors.length > shown.length ? '… › ' : ''}${pathParts.join(' › ')}`
    out.set(node.id, {
      path,
      excerpt: outlineExcerpt(outlineForNode(node)),
      childCount: childCount.get(node.id) ?? 0,
    })
  }
  return out
}

/**
 * 「绑定到」候选：全部主题的「整个主题」与其内容大纲标题。
 * - 无关键词时列出全部（受 limit 限制，节点行在前、其标题随后）；
 * - 有关键词时匹配主题短名或标题文字；主题短名命中时同时列出它的标题；
 * - 传 summaries（buildNodeSummaries 的结果）时附带路径 / 正文摘要 / 子主题数，用于区分同名主题。
 */
export function listAnchorCandidates(
  nodes: MindNodeType[],
  query = '',
  exclude?: MindLinkAnchor | null,
  limit = 48,
  summaries?: Map<string, LinkNodeSummary>,
): LinkCandidate[] {
  const q = query.trim().toLowerCase()
  const excludeKey = exclude ? anchorIdentity(exclude) : null
  const out: LinkCandidate[] = []
  for (const node of nodes) {
    if (out.length >= limit) break
    const nodeTitle = shortNodeTitle(node.data.label, 26)
    const outline = outlineForNode(node)
    const summary = summaries?.get(node.id)
    const path = summary?.path ?? ''
    const excerpt = summary?.excerpt ?? ''
    const childCount = summary?.childCount ?? 0
    const nodeAnchor: MindLinkAnchor = {
      nodeId: node.id,
      label: shortNodeTitle(node.data.label, 24),
    }
    const nodeMatches = !q || nodeTitle.toLowerCase().includes(q)
    const matchedHeadings = outline.headings.filter(
      (heading) => !q || nodeMatches || heading.trimmed.toLowerCase().includes(q),
    )
    if (!nodeMatches && matchedHeadings.length === 0) continue
    if (nodeMatches && anchorIdentity(nodeAnchor) !== excludeKey) {
      out.push({
        anchor: nodeAnchor,
        kind: 'node',
        title: nodeTitle,
        nodeId: node.id,
        nodeTitle,
        path,
        excerpt,
        childCount,
      })
    }
    for (const heading of matchedHeadings) {
      if (out.length >= limit) break
      const anchor: MindLinkAnchor = {
        nodeId: node.id,
        headingKey: heading.key,
        label: heading.trimmed.slice(0, 80),
      }
      if (anchorIdentity(anchor) === excludeKey) continue
      out.push({
        anchor,
        kind: 'heading',
        level: heading.headingLevel ?? 1,
        title: heading.trimmed,
        nodeId: node.id,
        nodeTitle,
        path,
        excerpt,
        childCount,
      })
    }
  }
  return out
}
