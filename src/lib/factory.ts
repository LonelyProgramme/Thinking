import { MarkerType, type Edge, type XYPosition } from '@xyflow/react'
import type { FlowNodeType, MindNodeType, MindTheme, NodeShape } from '../types'
import { uid } from './id'
import { SHAPE_MAP } from './shapes'
import { MIND_THEMES, paletteForLevel } from './mindTheme'

export function createFlowNode(shape: NodeShape, position: XYPosition, label = '文本'): FlowNodeType {
  const def = SHAPE_MAP[shape] || SHAPE_MAP.process
  return {
    id: uid('fn'),
    type: 'flowNode',
    position,
    width: def.width,
    height: def.height,
    data: {
      label,
      shape,
      fill: def.fill,
      stroke: def.stroke,
      strokeWidth: 2,
      dashed: false,
      color: '#1e293b',
      fontSize: 14,
      bold: false,
      align: 'center',
    },
  }
}

export function createFlowEdge(source: string, target: string, label = ''): Edge {
  const color = '#64748b'
  return {
    id: uid('e'),
    source,
    target,
    type: 'smoothstep',
    label,
    style: { stroke: color, strokeWidth: 2 },
    markerEnd: { type: MarkerType.ArrowClosed, color, width: 18, height: 18 },
  }
}

export function createMindNode(
  label: string,
  level: number,
  theme: MindTheme,
  width?: number,
): MindNodeType {
  const [fill, color] = paletteForLevel(theme, level)
  return {
    id: uid('mn'),
    type: 'mindNode',
    position: { x: 0, y: 0 },
    data: {
      label,
      fill,
      stroke: level === 0 ? fill : MIND_THEMES[theme].edge,
      color,
      fontSize: level === 0 ? 22 : level === 1 ? 16 : 14,
      level,
      side: 'right',
      collapsed: false,
      ...(typeof width === 'number' && Number.isFinite(width) ? { width } : {}),
    },
  }
}
