import type { TextRun } from '../types'
import { mergeRuns, runsInRange, runsText, styleAtOffset } from './richText'
import { matchNumberPrefix, toRoman, type MindNumberFormat } from './mindNumbering'

/**
 * 主题内容（节点内文字）的按段落编号：
 * - 选区覆盖到的每个非空段落视为一项，依次写入 "1. " / "I. " / "· " 前缀；
 * - 切换格式会先剥离段落开头已有的编号前缀，重复应用不会叠加；
 * - 清除编号（format = null）只去掉已有前缀；
 * - 编号前缀沿用该段正文首个字符的局部样式，其余文字与其富文本样式保持不变。
 */

export type ParagraphNumberingFormat = MindNumberFormat

export interface ParagraphRange {
  start: number
  end: number
}

export interface ParagraphNumberingResult {
  runs: TextRun[]
  /** 编号写入/清除后的选区（尽量保持原来选中的文字仍处于选中状态） */
  range: ParagraphRange
  changed: boolean
  /** 操作后选区所在段落的编号格式，用于工具栏按钮高亮；不一致或未编号时为 null */
  active: ParagraphNumberingFormat | null
}

interface NumberingEdit {
  pos: number
  removeLen: number
  insert: string
  /** 新前缀继承哪个位置的文字样式（原文字符偏移） */
  styleFrom: number
}

const MAX_ROMAN = 3999

function clampRange(total: number, start: number, end: number): [number, number] {
  const a = Number.isFinite(start) ? start : 0
  const b = Number.isFinite(end) ? end : 0
  return [Math.max(0, Math.min(total, Math.min(a, b))), Math.max(0, Math.min(total, Math.max(a, b)))]
}

/** 按 \n 切分段落，返回每个段落的字符区间（不含换行符本身） */
export function textParagraphs(text: string): ParagraphRange[] {
  const out: ParagraphRange[] = []
  let start = 0
  for (let i = 0; i <= text.length; i++) {
    if (i === text.length || text[i] === '\n') {
      out.push({ start, end: i })
      start = i + 1
    }
  }
  return out
}

/** 段落是否落在选区内（空行不参与编号） */
function selectedParagraph(p: ParagraphRange, start: number, end: number): boolean {
  if (p.start === p.end) return false
  return p.start < end && p.end > start
}

/** 生成第 index（从 0 开始）项的编号前缀；罗马数字支持到 3999，超出退回阿拉伯数字 */
export function numberingMarker(format: ParagraphNumberingFormat, index: number): string {
  const n = index + 1
  if (format === 'arabic') return `${n}. `
  if (format === 'roman') return `${n <= MAX_ROMAN ? toRoman(n) : n}. `
  return '· '
}

function cleanStyle(style: Omit<TextRun, 'text'>): Omit<TextRun, 'text'> {
  const out: Omit<TextRun, 'text'> = {}
  for (const [key, value] of Object.entries(style)) {
    if (value !== undefined) (out as Record<string, unknown>)[key] = value
  }
  return out
}

/** 把原选区端点映射到编辑后的偏移 */
function mapOffset(offset: number, edits: NumberingEdit[]): number {
  let delta = 0
  for (const edit of edits) {
    if (offset < edit.pos) break
    // 恰好落在段落开头：停在插入的前缀之前（选中整段时包含新编号）
    if (offset === edit.pos) return offset + delta
    const oldEnd = edit.pos + edit.removeLen
    if (offset < oldEnd) return edit.pos + delta + edit.insert.length
    delta += edit.insert.length - edit.removeLen
  }
  return offset + delta
}

/** 读取选区所在段落的编号状态：所有被选中的非空段格式一致且都有前缀时才返回该格式 */
export function detectParagraphNumbering(
  runs: TextRun[],
  start: number,
  end: number,
): ParagraphNumberingFormat | null {
  const text = runsText(runs)
  const [from, to] = clampRange(text.length, start, end)
  if (from === to) return null
  let found: ParagraphNumberingFormat | null = null
  for (const p of textParagraphs(text)) {
    if (!selectedParagraph(p, from, to)) continue
    const raw = text.slice(p.start, p.end)
    if (!raw.trim()) continue
    const prefix = matchNumberPrefix(raw)
    if (!prefix) return null
    if (found && found !== prefix.format) return null
    found = prefix.format
  }
  return found
}

/** 对选区覆盖的段落应用编号；format 传 null 表示清除编号前缀 */
export function applyParagraphNumbering(
  runs: TextRun[],
  start: number,
  end: number,
  format: ParagraphNumberingFormat | null,
): ParagraphNumberingResult {
  const text = runsText(runs)
  const [from, to] = clampRange(text.length, start, end)
  const edits: NumberingEdit[] = []
  let seq = 0

  if (from !== to) {
    for (const p of textParagraphs(text)) {
      if (!selectedParagraph(p, from, to)) continue
      const raw = text.slice(p.start, p.end)
      if (!raw.trim()) continue
      const prefix = matchNumberPrefix(raw)
      const removeLen = prefix ? prefix.length : 0

      if (format === null) {
        if (!prefix) continue
        edits.push({ pos: p.start, removeLen, insert: '', styleFrom: p.start + removeLen })
        continue
      }

      const insert = numberingMarker(format, seq)
      seq += 1
      // 已经是当前格式的同一序号（例如重复点击同一按钮）：保持原样
      if (prefix && prefix.format === format && raw.slice(0, removeLen) === insert) continue
      const contentStart = p.start + removeLen
      edits.push({
        pos: p.start,
        removeLen,
        insert,
        styleFrom: contentStart < p.end ? contentStart : p.start,
      })
    }
  }

  let next = runs.map((run) => ({ ...run }))
  for (let i = edits.length - 1; i >= 0; i--) {
    const edit = edits[i]
    const total = runsText(next).length
    const style = cleanStyle(styleAtOffset(runs, edit.styleFrom))
    const inserted: TextRun[] = edit.insert ? [{ text: edit.insert, ...style }] : []
    next = mergeRuns([
      ...runsInRange(next, 0, edit.pos),
      ...inserted,
      ...runsInRange(next, edit.pos + edit.removeLen, total),
    ])
  }

  const range: ParagraphRange = {
    start: mapOffset(from, edits),
    end: mapOffset(to, edits),
  }
  return {
    runs: next,
    range,
    changed: edits.length > 0,
    active: detectParagraphNumbering(next, range.start, range.end),
  }
}
