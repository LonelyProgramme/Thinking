/**
 * 思维导图子主题编号：给选中主题的直接子主题按顺序加前缀。
 * 支持三种格式：1. 2. 3. / I. II. III. / · 圆点项目符号。
 * 重复应用时会先剥离已有编号再写入，切换格式不会叠加前缀。
 */

export type MindNumberFormat = 'arabic' | 'roman' | 'bullet'

export interface MindNumberFormatDef {
  key: MindNumberFormat
  /** 按钮上的短标签 */
  label: string
  /** 完整样式示例，用于提示文案 */
  sample: string
}

export const MIND_NUMBER_FORMATS: MindNumberFormatDef[] = [
  { key: 'arabic', label: '1.', sample: '1. 2. 3.' },
  { key: 'roman', label: 'I.', sample: 'I. II. III.' },
  { key: 'bullet', label: '·', sample: '· 圆点' },
]

/** 阿拉伯数字转罗马数字（1 -> I, 4 -> IV, 9 -> IX ...） */
export function toRoman(value: number): string {
  const table: [number, string][] = [
    [1000, 'M'],
    [900, 'CM'],
    [500, 'D'],
    [400, 'CD'],
    [100, 'C'],
    [90, 'XC'],
    [50, 'L'],
    [40, 'XL'],
    [10, 'X'],
    [9, 'IX'],
    [5, 'V'],
    [4, 'IV'],
    [1, 'I'],
  ]
  let num = Math.max(1, Math.floor(value))
  let out = ''
  for (const [n, symbol] of table) {
    while (num >= n) {
      out += symbol
      num -= n
    }
  }
  return out
}

/**
 * 匹配本功能生成的前缀：
 * - "1. " / "12. "（数字 + 点 + 空格）
 * - "I. " / "IV. "（罗马数字 + 点 + 空格）
 * - "· " / "• "（圆点 + 空格）
 * 点后必须带空格，避免误伤 "1.5 倍"、"3D 建模" 这类正文。
 */
export const NUMBER_PREFIX_RE = /^(?:\d+\.\s+|[IVXLCDM]+\.\s+|[·•]\s+)/

export interface NumberPrefixMatch {
  format: MindNumberFormat
  /** 前缀总长度（含编号后的空白） */
  length: number
  /** 去掉前缀后的正文 */
  rest: string
}

/** 识别标题/段落开头的编号前缀；没有前缀返回 null */
export function matchNumberPrefix(text: string): NumberPrefixMatch | null {
  const matched = NUMBER_PREFIX_RE.exec(text)
  if (!matched) return null
  const raw = matched[0]
  const head = raw[0]
  const format: MindNumberFormat =
    head === '·' || head === '•' ? 'bullet' : head >= '0' && head <= '9' ? 'arabic' : 'roman'
  return { format, length: raw.length, rest: text.slice(raw.length) }
}

/** 去掉标题上已有的编号前缀 */
export function stripNumberPrefix(label: string): string {
  return label.replace(NUMBER_PREFIX_RE, '')
}

/** 生成序号前缀，index 从 0 开始 */
export function formatNumberPrefix(format: MindNumberFormat, index: number): string {
  const n = index + 1
  if (format === 'arabic') return `${n}. `
  if (format === 'roman') return `${toRoman(n)}. `
  return '· '
}

/** 给单个标题套上指定格式的序号 */
export function applyNumberPrefix(label: string, format: MindNumberFormat, index: number): string {
  const base = stripNumberPrefix(label)
  // 极端情况：标题只有前缀没有正文时保留原标题，避免变成空串
  return `${formatNumberPrefix(format, index)}${base || label}`
}
