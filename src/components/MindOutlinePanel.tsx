import { useEffect, useMemo, useRef, useState } from 'react'
import { useReactFlow } from '@xyflow/react'
import { Link2 } from 'lucide-react'
import {
  buildMindOutline,
  foldedKeysHidingIndex,
  type MindOutlineNodeData,
  type OutlineParagraph,
} from '../lib/mindOutline'
import { useEditorStore } from '../store/editorStore'

interface Props {
  nodeId: string
  data: MindOutlineNodeData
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

/**
 * 右侧属性面板「内容大纲」（类似 Word 导航窗格）：
 * - 列出当前主题正文里的全部标题（按 H1/H2/H3 缩进），显示标题数与折叠状态；
 * - 点标题行：展开遮住它的已折叠上级、选中主题、画布居中并高亮正文中对应标题行；
 * - 点行首三角：折叠/展开该标题下的正文（与画布中的折叠状态同步）；
 * - 提供「全部折叠 / 全部展开」。
 */
export function MindOutlinePanel({ nodeId, data }: Props) {
  const toggleMindHeadingFold = useEditorStore((s) => s.toggleMindHeadingFold)
  const expandFoldedHeadings = useEditorStore((s) => s.expandFoldedHeadings)
  const collapseAllMindHeadings = useEditorStore((s) => s.collapseAllMindHeadings)
  const expandAllMindHeadings = useEditorStore((s) => s.expandAllMindHeadings)
  const reactFlow = useReactFlow()

  const [activeIndex, setActiveIndex] = useState<number | null>(null)
  const flashTimers = useRef<number[]>([])

  // 面板卸载（切换主题）时清理高亮计时器
  useEffect(
    () => () => {
      for (const timer of flashTimers.current) window.clearTimeout(timer)
      flashTimers.current = []
    },
    [],
  )

  const outline = useMemo(
    () =>
      buildMindOutline({
        label: data.label,
        headingOverrides: data.headingOverrides,
        foldedHeadings: data.foldedHeadings,
      }),
    [data.label, data.headingOverrides, data.foldedHeadings],
  )
  const headings = outline.headings
  const hasFolded = outline.foldedKeys.length > 0
  const links = useEditorStore((s) => s.links)
  const linkedHeadingKeys = useMemo(() => {
    const keys = new Set<string>()
    for (const link of links) {
      if (link.a.nodeId === nodeId && link.a.headingKey) keys.add(link.a.headingKey)
      if (link.b.nodeId === nodeId && link.b.headingKey) keys.add(link.b.headingKey)
    }
    return keys
  }, [links, nodeId])

  /** 高亮正文中对应标题行（短暂闪烁）；被折叠隐藏时由调用方先展开 */
  const flashHeadingLine = (paragraphIndex: number) => {
    for (const timer of flashTimers.current) window.clearTimeout(timer)
    flashTimers.current = []
    const run = () => {
      const wrapper = Array.from(document.querySelectorAll<HTMLElement>('.react-flow__node')).find(
        (el) => el.getAttribute('data-id') === nodeId,
      )
      const line = wrapper?.querySelector<HTMLElement>(
        `.outline-heading[data-heading-index="${paragraphIndex}"]`,
      )
      if (!line) return
      line.classList.remove('is-flash')
      // 触发重放动画
      void line.offsetWidth
      line.classList.add('is-flash')
      const timer = window.setTimeout(() => line.classList.remove('is-flash'), 1600)
      flashTimers.current.push(timer)
    }
    // 等待可能的展开渲染完成
    const timer = window.setTimeout(run, 60)
    flashTimers.current.push(timer)
  }

  /** 点击大纲标题：展开被折叠的上级（若被遮住）→ 选中主题 → 画布定位 → 闪烁正文标题行 */
  const locateHeading = (paragraph: OutlineParagraph) => {
    setActiveIndex(paragraph.index)
    const hiddenBy = foldedKeysHidingIndex(outline, paragraph.index)
    if (hiddenBy.length) expandFoldedHeadings(nodeId, hiddenBy)
    const state = useEditorStore.getState()
    state.setSelected(nodeId)
    const node = state.nodes.find((n) => n.id === nodeId)
    if (node) {
      const width = node.measured?.width ?? 160
      const height = node.measured?.height ?? 60
      const zoom = Math.max(reactFlow.getZoom(), 0.7)
      void reactFlow.setCenter(node.position.x + width / 2, node.position.y + height / 2, {
        zoom,
        duration: 260,
      })
    }
    flashHeadingLine(paragraph.index)
  }

  return (
    <section className="mo-panel" aria-label="内容大纲">
      <div className="mo-head">
        <span className="mo-head-title">内容大纲</span>
        <span className="mo-count">{headings.length} 个标题</span>
      </div>

      {headings.length === 0 ? (
        <div className="mo-empty">
          当前主题正文还没有识别到标题。
          <br />
          以「7 包」「1.1 概述」「一、背景」等编号开头的行会自动成为标题；也可以双击主题选中文字，在悬浮工具栏「标题」里手动设置。
        </div>
      ) : (
        <>
          <div className="mo-actions">
            <button
              type="button"
              disabled={!outline.hasFoldable}
              title="折叠所有标题下的内容（最外层标题）"
              onClick={() => collapseAllMindHeadings(nodeId)}
            >
              全部折叠
            </button>
            <button
              type="button"
              disabled={!hasFolded}
              title="展开主题内所有已折叠的标题"
              onClick={() => expandAllMindHeadings(nodeId)}
            >
              全部展开
            </button>
          </div>
          <div className="mo-list" role="tree" aria-label="当前主题内容大纲">
            {headings.map((heading) => {
              const level = heading.headingLevel ?? 1
              const folded = heading.folded
              return (
                <div
                  key={heading.key}
                  className={`mo-row mo-level-${level}${heading.hidden ? ' is-veiled' : ''}${
                    activeIndex === heading.index ? ' is-active' : ''
                  }${folded ? ' is-folded' : ''}`}
                  role="treeitem"
                  aria-level={level}
                  aria-expanded={heading.foldable ? !folded : undefined}
                  aria-selected={activeIndex === heading.index}
                  style={{ paddingLeft: 2 + (level - 1) * 14 }}
                  onClick={() => locateHeading(heading)}
                >
                  {heading.foldable ? (
                    <button
                      type="button"
                      className={`mo-toggle${folded ? ' is-collapsed' : ''}`}
                      aria-label={`${folded ? '展开' : '折叠'}标题：${heading.trimmed}`}
                      aria-expanded={!folded}
                      title={folded ? '展开此标题下的内容' : '折叠此标题下的内容'}
                      onClick={(e) => {
                        e.stopPropagation()
                        toggleMindHeadingFold(nodeId, heading.key)
                      }}
                    >
                      {CHEVRON}
                    </button>
                  ) : (
                    <span className="mo-toggle-gap" aria-hidden="true" />
                  )}
                  <span className={`mo-tag mo-tag-${level}`}>{`H${level}`}</span>
                  <span className="mo-title" title={heading.trimmed}>
                    {heading.trimmed}
                  </span>
                  {linkedHeadingKeys.has(heading.key) && (
                    <span
                      className="mo-link-mark"
                      title="此标题有双向链接"
                      aria-label="此标题有双向链接"
                    >
                      <Link2 size={10} strokeWidth={2.4} aria-hidden="true" />
                    </span>
                  )}
                  {folded && (
                    <span className="mo-folded-tag" title="该标题下的内容处于折叠状态">
                      {heading.foldLineCount} 行
                    </span>
                  )}
                  {heading.hidden && (
                    <span className="mo-veiled-tag" title="被上级折叠标题遮住，点击可展开并定位">
                      已隐藏
                    </span>
                  )}
                </div>
              )
            })}
          </div>
          <div className="mo-tip">
            点标题可定位并高亮正文中的对应行；点行首三角折叠/展开该标题下的内容。
          </div>
        </>
      )}
    </section>
  )
}
