/**
 * 思维导图新主题命名：
 * 同级主题根据选中主题的标题顺延编号，避免只给出一个泛泛的“子主题”造成层级误解。
 * - 观点三      -> 观点四
 * - 主题3       -> 主题4
 * - 分支主题    -> 分支主题4（按同级已有数量追加序号）
 * - 其他文字    -> 分支主题N
 */

const CN_DIGITS: Record<string, number> = {
  一: 1,
  二: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  七: 7,
  八: 8,
  九: 9,
}

const CN_CHARS = ['零', '一', '二', '三', '四', '五', '六', '七', '八', '九']

/** 中文数字（1-99）转阿拉伯数字 */
function cnToNumber(text: string): number | null {
  if (text === '十') return 10
  if (text.includes('十')) {
    const [tens, ones] = text.split('十')
    const t = tens ? CN_DIGITS[tens] : 1
    const o = ones ? CN_DIGITS[ones] : 0
    if (t == null || o == null) return null
    return t * 10 + o
  }
  if (text.length === 1) return CN_DIGITS[text] ?? null
  return null
}

/** 阿拉伯数字（1-99）转中文数字 */
function numberToCn(n: number): string {
  if (n < 10) return CN_CHARS[n]
  const tens = Math.floor(n / 10)
  const ones = n % 10
  return `${tens === 1 ? '十' : `${CN_CHARS[tens]}十`}${ones === 0 ? '' : CN_CHARS[ones]}`
}

/** 根据选中主题标题与同级已有标题，推导新同级主题的默认标题 */
export function nextSiblingLabel(currentLabel: string, siblingLabels: string[]): string {
  const label = currentLabel.trim()
  const used = new Set(siblingLabels.map((s) => s.trim()))

  // 1) 阿拉伯数字结尾：主题3 -> 主题4
  const arabic = /^(.*?)(\d+)$/.exec(label)
  if (arabic) {
    const base = arabic[1]
    let n = Number(arabic[2]) + 1
    while (used.has(`${base}${n}`)) n++
    return `${base}${n}`
  }

  // 2) 中文数字结尾：观点三 -> 观点四
  const chinese = /^(.*?)([一二三四五六七八九十]+)$/.exec(label)
  if (chinese) {
    const cur = cnToNumber(chinese[2])
    if (cur != null) {
      const base = chinese[1]
      let n = cur + 1
      while (used.has(`${base}${numberToCn(n)}`)) n++
      return `${base}${numberToCn(n)}`
    }
  }

  // 3) 通用名称：分支主题N（N 按同级已有数量顺延）
  const base = label === '子主题' || label === '分支主题' ? label : '分支主题'
  let n = siblingLabels.length + 1
  while (used.has(`${base}${n}`)) n++
  return `${base}${n}`
}
