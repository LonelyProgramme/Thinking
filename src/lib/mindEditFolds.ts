import type { MindHeadingOverride, TextRun } from '../types'
import { FOLD_ANCHOR, mergeRuns, runToHtml, runsInRange, runsText } from './richText'
import { buildMindOutline, foldSummary, type MindOutline } from './mindOutline'

/**
 * 内联编辑期的标题折叠：
 * - 折叠标题下的隐藏内容不进入 contentEditable DOM，而是暂存在 EditFold.hiddenRuns 中；
 * - 可见文字在折叠位置插入 1 个锚点字符（FOLD_ANCHOR），DOM 上渲染成可点击的「已折叠…展开」占位条；
 * - 这样编辑时不会展开折叠内容、不会导致节点变高错位，隐藏内容也绝不会被误删；
 * - 提交时把各锚点处的隐藏 runs 按顺序拼回，还原完整文本与样式。
 */

export interface EditFold {
  id: number
  /** 摘要文案（已折叠 N 行 · 约 M 字） */
  summary: string
  /** 该折叠标题下被隐藏的完整 runs 片段（含区间开头的换行） */
  hiddenRuns: TextRun[]
}

export interface EditFoldSetup {
  /** 生效的折叠（按出现顺序，id 与顺序一致） */
  folds: EditFold[]
  /** 可见文字 runs（折叠区间替换为 FOLD_ANCHOR 占位符） */
  visibleRuns: TextRun[]
  /** 当前可见的折叠标题 key */
  effectiveKeys: string[]
  /** 被外层折叠一起隐藏的其它已折叠标题 key（提交时若仍在隐藏区间内则保留） */
  nestedKeys: string[]
}

export interface ComposedFull {
  runs: TextRun[]
  text: string
  /** 可见文字（含锚点字符）中每个锚点的下标，按出现顺序 */
  sentinelPositions: number[]
  /** 可见文字偏移 → 完整文本偏移（锚点字符按对应隐藏内容长度展开） */
  mapOffset: (offset: number) => number
}

export interface ExpandedFold {
  runs: TextRun[]
  folds: EditFold[]
  /** 展开后光标应处的文字偏移（原有隐藏内容开头） */
  caret: number
}

function cloneRuns(runs: TextRun[]): TextRun[] {
  return runs.map((run) => ({ ...run }))
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

/** 编辑态占位条 HTML（contenteditable=false，不写入文本数据） */
export function foldChipHtml(fold: Pick<EditFold, 'id' | 'summary'>): string {
  return (
    `<span class="outline-fold-chip ce-fold-chip" contenteditable="false" data-ce-ui="fold"` +
    ` data-ce-fold="${fold.id}" title="点击展开此标题下的内容">` +
    `<span class="outline-chip-dots">⋯</span>${escapeHtml(fold.summary)}` +
    `<span class="outline-chip-action">展开</span></span>`
  )
}

/** 编辑区 HTML：与 runsToHtml 相同，并把锚点字符渲染成占位条（按出现顺序对应 folds） */
export function runsToEditorHtml(runs: TextRun[], folds: EditFold[]): string {
  let foldIndex = 0
  let html = ''
  for (const run of runs) {
    if (!run.text) continue
    if (!run.text.includes(FOLD_ANCHOR)) {
      html += runToHtml(run)
      continue
    }
    const parts = run.text.split(FOLD_ANCHOR)
    parts.forEach((part, i) => {
      if (i > 0) {
        const fold = folds[foldIndex]
        foldIndex += 1
        if (fold) html += foldChipHtml(fold)
      }
      if (part) html += runToHtml({ ...run, text: part })
    })
  }
  return html
}

/** 由大纲与完整 runs 计算编辑态折叠：把生效折叠区间从可见文字中抽出，替换成锚点字符 */
export function buildEditFoldSetup(outline: MindOutline, runs: TextRun[]): EditFoldSetup {
  const total = runsText(runs).length
  const effective = outline.headings.filter(
    (h) => h.folded && h.foldable && !outline.paragraphs[h.index].hidden,
  )
  const entries = effective
    .map((heading) => {
      const start = heading.end
      const last = outline.paragraphs[heading.contentEnd - 1]
      const end = last ? last.end : start
      return { heading, start, end }
    })
    .filter((entry) => entry.start >= 0 && entry.end > entry.start && entry.end <= total)
    .sort((a, b) => a.start - b.start)

  const visible: TextRun[] = []
  const folds: EditFold[] = []
  let cursor = 0
  for (const entry of entries) {
    visible.push(...runsInRange(runs, cursor, entry.start))
    visible.push({ text: FOLD_ANCHOR })
    folds.push({
      id: folds.length,
      summary: foldSummary(entry.heading),
      hiddenRuns: cloneRuns(runsInRange(runs, entry.start, entry.end)),
    })
    cursor = entry.end
  }
  visible.push(...runsInRange(runs, cursor, total))

  const effectiveKeys = entries.map((entry) => entry.heading.key)
  const nestedKeys = outline.foldedKeys.filter((key) => !effectiveKeys.includes(key))
  return {
    folds,
    visibleRuns: mergeRuns(visible),
    effectiveKeys,
    nestedKeys,
  }
}

/** 把可见 runs（含锚点）与折叠隐藏内容合成为完整 runs */
export function composeFullRuns(visibleRuns: TextRun[], folds: EditFold[]): ComposedFull {
  const visibleText = runsText(visibleRuns)
  const sentinelPositions: number[] = []
  for (let i = 0; i < visibleText.length; i++) {
    if (visibleText[i] === FOLD_ANCHOR) sentinelPositions.push(i)
  }
  const hiddenLens = sentinelPositions.map((_, k) => runsText(folds[k]?.hiddenRuns ?? []).length)

  const out: TextRun[] = []
  let cursor = 0
  for (let k = 0; k < sentinelPositions.length; k++) {
    const pos = sentinelPositions[k]
    out.push(...runsInRange(visibleRuns, cursor, pos))
    const fold = folds[k]
    if (fold) out.push(...cloneRuns(fold.hiddenRuns))
    cursor = pos + 1
  }
  out.push(...runsInRange(visibleRuns, cursor, visibleText.length))
  const runs = mergeRuns(out)
  const mapOffset = (offset: number): number => {
    let full = offset
    for (let k = 0; k < sentinelPositions.length; k++) {
      if (sentinelPositions[k] < offset) full += hiddenLens[k] - 1
    }
    return full
  }
  return {
    runs,
    text: runsText(runs),
    sentinelPositions,
    mapOffset,
  }
}

/** 编辑中点击占位条「展开」：移除该锚点并把隐藏内容还原为可见文字 */
export function expandEditFold(
  visibleRuns: TextRun[],
  folds: EditFold[],
  index: number,
): ExpandedFold | null {
  if (index < 0 || index >= folds.length) return null
  const visibleText = runsText(visibleRuns)
  const positions: number[] = []
  for (let i = 0; i < visibleText.length; i++) {
    if (visibleText[i] === FOLD_ANCHOR) positions.push(i)
  }
  const pos = positions[index]
  const fold = folds[index]
  if (pos === undefined || !fold) return null
  const nextRuns = mergeRuns([
    ...runsInRange(visibleRuns, 0, pos),
    ...cloneRuns(fold.hiddenRuns),
    ...runsInRange(visibleRuns, pos + 1, visibleText.length),
  ])
  return {
    runs: nextRuns,
    folds: folds.filter((_, i) => i !== index),
    caret: pos,
  }
}

/**
 * 提交时解析应保存的 foldedHeadings：
 * - 仍保留的锚点按其在完整文本中的位置（等于对应标题段落末尾）找回标题 key，允许标题文字被改写；
 * - 隐藏内容内部原本处于折叠状态的子标题 key 若仍然被隐藏则原样保留；
 * - 已点击展开的标题不再计入。
 */
export function resolveFoldedKeys(
  fullText: string,
  overrides: MindHeadingOverride[] | undefined,
  anchorStarts: number[],
  nestedKeys: string[],
): string[] | undefined {
  if (!anchorStarts.length && !nestedKeys.length) return undefined
  const outline = buildMindOutline({ label: fullText, headingOverrides: overrides, foldedHeadings: [] })
  const foldableByEnd = new Map<number, string>()
  for (const heading of outline.headings) {
    if (heading.foldable && !foldableByEnd.has(heading.end)) foldableByEnd.set(heading.end, heading.key)
  }
  const effective: string[] = []
  for (const start of anchorStarts) {
    const key = foldableByEnd.get(start)
    if (key && !effective.includes(key)) effective.push(key)
  }
  if (!effective.length && !nestedKeys.length) return undefined
  const foldedOutline = buildMindOutline({
    label: fullText,
    headingOverrides: overrides,
    foldedHeadings: effective,
  })
  const hiddenIndexes = new Set<number>()
  foldedOutline.paragraphs.forEach((p) => {
    if (p.hidden) hiddenIndexes.add(p.index)
  })
  const foldableKeys = new Set(foldedOutline.headings.filter((h) => h.foldable).map((h) => h.key))
  const finalKeys = [...effective]
  for (const key of nestedKeys) {
    if (!foldableKeys.has(key) || finalKeys.includes(key)) continue
    const heading = foldedOutline.headings.find((h) => h.key === key)
    if (heading && hiddenIndexes.has(heading.index)) finalKeys.push(key)
  }
  const order = new Map(foldedOutline.headings.map((h, i) => [h.key, i]))
  finalKeys.sort((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0))
  return finalKeys.length ? finalKeys : undefined
}
