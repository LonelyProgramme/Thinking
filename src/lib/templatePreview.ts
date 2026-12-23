import type { Edge } from '@xyflow/react'
import type {
  FlowNodeData,
  FlowNodeType,
  MindNodeData,
  MindNodeType,
  NodeShape,
} from '../types'
import type { TemplateDef } from './templates'
import { resolveMindNodeWidth } from './mindSizing'
import { MIND_THEMES } from './mindTheme'

export interface PreviewNode {
  id: string
  kind: 'flow' | 'mind'
  x: number
  y: number
  w: number
  h: number
  fill: string
  stroke: string
  color: string
  fontSize: number
  label: string
  shape?: NodeShape
  /** 圆角半径（思维导图主题 / 部分形状） */
  rx?: number
  level?: number
}

export interface PreviewEdge {
  d: string
  /** 箭头三角路径（仅流程图） */
  arrow?: string
  stroke: string
  width: number
}

export interface TemplatePreviewModel {
  viewBox: string
  nodes: PreviewNode[]
  edges: PreviewEdge[]
}

interface Box {
  x: number
  y: number
  w: number
  h: number
}

const PREVIEW_PADDING = 36
const previewCache = new Map<string, TemplatePreviewModel>()

/** 估算文本宽度并截断到可用宽度（中文字符按 1em，其它按 0.56em） */
function fitLabel(label: string, maxWidth: number, fontSize: number): string {
  const text = (label ?? '').replace(/\s+/g, ' ').trim()
  if (!text) return ''
  const limit = maxWidth / fontSize
  let used = 0
  let out = ''
  for (const ch of text) {
    const w = ch.charCodeAt(0) > 255 ? 1 : 0.56
    if (used + w > limit - 0.7) return `${out}…`
    out += ch
    used += w
  }
  return out
}

function boundsOf(boxes: Box[]) {
  if (!boxes.length) return { minX: 0, minY: 0, maxX: 100, maxY: 100 }
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const b of boxes) {
    minX = Math.min(minX, b.x)
    minY = Math.min(minY, b.y)
    maxX = Math.max(maxX, b.x + b.w)
    maxY = Math.max(maxY, b.y + b.h)
  }
  return { minX, minY, maxX, maxY }
}

/** 流程图边：与 React Flow smoothstep 类似的正交圆角折线 + 箭头 */
function flowEdgePath(s: Box, t: Box): { d: string; arrow: string } {
  const sx = s.x + s.w / 2
  const sy = s.y + s.h
  const tx = t.x + t.w / 2
  const ty = t.y

  if (Math.abs(tx - sx) < 1) {
    return {
      d: `M ${sx} ${sy} L ${tx} ${ty}`,
      arrow: `M ${tx} ${ty} L ${tx - 5} ${ty - 9} L ${tx + 5} ${ty - 9} Z`,
    }
  }
  const dir = tx > sx ? 1 : -1
  const midY = (sy + ty) / 2
  const r = Math.max(Math.min(8, Math.abs(tx - sx) / 2, Math.abs(midY - sy), Math.abs(ty - midY)), 0)
  const d =
    `M ${sx} ${sy} V ${midY - r} Q ${sx} ${midY} ${sx + dir * r} ${midY} ` +
    `H ${tx - dir * r} Q ${tx} ${midY} ${tx} ${midY + r} V ${ty}`
  return { d, arrow: `M ${tx} ${ty} L ${tx - 5} ${ty - 9} L ${tx + 5} ${ty - 9} Z` }
}

/** 思维导图边：与画布一致的共用主干分支路径 */
function mindEdgePath(parent: Box, child: Box): string {
  const px = parent.x + parent.w / 2
  const cx = child.x + child.w / 2
  const dir = cx >= px ? 1 : -1
  const parentEdgeX = dir === 1 ? parent.x + parent.w : parent.x
  const childEdgeX = dir === 1 ? child.x : child.x + child.w
  const gap = Math.abs(childEdgeX - parentEdgeX)
  const offset = gap > 24 ? 18 : Math.max(gap / 2, 0)
  const trunkX = parentEdgeX + dir * offset
  const parentY = parent.y + parent.h / 2
  const childY = child.y + child.h / 2
  const dy = childY - parentY
  if (Math.abs(dy) < 0.5) return `M ${parentEdgeX} ${parentY} H ${childEdgeX}`
  const sign = dy > 0 ? 1 : -1
  const remainX = Math.abs(childEdgeX - trunkX)
  const r = Math.max(Math.min(10, Math.abs(dy) / 2, remainX - 1, offset), 0)
  const bendY = childY - sign * r
  return (
    `M ${parentEdgeX} ${parentY} H ${trunkX} V ${bendY} ` +
    `Q ${trunkX} ${childY} ${trunkX + dir * r} ${childY} H ${childEdgeX}`
  )
}

function buildFlowModel(nodes: FlowNodeType[], edges: Edge[]): TemplatePreviewModel {
  const boxes = new Map<string, Box>()
  const pnodes: PreviewNode[] = nodes.map((n) => {
    const data = n.data as FlowNodeData
    const w = n.width ?? n.measured?.width ?? 160
    const h = n.height ?? n.measured?.height ?? 64
    const box = { x: n.position.x, y: n.position.y, w, h }
    boxes.set(n.id, box)
    const fontSize = data.fontSize ?? 14
    // 菱形文字可用宽度较窄，留出安全边距
    const maxTextW = data.shape === 'decision' ? w * 0.58 : w - 20
    return {
      id: n.id,
      kind: 'flow',
      ...box,
      fill: data.fill,
      stroke: data.stroke,
      color: data.color,
      fontSize,
      label: fitLabel(data.label, maxTextW, fontSize),
      shape: data.shape,
    }
  })

  const pedges: PreviewEdge[] = []
  for (const e of edges) {
    const s = boxes.get(e.source)
    const t = boxes.get(e.target)
    if (!s || !t) continue
    const { d, arrow } = flowEdgePath(s, t)
    pedges.push({
      d,
      arrow,
      stroke: typeof e.style?.stroke === 'string' ? e.style.stroke : '#64748b',
      width: typeof e.style?.strokeWidth === 'number' ? e.style.strokeWidth : 2,
    })
  }

  return toModel(pnodes, pedges)
}

function buildMindModel(
  nodes: (FlowNodeType | MindNodeType)[],
  edges: Edge[],
  theme: keyof typeof MIND_THEMES,
): TemplatePreviewModel {
  const boxes = new Map<string, Box>()
  const pnodes: PreviewNode[] = nodes.map((n) => {
    const data = n.data as MindNodeData
    const level = data.level ?? 0
    const w = resolveMindNodeWidth(n, level === 0 ? 180 : level === 1 ? 132 : 118)
    const layoutH = level === 0 ? 58 : 40
    const cy = n.position.y + layoutH / 2
    const h = level === 0 ? 54 : level === 1 ? 40 : 36
    const box = { x: n.position.x, y: cy - h / 2, w, h }
    boxes.set(n.id, box)
    const fontSize = level === 0 ? 17 : level === 1 ? 13 : 12
    return {
      id: n.id,
      kind: 'mind',
      ...box,
      fill: data.fill,
      stroke: data.stroke,
      color: data.color,
      fontSize,
      label: fitLabel(data.label, w - 20, fontSize),
      rx: Math.min(h / 2, level === 0 ? 22 : 15),
      level,
    }
  })

  const defaultColor = MIND_THEMES[theme].edge
  const pedges: PreviewEdge[] = []
  for (const e of edges) {
    const s = boxes.get(e.source)
    const t = boxes.get(e.target)
    if (!s || !t) continue
    pedges.push({
      d: mindEdgePath(s, t),
      stroke: typeof e.style?.stroke === 'string' ? e.style.stroke : defaultColor,
      width: 2,
    })
  }

  return toModel(pnodes, pedges)
}

function toModel(nodes: PreviewNode[], edges: PreviewEdge[]): TemplatePreviewModel {
  const b = boundsOf(nodes)
  const width = Math.max(b.maxX - b.minX + PREVIEW_PADDING * 2, 200)
  const height = Math.max(b.maxY - b.minY + PREVIEW_PADDING * 2, 140)
  return {
    viewBox: `${b.minX - PREVIEW_PADDING} ${b.minY - PREVIEW_PADDING} ${width} ${height}`,
    nodes,
    edges,
  }
}

/** 构建模板缩略图数据（按模板缓存，仅首次计算） */
export function getTemplatePreview(tpl: TemplateDef): TemplatePreviewModel {
  const cached = previewCache.get(tpl.id)
  if (cached) return cached
  const built = tpl.build()
  const nodes = built.nodes as (FlowNodeType | MindNodeType)[]
  const model =
    tpl.type === 'mind'
      ? buildMindModel(nodes, built.edges, built.theme ?? 'classic')
      : buildFlowModel(nodes as FlowNodeType[], built.edges)
  previewCache.set(tpl.id, model)
  return model
}
