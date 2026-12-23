import { useRef, type PointerEvent as ReactPointerEvent } from 'react'
import { Handle, Position, useReactFlow, type NodeProps } from '@xyflow/react'
import type { MindNodeType } from '../types'
import { clampMindNodeWidth } from '../lib/mindSizing'
import { useEditorStore } from '../store/editorStore'
import { InlineEditor } from './InlineEditor'
import { RichText } from './RichText'

interface WidthDragState {
  pointerId: number
  startX: number
  startWidth: number
  anchor: 'left' | 'right'
  moved: boolean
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
  const reactFlow = useReactFlow()

  const rootRef = useRef<HTMLDivElement>(null)
  const dragRef = useRef<WidthDragState | null>(null)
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

  return (
    <div
      ref={rootRef}
      className={`mind-node level-${level} side-${data.side || 'right'} ${selected ? 'is-selected' : ''} ${
        customWidth != null ? 'has-width' : ''
      }`}
      style={customWidth != null ? { width: customWidth } : undefined}
      onDoubleClick={(e) => {
        e.stopPropagation()
        setEditingNode(id)
      }}
    >
      <Handle type="source" position={Position.Left} id="left-source" className="mind-handle" />
      <Handle type="target" position={Position.Left} id="left-target" className="mind-handle" />
      <Handle type="source" position={Position.Right} id="right-source" className="mind-handle" />
      <Handle type="target" position={Position.Right} id="right-target" className="mind-handle" />
      <div
        className="mind-node-body"
        style={{
          background: data.fill,
          color: data.color,
          borderColor: data.stroke,
          fontSize: data.fontSize,
          textAlign: data.textAlign ?? 'left',
        }}
      >
        {editing ? (
          <InlineEditor id={id} initial={data.label} rich={data.rich} />
        ) : (
          <RichText label={data.label} rich={data.rich} />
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
    </div>
  )
}
