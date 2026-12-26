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

/** 手动标题修正：覆盖自动编号识别结果（按段落文字 + 同名序号定位，编辑后仍可匹配未改动的行） */
export interface MindHeadingOverride {
  /** 段落去首尾空白后的文字 */
  text: string
  /** 相同文字段落中的出现序号（从 0 开始，区分重复标题） */
  occurrence: number
  /** 0 = 明确不是标题；1 / 2 / 3 = 手动设为对应级别的标题 */
  level: 0 | 1 | 2 | 3
}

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
  /** 是否为此主题开启「分支搜索」：开启后可作为搜索范围，节点左上角显示搜索徽章 */
  searchEnabled?: boolean
  /** 手动标题修正（优先于自动识别），用于「设为标题 / 取消标题」 */
  headingOverrides?: MindHeadingOverride[]
  /** 当前折叠的标题 key 列表（见 mindOutline.headingKey），只保存可折叠标题 */
  foldedHeadings?: string[]
}

export type FlowNodeType = Node<FlowNodeData, 'flowNode'>
export type MindNodeType = Node<MindNodeData, 'mindNode'>
export type AnyDiagramNode = FlowNodeType | MindNodeType

export type MindTheme = 'classic' | 'fresh' | 'warm' | 'mono' | 'berry'

/** 思维导图结构：左右对称 / 仅向右 */
export type MindStructure = 'both' | 'right'

/** 双向链接的一端：整个主题（无 headingKey / keyword）、主题内容中的某个标题，或主题正文中的关键字 */
export interface MindLinkAnchor {
  nodeId: string
  /** 标题锚点 key（见 mindOutline.headingKey）；不设置表示整个主题或关键字锚点 */
  headingKey?: string
  /** 关键字锚点：主题正文中的一段文字（与 headingKey 互斥）；关键字被改写后回退到所在主题 */
  keyword?: string
  /** 创建时缓存的显示文字（主题短名 / 标题文字 / 关键字），用于列表与提示 */
  label?: string
}

/** 主题 / 标题之间的双向链接：a ⇄ b 一条记录，两端对称生效 */
export interface MindLink {
  id: string
  a: MindLinkAnchor
  b: MindLinkAnchor
}

export interface DiagramDoc extends DocMeta {
  nodes: AnyDiagramNode[]
  edges: Edge[]
  viewport?: Viewport
  theme?: MindTheme
  mindStructure?: MindStructure
  /** 思维导图双向链接（主题 / 标题锚点），随文档保存与 JSON 导出 */
  links?: MindLink[]
}
