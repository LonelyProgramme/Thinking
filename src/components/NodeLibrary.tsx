import { SHAPE_CATEGORIES, SHAPE_DEFS } from '../lib/shapes'
import type { NodeShape } from '../types'
import { ShapeGlyph } from './ShapeGlyph'

interface Props {
  onQuickAdd: (shape: NodeShape) => void
}

export function NodeLibrary({ onQuickAdd }: Props) {
  return (
    <div className="panel-content">
      {SHAPE_CATEGORIES.map((cat) => {
        const defs = SHAPE_DEFS.filter((s) => s.category === cat.key)
        return (
          <div key={cat.key} className="shape-category">
            <div className="panel-heading">
              <span>{cat.label}</span>
              <span className="panel-badge">{defs.length}</span>
            </div>
            <div className="shape-grid">
              {defs.map((def) => (
                <button
                  key={def.key}
                  className="shape-item"
                  draggable
                  onDragStart={(e) => {
                    e.dataTransfer.setData('application/reactflow', def.key)
                    e.dataTransfer.effectAllowed = 'move'
                  }}
                  onClick={() => onQuickAdd(def.key)}
                  title={`添加${def.label}`}
                >
                  <span className="shape-preview">
                    <ShapeGlyph shape={def.key} stroke="#64748b" strokeWidth={5} fill="#ffffff" />
                  </span>
                  <span className="shape-label">{def.label}</span>
                </button>
              ))}
            </div>
          </div>
        )
      })}
      <div className="panel-tip">
        <strong>操作提示</strong>
        <p>拖拽图形到画布或点击添加；双击图形编辑文字；选中后拖动边角可缩放。</p>
      </div>
    </div>
  )
}
