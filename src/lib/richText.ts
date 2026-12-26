import type { TextRun } from '../types'

/**
 * 节点内局部文字样式（富文本）工具：
 * - TextRun 中未设置的属性表示继承节点整体样式；
 * - 所有区间 [start, end) 均为纯文本字符偏移（不含标记）。
 */

export type RunStyleKey = 'bold' | 'italic' | 'underline' | 'strikethrough'

export interface RunStylePatch {
  bold?: boolean
  italic?: boolean
  underline?: boolean
  strikethrough?: boolean
  /** 传 null 清除局部颜色（恢复节点整体文字色） */
  color?: string | null
  /** 传 null 清除局部字号（恢复节点整体字号） */
  fontSize?: number | null
}

const STYLE_KEYS = ['bold', 'italic', 'underline', 'strikethrough', 'color', 'fontSize'] as const

/** 内联编辑期折叠锚点占位字符（仅存在于编辑 DOM / runs，不会写入节点数据） */
export const FOLD_ANCHOR = '\uFFFC'

export function runsFromLabel(label: string): TextRun[] {
  return label ? [{ text: label }] : []
}

export function runsText(runs: TextRun[]): string {
  return runs.map((r) => r.text).join('')
}

export function hasRunStyle(run: Pick<TextRun, keyof TextRun>): boolean {
  return STYLE_KEYS.some((k) => run[k] !== undefined)
}

function styleKeyOf(run: TextRun): string {
  let key = ''
  for (const k of STYLE_KEYS) {
    if (run[k] !== undefined) key += `${k}:${String(run[k])};`
  }
  return key
}

/** 去掉空文本并合并相邻同样式片段（始终返回数组） */
export function mergeRuns(runs: TextRun[]): TextRun[] {
  const out: TextRun[] = []
  for (const run of runs) {
    if (!run.text) continue
    const prev = out[out.length - 1]
    if (prev && styleKeyOf(prev) === styleKeyOf(run)) {
      prev.text += run.text
    } else {
      out.push({ ...run })
    }
  }
  return out
}

/**
 * 规范化后写入节点数据：合并片段；没有任何局部样式时返回 undefined（按纯文本存储）；
 * 颜色统一规范成 #RRGGBB 或 rgba(...)，保证往返比较稳定。
 */
export function normalizeRuns(runs: TextRun[]): TextRun[] | undefined {
  const cleaned: TextRun[] = []
  for (const run of runs) {
    if (!run.text) continue
    const next: TextRun = { text: run.text }
    if (run.bold !== undefined) next.bold = run.bold
    if (run.italic !== undefined) next.italic = run.italic
    if (run.underline !== undefined) next.underline = run.underline
    if (run.strikethrough !== undefined) next.strikethrough = run.strikethrough
    if (run.color !== undefined) {
      const parsed = parseCssColor(run.color)
      if (parsed) next.color = colorValueToCss(parsed)
      else next.color = run.color
    }
    if (run.fontSize !== undefined && Number.isFinite(run.fontSize)) {
      next.fontSize = Math.max(6, Math.min(200, Math.round(run.fontSize * 100) / 100))
    }
    const prev = cleaned[cleaned.length - 1]
    if (prev && styleKeyOf(prev) === styleKeyOf(next)) prev.text += next.text
    else cleaned.push(next)
  }
  return cleaned.some(hasRunStyle) ? cleaned : undefined
}

function clampRange(runs: TextRun[], start: number, end: number): [number, number] {
  const total = runsText(runs).length
  const a = Number.isFinite(start) ? start : 0
  const b = Number.isFinite(end) ? end : a
  return [Math.max(0, Math.min(total, Math.min(a, b))), Math.max(0, Math.min(total, Math.max(a, b)))]
}

/** 取区间内实际参与的文字片段（按区间裁剪） */
export function runsInRange(runs: TextRun[], start: number, end: number): TextRun[] {
  const [from, to] = clampRange(runs, start, end)
  if (from === to) return []
  const out: TextRun[] = []
  let pos = 0
  for (const run of runs) {
    const runStart = pos
    const runEnd = pos + run.text.length
    pos = runEnd
    if (runEnd <= from || runStart >= to) continue
    const localStart = Math.max(0, from - runStart)
    const localEnd = Math.min(run.text.length, to - runStart)
    out.push({ ...run, text: run.text.slice(localStart, localEnd) })
  }
  return out
}

/** 取某个字符偏移位置生效的局部样式（不包含节点整体样式继承） */
export function styleAtOffset(runs: TextRun[], offset: number): Omit<TextRun, 'text'> {
  if (!runs.length) return {}
  const total = runsText(runs).length
  const target = Math.max(0, Math.min(total === 0 ? 0 : total - 1, offset))
  let pos = 0
  for (const run of runs) {
    const next = pos + run.text.length
    if (target < next || next === total) {
      const { text: _text, ...style } = run
      return style
    }
    pos = next
  }
  return {}
}

function applyPatch(target: TextRun, patch: RunStylePatch): void {
  if (patch.bold !== undefined) target.bold = patch.bold
  if (patch.italic !== undefined) target.italic = patch.italic
  if (patch.underline !== undefined) target.underline = patch.underline
  if (patch.strikethrough !== undefined) target.strikethrough = patch.strikethrough
  if (patch.color !== undefined) {
    const parsed = patch.color === null ? null : parseCssColor(patch.color)
    if (patch.color === null) delete target.color
    else if (parsed) target.color = colorValueToCss(parsed)
    else target.color = patch.color
  }
  if (patch.fontSize !== undefined) {
    if (patch.fontSize === null) delete target.fontSize
    else target.fontSize = Math.max(6, Math.min(200, Math.round(patch.fontSize * 100) / 100))
  }
}

function clearStyle(target: TextRun): void {
  delete target.bold
  delete target.italic
  delete target.underline
  delete target.strikethrough
  delete target.color
  delete target.fontSize
}

/** 给 [start, end) 区间的文字应用/清除局部样式，返回新的片段数组 */
export function formatRuns(
  runs: TextRun[],
  start: number,
  end: number,
  patch: RunStylePatch,
  clear = false,
): TextRun[] {
  const [from, to] = clampRange(runs, start, end)
  if (from === to) return runs.map((r) => ({ ...r }))

  const out: TextRun[] = []
  let pos = 0
  for (const run of runs) {
    const runStart = pos
    const runEnd = pos + run.text.length
    pos = runEnd
    if (runEnd <= from || runStart >= to) {
      out.push({ ...run })
      continue
    }
    const localStart = Math.max(0, from - runStart)
    const localEnd = Math.min(run.text.length, to - runStart)

    if (localStart > 0) out.push({ ...run, text: run.text.slice(0, localStart) })

    const middle: TextRun = { ...run, text: run.text.slice(localStart, localEnd) }
    if (clear) clearStyle(middle)
    else applyPatch(middle, patch)
    out.push(middle)

    if (localEnd < run.text.length) out.push({ ...run, text: run.text.slice(localEnd) })
  }
  return mergeRuns(out)
}

/** 清除 [start, end) 区间内的全部局部样式（恢复节点整体样式） */
export function clearRunStyles(runs: TextRun[], start: number, end: number): TextRun[] {
  return formatRuns(runs, start, end, {}, true)
}

/** 去掉末尾空白（与纯文本内联编辑提交时的处理保持一致） */
export function trimTrailingRuns(runs: TextRun[]): TextRun[] {
  const out = runs.map((r) => ({ ...r }))
  while (out.length) {
    const last = out[out.length - 1]
    const trimmed = last.text.replace(/\s+$/, '')
    if (trimmed === last.text) break
    if (!trimmed) out.pop()
    else {
      last.text = trimmed
      break
    }
  }
  return mergeRuns(out)
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function textToHtml(text: string): string {
  return escapeHtml(text).replace(/\n/g, '<br>')
}

function cssAttr(value: string): string {
  return value.replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

/**
 * 生成 contentEditable 内部 HTML（只输出局部覆盖样式，其余继承编辑区整体样式）；
 * 文本里的 \n 输出为 <br>，保证换行后的光标与输入行为正常。
 */
export function runToHtml(run: TextRun): string {
  if (!hasRunStyle(run)) return textToHtml(run.text)
  const styles: string[] = []
  if (run.color !== undefined) styles.push(`color:${cssAttr(run.color)}`)
  if (run.fontSize !== undefined) styles.push(`font-size:${run.fontSize}px`)
  if (run.bold !== undefined) styles.push(`font-weight:${run.bold ? 700 : 400}`)
  if (run.italic !== undefined) styles.push(`font-style:${run.italic ? 'italic' : 'normal'}`)
  if (run.underline !== undefined || run.strikethrough !== undefined) {
    const lines: string[] = []
    if (run.underline) lines.push('underline')
    if (run.strikethrough) lines.push('line-through')
    styles.push(`text-decoration-line:${lines.length ? lines.join(' ') : 'none'}`)
  }
  if (!styles.length) return textToHtml(run.text)
  return `<span style="${styles.join(';')}">${textToHtml(run.text)}</span>`
}

export function runsToHtml(runs: TextRun[]): string {
  return runs.map((run) => runToHtml(run)).join('')
}

// ==================== 颜色解析 ====================

export interface ParsedColor {
  /** 统一为大写 #RRGGBB */
  hex: string
  /** 0 ~ 1 */
  alpha: number
}

const NAMED_COLORS: Record<string, string> = {
  white: '#FFFFFF',
  black: '#000000',
  red: '#FF0000',
  green: '#008000',
  blue: '#0000FF',
  yellow: '#FFFF00',
  orange: '#FFA500',
  purple: '#800080',
  gray: '#808080',
  grey: '#808080',
}

function clampChannel(value: number): number {
  if (!Number.isFinite(value)) return NaN
  return Math.max(0, Math.min(255, Math.round(value)))
}

function rgbToHex(r: number, g: number, b: number): string {
  return `#${[r, g, b].map((n) => n.toString(16).padStart(2, '0')).join('').toUpperCase()}`
}

function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '')
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]
}

/** 解析 hex（3/4/6/8 位）、rgb()/rgba()（逗号或空格分隔）、少量命名色；失败返回 null */
export function parseCssColor(input?: string | null): ParsedColor | null {
  if (!input) return null
  const raw = input.trim().toLowerCase()
  if (!raw) return null
  if (raw === 'transparent') return { hex: '#000000', alpha: 0 }

  const hexMatch = /^#([0-9a-f]+)$/.exec(raw)
  if (hexMatch) {
    let h = hexMatch[1]
    if (h.length === 3 || h.length === 4) {
      h = h
        .split('')
        .map((c) => c + c)
        .join('')
    }
    if (h.length !== 6 && h.length !== 8) return null
    const alpha = h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1
    return { hex: `#${h.slice(0, 6).toUpperCase()}`, alpha: Math.round(alpha * 1000) / 1000 }
  }

  const rgbMatch = /^rgba?\(([^)]+)\)$/.exec(raw)
  if (rgbMatch) {
    const parts = rgbMatch[1].split(/[,\s/]+/).filter(Boolean)
    if (parts.length < 3) return null
    const channel = (s: string) => {
      const v = parseFloat(s)
      if (!Number.isFinite(v)) return NaN
      return clampChannel(s.endsWith('%') ? (v * 255) / 100 : v)
    }
    const r = channel(parts[0])
    const g = channel(parts[1])
    const b = channel(parts[2])
    if ([r, g, b].some((n) => Number.isNaN(n))) return null
    let alpha = 1
    if (parts[3] !== undefined) {
      const a = parts[3].endsWith('%') ? parseFloat(parts[3]) / 100 : parseFloat(parts[3])
      if (Number.isFinite(a)) alpha = Math.min(1, Math.max(0, a))
    }
    return { hex: rgbToHex(r, g, b), alpha: Math.round(alpha * 1000) / 1000 }
  }

  const named = NAMED_COLORS[raw]
  if (named) return { hex: named, alpha: 1 }
  return null
}

/** ParsedColor → CSS 颜色（不透明用 #RRGGBB，半透明用 rgba()） */
export function colorValueToCss(color: ParsedColor): string {
  const hex = parseCssColor(color.hex)?.hex ?? '#000000'
  const alpha = Math.max(0, Math.min(1, Number.isFinite(color.alpha) ? color.alpha : 1))
  if (alpha >= 0.999) return hex
  const [r, g, b] = hexToRgb(hex)
  const a = Math.round(alpha * 1000) / 1000
  return `rgba(${r}, ${g}, ${b}, ${a})`
}

/** 选中文字色板（6 行 × 8 列，参照截图里的灰阶 + 彩色网格） */
export const TEXT_COLOR_PALETTE: string[] = [
  '#FFFFFF', '#F5F5F5', '#D9D9D9', '#BFBFBF', '#A6A6A6', '#808080', '#404040', '#000000',
  '#FFF1F0', '#FFE7BA', '#FFF1B8', '#F6FFED', '#D9F7BE', '#E6FFFB', '#E6F7FF', '#F0F5FF',
  '#FFA39E', '#FFD591', '#FFE58F', '#D3F261', '#95DE64', '#5CDBD3', '#91D5FF', '#ADC6FF',
  '#F5222D', '#FA541C', '#FA8C16', '#FADB14', '#52C41A', '#13C2C2', '#1890FF', '#2F54EB',
  '#A8071A', '#AD4E00', '#AD8C00', '#389E0D', '#08979C', '#096DD9', '#1D39C4', '#531DAB',
  '#EB2F96', '#C41D7F', '#722ED1', '#9254DE', '#D3ADF7', '#FFADD2', '#FF85C0', '#FFC069',
]
