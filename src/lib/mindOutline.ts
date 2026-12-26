import type { MindHeadingOverride, MindNodeData } from '../types'

/**
 * 主题内容（正文）标题大纲与折叠纯函数：
 * - 按 \n 把 label 切成段落；编号行自动识别为 1~3 级标题（如「7 包」「8 索引」「1.1 概述」「2、开窗函数」）；
 * - 支持手动覆盖：取消自动识别（level 0）、强制指定 H1/H2/H3；
 * - 多级折叠：折叠某标题会隐藏它之后直到下一个同级/更高级标题之前的全部段落（含子标题）；
 * - headingOverrides 以「段落文字 + 同名序号」定位，foldedHeadings 保存折叠标题的 key；
 * - 所有函数无副作用，直接由节点 data 计算，便于撤销、持久化、搜索联动与单测。
 */

export type HeadingLevel = 1 | 2 | 3

export interface OutlineParagraph {
  /** 段落下标（按 \n 切分，含空行） */
  index: number
  /** 在完整 label 中的字符区间 [start, end)（不含换行符） */
  start: number
  end: number
  /** 原始段落文字（不含换行） */
  text: string
  /** 去首尾空白后的文字；空行为 '' */
  trimmed: string
  /** 相同去空白文字的出现序号（从 0 开始；空行为 0） */
  occurrence: number
  /** 段落唯一标识 key（文字#序号；空行为 ''） */
  key: string
  /** 仅按自动规则识别出的标题级别 */
  autoLevel: HeadingLevel | null
  /** 手动覆盖：0 取消标题，1-3 指定级别；未覆盖为 null */
  overrideLevel: 0 | HeadingLevel | null
  /** 实际生效的标题级别；不是标题为 null */
  headingLevel: HeadingLevel | null
  /** 折叠时隐藏范围终点（段落下标，不含）；非标题为 -1 */
  contentEnd: number
  /** 可折叠内容的非空行数（含子标题） */
  foldLineCount: number
  /** 可折叠内容的非空白字符数（含子标题） */
  foldCharCount: number
  /** 是否有可折叠内容（没有内容的标题不显示折叠按钮） */
  foldable: boolean
  /** 是否处于折叠状态 */
  folded: boolean
  /** 是否被其它已折叠标题隐藏 */
  hidden: boolean
}

export interface MindOutline {
  paragraphs: OutlineParagraph[]
  /** 所有生效的标题（按段落顺序） */
  headings: OutlineParagraph[]
  /** 当前生效的折叠标题 key */
  foldedKeys: string[]
  /** 是否存在可折叠标题 */
  hasFoldable: boolean
  /** 最外层（没有更高级祖先标题）的可折叠标题 key，用于「全部折叠」 */
  topLevelFoldableKeys: string[]
}

export interface MindOutlineSource {
  label?: unknown
  headingOverrides?: unknown
  foldedHeadings?: unknown
}

export interface SelectionHeadingInfo {
  /** 选区覆盖到的非空段落 */
  selection: OutlineParagraph[]
  /** 所选非空段落是否全部为标题 */
  allHeading: boolean
  /** 全部为标题且级别一致时的级别；否则 null */
  level: HeadingLevel | null
  /** 全部为标题但级别不一致 */
  mixed: boolean
}

const MAX_HEADING_LENGTH = 40
const MAX_DOTTED_HEADING_LENGTH = 26
const MAX_DOTTED_TAIL_LENGTH = 18
const MAX_SPACED_TAIL_LENGTH = 36

/** 段落 key：去空白文字 + 同名出现序号 */
export function headingKey(trimmedText: string, occurrence: number): string {
  return `${trimmedText}#${occurrence}`
}

/** 按 \n 切分段落并记录完整 label 中的字符区间；空 label 返回空数组 */
export function splitOutlineParagraphs(label: string): { start: number; end: number; text: string }[] {
  if (!label) return []
  const out: { start: number; end: number; text: string }[] = []
  let start = 0
  for (let i = 0; i <= label.length; i++) {
    if (i === label.length || label[i] === '\n') {
      out.push({ start, end: i, text: label.slice(start, i) })
      start = i + 1
    }
  }
  return out
}

function endsWithSentencePunctuation(text: string): boolean {
  return /[。；;，,：:]$/.test(text)
}

/** 形如「1.5 倍」「10 %」「3 个」的数量表达不应被识别成标题 */
function looksLikeQuantity(rest: string): boolean {
  return /^(?:倍|%|％|‰|年|月|日|天|小时|分钟|秒|次|个|万亿|亿|万|千|百|米|公里|kg|km|cm|mm|ms|gb|mb|kb|tb|min|sec)/i.test(
    rest,
  )
}

function sectionTextOk(rest: string): boolean {
  const text = rest.trim()
  if (!text) return false
  if (text.length > MAX_HEADING_LENGTH) return false
  if (endsWithSentencePunctuation(text)) return false
  return true
}

/**
 * 自动识别一行是否为标题以及层级：
 * - `#`/`##`/`###` Markdown 标题；
 * - 中文序号 `一、`、`第3章`、`1、`；
 * - 多级编号 `1.1` / `1.1.1` → H2 / H3（按点数提升，最高 H3）；
 * - `7 包`、`8 索引(索引)`、`10 hive的架构与工作流程` → H1（数字 + 空白 + 短标题）；
 * - `1. 需求分析` → H1（数字 + 点 + 空格，且正文较短，避免把「1. 用户通过 ...」这类步骤列表误判为标题）。
 * 不依赖上下文，其余规则（取消/改级）由手动覆盖处理。
 */
export function detectHeadingLevel(raw: string): HeadingLevel | null {
  const text = raw.trim()
  if (!text) return null

  if (text.startsWith('#')) {
    const match = /^(#{1,3})\s+\S/.exec(text)
    if (!match) return null
    const rest = text.slice(match[0].length - 1).trim()
    return sectionTextOk(rest) ? (Math.min(3, match[1].length) as HeadingLevel) : null
  }

  // 注释、代码、引用、列表符号等开头不作为标题
  if (/^(?:--|\/\/|\/\*|\*|>|`|\||•|- |\+ )/.test(text)) return null

  // 中文序号：一、 / 二. / 三．
  if (/^[一二三四五六七八九十百零〇]+[、.．]\s*\S/.test(text)) {
    return text.length <= MAX_HEADING_LENGTH && !endsWithSentencePunctuation(text) ? 1 : null
  }

  // 第 X 章 / 节 / 篇 / 部分 / 条
  if (/^第[一二三四五六七八九十百千\d]+[章节篇部条]\s*\S/.test(text)) {
    return text.length <= MAX_HEADING_LENGTH && !endsWithSentencePunctuation(text) ? 1 : null
  }

  // 多级数字：1.1 / 1.1.1 / 1.2、 / 1.2.xxx（至少两级，排除数量表达）
  const multi = /^(\d+(?:\.\d+){1,3})(?:[、．]|[.\s]+)(.*)$/.exec(text)
  if (multi) {
    const depth = multi[1].split('.').length
    const rest = multi[2].trim()
    if (!sectionTextOk(rest)) return null
    if (looksLikeQuantity(rest)) return null
    return Math.min(3, depth) as HeadingLevel
  }

  // 数字 + 顿号/全角点：1、常用命令 / 2．方案设计
  if (/^\d+[、．]\s*\S/.test(text)) {
    return text.length <= MAX_HEADING_LENGTH && !endsWithSentencePunctuation(text) ? 1 : null
  }

  // 数字 + 点 + 空白：1. 需求分析（限制较短，避免误伤步骤/列表句子）
  const dotted = /^\d+\.\s+(.+)$/.exec(text)
  if (dotted) {
    const rest = dotted[1].trim()
    if (!rest || rest.length > MAX_DOTTED_TAIL_LENGTH || text.length > MAX_DOTTED_HEADING_LENGTH) return null
    if (!sectionTextOk(rest)) return null
    if (looksLikeQuantity(rest)) return null
    return 1
  }

  // 数字 + 空白 + 短标题：7 包 / 10 hive的架构与工作流程
  const spaced = /^\d{1,3}[ \t\u3000]+(\S.*)$/.exec(text)
  if (spaced) {
    const rest = spaced[1].trim()
    if (!rest || rest.length > MAX_SPACED_TAIL_LENGTH) return null
    if (!sectionTextOk(rest)) return null
    if (looksLikeQuantity(rest)) return null
    return 1
  }

  // 罗马数字：I. / II、 / IV.
  if (/^[IVXLCDM]{1,6}[、.．]\s*\S/.test(text)) {
    return text.length <= MAX_HEADING_LENGTH && !endsWithSentencePunctuation(text) ? 1 : null
  }

  return null
}

function normalizeLevel(value: unknown): 0 | HeadingLevel | undefined {
  if (value === 0 || value === 1 || value === 2 || value === 3) return value
  return undefined
}

function collectOverrides(raw: unknown): MindHeadingOverride[] {
  if (!Array.isArray(raw)) return []
  const out: MindHeadingOverride[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const text = typeof (item as { text?: unknown }).text === 'string' ? (item as { text: string }).text.trim() : ''
    const occurrence = Number((item as { occurrence?: unknown }).occurrence)
    const level = normalizeLevel((item as { level?: unknown }).level)
    if (!text || !Number.isInteger(occurrence) || occurrence < 0 || level === undefined) continue
    out.push({ text, occurrence, level })
  }
  return out
}

/**
 * 由节点 data（label / headingOverrides / foldedHeadings）计算完整大纲：
 * 所有段落（含隐藏段落）都会返回，渲染时按 p.hidden 跳过即可。
 */
export function buildMindOutline(source: MindOutlineSource): MindOutline {
  const label = typeof source.label === 'string' ? source.label : ''
  const rawParagraphs = splitOutlineParagraphs(label)
  const overrideMap = new Map<string, 0 | HeadingLevel>()
  for (const item of collectOverrides(source.headingOverrides)) {
    overrideMap.set(headingKey(item.text, item.occurrence), item.level)
  }

  const occurrences = new Map<string, number>()
  const paragraphs: OutlineParagraph[] = rawParagraphs.map((para, index) => {
    const trimmed = para.text.trim()
    let occurrence = 0
    let key = ''
    if (trimmed) {
      occurrence = occurrences.get(trimmed) ?? 0
      occurrences.set(trimmed, occurrence + 1)
      key = headingKey(trimmed, occurrence)
    }
    const autoLevel = trimmed ? detectHeadingLevel(trimmed) : null
    const overrideRaw = key ? overrideMap.get(key) : undefined
    const overrideLevel: 0 | HeadingLevel | null = overrideRaw === undefined ? null : overrideRaw
    let headingLevel: HeadingLevel | null = null
    if (trimmed) {
      if (overrideLevel === 0) headingLevel = null
      else if (overrideLevel === 1 || overrideLevel === 2 || overrideLevel === 3) headingLevel = overrideLevel
      else headingLevel = autoLevel
    }
    return {
      index,
      start: para.start,
      end: para.end,
      text: para.text,
      trimmed,
      occurrence,
      key,
      autoLevel,
      overrideLevel,
      headingLevel,
      contentEnd: -1,
      foldLineCount: 0,
      foldCharCount: 0,
      foldable: false,
      folded: false,
      hidden: false,
    }
  })

  const headings = paragraphs.filter((p) => p.headingLevel !== null)
  for (let i = 0; i < headings.length; i++) {
    const heading = headings[i]
    const level = heading.headingLevel as HeadingLevel
    let contentEnd = paragraphs.length
    for (let j = i + 1; j < headings.length; j++) {
      if ((headings[j].headingLevel as HeadingLevel) <= level) {
        contentEnd = headings[j].index
        break
      }
    }
    heading.contentEnd = contentEnd
    let lines = 0
    let chars = 0
    for (let k = heading.index + 1; k < contentEnd; k++) {
      const p = paragraphs[k]
      if (!p.trimmed) continue
      lines += 1
      chars += p.text.replace(/\s/g, '').length
    }
    heading.foldLineCount = lines
    heading.foldCharCount = chars
    heading.foldable = lines > 0
  }

  const requestedFolded = new Set<string>(
    Array.isArray(source.foldedHeadings)
      ? source.foldedHeadings.filter((item): item is string => typeof item === 'string')
      : [],
  )
  const hiddenIndexes = new Set<number>()
  const foldedKeys: string[] = []
  for (const heading of headings) {
    if (heading.foldable && requestedFolded.has(heading.key)) {
      heading.folded = true
      foldedKeys.push(heading.key)
      for (let k = heading.index + 1; k < heading.contentEnd; k++) hiddenIndexes.add(k)
    }
  }
  for (const p of paragraphs) p.hidden = hiddenIndexes.has(p.index)

  const topLevelFoldableKeys: string[] = []
  for (const heading of headings) {
    if (!heading.foldable) continue
    const level = heading.headingLevel as HeadingLevel
    const hasAncestor = headings.some(
      (other) =>
        other.index < heading.index &&
        (other.headingLevel as HeadingLevel) < level,
    )
    if (!hasAncestor) topLevelFoldableKeys.push(heading.key)
  }

  return {
    paragraphs,
    headings,
    foldedKeys,
    hasFoldable: headings.some((h) => h.foldable),
    topLevelFoldableKeys,
  }
}

/** 折叠摘要文案：「已折叠 N 行 · 约 M 字」（字数按 10 取整，至少 10） */
export function foldSummary(heading: Pick<OutlineParagraph, 'foldLineCount' | 'foldCharCount'>): string {
  const approx = Math.max(10, Math.round(heading.foldCharCount / 10) * 10)
  return `已折叠 ${heading.foldLineCount} 行 · 约 ${approx} 字`
}

/** 清洗节点 data 中的标题覆盖与折叠状态：去掉已不存在的段落、去重排序、删除空字段（原地修改并返回） */
export function sanitizeMindOutlineData<T extends Record<string, unknown>>(data: T): T {
  const label = typeof data.label === 'string' ? data.label : ''
  const rawParagraphs = splitOutlineParagraphs(label)
  const occurrences = new Map<string, number>()
  const validKeys = new Set<string>()
  const order = new Map<string, number>()
  rawParagraphs.forEach((para, index) => {
    const trimmed = para.text.trim()
    if (!trimmed) return
    const occurrence = occurrences.get(trimmed) ?? 0
    occurrences.set(trimmed, occurrence + 1)
    const key = headingKey(trimmed, occurrence)
    validKeys.add(key)
    order.set(key, index)
  })

  let overrides: MindHeadingOverride[] | undefined
  if (Array.isArray(data.headingOverrides)) {
    const map = new Map<string, MindHeadingOverride>()
    for (const item of collectOverrides(data.headingOverrides)) {
      const key = headingKey(item.text, item.occurrence)
      if (!validKeys.has(key)) continue
      map.set(key, item)
    }
    overrides = [...map.values()].sort(
      (a, b) =>
        (order.get(headingKey(a.text, a.occurrence)) ?? 0) -
        (order.get(headingKey(b.text, b.occurrence)) ?? 0),
    )
    if (!overrides.length) overrides = undefined
  }

  let folded: string[] | undefined
  if (Array.isArray(data.foldedHeadings) && data.foldedHeadings.length) {
    const outline = buildMindOutline({ label, headingOverrides: overrides, foldedHeadings: [] })
    const foldableOrder = new Map<string, number>()
    outline.headings.forEach((h, i) => {
      if (h.foldable) foldableOrder.set(h.key, i)
    })
    const seen = new Set<string>()
    const keep: string[] = []
    for (const key of data.foldedHeadings) {
      if (typeof key !== 'string' || !foldableOrder.has(key) || seen.has(key)) continue
      seen.add(key)
      keep.push(key)
    }
    keep.sort((a, b) => (foldableOrder.get(a) ?? 0) - (foldableOrder.get(b) ?? 0))
    if (keep.length) folded = keep
  }

  const record = data as Record<string, unknown>
  if (overrides) record.headingOverrides = overrides
  else delete record.headingOverrides
  if (folded) record.foldedHeadings = folded
  else delete record.foldedHeadings

  return data
}

/**
 * 选区覆盖的非空段落标题状态（供悬浮工具栏显示当前是否已是标题 / 级别）：
 * start/end 为纯文本字符偏移。
 */
export function getSelectionHeadingInfo(
  text: string,
  start: number,
  end: number,
  overrides?: MindHeadingOverride[],
): SelectionHeadingInfo {
  const total = text.length
  const from = Math.max(0, Math.min(total, Math.min(start, end)))
  const to = Math.max(0, Math.min(total, Math.max(start, end)))
  if (from === to) return { selection: [], allHeading: false, level: null, mixed: false }
  const outline = buildMindOutline({ label: text, headingOverrides: overrides })
  const selection = outline.paragraphs.filter(
    (p) => p.trimmed !== '' && p.start < to && p.end > from,
  )
  const levels = selection.map((p) => p.headingLevel)
  const allHeading = levels.length > 0 && levels.every((level) => level !== null)
  const unique = new Set(levels)
  const level = allHeading && unique.size === 1 ? (levels[0] as HeadingLevel) : null
  return { selection, allHeading, level, mixed: allHeading && unique.size > 1 }
}

/** 返回处于折叠状态、且隐藏内容中命中关键词（任一关键词）的标题 key（用于搜索定位时自动展开） */
export function foldedHeadingKeysHidingQuery(outline: MindOutline, query: string): string[] {
  const terms = String(query ?? '')
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
  if (!terms.length) return []
  const keys: string[] = []
  for (const heading of outline.headings) {
    if (!heading.folded) continue
    let hit = false
    for (let k = heading.index + 1; k < heading.contentEnd && !hit; k++) {
      const lower = outline.paragraphs[k].text.toLowerCase()
      if (terms.some((term) => lower.includes(term))) hit = true
    }
    if (hit) keys.push(heading.key)
  }
  return keys
}

/** 折叠后会隐藏指定段落下标的已折叠标题 key（大纲定位到被隐藏的标题前先展开这些祖先） */
export function foldedKeysHidingIndex(outline: MindOutline, paragraphIndex: number): string[] {
  const keys: string[] = []
  for (const heading of outline.headings) {
    if (heading.folded && paragraphIndex > heading.index && paragraphIndex < heading.contentEnd) {
      keys.push(heading.key)
    }
  }
  return keys
}

/** 工具栏「标题」菜单的操作：1/2/3 设为标题（已是同级再点则取消）、0 取消标题、'auto' 恢复自动识别 */
export type HeadingApplyAction = 0 | HeadingLevel | 'auto'

/** 清洗并按段落顺序排列标题覆盖：去掉失效段落、去重 */
function sortOverrides(label: string, items: MindHeadingOverride[]): MindHeadingOverride[] {
  const occurrences = new Map<string, number>()
  const order = new Map<string, number>()
  splitOutlineParagraphs(label).forEach((para, index) => {
    const trimmed = para.text.trim()
    if (!trimmed) return
    const occurrence = occurrences.get(trimmed) ?? 0
    occurrences.set(trimmed, occurrence + 1)
    order.set(headingKey(trimmed, occurrence), index)
  })
  const map = new Map<string, MindHeadingOverride>()
  for (const item of items) {
    const key = headingKey(item.text, item.occurrence)
    if (!order.has(key)) continue
    map.set(key, item)
  }
  return [...map.values()].sort(
    (a, b) =>
      (order.get(headingKey(a.text, a.occurrence)) ?? 0) -
      (order.get(headingKey(b.text, b.occurrence)) ?? 0),
  )
}

/**
 * 对选区覆盖到的段落应用标题操作，返回新的 headingOverrides（无覆盖时返回 undefined）：
 * - 1 / 2 / 3：设为对应级别标题；若所选段落已全部是该级别标题，则切换为取消标题；
 * - 0：取消标题（自动识别为标题的写 level 0 覆盖；本不是标题的移除覆盖）；
 * - 'auto'：清除手动覆盖，恢复自动识别。
 */
export function applyHeadingAction(
  label: string,
  start: number,
  end: number,
  overrides: MindHeadingOverride[] | undefined,
  action: HeadingApplyAction,
): MindHeadingOverride[] | undefined {
  const current = collectOverrides(overrides)
  const info = getSelectionHeadingInfo(label, start, end, current)
  if (!info.selection.length) return current.length ? sortOverrides(label, current) : undefined
  let effective: HeadingApplyAction = action
  if (
    typeof action === 'number' &&
    action > 0 &&
    info.allHeading &&
    info.level === action
  ) {
    effective = 0
  }
  const map = new Map<string, MindHeadingOverride>()
  for (const item of current) map.set(headingKey(item.text, item.occurrence), item)
  for (const p of info.selection) {
    if (effective === 'auto') {
      map.delete(p.key)
      continue
    }
    const level = effective as 0 | HeadingLevel
    if (level === 0) {
      if (p.autoLevel !== null) map.set(p.key, { text: p.trimmed, occurrence: p.occurrence, level: 0 })
      else map.delete(p.key)
    } else if (p.autoLevel === level) {
      map.delete(p.key)
    } else {
      map.set(p.key, { text: p.trimmed, occurrence: p.occurrence, level })
    }
  }
  const next = sortOverrides(label, [...map.values()])
  return next.length ? next : undefined
}

/** 节点 data 中手动覆盖 / 折叠字段的最小读取类型 */
export type MindOutlineNodeData = Pick<MindNodeData, 'label' | 'headingOverrides' | 'foldedHeadings'>
