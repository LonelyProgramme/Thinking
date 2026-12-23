import { useInternalNode, type EdgeProps, type InternalNode } from '@xyflow/react'

/** 主干线距父主题边缘的水平距离 */
const TRUNK_OFFSET = 18
/** 转角圆角上限 */
const MAX_RADIUS = 10

interface Box {
  left: number
  right: number
  top: number
  bottom: number
  cx: number
  cy: number
}

function boxOf(node: InternalNode | undefined): Box | null {
  if (!node) return null
  const w = node.measured?.width ?? node.width ?? 0
  const h = node.measured?.height ?? node.height ?? 0
  if (!w || !h) return null
  const x = node.internals.positionAbsolute.x
  const y = node.internals.positionAbsolute.y
  return { left: x, right: x + w, top: y, bottom: y + h, cx: x + w / 2, cy: y + h / 2 }
}

/**
 * 思维导图分支连线（ProcessOn 风格共用主干）：
 * 父主题朝向子主题的一侧引出一条短横线接到竖向主干，子主题再从主干分叉出去。
 * 同一父主题下的所有子主题共用同一条主干线 x 坐标，每条边只画从父高度到自己高度的那段竖线，
 * 叠加后自然形成一条连续主干，最上与最下的子主题自动带圆角转折。
 */
export function MindBranchEdge({ source, target, style, selected }: EdgeProps) {
  const sourceNode = useInternalNode(source)
  const targetNode = useInternalNode(target)
  const parent = boxOf(sourceNode)
  const child = boxOf(targetNode)
  if (!parent || !child) return null

  const stroke = typeof style?.stroke === 'string' ? style.stroke : '#94a3b8'
  const strokeWidth = typeof style?.strokeWidth === 'number' ? style.strokeWidth : 2

  // 子主题在父主题右侧还是左侧
  const dir = child.cx >= parent.cx ? 1 : -1
  const parentEdgeX = dir === 1 ? parent.right : parent.left
  const childEdgeX = dir === 1 ? child.left : child.right

  const gap = Math.abs(childEdgeX - parentEdgeX)
  // 父子间距足够大时主干贴近父主题一侧；间距很小时取中点，避免越过子主题
  const offset = gap > TRUNK_OFFSET + 6 ? TRUNK_OFFSET : Math.max(gap / 2, 0)
  const trunkX = parentEdgeX + dir * offset

  const parentY = parent.cy
  const childY = child.cy
  const dy = childY - parentY

  let d: string
  if (Math.abs(dy) < 0.5) {
    // 与父主题同高：直接一条水平线
    d = `M ${parentEdgeX} ${parentY} H ${childEdgeX}`
  } else {
    const sign = dy > 0 ? 1 : -1
    const remainX = Math.abs(childEdgeX - trunkX)
    const r = Math.max(Math.min(MAX_RADIUS, Math.abs(dy) / 2, remainX - 1, offset), 0)
    const bendY = childY - sign * r
    d = `M ${parentEdgeX} ${parentY} H ${trunkX} V ${bendY} Q ${trunkX} ${childY} ${
      trunkX + dir * r
    } ${childY} H ${childEdgeX}`
  }

  return (
    <g className={`mind-branch-edge${selected ? ' is-selected' : ''}`}>
      <path
        d={d}
        fill="none"
        stroke={stroke}
        strokeWidth={selected ? strokeWidth + 1 : strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
        className="mind-branch-line"
      />
      <path
        d={d}
        fill="none"
        stroke="transparent"
        strokeWidth={16}
        strokeLinecap="round"
        strokeLinejoin="round"
        className="react-flow__edge-interaction"
      />
    </g>
  )
}
