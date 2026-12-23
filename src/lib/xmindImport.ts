import { strFromU8, unzipSync } from 'fflate'
import type { Edge } from '@xyflow/react'
import type { DiagramDoc, MindNodeType, MindStructure, MindTheme } from '../types'
import { uid } from './id'
import { MIND_THEMES, MIND_THEME_KEYS, paletteForLevel } from './mindTheme'

/**
 * XMind 导入：
 * - 新版 XMind（Zen / 2020+）：读取压缩包内的 content.json + metadata.json
 * - 旧版 XMind 8：读取 content.xml + styles.xml
 * .xmind 是 ZIP 包，主题数据可能是 DEFLATE 压缩，这里用 fflate 解包（按需只解压需要的条目）。
 */

export interface ParsedTopic {
  title: string
  fill?: string
  color?: string
  stroke?: string
  fontSize?: number
  /** XMind 主题的自定义宽度（customWidth），导入后还原为手动宽度 */
  width?: number
  /** XMind 的折叠分支（branch: "folded"） */
  folded?: boolean
  children: ParsedTopic[]
}

export interface ParsedSheet {
  id?: string
  title: string
  root: ParsedTopic
  structureClass?: string
}

export interface ParsedXmind {
  sheets: ParsedSheet[]
  format: 'json' | 'xml'
  /** 新版文件 metadata.json 里记录的当前激活画布 */
  activeSheetId?: string
}

export interface XMindImportResult {
  doc: DiagramDoc
  /** 文件内的画布（工作表）总数，>1 时只导入了当前画布 */
  sheetCount: number
  sheetTitle: string
  format: 'json' | 'xml'
}

const MAX_TOPICS = 5000
const MAX_DEPTH = 200

// ==================== 通用解析辅助 ====================

function decodeText(bytes: Uint8Array): string {
  const text = strFromU8(bytes)
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text
}

type Counter = { count: number }

function assertTopicLimit(counter: Counter, depth: number): void {
  counter.count += 1
  if (counter.count > MAX_TOPICS) throw new Error(`主题数量超过 ${MAX_TOPICS}，文件过大无法导入`)
  if (depth > MAX_DEPTH) throw new Error('主题嵌套层级过深，无法导入')
}

function textOfTitle(value: unknown, fallback: string): string {
  if (typeof value === 'string') {
    const text = value.replace(/\r\n?/g, '\n').trim()
    return text || fallback
  }
  // 少数版本的 title 可能是富文本结构 { content / text }
  if (value && typeof value === 'object') {
    const obj = value as Record<string, unknown>
    const raw = typeof obj.content === 'string' ? obj.content : typeof obj.text === 'string' ? obj.text : ''
    const text = raw.replace(/\r\n?/g, '\n').trim()
    if (text) return text
  }
  return fallback
}

const SIMPLE_COLOR_RE = /^(#[0-9a-fA-F]{3,8}|rgba?\([^)]*\)|hsla?\([^)]*\)|[a-zA-Z]{3,20})$/

/** 规范化 XMind 颜色（支持 hex / rgb / 命名色 / 渐变取首个色标），8 位 hex 去掉透明度 */
function normalizeColor(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined
  const value = raw.trim()
  if (!value) return undefined
  if (!SIMPLE_COLOR_RE.test(value)) {
    // XMind 渐变形如 "-webkit-linear-gradient(top, #fff, #000)"，取第一个色标
    const hex = value.match(/#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b/)
    if (hex) return hex[0]
    const rgb = value.match(/rgba?\([^)]*\)/)
    if (rgb) return rgb[0]
    return undefined
  }
  if (/^#[0-9a-fA-F]{8}$/.test(value)) return value.slice(0, 7)
  return value
}

/** XMind 字号（pt / px）→ 我们的 px；导出时按 px*0.85 写成 pt，这里按同比例还原 */
function parseFontSize(raw: unknown): number | undefined {
  let value: number
  let unit = 'pt'
  if (typeof raw === 'number') {
    value = raw
  } else if (typeof raw === 'string') {
    const m = raw.trim().match(/^([\d.]+)\s*(pt|px|em|rem)?$/i)
    if (!m) return undefined
    value = parseFloat(m[1])
    unit = (m[2] || 'pt').toLowerCase()
  } else {
    return undefined
  }
  if (!Number.isFinite(value) || value <= 0) return undefined
  let px = value
  if (unit === 'pt') px = value / 0.85
  else if (unit === 'em' || unit === 'rem') px = value * 16
  return Math.min(48, Math.max(10, Math.round(px)))
}

/** XMind 主题自定义宽度（px），非法值忽略 */
function parseCustomWidth(raw: unknown): number | undefined {
  let value: number
  if (typeof raw === 'number') {
    value = raw
  } else if (typeof raw === 'string') {
    const m = raw.trim().match(/^([\d.]+)\s*(px)?$/i)
    if (!m) return undefined
    value = parseFloat(m[1])
  } else {
    return undefined
  }
  if (!Number.isFinite(value) || value <= 0) return undefined
  return Math.round(Math.min(4000, Math.max(40, value)))
}

function extractStyle(
  props: Record<string, unknown>,
): Pick<ParsedTopic, 'fill' | 'color' | 'stroke' | 'fontSize' | 'width'> {
  return {
    fill: normalizeColor(props['svg:fill'] ?? props['fill']),
    color: normalizeColor(props['fo:color'] ?? props['color'] ?? props['svg:color']),
    stroke: normalizeColor(
      props['border-line-color'] ?? props['svg:stroke'] ?? props['border-color'] ?? props['stroke'],
    ),
    fontSize: parseFontSize(props['fo:font-size'] ?? props['font-size']),
    width: parseCustomWidth(props['custom-width'] ?? props['svg:width'] ?? props['fo:width'] ?? props['width']),
  }
}

// ==================== 新版 content.json ====================

function parseJsonTopic(raw: unknown, depth: number, fallbackTitle: string, counter: Counter): ParsedTopic | null {
  if (!raw || typeof raw !== 'object') return null
  assertTopicLimit(counter, depth)
  const topic = raw as Record<string, unknown>

  const styleRaw = topic.style
  const stylePropsRaw =
    styleRaw && typeof styleRaw === 'object' && !Array.isArray(styleRaw)
      ? (styleRaw as Record<string, unknown>).properties
      : undefined
  const styleProps =
    stylePropsRaw && typeof stylePropsRaw === 'object' && !Array.isArray(stylePropsRaw)
      ? (stylePropsRaw as Record<string, unknown>)
      : {}

  const children: ParsedTopic[] = []
  const childrenRaw = topic.children
  if (Array.isArray(childrenRaw)) {
    // 兼容极少数把 children 直接写成数组的格式
    for (const child of childrenRaw) {
      const parsed = parseJsonTopic(child, depth + 1, '主题', counter)
      if (parsed) children.push(parsed)
    }
  } else if (childrenRaw && typeof childrenRaw === 'object') {
    const map = childrenRaw as Record<string, unknown>
    // attached 为主干子主题，detached 为自由主题：都保留为子主题，避免内容丢失
    for (const key of ['attached', 'detached'] as const) {
      const list = map[key]
      if (!Array.isArray(list)) continue
      for (const child of list) {
        const parsed = parseJsonTopic(child, depth + 1, '主题', counter)
        if (parsed) children.push(parsed)
      }
    }
  }

  const style = extractStyle(styleProps)
  return {
    title: textOfTitle(topic.title, fallbackTitle),
    ...style,
    // 新版 XMind 把用户设定的主题宽度写在主题对象的 customWidth 上
    width: parseCustomWidth(topic.customWidth) ?? style.width,
    folded: topic.branch === 'folded' || topic.folded === true,
    children,
  }
}

function parseJsonContent(content: unknown): ParsedSheet[] {
  let sheetsRaw: unknown[] = []
  if (Array.isArray(content)) {
    sheetsRaw = content
  } else if (content && typeof content === 'object') {
    const obj = content as Record<string, unknown>
    if (Array.isArray(obj.sheets)) sheetsRaw = obj.sheets
    else if (obj.rootTopic) sheetsRaw = [obj]
  }
  if (!sheetsRaw.length) throw new Error('XMind 文件里没有画布内容')

  const sheets: ParsedSheet[] = []
  for (const item of sheetsRaw) {
    if (!item || typeof item !== 'object') continue
    const sheet = item as Record<string, unknown>
    const rootRaw = sheet.rootTopic ?? sheet.topic
    if (!rootRaw || typeof rootRaw !== 'object') continue
    const counter: Counter = { count: 0 }
    const root = parseJsonTopic(rootRaw, 0, '中心主题', counter)
    if (!root) continue
    const rootObj = rootRaw as Record<string, unknown>
    const structureClass =
      (typeof rootObj.structureClass === 'string' && rootObj.structureClass) ||
      (typeof sheet.structureClass === 'string' && sheet.structureClass) ||
      undefined
    sheets.push({
      id: typeof sheet.id === 'string' ? sheet.id : undefined,
      title: textOfTitle(sheet.title, `画布 ${sheets.length + 1}`),
      root,
      structureClass,
    })
  }
  if (!sheets.length) throw new Error('XMind 文件里没有可导入的中心主题')
  return sheets
}

// ==================== 旧版 content.xml / styles.xml ====================

function xmlChildren(el: Element, local: string): Element[] {
  const out: Element[] = []
  for (const child of Array.from(el.children)) {
    if (child.localName === local) out.push(child)
  }
  return out
}

function xmlFirst(el: Element, local: string): Element | undefined {
  return xmlChildren(el, local)[0]
}

function xmlAll(root: Document | Element, local: string): Element[] {
  return Array.from(root.getElementsByTagName('*')).filter((el) => el.localName === local)
}

/** 读取 XML 属性（忽略命名空间前缀，例如 svg:fill / fo:color） */
function xmlAttr(el: Element, local: string): string | undefined {
  for (const attr of Array.from(el.attributes)) {
    if (attr.localName === local || attr.name === local) return attr.value
  }
  return undefined
}

function parseXmlStyles(xml: string | undefined): Map<string, Record<string, string>> {
  const map = new Map<string, Record<string, string>>()
  if (!xml) return map
  try {
    const dom = new DOMParser().parseFromString(xml, 'application/xml')
    if (dom.getElementsByTagName('parsererror').length) return map
    for (const styleEl of xmlAll(dom, 'style')) {
      const id = styleEl.getAttribute('id')
      if (!id) continue
      const props: Record<string, string> = {}
      const topicProps = xmlFirst(styleEl, 'topic-properties')
      if (topicProps) {
        for (const attr of Array.from(topicProps.attributes)) {
          props[attr.localName] = attr.value
          props[attr.name] = attr.value
        }
      }
      map.set(id, props)
    }
  } catch {
    // 样式表解析失败不阻塞内容导入，退回默认主题配色
  }
  return map
}

function parseXmlTopic(
  el: Element,
  depth: number,
  styles: Map<string, Record<string, string>>,
  counter: Counter,
  fallbackTitle: string,
): ParsedTopic {
  assertTopicLimit(counter, depth)
  const titleEl = xmlFirst(el, 'title')
  const styleId = xmlAttr(el, 'style-id')
  const styleProps = (styleId && styles.get(styleId)) || {}

  const children: ParsedTopic[] = []
  const childrenEl = xmlFirst(el, 'children')
  if (childrenEl) {
    for (const topicsEl of xmlChildren(childrenEl, 'topics')) {
      for (const topicEl of xmlChildren(topicsEl, 'topic')) {
        children.push(parseXmlTopic(topicEl, depth + 1, styles, counter, '主题'))
      }
    }
  }

  const style = extractStyle(styleProps)
  return {
    title: textOfTitle(titleEl?.textContent ?? '', fallbackTitle),
    ...style,
    width: parseCustomWidth(xmlAttr(el, 'custom-width')) ?? style.width,
    folded: xmlAttr(el, 'branch') === 'folded',
    children,
  }
}

function parseXmlContent(contentXml: string, stylesXml?: string): ParsedSheet[] {
  if (typeof DOMParser === 'undefined') {
    throw new Error('当前环境不支持解析旧版 XMind（XML）文件')
  }
  const dom = new DOMParser().parseFromString(contentXml, 'application/xml')
  if (dom.getElementsByTagName('parsererror').length) {
    throw new Error('XMind 文件内容损坏（XML 解析失败）')
  }
  const styles = parseXmlStyles(stylesXml)
  const sheets: ParsedSheet[] = []
  for (const sheetEl of xmlAll(dom, 'sheet')) {
    const rootEl = xmlFirst(sheetEl, 'topic')
    if (!rootEl) continue
    const counter: Counter = { count: 0 }
    const root = parseXmlTopic(rootEl, 0, styles, counter, '中心主题')
    sheets.push({
      id: sheetEl.getAttribute('id') || undefined,
      title: xmlFirst(sheetEl, 'title')?.textContent?.trim() || `画布 ${sheets.length + 1}`,
      root,
      structureClass: xmlAttr(rootEl, 'structure-class') || undefined,
    })
  }
  if (!sheets.length) throw new Error('XMind 文件里没有可导入的中心主题')
  return sheets
}

// ==================== ZIP 读取与格式识别 ====================

const NEEDED_ENTRIES = new Set(['content.json', 'content.xml', 'metadata.json', 'styles.xml'])

function baseName(path: string): string {
  const name = path.replace(/\\/g, '/')
  return (name.split('/').pop() || '').toLowerCase()
}

function readNeededEntries(bytes: Uint8Array): Record<string, Uint8Array> {
  try {
    return unzipSync(bytes, {
      filter: (file) => NEEDED_ENTRIES.has(baseName(file.name)),
    })
  } catch {
    throw new Error('无法读取 XMind 文件：它可能不是有效的 .xmind（ZIP）压缩包')
  }
}

function findEntry(entries: Record<string, Uint8Array>, name: string): Uint8Array | undefined {
  if (entries[name]) return entries[name]
  const key = Object.keys(entries).find((k) => baseName(k) === name)
  return key ? entries[key] : undefined
}

export function parseXMindBytes(bytes: Uint8Array): ParsedXmind {
  if (!bytes.length) throw new Error('文件为空')
  const entries = readNeededEntries(bytes)

  const contentJson = findEntry(entries, 'content.json')
  if (contentJson) {
    let content: unknown
    try {
      content = JSON.parse(decodeText(contentJson))
    } catch {
      throw new Error('XMind 文件内容损坏（content.json 解析失败）')
    }
    let activeSheetId: string | undefined
    const meta = findEntry(entries, 'metadata.json')
    if (meta) {
      try {
        const parsedMeta = JSON.parse(decodeText(meta)) as { activeSheetId?: unknown }
        if (typeof parsedMeta?.activeSheetId === 'string') activeSheetId = parsedMeta.activeSheetId
      } catch {
        // 元信息损坏不影响内容导入
      }
    }
    return { sheets: parseJsonContent(content), format: 'json', activeSheetId }
  }

  const contentXml = findEntry(entries, 'content.xml')
  if (contentXml) {
    const stylesXml = findEntry(entries, 'styles.xml')
    return {
      sheets: parseXmlContent(decodeText(contentXml), stylesXml ? decodeText(stylesXml) : undefined),
      format: 'xml',
    }
  }

  throw new Error('不是有效的 XMind 文件：压缩包内缺少 content.json 或 content.xml')
}

// ==================== 转换为本地文档模型 ====================

function hexToRgb(hex: string): [number, number, number] | null {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim())
  if (!m) return null
  let h = m[1]
  if (h.length === 3) h = h.split('').map((c) => c + c).join('')
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]
}

/** 中心偏移：XMind 自动宽度时主题的换行上限（约 900px），比本应用默认的 260px 宽得多 */
const XMIND_AUTO_MAX_WIDTH = 900
const LOCAL_AUTO_WIDTH = 260
const NODE_H_PADDING = 39

/**
 * 估算主题单行文本宽度（CJK 按 1em，其余按 0.56em）。
 * XMind 里长文本主题会自动撑宽到接近 900px 再换行；本应用自动宽度上限只有 260px，
 * 直接导入会把段落压成又窄又高的长条、整张图被拉得极高，因此对超过 260px 的主题按估算宽度显式还原。
 */
function estimateSingleLineWidth(label: string, fontSize: number): number {
  let widest = 0
  for (const line of label.split('\n')) {
    let w = 0
    for (const ch of line) {
      const code = ch.codePointAt(0) || 0
      if (ch === '\t') w += fontSize * 2.24
      else if (code >= 0x2e80) w += fontSize
      else w += fontSize * 0.56
    }
    if (w > widest) widest = w
  }
  return widest
}

/** 没有 customWidth 的 XMind 主题：估算其在 XMind 中的自动宽度，不需要撑宽时返回 undefined */
function autoImportWidth(label: string, fontSize: number): number | undefined {
  const width = estimateSingleLineWidth(label, fontSize) + NODE_H_PADDING
  if (width <= LOCAL_AUTO_WIDTH) return undefined
  return Math.min(XMIND_AUTO_MAX_WIDTH, Math.round(width))
}

/** 按中心主题填充色找最接近的内置主题（决定连线色和后续新增主题的默认配色） */
function chooseTheme(rootFill: string | undefined): MindTheme {
  const rgb = rootFill ? hexToRgb(rootFill) : null
  if (!rgb) return 'classic'
  let best: MindTheme = 'classic'
  let bestDist = Infinity
  for (const key of MIND_THEME_KEYS) {
    const target = hexToRgb(MIND_THEMES[key].root[0])
    if (!target) continue
    const dist =
      (rgb[0] - target[0]) ** 2 + (rgb[1] - target[1]) ** 2 + (rgb[2] - target[2]) ** 2
    if (dist < bestDist) {
      bestDist = dist
      best = key
    }
  }
  return best
}

/** XMind 结构类 → 本地结构：逻辑图 / 树状图按“向右”排布，其余按“双向” */
function mapStructure(structureClass: string | undefined): MindStructure {
  if (!structureClass) return 'both'
  const sc = structureClass.toLowerCase()
  if (
    sc.includes('logic') ||
    sc.includes('tree') ||
    sc.includes('org-chart') ||
    sc.includes('fishbone') ||
    sc.includes('.right')
  ) {
    return 'right'
  }
  return 'both'
}

function docTitleFromFileName(fileName: string | undefined, fallback: string): string {
  if (!fileName) return fallback
  const base = fileName.replace(/^.*[\\/]/, '').replace(/\.xmind$/i, '').trim()
  return base || fallback
}

/** 把解析出的 XMind 内容转成本应用的思维导图文档（节点位置交给布局流水线计算） */
export function buildDocFromParsedXmind(parsed: ParsedXmind, fileName?: string): XMindImportResult {
  const activeSheet =
    (parsed.activeSheetId && parsed.sheets.find((s) => s.id === parsed.activeSheetId)) || parsed.sheets[0]
  if (!activeSheet) throw new Error('XMind 文件里没有可导入的画布')

  const theme = chooseTheme(activeSheet.root.fill)
  const edgeColor = MIND_THEMES[theme].edge
  const nodes: MindNodeType[] = []
  const edges: Edge[] = []

  const walk = (topic: ParsedTopic, depth: number, parentId?: string): void => {
    const id = uid('mn')
    const [themeFill, themeColor] = paletteForLevel(theme, depth)
    const fill = topic.fill ?? themeFill
    const color = topic.color ?? themeColor
    const fontSize = topic.fontSize ?? (depth === 0 ? 22 : depth === 1 ? 16 : 14)
    const width = topic.width ?? autoImportWidth(topic.title, fontSize)

    nodes.push({
      id,
      type: 'mindNode',
      position: { x: 0, y: 0 },
      data: {
        label: topic.title,
        fill,
        stroke: topic.stroke ?? (depth === 0 ? fill : edgeColor),
        color,
        fontSize,
        level: depth,
        side: 'right',
        collapsed: Boolean(topic.folded),
        // XMind 里自定义过宽度的主题按原宽度还原（长段落不再被压成窄高条）
        ...(width != null ? { width } : {}),
      },
    })
    if (parentId) {
      edges.push({
        id: uid('e'),
        source: parentId,
        target: id,
        type: 'mindBranch',
        style: { stroke: edgeColor, strokeWidth: 2 },
      })
    }
    for (const child of topic.children) walk(child, depth + 1, id)
  }
  walk(activeSheet.root, 0)

  const now = Date.now()
  const doc: DiagramDoc = {
    id: uid('doc'),
    title: docTitleFromFileName(fileName, activeSheet.title || activeSheet.root.title || '导入的思维导图'),
    type: 'mind',
    createdAt: now,
    updatedAt: now,
    nodes,
    edges,
    theme,
    mindStructure: mapStructure(activeSheet.structureClass),
  }

  return {
    doc,
    sheetCount: parsed.sheets.length,
    sheetTitle: activeSheet.title,
    format: parsed.format,
  }
}

/** 直接解析 .xmind 文件对象（浏览器） */
export async function readXMindFile(file: File): Promise<XMindImportResult> {
  const buffer = await file.arrayBuffer()
  const parsed = parseXMindBytes(new Uint8Array(buffer))
  return buildDocFromParsedXmind(parsed, file.name)
}
