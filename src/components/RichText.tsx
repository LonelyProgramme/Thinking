import type { CSSProperties } from 'react'
import type { TextRun } from '../types'
import { hasRunStyle } from '../lib/richText'

interface Props {
  label: string
  rich?: TextRun[]
}

/** 渲染节点文字：有局部富文本时按片段输出行内样式，否则保持原来的纯文本节点 */
export function RichText({ label, rich }: Props) {
  if (!rich || !rich.length) return <span>{label}</span>
  return (
    <span className="rich-text">
      {rich.map((run, index) => {
        if (!hasRunStyle(run)) return <span key={index}>{run.text}</span>
        const style: CSSProperties = {}
        if (run.color !== undefined) style.color = run.color
        if (run.fontSize !== undefined) style.fontSize = run.fontSize
        if (run.bold !== undefined) style.fontWeight = run.bold ? 700 : 400
        if (run.italic !== undefined) style.fontStyle = run.italic ? 'italic' : 'normal'
        if (run.underline !== undefined || run.strikethrough !== undefined) {
          const lines: string[] = []
          if (run.underline) lines.push('underline')
          if (run.strikethrough) lines.push('line-through')
          style.textDecorationLine = lines.length ? lines.join(' ') : 'none'
        }
        return (
          <span key={index} style={style}>
            {run.text}
          </span>
        )
      })}
    </span>
  )
}
