import type { ReactNode } from 'react'
import { Plus } from 'lucide-react'
import type { MindStructure } from '../types'
import { MIND_THEMES, MIND_THEME_KEYS } from '../lib/mindTheme'
import { useEditorStore } from '../store/editorStore'

const STRUCTURES: { key: MindStructure; label: string }[] = [
  { key: 'both', label: '左右对称' },
  { key: 'right', label: '仅向右' },
]

export function MindPanel() {
  const nodes = useEditorStore((s) => s.nodes)
  const edges = useEditorStore((s) => s.edges)
  const doc = useEditorStore((s) => s.doc)
  const setSelected = useEditorStore((s) => s.setSelected)
  const setMindTheme = useEditorStore((s) => s.setMindTheme)
  const setMindStructure = useEditorStore((s) => s.setMindStructure)
  const addMindChild = useEditorStore((s) => s.addMindChild)

  const theme = doc?.theme || 'classic'
  const structure = doc?.mindStructure || 'both'
  const rootId = nodes.find((n) => !edges.some((e) => e.target === n.id))?.id

  const renderOutline = (id: string, depth: number): ReactNode => {
    const node = nodes.find((n) => n.id === id)
    if (!node) return null
    const children = edges.filter((e) => e.source === id).map((e) => e.target)
    return (
      <div key={id} className="outline-branch">
        <div className="outline-row" style={{ paddingLeft: depth * 13 }}>
          <button className="outline-label" onClick={() => setSelected(id)}>
            {String(node.data.label ?? '')}
          </button>
          <button className="outline-add" title="添加子主题" onClick={() => addMindChild(id)}>
            <Plus size={13} />
          </button>
        </div>
        {children.map((childId) => renderOutline(childId, depth + 1))}
      </div>
    )
  }

  return (
    <div className="panel-content">
      <div className="panel-heading">
        <span>主题配色</span>
        <span className="panel-badge">{MIND_THEMES[theme].label}</span>
      </div>
      <div className="theme-list">
        {MIND_THEME_KEYS.map((key) => (
          <button
            key={key}
            className={`theme-item ${theme === key ? 'active' : ''}`}
            onClick={() => setMindTheme(key)}
          >
            <span className="theme-swatches">
              <i style={{ background: MIND_THEMES[key].root[0] }} />
              <i style={{ background: MIND_THEMES[key].first[0] }} />
              <i style={{ background: MIND_THEMES[key].other[0] }} />
            </span>
            <span>{MIND_THEMES[key].label}</span>
          </button>
        ))}
      </div>

      <div className="panel-heading spaced">
        <span>导图结构</span>
      </div>
      <div className="segmented">
        {STRUCTURES.map((item) => (
          <button
            key={item.key}
            className={structure === item.key ? 'active' : ''}
            onClick={() => setMindStructure(item.key)}
          >
            {item.label}
          </button>
        ))}
      </div>

      <div className="panel-heading spaced">
        <span>大纲</span>
      </div>
      <div className="outline-list">
        {rootId ? renderOutline(rootId, 0) : <p className="panel-hint">暂无节点</p>}
      </div>
      <div className="panel-tip">
        <strong>操作提示</strong>
        <p>选中主题后按 Tab 添加子主题，Enter 添加同级主题；双击主题可编辑文字。</p>
      </div>
    </div>
  )
}
