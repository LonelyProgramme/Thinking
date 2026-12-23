import type { NodeShape } from '../types'

export interface ShapeDef {
  key: NodeShape
  label: string
  category: 'basic' | 'flow'
  width: number
  height: number
  fill: string
  stroke: string
  /** 节点内边距，菱形等形状需要更大留白 */
  padding?: string
}

const BLUE = '#4f6ef7'

export const SHAPE_DEFS: ShapeDef[] = [
  // 流程图标准符号
  { key: 'terminator', label: '开始/结束', category: 'flow', width: 140, height: 56, fill: '#e8f3ff', stroke: '#3b82f6' },
  { key: 'process', label: '处理', category: 'flow', width: 160, height: 64, fill: '#ffffff', stroke: BLUE },
  { key: 'decision', label: '判断', category: 'flow', width: 168, height: 100, fill: '#fff8e6', stroke: '#f59e0b', padding: '22px 34px' },
  { key: 'data', label: '数据', category: 'flow', width: 160, height: 64, fill: '#ecfdf5', stroke: '#10b981', padding: '10px 26px' },
  { key: 'document', label: '文档', category: 'flow', width: 160, height: 68, fill: '#f5f3ff', stroke: '#8b5cf6', padding: '10px 18px 18px' },
  { key: 'database', label: '数据库', category: 'flow', width: 140, height: 78, fill: '#eef2ff', stroke: '#6366f1', padding: '16px 16px 12px' },
  { key: 'predefined', label: '子流程', category: 'flow', width: 160, height: 64, fill: '#f0f9ff', stroke: '#0ea5e9', padding: '10px 22px' },
  { key: 'manualInput', label: '手动输入', category: 'flow', width: 160, height: 64, fill: '#fefce8', stroke: '#eab308', padding: '14px 18px 8px' },
  { key: 'preparation', label: '准备', category: 'flow', width: 160, height: 64, fill: '#fff7ed', stroke: '#f97316', padding: '10px 26px' },
  { key: 'connector', label: '连接点', category: 'flow', width: 76, height: 76, fill: '#f8fafc', stroke: '#64748b', padding: '10px' },
  { key: 'note', label: '注释', category: 'flow', width: 160, height: 72, fill: '#fffbeb', stroke: '#d97706', padding: '14px 20px 10px 14px' },
  // 基础图形
  { key: 'roundRect', label: '圆角矩形', category: 'basic', width: 150, height: 60, fill: '#ffffff', stroke: BLUE },
  { key: 'ellipse', label: '椭圆', category: 'basic', width: 150, height: 80, fill: '#ffffff', stroke: BLUE },
  { key: 'text', label: '文本', category: 'basic', width: 120, height: 44, fill: 'transparent', stroke: 'transparent', padding: '4px 8px' },
]

export const SHAPE_MAP = Object.fromEntries(SHAPE_DEFS.map((s) => [s.key, s])) as Record<NodeShape, ShapeDef>

export const SHAPE_CATEGORIES: { key: 'basic' | 'flow'; label: string }[] = [
  { key: 'flow', label: '流程图' },
  { key: 'basic', label: '基础图形' },
]
