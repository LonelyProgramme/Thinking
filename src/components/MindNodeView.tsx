import { useEffect, useMemo, useRef, useState, type DragEvent as ReactDragEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { createPortal } from 'react-dom'
import { Handle, Position, useReactFlow, type NodeProps } from '@xyflow/react'
import { Link2, Search } from 'lucide-react'
import type { MindLinkAnchor, MindNodeType } from '../types'
import type { MindDropPosition } from '../lib/mindMove'
import { buildMindOutline } from '../lib/mindOutline'
import { anchorQuickLabel, shortNodeTitle, type LinkTargetRef } from '../lib/mindLinks'
import { clampMindNodeWidth } from '../lib/mindSizing'
import { getMindBlocks } from '../lib/mindBlocks'
import { prepareImageFile } from '../lib/mindImage'
import { useEditorStore } from '../store/editorStore'
import { useSearchStore } from '../store/searchStore'
import { InlineEditor } from './InlineEditor'
import { MindBlocks } from './MindBlocks'
import { MindOutlineText } from './MindOutlineText'

interface WidthDragState {
  pointerId: number
  startX: number
  startWidth: number
  anchor: 'left' | 'right'
  moved: boolean
}

interface DropHint {
  targetId: string
  position: MindDropPosition
  kind: 'line' | 'box'
  left: number
  top: number
  width: number
  height: number
}

interface ReorderDragState {
  pointerId: number
  startX: number
  startY: number
  active: boolean
  hint: DropHint | null
  cleanup: () => void
}

/** 找到指针下方的其他主题，给出插入位置指示（同级前 / 后，中心主题显示外框表示成为一级分支） */
function findDropHint(selfId: string, x: number, y: number): DropHint | null {
  const wrappers = Array.from(document.querySelectorAll<HTMLElement>('.react-flow__node[data-id]'))
  let best: { wrapper: HTMLElement; rect: DOMRect; dist: number } | null = null
  for (const wrapper of wrappers) {
    const id = wrapper.getAttribute('data-id')
    if (!id || id === selfId) continue
    if (!wrapper.querySelector('.mind-node')) continue
    const rect = wrapper.getBoundingClientRect()
    const tol = 10
    if (x < rect.left - tol || x > rect.right + tol || y < rect.top - tol || y > rect.bottom + tol) continue
    const dist = Math.hypot(x - (rect.left + rect.width / 2), y - (rect.top + rect.height / 2))
    if (!best || dist < best.dist) best = { wrapper, rect, dist }
  }
  if (!best) return null
  const hit = best
  const targetEl = hit.wrapper.querySelector<HTMLElement>('.mind-node')
  const isRoot = Boolean(targetEl?.classList.contains('level-0'))
  const position: MindDropPosition = y < hit.rect.top + hit.rect.height / 2 ? 'before' : 'after'
  const targetId = hit.wrapper.getAttribute('data-id') || ''
  if (isRoot) {
    return {
      targetId,
      position,
      kind: 'box',
      left: hit.rect.left - 4,
      top: hit.rect.top - 4,
      width: hit.rect.width + 8,
      height: hit.rect.height + 8,
    }
  }
  return {
    targetId,
    position,
    kind: 'line',
    left: hit.rect.left,
    top: position === 'before' ? hit.rect.top - 5 : hit.rect.bottom + 1,
    width: hit.rect.width,
    height: 3,
  }
}

export function MindNodeView({ id, data, selected }: NodeProps<MindNodeType>) {
  const level = data.level ?? 0
  const editing = useEditorStore((s) => s.editingNodeId === id)
  const setEditingNode = useEditorStore((s) => s.setEditingNode)
  const toggle = useEditorStore((s) => s.toggleMindNode)
  const hasChildren = useEditorStore((s) => s.edges.some((e) => e.source === id))
  const commit = useEditorStore((s) => s.commit)
  const resizeMindNodeWidth = useEditorStore((s) => s.resizeMindNodeWidth)
  const finishMindResize = useEditorStore((s) => s.finishMindResize)
  const addMindImageBlock = useEditorStore((s) => s.addMindImageBlock)
  const moveMindNode = useEditorStore((s) => s.moveMindNode)
  const collapseAllMindHeadings = useEditorStore((s) => s.collapseAllMindHeadings)
  const expandAllMindHeadings = useEditorStore((s) => s.expandAllMindHeadings)
  const links = useEditorStore((s) => s.links)
  const requestLinkJump = useEditorStore((s) => s.requestLinkJump)
  const linkFlash = useEditorStore((s) => s.linkFlash)
  const docType = useEditorStore((s) => s.doc?.type)
  const searchHighlight = useSearchStore((s) => (s.open && s.hitIds.includes(id) ? s.query : ''))
  const isSearchCurrent = useSearchStore((s) => s.open && s.activeNodeId === id)
  const openSearch = useSearchStore((s) => s.openSearch)
  const reactFlow = useReactFlow()

  const rootRef = useRef<HTMLDivElement>(null)
  const dragRef = useRef<WidthDragState | null>(null)
  const reorderRef = useRef<ReorderDragState | null>(null)
  const [dropActive, setDropActive] = useState(false)
  const [reordering, setReordering] = useState(false)
  const [dragShift, setDragShift] = useState<{ dx: number; dy: number } | null>(null)
  const [dropHint, setDropHint] = useState<DropHint | null>(null)

  // 组件卸载时解绑拖拽监听
  useEffect(() => () => reorderRef.current?.cleanup(), [])
  const blocks = getMindBlocks(data)
  const hasBlocks = blocks.length > 0
  const hasText = Boolean(data.label)
  const isSearchHit = searchHighlight !== ''
  const outline = useMemo(
    () =>
      buildMindOutline({
        label: data.label,
        headingOverrides: data.headingOverrides,
        foldedHeadings: data.foldedHeadings,
      }),
    [data.label, data.headingOverrides, data.foldedHeadings],
  )
  const hasOutlineFold = outline.hasFoldable
  const hasFoldedHeading = outline.foldedKeys.length > 0
  const nodeTitle = useMemo(() => shortNodeTitle(data.label, 14), [data.label])
  const nodeSourceLabel = useMemo(() => shortNodeTitle(data.label, 18), [data.label])
  // 本主题标题 / 关键字 / 主题级锚点上挂的双向链接（用于渲染链环、关键字链接与关联胶囊）
  const linkMarkers = useMemo(() => {
    const headingMap = new Map<string, LinkTargetRef[]>()
    const keywordMap = new Map<string, LinkTargetRef[]>()
    const nodeTargets: LinkTargetRef[] = []
    for (const link of links) {
      const pairs: Array<[MindLinkAnchor, MindLinkAnchor]> = [
        [link.a, link.b],
        [link.b, link.a],
      ]
      for (const [self, other] of pairs) {
        if (self.nodeId !== id) continue
        const ref: LinkTargetRef = {
          linkId: link.id,
          target: other,
          targetLabel: anchorQuickLabel(other),
        }
        const keyword = self.keyword?.trim()
        if (keyword) {
          const list = keywordMap.get(keyword) ?? []
          list.push(ref)
          keywordMap.set(keyword, list)
        } else if (self.headingKey) {
          const list = headingMap.get(self.headingKey) ?? []
          list.push(ref)
          headingMap.set(self.headingKey, list)
        } else {
          nodeTargets.push(ref)
        }
      }
    }
    return { headingMap, keywordMap, nodeTargets }
  }, [links, id])
  const flashHere = linkFlash?.nodeId === id ? linkFlash : null
  const nodeFlash = Boolean(flashHere && !flashHere.headingKey && !flashHere.keyword)
  const sizingNode = { data: { ...data, level } }
  // 手动宽度不低于内容实际宽度（不换行宽度），上限不限
  const customWidth =
    typeof data.width === 'number' ? clampMindNodeWidth(sizingNode, data.width) : undefined
  const isLeftSide = data.side === 'left'

  // ---- 拖拽主题边缘调节宽度（只改宽度，不改层级结构） ----
  const onResizeStart = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    e.stopPropagation()
    e.preventDefault()
    const el = rootRef.current
    if (!el) return
    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startWidth: el.offsetWidth,
      // 左侧主题手柄在左边缘，保持右边界不动；其余保持左边界不动
      anchor: isLeftSide ? 'right' : 'left',
      moved: false,
    }
    e.currentTarget.setPointerCapture(e.pointerId)
  }

  const onResizeMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== e.pointerId) return
    e.stopPropagation()
    const dx = (e.clientX - drag.startX) / (reactFlow.getZoom() || 1)
    // 左侧主题向左拖变宽；右侧及中心主题向右拖变宽；最窄只能到内容实际宽度
    const next = clampMindNodeWidth(sizingNode, drag.startWidth + (isLeftSide ? -dx : dx))
    if (!drag.moved) {
      if (Math.abs(e.clientX - drag.startX) < 2) return
      drag.moved = true
      commit()
    }
    resizeMindNodeWidth(id, next, drag.anchor)
  }

  const onResizeEnd = (e: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== e.pointerId) return
    e.stopPropagation()
    dragRef.current = null
    try {
      e.currentTarget.releasePointerCapture(e.pointerId)
    } catch {
      /* 指针已释放时忽略 */
    }
    if (drag.moved) finishMindResize()
  }

  // ---- 拖入图片文件：作为图片块插入当前主题 ----
  const hasFileDrag = (e: ReactDragEvent<HTMLDivElement>) => {
    const types = e.dataTransfer?.types
    return !!types && Array.from(types).includes('Files')
  }

  const onDragOver = (e: ReactDragEvent<HTMLDivElement>) => {
    if (!hasFileDrag(e)) return
    e.preventDefault()
    e.stopPropagation()
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy'
    if (!dropActive) setDropActive(true)
  }

  const onDragLeave = (e: ReactDragEvent<HTMLDivElement>) => {
    const next = e.relatedTarget as Node | null
    if (next && e.currentTarget.contains(next)) return
    setDropActive(false)
  }

  const onDrop = (e: ReactDragEvent<HTMLDivElement>) => {
    if (!hasFileDrag(e)) return
    e.preventDefault()
    e.stopPropagation()
    setDropActive(false)
    if (docType !== 'mind') return
    const files = Array.from(e.dataTransfer?.files ?? []).filter((file) => file.type.startsWith('image/'))
    if (!files.length) return
    void (async () => {
      for (const file of files) {
        try {
          const prepared = await prepareImageFile(file)
          addMindImageBlock(id, {
            src: prepared.src,
            name: prepared.name,
            width: prepared.width,
            height: prepared.height,
          })
        } catch {
          /* 忽略无法解析的图片文件 */
        }
      }
    })()
  }

  // ---- 拖拽主题调整顺序：拖到其他主题上方 / 下方插入（同级重排或跨父移动） ----
  const onReorderStart = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || docType !== 'mind' || level === 0 || editing) return
    // 按钮、输入框、内容块、宽度手柄等交互区域不触发拖拽排序
    const target = e.target as HTMLElement | null
    if (
      target?.closest(
        '.nodrag, button, input, textarea, select, .mind-block, .mind-width-handle, .mind-toggle, [contenteditable="true"]',
      )
    ) {
      return
    }
    if (reorderRef.current) return
    const state: ReorderDragState = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      active: false,
      hint: null,
      cleanup: () => {},
    }
    const zoom = reactFlow.getZoom() || 1

    const onMove = (ev: PointerEvent) => {
      if (ev.pointerId !== state.pointerId) return
      if (!state.active) {
        if (Math.hypot(ev.clientX - state.startX, ev.clientY - state.startY) < 5) return
        state.active = true
        setReordering(true)
        window.getSelection()?.removeAllRanges()
        const wrapper = rootRef.current?.closest<HTMLElement>('.react-flow__node')
        if (wrapper) wrapper.style.zIndex = '1000'
        try {
          rootRef.current?.setPointerCapture(ev.pointerId)
        } catch {
          /* 指针已释放时忽略 */
        }
      }
      ev.preventDefault()
      setDragShift({
        dx: (ev.clientX - state.startX) / zoom,
        dy: (ev.clientY - state.startY) / zoom,
      })
      const hint = findDropHint(id, ev.clientX, ev.clientY)
      state.hint = hint
      setDropHint(hint)
    }

    const finish = (ev: PointerEvent) => {
      if (ev.pointerId !== state.pointerId) return
      state.cleanup()
      if (!state.active) return
      try {
        rootRef.current?.releasePointerCapture(ev.pointerId)
      } catch {
        /* 指针已释放时忽略 */
      }
      const wrapper = rootRef.current?.closest<HTMLElement>('.react-flow__node')
      if (wrapper) wrapper.style.zIndex = ''
      setReordering(false)
      setDragShift(null)
      setDropHint(null)
      // pointercancel 视为放弃本次拖拽，不落位
      const hint = ev.type === 'pointercancel' ? null : state.hint
      if (hint) moveMindNode(id, hint.targetId, hint.position)
    }

    const cleanup = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', finish)
      window.removeEventListener('pointercancel', finish)
      if (reorderRef.current === state) reorderRef.current = null
    }
    state.cleanup = cleanup
    reorderRef.current = state
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', finish)
    window.addEventListener('pointercancel', finish)
  }

  return (
    <div
      ref={rootRef}
      className={`mind-node nopan level-${level} side-${data.side || 'right'} ${selected ? 'is-selected' : ''} ${
        customWidth != null ? 'has-width' : ''
      } ${hasBlocks ? 'has-blocks' : ''} ${dropActive ? 'is-drop-target' : ''} ${
        reordering ? 'is-reordering' : ''
      } ${isSearchHit ? 'is-search-hit' : ''} ${isSearchCurrent ? 'is-search-current' : ''}`}
      style={{
        ...(customWidth != null ? { width: customWidth } : {}),
        ...(dragShift ? { transform: `translate(${dragShift.dx}px, ${dragShift.dy}px)` } : {}),
      }}
      onPointerDown={onReorderStart}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      onDoubleClick={(e) => {
        e.stopPropagation()
        setEditingNode(id)
      }}
    >
      <Handle type="source" position={Position.Left} id="left-source" className="mind-handle" />
      <Handle type="target" position={Position.Left} id="left-target" className="mind-handle" />
      <Handle type="source" position={Position.Right} id="right-source" className="mind-handle" />
      <Handle type="target" position={Position.Right} id="right-target" className="mind-handle" />
      {!editing && hasOutlineFold && (
        <div
          className="mind-outline-quick nodrag nopan"
          onPointerDown={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            aria-label="全部折叠标题"
            title="折叠本主题所有标题下的内容"
            onClick={(e) => {
              e.stopPropagation()
              collapseAllMindHeadings(id)
            }}
          >
            全部折叠
          </button>
          <button
            type="button"
            aria-label="全部展开标题"
            title="展开本主题所有标题下的内容"
            disabled={!hasFoldedHeading}
            onClick={(e) => {
              e.stopPropagation()
              expandAllMindHeadings(id)
            }}
          >
            全部展开
          </button>
        </div>
      )}
      {data.searchEnabled === true && (
        <button
          type="button"
          className="mind-search-badge nodrag nopan"
          title="搜索此分支（只搜索这个主题及其子主题）Ctrl+F"
          aria-label="搜索此分支"
          onPointerDown={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation()
            openSearch({ scopeId: id, includeChildren: true })
          }}
        >
          <Search size={11} />
        </button>
      )}
      <div
        className={`mind-node-body${nodeFlash ? ' is-link-flash' : ''}`}
        style={{
          background: data.fill,
          color: data.color,
          borderColor: data.stroke,
          fontSize: data.fontSize,
          textAlign: data.textAlign ?? 'left',
        }}
      >
        {editing ? (
          <InlineEditor
            id={id}
            initial={data.label}
            rich={data.rich}
            headingOverrides={data.headingOverrides}
            foldedHeadings={data.foldedHeadings}
          />
        ) : hasText || !hasBlocks ? (
          <MindOutlineText
            nodeId={id}
            outline={outline}
            rich={data.rich}
            highlight={isSearchHit ? searchHighlight : undefined}
            autoExpandQuery={isSearchCurrent ? searchHighlight : undefined}
            nodeTitle={nodeTitle}
            headingLinkTargets={linkMarkers.headingMap}
            keywordLinkTargets={linkMarkers.keywordMap}
            flashHeadingKey={flashHere?.headingKey}
            flashKeyword={flashHere?.keyword}
          />
        ) : null}
        {hasBlocks && (
          <MindBlocks
            nodeId={id}
            blocks={blocks}
            hasText={hasText || editing}
            highlight={isSearchHit ? searchHighlight : undefined}
          />
        )}
        {!editing && linkMarkers.nodeTargets.length > 0 && (
          <div className="mind-node-links nodrag nopan">
            {linkMarkers.nodeTargets.map((ref) => (
              <button
                key={ref.linkId}
                type="button"
                className="mind-link-chip"
                title={`双向链接 · 跳转到 ${ref.targetLabel}`}
                aria-label={`双向链接：跳转到 ${ref.targetLabel}`}
                onPointerDown={(e) => e.stopPropagation()}
                onDoubleClick={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation()
                  requestLinkJump(ref.target, nodeSourceLabel)
                }}
              >
                <Link2 size={10} strokeWidth={2.4} aria-hidden="true" />
                <span>{ref.targetLabel}</span>
              </button>
            ))}
          </div>
        )}
      </div>
      {selected && !editing && (
        <div
          className="mind-width-handle nodrag nopan"
          title="拖动调节主题宽度（按层级生效，同层级主题一起变化；右侧属性面板也可输入精确宽度）"
          onPointerDown={onResizeStart}
          onPointerMove={onResizeMove}
          onPointerUp={onResizeEnd}
          onPointerCancel={onResizeEnd}
          onDoubleClick={(e) => e.stopPropagation()}
        />
      )}
      {(hasChildren || data.collapsed) && (
        <button
          className="mind-toggle nodrag"
          title={data.collapsed ? '展开分支' : '折叠分支'}
          onClick={(e) => {
            e.stopPropagation()
            toggle(id)
          }}
        >
          {data.collapsed ? '+' : '−'}
        </button>
      )}
      {reordering &&
        dropHint &&
        createPortal(
          <div
            className={dropHint.kind === 'line' ? 'mind-drop-line' : 'mind-drop-box'}
            style={{
              left: dropHint.left,
              top: dropHint.top,
              width: dropHint.width,
              height: dropHint.height,
            }}
          />,
          document.body,
        )}
    </div>
  )
}
