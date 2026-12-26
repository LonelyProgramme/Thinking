import type { CSSProperties } from 'react'
import type { TextRun } from '../types'
import { hasRunStyle } from '../lib/richText'
import { HighlightText } from './HighlightText'

export function runStyle(run: TextRun): CSSProperties {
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
  return style
}

interface RunsProps {
  runs: TextRun[]
  highlight?: string
}

/** 按片段输出局部富文本样式（用于整段文字或大纲按段裁剪后的片段） */
export function RunSpans({ runs, highlight }: RunsProps) {
  return (
    <>
      {runs.map((run, index) => {
        if (!hasRunStyle(run)) {
          return (
            <span key={index}>
              <HighlightText text={run.text} highlight={highlight} />
            </span>
          )
        }
        return (
          <span key={index} style={runStyle(run)}>
            <HighlightText text={run.text} highlight={highlight} />
          </span>
        )
      })}
    </>
  )
}

interface Props {
  label: string
  rich?: TextRun[]
  /** 搜索关键词：命中片段高亮 */
  highlight?: string
}

/** 渲染节点文字：有局部富文本时按片段输出行内样式，否则保持原来的纯文本节点 */
export function RichText({ label, rich, highlight }: Props) {
  if (!rich || !rich.length) {
    return (
      <span>
        <HighlightText text={label} highlight={highlight} />
      </span>
    )
  }
  return (
    <span className="rich-text">
      <RunSpans runs={rich} highlight={highlight} />
    </span>
  )
}
