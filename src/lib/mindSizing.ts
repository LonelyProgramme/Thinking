/**
 * 主题宽度：
 * - 手动宽度保存在 data.width，未设置时按文字自动伸缩（最宽 260px 后换行）；
 * - 手动宽度不设上限（想多宽就能拖/填多宽）；
 * - 手动宽度下限为内容实际宽度（自适应模式下的真实渲染宽度，含内边距与边框，且不小于 88px）。
 */

export const MIND_MIN_WIDTH = 88
export const MIND_DEFAULT_WIDTH = 120

export interface MindSizingNode {
  data?: Record<string, unknown>
  measured?: { width?: number }
  width?: number
}

const canMeasure = typeof document !== 'undefined'
const widthCache = new Map<string, number>()

interface ContentStyle {
  level?: number
  fontSize?: number
}

/**
 * 主题内容的实际宽度：复用节点真实样式（层级 / 字号 / 内边距 / 边框 / 自动换行 / 260px 上限），
 * 量出该主题在自适应模式下实际渲染的宽度；结果不小于 88px。
 */
export function measureMindContentWidth(label: string, style: ContentStyle = {}): number {
  const text = label ?? ''
  const level = style.level ?? 0
  const fontSize = style.fontSize ?? (level === 0 ? 22 : level === 1 ? 16 : 14)
  if (!canMeasure) return MIND_MIN_WIDTH

  const key = `${level}|${fontSize}|${text}`
  const cached = widthCache.get(key)
  if (cached != null) return cached

  const wrapper = document.createElement('div')
  wrapper.className = `mind-node level-${level}`
  wrapper.style.cssText = 'position:fixed;left:-99999px;top:0;visibility:hidden;pointer-events:none;'
  const body = document.createElement('div')
  body.className = 'mind-node-body'
  body.style.cssText = `font-size:${fontSize}px;`
  body.textContent = text
  wrapper.appendChild(body)
  document.body.appendChild(wrapper)
  const width = Math.max(MIND_MIN_WIDTH, Math.ceil(wrapper.getBoundingClientRect().width))
  document.body.removeChild(wrapper)

  if (widthCache.size > 2000) widthCache.clear()
  widthCache.set(key, width)
  return width
}

/** 局部富文本里最大的字号（若有），内容测量时按最大字号估算，避免手动宽度下限偏小 */
function maxRichFontSize(data: Record<string, unknown> | undefined): number | undefined {
  const rich = data?.rich
  if (!Array.isArray(rich)) return undefined
  let max = 0
  for (const run of rich) {
    const size = run && typeof run === 'object' ? (run as { fontSize?: unknown }).fontSize : undefined
    if (typeof size === 'number' && Number.isFinite(size) && size > max) max = size
  }
  return max > 0 ? max : undefined
}

/** 节点的最小宽度：内容实际宽度（自适应渲染宽度），至少 88px */
export function minMindNodeWidth(node: MindSizingNode): number {
  const label = typeof node.data?.label === 'string' ? node.data.label : ''
  const level = typeof node.data?.level === 'number' ? node.data.level : 0
  const base = typeof node.data?.fontSize === 'number' ? node.data.fontSize : undefined
  const richMax = maxRichFontSize(node.data)
  const fontSize = Math.max(base ?? 0, richMax ?? 0) || undefined
  return measureMindContentWidth(label, { level, fontSize })
}

/** 把宽度约束到允许范围（取整）：只限制下限，不限制上限 */
export function clampMindWidth(width: number, minWidth = MIND_MIN_WIDTH): number {
  if (!Number.isFinite(width)) return Math.round(minWidth)
  return Math.round(Math.max(minWidth, width))
}

/** 按节点内容的实际宽度约束手动宽度 */
export function clampMindNodeWidth(node: MindSizingNode, width: number): number {
  return clampMindWidth(width, minMindNodeWidth(node))
}

/**
 * 取节点当前实际宽度：
 * 手动宽度优先（不低于内容宽度），其次浏览器测量宽度、显式 width，最后用兜底值。
 */
export function resolveMindNodeWidth(node: MindSizingNode, fallback = MIND_DEFAULT_WIDTH): number {
  const custom = node.data?.width
  if (typeof custom === 'number' && Number.isFinite(custom)) return clampMindNodeWidth(node, custom)
  if (typeof node.measured?.width === 'number' && node.measured.width > 0) return node.measured.width
  if (typeof node.width === 'number' && node.width > 0) return node.width
  return fallback
}
