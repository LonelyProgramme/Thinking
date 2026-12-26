import { useCallback, useEffect, useRef, useState, type ChangeEvent, type DragEvent } from 'react'
import {
  Background,
  BackgroundVariant,
  Controls,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type EdgeTypes,
  type NodeTypes,
} from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import type { DiagramDoc, NodeShape } from '../types'
import type { LayoutDirection } from '../lib/layout'
import { getDoc as loadDocFromDB, putDoc } from '../lib/db'
import { uid } from '../lib/id'
import { downloadJSON, downloadPNG, downloadSVG, downloadXMind } from '../lib/exporter'
import { readXMindFile } from '../lib/xmindImport'
import { SHAPE_MAP } from '../lib/shapes'
import { useEditorStore } from '../store/editorStore'
import { useSearchStore } from '../store/searchStore'
import { FlowNodeView } from './FlowNodeView'
import { MindNodeView } from './MindNodeView'
import { MindBranchEdge } from './MindBranchEdge'
import { MindSearchPanel } from './MindSearchPanel'
import { MindLinkNavigator } from './MindLinkNavigator'
import { NodeLibrary } from './NodeLibrary'
import { MindPanel } from './MindPanel'
import { PropertiesPanel } from './PropertiesPanel'
import { Toolbar } from './Toolbar'
import { StatusBar } from './StatusBar'

const nodeTypes: NodeTypes = { flowNode: FlowNodeView, mindNode: MindNodeView }
const edgeTypes: EdgeTypes = { mindBranch: MindBranchEdge }

/**
 * 首次打开时自适应画布的缩放策略：
 * - padding 从 0.25 收到 0.1，避免四边留白吃掉近一半画布
 * - minZoom 0.85 保证大图不被缩到看不清（放不下时居中展示、可平移）
 * - maxZoom 1.15 避免小图被放大过头
 */
const INITIAL_FIT_OPTIONS = {
  padding: 0.1,
  minZoom: 0.85,
  maxZoom: 1.15,
  duration: 250,
} as const

interface Props {
  docId: string
  onBack: () => void
  /** 打开另一篇文档（例如编辑器内导入 XMind 后跳转到新生成的文档） */
  onOpen?: (id: string) => void
}

function EditorInner({ docId, onBack, onOpen }: Props) {
  const doc = useEditorStore((s) => s.doc)
  const nodes = useEditorStore((s) => s.nodes)
  const edges = useEditorStore((s) => s.edges)
  const dirty = useEditorStore((s) => s.dirty)
  const selectedNodeId = useEditorStore((s) => s.selectedNodeId)
  const selectedEdgeId = useEditorStore((s) => s.selectedEdgeId)
  const loadDoc = useEditorStore((s) => s.loadDoc)
  const onNodesChange = useEditorStore((s) => s.onNodesChange)
  const onEdgesChange = useEditorStore((s) => s.onEdgesChange)
  const onConnect = useEditorStore((s) => s.onConnect)
  const commit = useEditorStore((s) => s.commit)
  const setSelected = useEditorStore((s) => s.setSelected)
  const setEditingNode = useEditorStore((s) => s.setEditingNode)
  const addFlowNode = useEditorStore((s) => s.addFlowNode)
  const undo = useEditorStore((s) => s.undo)
  const redo = useEditorStore((s) => s.redo)
  const duplicateNode = useEditorStore((s) => s.duplicateNode)
  const deleteSelected = useEditorStore((s) => s.deleteSelected)
  const copySelected = useEditorStore((s) => s.copySelected)
  const cutSelected = useEditorStore((s) => s.cutSelected)
  const paste = useEditorStore((s) => s.paste)
  const selectAll = useEditorStore((s) => s.selectAll)
  const autoLayout = useEditorStore((s) => s.autoLayout)
  const addMindChild = useEditorStore((s) => s.addMindChild)
  const addMindSibling = useEditorStore((s) => s.addMindSibling)
  const getDocSnapshot = useEditorStore((s) => s.getDoc)
  const markSaved = useEditorStore((s) => s.markSaved)
  const openSearch = useSearchStore((s) => s.openSearch)

  const [direction, setDirection] = useState<LayoutDirection>('TB')
  const [snapGrid, setSnapGrid] = useState(false)
  const flowRef = useRef<HTMLDivElement>(null)
  const xmindInputRef = useRef<HTMLInputElement>(null)
  const { screenToFlowPosition, fitView, zoomIn, zoomOut, getViewport } = useReactFlow()

  // 打开文档
  useEffect(() => {
    let cancelled = false
    void loadDocFromDB(docId)
      .then((loaded) => {
        if (cancelled) return
        if (!loaded) {
          onBack()
          return
        }
        loadDoc(loaded)
      })
      .catch(() => {
        if (!cancelled) onBack()
      })
    return () => {
      cancelled = true
    }
  }, [docId, loadDoc, onBack])

  // 保存（IndexedDB）
  const saveNow = useCallback(async () => {
    try {
      const snapshot = getDocSnapshot(getViewport())
      if (!snapshot) return
      await putDoc(snapshot)
      markSaved(snapshot.updatedAt)
    } catch (err) {
      console.error('保存失败', err)
    }
  }, [getDocSnapshot, getViewport, markSaved])

  // 自动保存（防抖 800ms）
  useEffect(() => {
    if (!dirty || !doc) return
    const timer = window.setTimeout(() => void saveNow(), 800)
    return () => window.clearTimeout(timer)
  }, [dirty, doc, nodes, edges, saveNow])

  // 离开页面兜底保存
  useEffect(() => {
    return () => {
      const state = useEditorStore.getState()
      if (state.dirty) {
        const snapshot = state.getDoc()
        if (snapshot) void putDoc(snapshot)
      }
    }
  }, [])

  // 打开文档 / 切换文档类型时清空搜索状态，避免上一个文档的关键词与高亮残留
  useEffect(() => {
    const state = useSearchStore.getState()
    if (state.open) state.closeSearch()
  }, [docId, doc?.type])

  // 首次打开适应画布（缩放受限，保证初始可读性）
  useEffect(() => {
    if (!doc?.id) return
    const timer = window.setTimeout(() => fitView(INITIAL_FIT_OPTIONS), 160)
    return () => window.clearTimeout(timer)
  }, [doc?.id, fitView])

  // 快捷键（ProcessOn 习惯）
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return

      const mod = e.ctrlKey || e.metaKey
      const key = e.key.toLowerCase()
      if (mod && key === 'z') {
        e.preventDefault()
        if (e.shiftKey) redo()
        else undo()
      } else if (mod && key === 'y') {
        e.preventDefault()
        redo()
      } else if (mod && key === 's') {
        e.preventDefault()
        void saveNow()
      } else if (mod && key === 'c') {
        e.preventDefault()
        copySelected()
      } else if (mod && key === 'x') {
        e.preventDefault()
        cutSelected()
      } else if (mod && key === 'v') {
        e.preventDefault()
        paste()
      } else if (mod && key === 'a') {
        e.preventDefault()
        selectAll()
      } else if (mod && key === 'd') {
        e.preventDefault()
        if (selectedNodeId) duplicateNode(selectedNodeId)
      } else if (mod && key === 'f' && doc?.type === 'mind') {
        // 思维导图分支搜索：Ctrl+F 打开搜索栏（焦点在输入框内时不会走到这里）
        e.preventDefault()
        openSearch()
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault()
        deleteSelected()
      } else if (e.key === 'Enter' && selectedNodeId && doc?.type === 'mind') {
        // ProcessOn 习惯：Enter 新增同级主题（在选中主题下方顺延）
        e.preventDefault()
        addMindSibling(selectedNodeId)
      } else if (e.key === 'Tab' && selectedNodeId && doc?.type === 'mind') {
        // ProcessOn 习惯：Tab 新增子主题
        e.preventDefault()
        addMindChild(selectedNodeId)
      } else if (e.key === 'Escape') {
        setSelected(null)
        setEditingNode(null)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [
    undo,
    redo,
    saveNow,
    copySelected,
    cutSelected,
    paste,
    selectAll,
    duplicateNode,
    deleteSelected,
    selectedNodeId,
    selectedEdgeId,
    doc?.type,
    addMindChild,
    addMindSibling,
    setSelected,
    setEditingNode,
    openSearch,
  ])

  const onDrop = useCallback(
    (event: DragEvent) => {
      event.preventDefault()
      if (doc?.type !== 'flow') return
      const shape = event.dataTransfer.getData('application/reactflow') as NodeShape
      if (!shape) return
      const def = SHAPE_MAP[shape]
      const point = screenToFlowPosition({ x: event.clientX, y: event.clientY })
      addFlowNode(shape, {
        x: point.x - (def?.width ?? 160) / 2,
        y: point.y - (def?.height ?? 64) / 2,
      })
    },
    [doc?.type, screenToFlowPosition, addFlowNode],
  )

  const onDragOver = useCallback((event: DragEvent) => {
    event.preventDefault()
    event.dataTransfer.dropEffect = 'move'
  }, [])

  const quickAdd = (shape: NodeShape) => {
    const rect = flowRef.current?.getBoundingClientRect()
    const centerX = rect ? rect.left + rect.width / 2 : window.innerWidth / 2
    const centerY = rect ? rect.top + rect.height / 2 : window.innerHeight / 2
    const def = SHAPE_MAP[shape]
    const point = screenToFlowPosition({ x: centerX, y: centerY })
    addFlowNode(shape, {
      x: point.x - (def?.width ?? 160) / 2,
      y: point.y - (def?.height ?? 64) / 2,
    })
  }

  const handleExportPNG = async () => {
    try {
      if (!flowRef.current) return
      await downloadPNG(nodes, doc?.title || '未命名', flowRef.current)
    } catch (err) {
      alert(`导出失败：${err instanceof Error ? err.message : String(err)}`)
    }
  }

  const handleExportSVG = async () => {
    try {
      if (!flowRef.current) return
      await downloadSVG(nodes, doc?.title || '未命名', flowRef.current)
    } catch (err) {
      alert(`导出失败：${err instanceof Error ? err.message : String(err)}`)
    }
  }

  const handleExportJSON = () => {
    const snapshot = getDocSnapshot(getViewport())
    if (snapshot) downloadJSON(snapshot)
  }

  const handleExportXMind = () => {
    const snapshot = getDocSnapshot(getViewport())
    if (!snapshot) return
    try {
      downloadXMind(snapshot)
    } catch (err) {
      alert(`导出失败：${err instanceof Error ? err.message : String(err)}`)
    }
  }

  // 编辑器内导入 XMind：保存当前文档后，以新文档打开导入的内容
  const handleImportXMind = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    try {
      const result = await readXMindFile(file)
      const now = Date.now()
      const nextDoc: DiagramDoc = {
        ...result.doc,
        id: uid('doc'),
        createdAt: now,
        updatedAt: now,
        trashedAt: undefined,
      }
      if (useEditorStore.getState().dirty) await saveNow()
      await putDoc(nextDoc)
      if (onOpen) {
        if (result.sheetCount > 1) {
          alert(`该文件包含 ${result.sheetCount} 个画布，已导入画布「${result.sheetTitle}」。`)
        }
        onOpen(nextDoc.id)
      } else {
        // 未提供跳转能力时直接在当前页面载入导入内容
        loadDoc(nextDoc)
      }
    } catch (err) {
      alert(`导入失败：${err instanceof Error ? err.message : String(err)}`)
    }
  }

  return (
    <div className="editor-page">
      <Toolbar
        onBack={onBack}
        onExportPNG={() => void handleExportPNG()}
        onExportSVG={() => void handleExportSVG()}
        onExportJSON={handleExportJSON}
        onExportXMind={handleExportXMind}
        onImportXMind={() => xmindInputRef.current?.click()}
        onAutoLayout={() => autoLayout(direction)}
        direction={direction}
        onDirectionChange={setDirection}
        snapGrid={snapGrid}
        onToggleSnap={() => setSnapGrid((v) => !v)}
      />
      <div className="editor-body">
        <aside className="left-panel">
          <div className="panel-tabs">{doc?.type === 'mind' ? '导图' : '图形库'}</div>
          {doc?.type === 'mind' ? <MindPanel /> : <NodeLibrary onQuickAdd={quickAdd} />}
        </aside>
        <main className="canvas-area" ref={flowRef} onDrop={onDrop} onDragOver={onDragOver}>
          <ReactFlow
            nodes={nodes}
            edges={edges}
            nodeTypes={nodeTypes}
            edgeTypes={edgeTypes}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onConnect={onConnect}
            onNodeClick={(_, node) => setSelected(node.id)}
            onEdgeClick={(_, edge) => setSelected(null, edge.id)}
            onPaneClick={() => {
              setSelected(null)
              setEditingNode(null)
            }}
            onNodeDragStart={() => commit()}
            nodesDraggable={doc?.type !== 'mind'}
            fitView
            fitViewOptions={INITIAL_FIT_OPTIONS}
            deleteKeyCode={null}
            multiSelectionKeyCode="Shift"
            selectionKeyCode="Shift"
            snapToGrid={snapGrid}
            snapGrid={[10, 10]}
            connectionLineStyle={{ stroke: '#3b6ef6', strokeWidth: 2 }}
            minZoom={0.2}
            maxZoom={2.5}
            proOptions={{ hideAttribution: true }}
          >
            <Background variant={BackgroundVariant.Dots} gap={20} size={1.2} color="#cbd5e1" />
            <Controls showInteractive={false} position="bottom-left" />
            <MiniMap
              position="bottom-right"
              pannable
              zoomable
              nodeColor={(n) => (n.type === 'mindNode' ? '#818cf8' : '#93b4f8')}
              nodeStrokeWidth={0}
            />
          </ReactFlow>
          {doc?.type === 'mind' && <MindSearchPanel />}
          {doc?.type === 'mind' && <MindLinkNavigator />}
          {doc?.type === 'flow' && nodes.length === 0 && (
            <div className="empty-canvas">
              <div className="empty-canvas-icon">＋</div>
              <h3>开始绘制流程图</h3>
              <p>从左侧图形库拖拽图形到画布，或点击图形快速添加</p>
            </div>
          )}
        </main>
        <aside className="right-panel">
          <div className="panel-tabs">属性</div>
          <PropertiesPanel />
        </aside>
      </div>
      <StatusBar
        onFit={() => fitView({ padding: 0.1, duration: 250 })}
        onZoomIn={() => zoomIn({ duration: 180 })}
        onZoomOut={() => zoomOut({ duration: 180 })}
      />
      <input
        ref={xmindInputRef}
        type="file"
        accept=".xmind"
        hidden
        onChange={(e) => void handleImportXMind(e)}
      />
    </div>
  )
}

export function EditorPage(props: Props) {
  return (
    <ReactFlowProvider>
      <EditorInner {...props} />
    </ReactFlowProvider>
  )
}
