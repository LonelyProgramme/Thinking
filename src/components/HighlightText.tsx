import { Fragment } from 'react'
import { splitHighlightSegments } from '../lib/mindSearch'

interface Props {
  text: string
  /** 搜索关键词（空格分隔多词）；为空时原样输出 */
  highlight?: string
}

/** 按搜索关键词把文字中的匹配片段包上 <mark>，用于主题文字 / 代码块 / 表格单元格 */
export function HighlightText({ text, highlight }: Props) {
  if (!highlight || !highlight.trim()) return <>{text}</>
  const segments = splitHighlightSegments(text, highlight)
  if (!segments.some((segment) => segment.match)) return <>{text}</>
  return (
    <>
      {segments.map((segment, index) =>
        segment.match ? (
          <mark key={index} className="search-mark">
            {segment.text}
          </mark>
        ) : (
          <Fragment key={index}>{segment.text}</Fragment>
        ),
      )}
    </>
  )
}
