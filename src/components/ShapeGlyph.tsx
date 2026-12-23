import type { NodeShape } from '../types'

interface Props {
  shape: NodeShape
  fill?: string
  stroke?: string
  strokeWidth?: number
  dashed?: boolean
  /** true 时铺满容器（节点内），false 时等比居中（图形库预览） */
  stretch?: boolean
  className?: string
}

/** 用 SVG 绘制 ProcessOn 风格的标准流程图符号 */
export function ShapeGlyph({
  shape,
  fill = 'none',
  stroke = 'currentColor',
  strokeWidth = 2,
  dashed = false,
  stretch = false,
  className,
}: Props) {
  if (shape === 'text') return null

  const paint = {
    fill,
    stroke,
    strokeWidth,
    strokeDasharray: dashed ? '6 4' : undefined,
    vectorEffect: 'non-scaling-stroke' as const,
    strokeLinejoin: 'round' as const,
    strokeLinecap: 'round' as const,
  }

  let inner: JSX.Element
  switch (shape) {
    case 'process':
      inner = <rect x="1.5" y="1.5" width="97" height="97" {...paint} />
      break
    case 'terminator':
      inner = <rect x="1.5" y="1.5" width="97" height="97" rx="48" {...paint} />
      break
    case 'roundRect':
      inner = <rect x="1.5" y="1.5" width="97" height="97" rx="10" {...paint} />
      break
    case 'ellipse':
      inner = <ellipse cx="50" cy="50" rx="48.5" ry="48.5" {...paint} />
      break
    case 'decision':
      inner = <polygon points="50,2 98,50 50,98 2,50" {...paint} />
      break
    case 'data':
      inner = <polygon points="16,2 98,2 84,98 2,98" {...paint} />
      break
    case 'document':
      inner = <path d="M2,2 H98 V80 C74,99 26,62 2,82 Z" {...paint} />
      break
    case 'database':
      inner = (
        <g>
          <path d="M2,14 A48,12 0 0 1 98,14 V86 A48,12 0 0 1 2,86 Z" {...paint} />
          <path d="M2,14 A48,12 0 0 0 98,14" {...paint} fill="none" />
        </g>
      )
      break
    case 'predefined':
      inner = (
        <g>
          <rect x="1.5" y="1.5" width="97" height="97" rx="2" {...paint} />
          <line x1="14" y1="2" x2="14" y2="98" {...paint} fill="none" />
          <line x1="86" y1="2" x2="86" y2="98" {...paint} fill="none" />
        </g>
      )
      break
    case 'manualInput':
      inner = <polygon points="2,22 98,2 98,98 2,98" {...paint} />
      break
    case 'preparation':
      inner = <polygon points="16,2 84,2 98,50 84,98 16,98 2,50" {...paint} />
      break
    case 'connector':
      inner = <circle cx="50" cy="50" r="48" {...paint} />
      break
    case 'note':
      inner = (
        <g>
          <path d="M2,2 H74 L98,26 V98 H2 Z" {...paint} />
          <path d="M74,2 V26 H98" {...paint} fill="none" />
        </g>
      )
      break
    default:
      inner = <rect x="1.5" y="1.5" width="97" height="97" {...paint} />
  }

  return (
    <svg
      className={className}
      viewBox="0 0 100 100"
      preserveAspectRatio={stretch ? 'none' : 'xMidYMid meet'}
      aria-hidden="true"
    >
      {inner}
    </svg>
  )
}
