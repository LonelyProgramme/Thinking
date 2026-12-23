import { useMemo } from 'react'
import type { TemplateDef } from '../lib/templates'
import { getTemplatePreview, type PreviewNode } from '../lib/templatePreview'

/** 用 SVG 画出模板缩略预览（节点形状 + 连线，按模板真实数据等比缩放） */
export function TemplatePreview({ tpl }: { tpl: TemplateDef }) {
  const model = useMemo(() => getTemplatePreview(tpl), [tpl])

  return (
    <svg
      className="tpl-preview-svg"
      viewBox={model.viewBox}
      preserveAspectRatio="xMidYMid meet"
      role="img"
      aria-label={`${tpl.name}模板预览`}
    >
      <g className="tpl-preview-edges">
        {model.edges.map((e, i) => (
          <g key={i}>
            <path
              d={e.d}
              fill="none"
              stroke={e.stroke}
              strokeWidth={e.width}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            {e.arrow && <path d={e.arrow} fill={e.stroke} />}
          </g>
        ))}
      </g>
      <g className="tpl-preview-nodes">
        {model.nodes.map((n) => (
          <g key={n.id}>
            {n.kind === 'flow' ? (
              <FlowShape n={n} />
            ) : (
              <rect
                x={n.x}
                y={n.y}
                width={n.w}
                height={n.h}
                rx={n.rx ?? 14}
                fill={n.fill}
                stroke={n.stroke}
                strokeWidth={2}
              />
            )}
            {n.label && (
              <text
                x={n.x + n.w / 2}
                y={n.y + n.h / 2}
                textAnchor="middle"
                dominantBaseline="central"
                fontSize={n.fontSize}
                fontWeight={n.kind === 'mind' && n.level === 0 ? 700 : 500}
                fill={n.color}
              >
                {n.label}
              </text>
            )}
          </g>
        ))}
      </g>
    </svg>
  )
}

function FlowShape({ n }: { n: PreviewNode }) {
  const { x, y, w, h } = n
  const fill = n.fill === 'transparent' ? 'none' : n.fill
  const stroke = n.stroke === 'transparent' ? 'none' : n.stroke
  const attrs = { fill, stroke, strokeWidth: 2, strokeLinejoin: 'round' as const }
  const cx = x + w / 2
  const cy = y + h / 2

  switch (n.shape) {
    case 'terminator':
      return <rect x={x} y={y} width={w} height={h} rx={h / 2} {...attrs} />
    case 'decision':
      return <polygon points={`${cx},${y} ${x + w},${cy} ${cx},${y + h} ${x},${cy}`} {...attrs} />
    case 'data':
      return (
        <polygon
          points={`${x + 16},${y} ${x + w},${y} ${x + w - 16},${y + h} ${x},${y + h}`}
          {...attrs}
        />
      )
    case 'document':
      return (
        <path
          d={`M ${x} ${y} H ${x + w} V ${y + h * 0.84} C ${x + w * 0.75} ${y + h * 1.04}, ${
            x + w * 0.25
          } ${y + h * 0.68}, ${x} ${y + h * 0.88} Z`}
          {...attrs}
        />
      )
    case 'database':
      return (
        <g {...attrs}>
          <path
            d={`M ${x} ${y + 12} A ${w / 2} 12 0 0 1 ${x + w} ${y + 12} V ${y + h - 12} A ${
              w / 2
            } 12 0 0 1 ${x} ${y + h - 12} Z`}
          />
          <path d={`M ${x} ${y + 12} A ${w / 2} 12 0 0 0 ${x + w} ${y + 12}`} fill="none" />
        </g>
      )
    case 'predefined':
      return (
        <g>
          <rect x={x} y={y} width={w} height={h} rx={4} {...attrs} />
          <path
            d={`M ${x + 12} ${y} V ${y + h} M ${x + w - 12} ${y} V ${y + h}`}
            fill="none"
            stroke={stroke}
            strokeWidth={2}
          />
        </g>
      )
    case 'manualInput':
      return <polygon points={`${x},${y + 14} ${x + w},${y} ${x + w},${y + h} ${x},${y + h}`} {...attrs} />
    case 'preparation':
      return (
        <polygon
          points={`${x + 18},${y} ${x + w - 18},${y} ${x + w},${cy} ${x + w - 18},${y + h} ${
            x + 18
          },${y + h} ${x},${cy}`}
          {...attrs}
        />
      )
    case 'connector':
      return <circle cx={cx} cy={cy} r={Math.min(w, h) / 2} {...attrs} />
    case 'note':
      return (
        <g>
          <path d={`M ${x} ${y} H ${x + w - 14} L ${x + w} ${y + 14} V ${y + h} H ${x} Z`} {...attrs} />
          <path
            d={`M ${x + w - 14} ${y} V ${y + 14} H ${x + w}`}
            fill="none"
            stroke={stroke}
            strokeWidth={2}
          />
        </g>
      )
    case 'roundRect':
      return <rect x={x} y={y} width={w} height={h} rx={16} {...attrs} />
    case 'ellipse':
      return <ellipse cx={cx} cy={cy} rx={w / 2} ry={h / 2} {...attrs} />
    case 'text':
      return null
    default:
      return <rect x={x} y={y} width={w} height={h} rx={4} {...attrs} />
  }
}
