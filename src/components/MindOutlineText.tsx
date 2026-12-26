import { useEffect } from 'react'
import { Link2 } from 'lucide-react'
import type { MindLinkAnchor, TextRun } from '../types'
import {
  foldSummary,
  foldedHeadingKeysHidingQuery,
  type MindOutline,
  type OutlineParagraph,
} from '../lib/mindOutline'
import type { LinkTargetRef } from '../lib/mindLinks'
import { runsInRange } from '../lib/richText'
import { useEditorStore } from '../store/editorStore'
import { HighlightText } from './HighlightText'
import { RunSpans, runStyle } from './RichText'

interface Props {
  nodeId: string
  outline: MindOutline
  rich?: TextRun[]
  /** 搜索关键词：命中文字高亮 */
  highlight?: string
  /** 当前主题是搜索定位项时传入关键词：若命中内容被折叠，自动展开对应标题 */
  autoExpandQuery?: string
  /** 本主题短名（用于链接跳转来源提示） */
  nodeTitle?: string
  /** 各标题锚点上挂着的双向链接（key = headingKey） */
  headingLinkTargets?: Map<string, LinkTargetRef[]>
  /** 各关键字锚点上挂着的双向链接（key = 关键字原文） */
  keywordLinkTargets?: Map<string, LinkTargetRef[]>
  /** 正在闪烁高亮的标题 key（双向链接跳转定位） */
  flashHeadingKey?: string
  /** 正在闪烁高亮的关键字（双向链接跳转定位） */
  flashKeyword?: string
}

interface KeywordMatch {
  start: number
  end: number
  keyword: string
}

interface TextPiece {
  text: string
  keyword?: string
  run?: TextRun
}

/** 在段落文字中按关键字列表切出非重叠匹配（同位置优先较长关键字） */
function findKeywordMatches(text: string, keywords: string[]): KeywordMatch[] {
  const keys = keywords.filter(Boolean)
  if (!keys.length) return []
  const matches: KeywordMatch[] = []
  let from = 0
  while (from < text.length) {
    let bestIndex = -1
    let bestKey = ''
    for (const key of keys) {
      const idx = text.indexOf(key, from)
      if (idx < 0) continue
      if (bestIndex < 0 || idx < bestIndex || (idx === bestIndex && key.length > bestKey.length)) {
        bestIndex = idx
        bestKey = key
      }
    }
    if (bestIndex < 0) break
    matches.push({ start: bestIndex, end: bestIndex + bestKey.length, keyword: bestKey })
    from = bestIndex + bestKey.length
  }
  return matches
}

/** 纯文本段落按关键字匹配切成片段 */
function plainPieces(text: string, matches: KeywordMatch[]): TextPiece[] {
  if (!matches.length) return [{ text }]
  const pieces: TextPiece[] = []
  let pos = 0
  for (const match of matches) {
    if (match.start > pos) pieces.push({ text: text.slice(pos, match.start) })
    pieces.push({ text: text.slice(match.start, match.end), keyword: match.keyword })
    pos = match.end
  }
  if (pos < text.length) pieces.push({ text: text.slice(pos) })
  return pieces
}

/** 带局部富文本样式的段落：先按 run 边界切片，再在每个 run 内切出关键字匹配 */
function richPieces(runs: TextRun[], text: string, matches: KeywordMatch[]): TextPiece[] {
  const pieces: TextPiece[] = []
  let offset = 0
  for (const run of runs) {
    const runStart = offset
    const runEnd = offset + run.text.length
    offset = runEnd
    let pos = runStart
    while (pos < runEnd) {
      const hit = matches.find((m) => m.start <= pos && pos < m.end)
      if (hit) {
        const end = Math.min(runEnd, hit.end)
        pieces.push({
          text: text.slice(pos, end),
          keyword: hit.keyword,
          run: { ...run, text: text.slice(pos, end) },
        })
        pos = end
        continue
      }
      const next = matches.find((m) => m.start > pos && m.start < runEnd)
      const end = next ? next.start : runEnd
      pieces.push({ text: text.slice(pos, end), run: { ...run, text: text.slice(pos, end) } })
      pos = end
    }
  }
  return pieces
}

const CHEVRON = (
  <svg width="11" height="11" viewBox="0 0 12 12" aria-hidden="true">
    <path
      d="M2.6 4.3 6 7.8l3.4-3.5"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
)

function ParagraphContent({
  paragraph,
  rich,
  highlight,
  keywordLinks,
  flashKeyword,
  onJumpKeyword,
}: {
  paragraph: OutlineParagraph
  rich?: TextRun[]
  highlight?: string
  keywordLinks?: Map<string, LinkTargetRef[]>
  flashKeyword?: string
  onJumpKeyword: (keyword: string, target: MindLinkAnchor) => void
}) {
  const keywords = keywordLinks && keywordLinks.size > 0 ? [...keywordLinks.keys()] : []
  const matches = keywords.length ? findKeywordMatches(paragraph.text, keywords) : []

  // 无关键字链接命中：沿用原有渲染路径（纯文本 / 富文本）
  if (!matches.length) {
    if (rich && rich.length) {
      const runs = runsInRange(rich, paragraph.start, paragraph.end)
      if (runs.length) {
        return (
          <span className="rich-text">
            <RunSpans runs={runs} highlight={highlight} />
          </span>
        )
      }
    }
    return <HighlightText text={paragraph.text} highlight={highlight} />
  }

  const runs = rich && rich.length ? runsInRange(rich, paragraph.start, paragraph.end) : []
  const runTextLength = runs.reduce((sum, run) => sum + run.text.length, 0)
  const pieces =
    runs.length > 0 && runTextLength === paragraph.text.length
      ? richPieces(runs, paragraph.text, matches)
      : plainPieces(paragraph.text, matches)

  return (
    <>
      {pieces.map((piece, index) => {
        const style = piece.run ? runStyle(piece.run) : undefined
        if (piece.keyword) {
          const ref = keywordLinks?.get(piece.keyword)?.[0]
          if (ref) {
            const jumping = Boolean(flashKeyword && flashKeyword === piece.keyword)
            return (
              <button
                key={index}
                type="button"
                className={`outline-keyword-link nodrag nopan${jumping ? ' is-flash' : ''}`}
                data-keyword={piece.keyword}
                style={style}
                title={`关键字超链接 · 跳转到 ${ref.targetLabel}`}
                aria-label={`关键字超链接：跳转到 ${ref.targetLabel}`}
                onPointerDown={(e) => e.stopPropagation()}
                onDoubleClick={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation()
                  onJumpKeyword(piece.keyword!, ref.target)
                }}
              >
                <HighlightText text={piece.text} highlight={highlight} />
              </button>
            )
          }
        }
        return (
          <span key={index} style={style}>
            <HighlightText text={piece.text} highlight={highlight} />
          </span>
        )
      })}
    </>
  )
}

/**
 * 思维导图主题正文（带标题折叠）：
 * - 每个段落独立成行，标题行加粗并在左侧显示折叠三角；
 * - 折叠后隐藏该标题下直到下一个同级/更高级标题前的全部段落，并显示「已折叠 N 行 · 约 M 字」占位条；
 * - 保留原有局部富文本样式与搜索高亮；
 * - 搜索定位到当前主题且命中被折叠内容时，自动展开包含命中的折叠标题。
 */
export function MindOutlineText({
  nodeId,
  outline,
  rich,
  highlight,
  autoExpandQuery,
  nodeTitle,
  headingLinkTargets,
  keywordLinkTargets,
  flashHeadingKey,
  flashKeyword,
}: Props) {
  const toggleMindHeadingFold = useEditorStore((s) => s.toggleMindHeadingFold)
  const expandFoldedHeadings = useEditorStore((s) => s.expandFoldedHeadings)
  const requestLinkJump = useEditorStore((s) => s.requestLinkJump)

  useEffect(() => {
    if (!autoExpandQuery) return
    const keys = foldedHeadingKeysHidingQuery(outline, autoExpandQuery)
    if (keys.length) expandFoldedHeadings(nodeId, keys)
  }, [autoExpandQuery, outline, nodeId, expandFoldedHeadings])

  const jumpKeyword = (keyword: string, target: MindLinkAnchor) => {
    const sourceLabel = nodeTitle ? `${nodeTitle} › 「${keyword}」` : `「${keyword}」`
    requestLinkJump(target, sourceLabel)
  }

  return (
    <div className="mind-outline-text">
      {outline.paragraphs.map((paragraph) => {
        if (paragraph.hidden) return null
        if (paragraph.headingLevel === null) {
          return (
            <div key={paragraph.index} className="outline-line" data-paragraph-index={paragraph.index}>
              <ParagraphContent
                paragraph={paragraph}
                rich={rich}
                highlight={highlight}
                keywordLinks={keywordLinkTargets}
                flashKeyword={flashKeyword}
                onJumpKeyword={jumpKeyword}
              />
            </div>
          )
        }
        const collapsed = paragraph.folded
        const level = paragraph.headingLevel
        const linkMarks = headingLinkTargets?.get(paragraph.key)
        const flashing = Boolean(flashHeadingKey && flashHeadingKey === paragraph.key)
        return (
          <div
            key={paragraph.index}
            className={`outline-line outline-heading outline-level-${level}${collapsed ? ' is-folded' : ''}${
              flashing ? ' is-flash' : ''
            }`}
            data-heading-index={paragraph.index}
            data-heading-key={paragraph.key}
            data-heading-level={level}
          >
            {paragraph.foldable && (
              <button
                type="button"
                className={`outline-fold-btn nodrag nopan${collapsed ? ' is-collapsed' : ''}`}
                aria-label={`${collapsed ? '展开' : '折叠'}标题：${paragraph.trimmed}`}
                aria-expanded={!collapsed}
                title={
                  collapsed
                    ? '展开此标题下的内容'
                    : `折叠此标题下的内容（${foldSummary(paragraph)}）`
                }
                onPointerDown={(e) => e.stopPropagation()}
                onDoubleClick={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation()
                  toggleMindHeadingFold(nodeId, paragraph.key)
                }}
              >
                {CHEVRON}
              </button>
            )}
            <span className="outline-content">
              <ParagraphContent
                paragraph={paragraph}
                rich={rich}
                highlight={highlight}
                keywordLinks={keywordLinkTargets}
                flashKeyword={flashKeyword}
                onJumpKeyword={jumpKeyword}
              />
            </span>
            {linkMarks?.map((mark) => {
              const sourceLabel = nodeTitle ? `${nodeTitle} › ${paragraph.trimmed}` : paragraph.trimmed
              const jump = (target: MindLinkAnchor) => requestLinkJump(target, sourceLabel)
              return (
                <button
                  key={mark.linkId}
                  type="button"
                  className="outline-link-btn nodrag nopan"
                  aria-label={`双向链接：跳转到 ${mark.targetLabel}`}
                  title={`双向链接 · 跳转到 ${mark.targetLabel}`}
                  onPointerDown={(e) => e.stopPropagation()}
                  onDoubleClick={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation()
                    jump(mark.target)
                  }}
                >
                  <Link2 size={11} strokeWidth={2.4} aria-hidden="true" />
                </button>
              )
            })}
            {collapsed && paragraph.foldable && (
              <button
                type="button"
                className="outline-fold-chip nodrag nopan"
                aria-label={`展开已折叠内容：${paragraph.trimmed}`}
                title="点击展开此标题下的内容"
                onPointerDown={(e) => e.stopPropagation()}
                onDoubleClick={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation()
                  toggleMindHeadingFold(nodeId, paragraph.key)
                }}
              >
                <span className="outline-chip-dots">⋯</span>
                {foldSummary(paragraph)}
                <span className="outline-chip-action">展开</span>
              </button>
            )}
          </div>
        )
      })}
    </div>
  )
}
