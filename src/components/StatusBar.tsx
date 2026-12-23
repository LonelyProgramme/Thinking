import { Maximize2, Minus, Plus } from 'lucide-react'
import { useViewport } from '@xyflow/react'
import { useEditorStore } from '../store/editorStore'

interface Props {
  onFit: () => void
  onZoomIn: () => void
  onZoomOut: () => void
}

export function StatusBar({ onFit, onZoomIn, onZoomOut }: Props) {
  const { zoom } = useViewport()
  const nodeCount = useEditorStore((s) => s.nodes.length)
  const edgeCount = useEditorStore((s) => s.edges.length)
  const doc = useEditorStore((s) => s.doc)

  return (
    <footer className="status-bar">
      <span className="status-type">{doc?.type === 'mind' ? '思维导图' : '流程图'}</span>
      <span>{nodeCount} 个节点</span>
      <span>{edgeCount} 条连线</span>
      <span className="status-spacer" />
      <button className="icon-btn sm" onClick={onZoomOut} title="缩小">
        <Minus size={14} />
      </button>
      <button className="zoom-value" onClick={onFit} title="适应画布">
        {Math.round(zoom * 100)}%
      </button>
      <button className="icon-btn sm" onClick={onZoomIn} title="放大">
        <Plus size={14} />
      </button>
      <button className="icon-btn sm" onClick={onFit} title="适应画布">
        <Maximize2 size={14} />
      </button>
    </footer>
  )
}
