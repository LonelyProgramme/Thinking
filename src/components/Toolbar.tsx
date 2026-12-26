import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignHorizontalDistributeCenter,
  AlignStartHorizontal,
  AlignStartVertical,
  AlignVerticalDistributeCenter,
  ArrowLeft,
  Download,
  FileJson,
  FileUp,
  GitBranch,
  Image as ImageIcon,
  LayoutGrid,
  Magnet,
  Redo2,
  Search,
  Trash2,
  Undo2,
  Workflow,
} from 'lucide-react'
import type { LayoutDirection } from '../lib/layout'
import { formatTime } from '../lib/format'
import { useEditorStore, type AlignType } from '../store/editorStore'
import { useSearchStore } from '../store/searchStore'
import { KeywordLinkControl } from './KeywordLinkControl'

interface Props {
  onBack: () => void
  onExportPNG: () => void
  onExportSVG: () => void
  onExportJSON: () => void
  onExportXMind: () => void
  onImportXMind: () => void
  onAutoLayout: () => void
  direction: LayoutDirection
  onDirectionChange: (d: LayoutDirection) => void
  snapGrid: boolean
  onToggleSnap: () => void
}

interface AlignButton {
  type: AlignType
  title: string
  icon: JSX.Element
  min: number
}

const ALIGN_BUTTONS: AlignButton[] = [
  { type: 'left', title: '左对齐', icon: <AlignStartVertical size={17} />, min: 2 },
  { type: 'hcenter', title: '水平居中', icon: <AlignCenterVertical size={17} />, min: 2 },
  { type: 'right', title: '右对齐', icon: <AlignEndVertical size={17} />, min: 2 },
  { type: 'top', title: '顶对齐', icon: <AlignStartHorizontal size={17} />, min: 2 },
  { type: 'vcenter', title: '垂直居中', icon: <AlignCenterHorizontal size={17} />, min: 2 },
  { type: 'bottom', title: '底对齐', icon: <AlignEndHorizontal size={17} />, min: 2 },
  { type: 'distributeH', title: '水平等距分布', icon: <AlignHorizontalDistributeCenter size={17} />, min: 3 },
  { type: 'distributeV', title: '垂直等距分布', icon: <AlignVerticalDistributeCenter size={17} />, min: 3 },
]

export function Toolbar({
  onBack,
  onExportPNG,
  onExportSVG,
  onExportJSON,
  onExportXMind,
  onImportXMind,
  onAutoLayout,
  direction,
  onDirectionChange,
  snapGrid,
  onToggleSnap,
}: Props) {
  const doc = useEditorStore((s) => s.doc)
  const dirty = useEditorStore((s) => s.dirty)
  const savedAt = useEditorStore((s) => s.savedAt)
  const canUndo = useEditorStore((s) => s.past.length > 0)
  const canRedo = useEditorStore((s) => s.future.length > 0)
  const nodes = useEditorStore((s) => s.nodes)
  const edges = useEditorStore((s) => s.edges)
  const selectedNodeId = useEditorStore((s) => s.selectedNodeId)
  const selectedEdgeId = useEditorStore((s) => s.selectedEdgeId)
  const setTitle = useEditorStore((s) => s.setTitle)
  const undo = useEditorStore((s) => s.undo)
  const redo = useEditorStore((s) => s.redo)
  const alignNodes = useEditorStore((s) => s.alignNodes)
  const deleteSelected = useEditorStore((s) => s.deleteSelected)
  const addMindChild = useEditorStore((s) => s.addMindChild)
  const setMindStructure = useEditorStore((s) => s.setMindStructure)
  const openSearch = useSearchStore((s) => s.openSearch)
  const searchOpen = useSearchStore((s) => s.open)

  const isMind = doc?.type === 'mind'
  const structure = doc?.mindStructure || 'both'
  const selectedCount = nodes.filter((n) => n.selected || n.id === selectedNodeId).length
  const rootId = nodes.find((n) => !edges.some((e) => e.target === n.id))?.id
  const targetId = selectedNodeId || rootId
  const canDelete = Boolean(selectedNodeId || selectedEdgeId) || selectedCount > 0

  return (
    <header className="toolbar">
      <div className="toolbar-left">
        <button className="icon-btn" onClick={onBack} title="返回首页">
          <ArrowLeft size={18} />
        </button>
        <div className="title-wrap">
          <input
            className="title-input"
            value={doc?.title || ''}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="未命名文档"
          />
          <span className={`save-status ${dirty ? 'dirty' : ''}`}>
            {dirty ? '未保存' : savedAt ? `已保存 ${formatTime(savedAt)}` : ''}
          </span>
        </div>
        {isMind && <KeywordLinkControl />}
      </div>

      <div className="toolbar-center">
        <button className="icon-btn" onClick={undo} disabled={!canUndo} title="撤销 Ctrl+Z">
          <Undo2 size={17} />
        </button>
        <button className="icon-btn" onClick={redo} disabled={!canRedo} title="重做 Ctrl+Shift+Z">
          <Redo2 size={17} />
        </button>
        <span className="toolbar-divider" />

        {!isMind && selectedCount >= 2 && (
          <>
            {ALIGN_BUTTONS.map((btn) => (
              <button
                key={btn.type}
                className="icon-btn"
                onClick={() => alignNodes(btn.type)}
                disabled={selectedCount < btn.min}
                title={btn.title}
              >
                {btn.icon}
              </button>
            ))}
            <span className="toolbar-divider" />
          </>
        )}

        <button className="text-btn" onClick={onAutoLayout} title="按连线关系自动排列">
          <LayoutGrid size={16} /> 自动布局
        </button>

        {!isMind && (
          <>
            <select
              className="direction-select"
              value={direction}
              onChange={(e) => onDirectionChange(e.target.value as LayoutDirection)}
              title="布局方向"
            >
              <option value="TB">自上而下</option>
              <option value="LR">从左到右</option>
              <option value="BT">自下而上</option>
              <option value="RL">从右到左</option>
            </select>
            <button
              className={`icon-btn ${snapGrid ? 'active' : ''}`}
              onClick={onToggleSnap}
              title={snapGrid ? '网格吸附：开' : '网格吸附：关'}
            >
              <Magnet size={17} />
            </button>
          </>
        )}

        {isMind && (
          <>
            <span className="toolbar-divider" />
            <button
              className={`icon-btn toolbar-search-btn ${searchOpen ? 'active' : ''}`}
              onClick={() => openSearch()}
              title="搜索主题与内容块 Ctrl+F（选中已开启分支搜索的主题时默认只搜该分支）"
              aria-label="搜索主题内容"
            >
              <Search size={17} />
            </button>
            <div className="segmented segmented-toolbar">
              <button
                className={structure === 'both' ? 'active' : ''}
                onClick={() => setMindStructure('both')}
              >
                双向
              </button>
              <button
                className={structure === 'right' ? 'active' : ''}
                onClick={() => setMindStructure('right')}
              >
                向右
              </button>
            </div>
            {targetId && (
              <button
                className="text-btn"
                onClick={() => addMindChild(targetId)}
                title="添加子主题 Tab"
              >
                <GitBranch size={16} /> 子主题
              </button>
            )}
          </>
        )}
      </div>

      <div className="toolbar-right">
        <button
          className="text-btn"
          onClick={onImportXMind}
          title="导入 XMind 文件（.xmind），保存当前文档后作为新文档打开"
        >
          <FileUp size={16} /> 导入 XMind
        </button>
        <span className="toolbar-divider" />
        <button className="text-btn" onClick={onExportPNG} title="导出 PNG 图片">
          <ImageIcon size={16} /> PNG
        </button>
        <button className="text-btn" onClick={onExportSVG} title="导出 SVG 矢量图">
          <Download size={16} /> SVG
        </button>
        <button className="text-btn" onClick={onExportJSON} title="导出 JSON 文件">
          <FileJson size={16} /> JSON
        </button>
        <button
          className="text-btn"
          onClick={onExportXMind}
          title={
            isMind
              ? '导出 XMind 文件（.xmind，可用 XMind 打开编辑）'
              : '导出 XMind 文件（流程图内容转为大纲式思维导图）'
          }
        >
          <Workflow size={16} /> XMind
        </button>
        <button
          className="icon-btn danger"
          onClick={deleteSelected}
          disabled={!canDelete}
          title="删除选中元素 Delete"
        >
          <Trash2 size={17} />
        </button>
      </div>
    </header>
  )
}
