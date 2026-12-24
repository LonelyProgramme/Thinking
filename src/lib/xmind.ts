import type { DiagramDoc, MindNodeData, AnyDiagramNode } from '../types'
import { MIND_THEMES, paletteForLevel } from './mindTheme'
import { getMindBlocks, mindBlockPlainText } from './mindBlocks'

/**
 * XMind 新版（XMind Zen / 2020+）文件生成：
 * .xmind 本质是 ZIP（STORE 无压缩），至少包含：
 *   content.json   主题树（顶层为 Sheet 数组）
 *   metadata.json  版本元信息
 *   manifest.json  文件清单
 * 这里自带一个最小 STORE ZIP 写入器，无需第三方压缩库。
 */

interface XmindStyle {
  id: string
  properties: Record<string, string>
}

export interface XmindTopic {
  id: string
  /** 仅根主题带 class: "topic"，子主题按 XMind 规范不带 */
  class?: 'topic'
  title: string
  structureClass?: string
  /** 折叠的分支（XMind 原生字段） */
  branch?: 'folded'
  children?: { attached: XmindTopic[] }
  style?: XmindStyle
}

export interface XmindSheet {
  id: string
  class: 'sheet'
  title: string
  rootTopic: XmindTopic
  topicPositioning: 'fixed'
}

/** 主题样式：颜色 / 字号 / 加粗 / 圆角形状；每个 style 必须有唯一 id */
function buildStyle(
  id: string,
  opts: { fill?: string; color?: string; stroke?: string; fontSize?: number; bold?: boolean },
): XmindStyle {
  const properties: Record<string, string> = {}
  if (opts.fill) properties['svg:fill'] = opts.fill
  if (opts.color) properties['fo:color'] = opts.color
  if (opts.stroke) properties['border-line-color'] = opts.stroke
  if (opts.fontSize) {
    const pt = Math.max(9, Math.round(opts.fontSize * 0.85))
    properties['fo:font-size'] = `${pt}pt`
  }
  if (opts.bold) properties['fo:font-weight'] = 'bold'
  properties['shape-class'] = 'org.xmind.topicShape.roundedRect'
  return { id: `style-${id}`, properties }
}

function titleOf(node: AnyDiagramNode, fallback: string): string {
  const data = (node.data ?? {}) as { label?: unknown }
  const raw = data.label
  const text = typeof raw === 'string' ? raw.trim() : ''
  if (text) return text
  // XMind 不支持内容块：主题没有文字时退化为内容块的纯文本摘要（代码 / 表格 / 图片名）
  const blocks = getMindBlocks(data)
  if (blocks.length) {
    const summary = blocks
      .map((block) => mindBlockPlainText(block).trim())
      .filter(Boolean)
      .join('\n')
      .trim()
    if (summary) return summary.slice(0, 200)
  }
  return fallback
}

/** 收集父子关系（按连线顺序；同一节点只认第一条入边，避免重复挂载） */
function buildChildrenMap(doc: DiagramDoc): { childrenOf: Map<string, string[]>; hasParent: Set<string> } {
  const byId = new Map(doc.nodes.map((n) => [n.id, n]))
  const childrenOf = new Map<string, string[]>()
  const hasParent = new Set<string>()
  for (const edge of doc.edges || []) {
    if (!byId.has(edge.source) || !byId.has(edge.target) || edge.source === edge.target) continue
    if (hasParent.has(edge.target)) continue
    hasParent.add(edge.target)
    const list = childrenOf.get(edge.source)
    if (list) list.push(edge.target)
    else childrenOf.set(edge.source, [edge.target])
  }
  return { childrenOf, hasParent }
}

/** 思维导图：按中心主题 + 分支树生成 XMind 主题树（包含已折叠的隐藏主题） */
function buildMindRootTopic(doc: DiagramDoc): XmindTopic {
  const theme = doc.theme && MIND_THEMES[doc.theme] ? doc.theme : 'classic'
  const nodes = doc.nodes
  // 仅向右的导图导出为 XMind 的逻辑图（向右），双向导图用 unbalanced map
  const structureClass =
    doc.mindStructure === 'right' ? 'org.xmind.ui.logic.right' : 'org.xmind.ui.map.unbalanced'
  if (!nodes.length) {
    return {
      id: `root-${doc.id}`,
      class: 'topic',
      title: doc.title?.trim() || '中心主题',
      structureClass,
    }
  }

  const byId = new Map(nodes.map((n) => [n.id, n]))
  const { childrenOf, hasParent } = buildChildrenMap(doc)
  const rootNode =
    nodes.find((n) => (n.data as MindNodeData).side === 'root') ??
    nodes.find((n) => !hasParent.has(n.id)) ??
    nodes[0]
  const visited = new Set<string>()

  const toTopic = (id: string, depth: number, isRoot: boolean): XmindTopic => {
    visited.add(id)
    const node = byId.get(id)!
    const d = node.data as MindNodeData
    const level = typeof d.level === 'number' ? d.level : depth
    const [themeFill, themeColor] = paletteForLevel(theme, level)
    const fontSize = typeof d.fontSize === 'number' ? d.fontSize : depth === 0 ? 22 : depth === 1 ? 16 : 14
    const fill = d.fill ?? themeFill
    const color = d.color ?? themeColor

    const topic: XmindTopic = {
      id,
      title: titleOf(node, isRoot ? doc.title?.trim() || '中心主题' : '主题'),
      style: buildStyle(id, {
        fill,
        color,
        stroke: d.stroke,
        fontSize,
        bold: depth <= 1,
      }),
    }
    if (isRoot) {
      topic.class = 'topic'
      topic.structureClass = structureClass
    }
    if (d.collapsed) topic.branch = 'folded'

    const kids = (childrenOf.get(id) ?? []).filter((cid) => !visited.has(cid))
    if (kids.length) topic.children = { attached: kids.map((cid) => toTopic(cid, depth + 1, false)) }
    return topic
  }

  const rootTopic = toTopic(rootNode.id, 0, true)

  // 异常数据下没有挂到树上的主题，补挂在中心主题下，避免导出丢失
  const orphans = nodes.map((n) => n.id).filter((id) => !visited.has(id))
  if (orphans.length) {
    const attached = rootTopic.children?.attached ?? []
    for (const oid of orphans) {
      if (!visited.has(oid)) attached.push(toTopic(oid, 1, false))
    }
    rootTopic.children = { attached }
  }
  return rootTopic
}

/** 流程图：以文档标题为中心主题，按连线关系把流程转为大纲式思维导图 */
function buildFlowRootTopic(doc: DiagramDoc): XmindTopic {
  const rootId = `root-${doc.id}`
  const rootTopic: XmindTopic = {
    id: rootId,
    class: 'topic',
    title: doc.title?.trim() || '未命名文档',
    structureClass: 'org.xmind.ui.logic.right',
    style: buildStyle(rootId, { fill: '#4f46e5', color: '#ffffff', fontSize: 22, bold: true }),
  }
  const nodes = doc.nodes
  if (!nodes.length) return rootTopic

  const byId = new Map(nodes.map((n) => [n.id, n]))
  const { childrenOf, hasParent } = buildChildrenMap(doc)
  const visited = new Set<string>()

  const toTopic = (id: string, depth: number): XmindTopic => {
    visited.add(id)
    const node = byId.get(id)!
    const d = node.data as { fill?: string; stroke?: string; color?: string; fontSize?: number; bold?: boolean }
    const topic: XmindTopic = {
      id,
      title: titleOf(node, '未命名节点'),
      style: buildStyle(id, {
        fill: d.fill,
        color: d.color,
        stroke: d.stroke,
        fontSize: d.fontSize ?? 14,
        bold: Boolean(d.bold),
      }),
    }
    const kids = (childrenOf.get(id) ?? []).filter((cid) => !visited.has(cid))
    if (kids.length) topic.children = { attached: kids.map((cid) => toTopic(cid, depth + 1)) }
    return topic
  }

  // 入口节点：没有入边的节点，按位置从上到下、从左到右排列
  const sortByPos = (a: AnyDiagramNode, b: AnyDiagramNode) =>
    (a.position?.y ?? 0) - (b.position?.y ?? 0) || (a.position?.x ?? 0) - (b.position?.x ?? 0)
  let roots = nodes.filter((n) => !hasParent.has(n.id)).sort(sortByPos)
  if (!roots.length) roots = [nodes[0]] // 全部成环时从第一个节点开始

  const attached: XmindTopic[] = []
  for (const r of roots) {
    if (visited.has(r.id)) continue
    attached.push(toTopic(r.id, 1))
  }
  // 环上或断开不可达的节点补挂到根下，确保内容完整
  for (const n of nodes) {
    if (!visited.has(n.id)) attached.push(toTopic(n.id, 1))
  }
  if (attached.length) rootTopic.children = { attached }
  return rootTopic
}

/** 生成 content.json 的 Sheet 数组 */
export function buildXmindContent(doc: DiagramDoc): XmindSheet[] {
  const sheetId = `sheet-${doc.id}`
  return [
    {
      id: sheetId,
      class: 'sheet',
      title: '画布 1',
      topicPositioning: 'fixed',
      rootTopic: doc.type === 'mind' ? buildMindRootTopic(doc) : buildFlowRootTopic(doc),
    },
  ]
}

// ==================== 最小 STORE ZIP 写入器 ====================

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c >>> 0
  }
  return table
})()

function crc32(data: Uint8Array): number {
  let c = 0xffffffff
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

export interface ZipEntry {
  name: string
  data: Uint8Array
}

/** 生成无压缩（STORE）ZIP；XMind 原生保存也使用 STORE */
export function buildZip(entries: ZipEntry[]): Uint8Array<ArrayBuffer> {
  const encoder = new TextEncoder()
  const now = new Date()
  const dosTime = ((now.getHours() & 0x1f) << 11) | ((now.getMinutes() & 0x3f) << 5) | ((now.getSeconds() >> 1) & 0x1f)
  const dosDate = (((now.getFullYear() - 1980) & 0x7f) << 9) | (((now.getMonth() + 1) & 0x0f) << 5) | (now.getDate() & 0x1f)

  const localParts: Uint8Array[] = []
  const centralParts: Uint8Array[] = []
  let offset = 0

  for (const entry of entries) {
    const nameBytes = encoder.encode(entry.name)
    const data = entry.data
    const crc = crc32(data)
    const size = data.length

    // 本地文件头 30 字节 + 文件名
    const local = new Uint8Array(30 + nameBytes.length)
    const lv = new DataView(local.buffer)
    lv.setUint32(0, 0x04034b50, true)
    lv.setUint16(4, 20, true) // 解压所需版本
    lv.setUint16(6, 0x0800, true) // UTF-8 文件名
    lv.setUint16(8, 0, true) // 压缩方式：STORE
    lv.setUint16(10, dosTime, true)
    lv.setUint16(12, dosDate, true)
    lv.setUint32(14, crc, true)
    lv.setUint32(18, size, true)
    lv.setUint32(22, size, true)
    lv.setUint16(26, nameBytes.length, true)
    lv.setUint16(28, 0, true)
    local.set(nameBytes, 30)
    localParts.push(local, data)

    // 中央目录记录 46 字节 + 文件名
    const central = new Uint8Array(46 + nameBytes.length)
    const cv = new DataView(central.buffer)
    cv.setUint32(0, 0x02014b50, true)
    cv.setUint16(4, 20, true) // 创建版本
    cv.setUint16(6, 20, true) // 所需版本
    cv.setUint16(8, 0x0800, true)
    cv.setUint16(10, 0, true)
    cv.setUint16(12, dosTime, true)
    cv.setUint16(14, dosDate, true)
    cv.setUint32(16, crc, true)
    cv.setUint32(20, size, true)
    cv.setUint32(24, size, true)
    cv.setUint16(28, nameBytes.length, true)
    cv.setUint16(30, 0, true) // extra
    cv.setUint16(32, 0, true) // comment
    cv.setUint16(34, 0, true) // 起始磁盘
    cv.setUint16(36, 0, true) // 内部属性
    cv.setUint32(38, 0, true) // 外部属性
    cv.setUint32(42, offset, true)
    central.set(nameBytes, 46)
    centralParts.push(central)

    offset += local.length + size
  }

  const centralSize = centralParts.reduce((sum, part) => sum + part.length, 0)

  // 中央目录结束记录 22 字节
  const eocd = new Uint8Array(22)
  const ev = new DataView(eocd.buffer)
  ev.setUint32(0, 0x06054b50, true)
  ev.setUint16(4, 0, true)
  ev.setUint16(6, 0, true)
  ev.setUint16(8, entries.length, true)
  ev.setUint16(10, entries.length, true)
  ev.setUint32(12, centralSize, true)
  ev.setUint32(16, offset, true)
  ev.setUint16(20, 0, true)

  const out = new Uint8Array(offset + centralSize + eocd.length)
  let pos = 0
  for (const part of [...localParts, ...centralParts, eocd]) {
    out.set(part, pos)
    pos += part.length
  }
  return out
}

/** 构建 .xmind 文件的二进制内容 */
export function buildXMindFile(doc: DiagramDoc): Uint8Array<ArrayBuffer> {
  const encoder = new TextEncoder()
  const content = buildXmindContent(doc)
  const sheetId = content[0].id
  const metadata = {
    creator: { name: 'Vana', version: '26.05.01106' },
    dataStructureVersion: '3',
    layoutEngineVersion: '5',
    activeSheetId: sheetId,
  }
  const manifest = {
    'file-entries': {
      'content.json': {},
      'metadata.json': {},
    },
  }
  const entries: ZipEntry[] = [
    { name: 'content.json', data: encoder.encode(JSON.stringify(content)) },
    { name: 'metadata.json', data: encoder.encode(JSON.stringify(metadata)) },
    { name: 'manifest.json', data: encoder.encode(JSON.stringify(manifest)) },
  ]
  return buildZip(entries)
}
