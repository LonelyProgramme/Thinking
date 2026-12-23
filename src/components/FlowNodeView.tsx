import { Handle, NodeResizer, Position, type NodeProps } from '@xyflow/react'
import type { FlowNodeType } from '../types'
import { SHAPE_MAP } from '../lib/shapes'
import { useEditorStore } from '../store/editorStore'
import { ShapeGlyph } from './ShapeGlyph'
import { InlineEditor } from './InlineEditor'
import { RichText } from './RichText'

export function FlowNodeView({ id, data, selected }: NodeProps<FlowNodeType>) {
  const editing = useEditorStore((s) => s.editingNodeId === id)
  const setEditingNode = useEditorStore((s) => s.setEditingNode)
  const commit = useEditorStore((s) => s.commit)
  const def = SHAPE_MAP[data.shape] || SHAPE_MAP.process

  return (
    <div
      className={`flow-node shape-${data.shape} ${selected ? 'is-selected' : ''}`}
      onDoubleClick={(e) => {
        e.stopPropagation()
        setEditingNode(id)
      }}
    >
      <NodeResizer
        isVisible={selected}
        minWidth={56}
        minHeight={36}
        lineClassName="node-resize-line"
        handleClassName="node-resize-handle"
        onResizeStart={() => commit()}
      />
      <ShapeGlyph
        className="flow-node-shape"
        shape={data.shape}
        fill={data.fill}
        stroke={data.stroke}
        strokeWidth={data.strokeWidth}
        dashed={data.dashed}
        stretch
      />
      <div
        className="flow-node-label"
        style={{
          color: data.color,
          fontSize: data.fontSize,
          fontWeight: data.bold ? 700 : 400,
          textAlign: data.align,
          justifyContent:
            data.align === 'left' ? 'flex-start' : data.align === 'right' ? 'flex-end' : 'center',
          padding: def.padding,
        }}
      >
        {editing ? (
          <InlineEditor id={id} initial={data.label} rich={data.rich} />
        ) : (
          <RichText label={data.label} rich={data.rich} />
        )}
      </div>
      <Handle type="target" position={Position.Top} id="top-target" className="node-handle" />
      <Handle type="source" position={Position.Bottom} id="bottom-source" className="node-handle" />
      <Handle type="target" position={Position.Left} id="left-target" className="node-handle" />
      <Handle type="source" position={Position.Right} id="right-source" className="node-handle" />
    </div>
  )
}
