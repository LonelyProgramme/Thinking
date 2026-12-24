import type { Edge, Node, Viewport } from '@xyflow/react'

export type DiagramType = 'flow' | 'mind'

export interface DocMeta {
  id: string
  title: string
  type: DiagramType
  createdAt: number
  updatedAt: number
  /** 回收站标记：有值表示已移入回收站 */
  trashedAt?: number
}

/** ProcessOn 风格的标准流程图符号 */
export type NodeShape =
  | 'process'
  | 'terminator'
  | 'decision'
  | 'data'
  | 'document'
  | 'database'
  | 'predefined'
  | 'manualInput'
  | 'preparation'
  | 'connector'
  | 'note'
  | 'roundRect'
  | 'ellipse'
  | 'text'

export interface FlowNodeData extends Record<string, unknown> {
  label: string
  /** 局部富文本样式（未设置时整段文字使用节点整体样式） */
  rich?: TextRun[]
  shape: NodeShape
  fill: string
  stroke: string
  strokeWidth: number
  dashed: boolean
  color: string
  fontSize: number
  bold: boolean
  align: 'left' | 'center' | 'right'
}

/** 选中部分文字后应用的局部样式；除 text 外的字段未设置时继承节点整体样式 */
export interface TextRun {
  text: string
  bold?: boolean
  italic?: boolean
  underline?: boolean
  strikethrough?: boolean
  color?: string
  fontSize?: number
}

export interface MindCodeBlock {
  id: string
  type: 'code'
  text: string
  /** 语言标签（仅展示用，可留空） */
  language?: string
}

export interface MindImageBlock {
  id: string
  type: 'image'
  /** 图片 data URL：随文档一起持久化、导入导出与撤销重做 */
  src: string
  name?: string
  /** 图片自然宽高（压缩后的实际像素） */
  width?: number
  height?: number
  alt?: string
}

export interface MindTableBlock {
  id: string
  type: 'table'
  /** 单元格纯文本，按行优先排列 */
  rows: string[][]
  /** 首行是否作为表头 */
  header?: boolean
  /** 各列宽度（px）；null/未设置表示自动 */
  colWidths?: (number | null)[]
}

/** 主题内容块：显示在主题文字下方的代码块 / 图片 / 表格 */
export type MindBlock = MindCodeBlock | MindImageBlock | MindTableBlock

export interface MindNodeData extends Record<string, unknown> {
  label: string
  /** 局部富文本样式（未设置时整段文字使用节点整体样式） */
  rich?: TextRun[]
  /** 主题内容块（代码块 / 图片 / 表格），按顺序显示在文字下方 */
  blocks?: MindBlock[]
  fill: string
  stroke: string
  color: string
  fontSize: number
  level?: number
  side?: 'left' | 'right' | 'root'
  collapsed?: boolean
  /** 手动设置的主题宽度（px）；未设置时随文字自动伸缩 */
  width?: number
  /** 主题内容在盒子内的水平对齐；未设置时居中 */
  textAlign?: 'left' | 'center' | 'right' | 'justify'
}

export type FlowNodeType = Node<FlowNodeData, 'flowNode'>
export type MindNodeType = Node<MindNodeData, 'mindNode'>
export type AnyDiagramNode = FlowNodeType | MindNodeType

export type MindTheme = 'classic' | 'fresh' | 'warm' | 'mono' | 'berry'

/** 思维导图结构：左右对称 / 仅向右 */
export type MindStructure = 'both' | 'right'

export interface DiagramDoc extends DocMeta {
  nodes: AnyDiagramNode[]
  edges: Edge[]
  viewport?: Viewport
  theme?: MindTheme
  mindStructure?: MindStructure
}
