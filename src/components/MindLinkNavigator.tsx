import { useCallback, useEffect, useRef, useState } from 'react'
import { useReactFlow, type NodeChange, type Viewport } from '@xyflow/react'
import type { MindNodeType } from '../types'
import { foldedKeysHidingIndex } from '../lib/mindOutline'
import {
  foldedKeysHidingKeyword,
  keywordExistsInOutline,
  normalizeKeyword,
  outlineForNode,
} from '../lib/mindLinks'
import { useEditorStore } from '../store/editorStore'

interface JumpSnapshot {
  viewport: Viewport
  selectedNodeId: string | null
  fromLabel: string
}

const MAX_BACK_STACK = 30

/**
 * 双向链接跳转导航器（挂在画布内，复用 React Flow 视口能力）：
 * - 消费 store 中的 link 跳转请求：展开折叠祖先分支 / 折叠标题 → 选中目标主题 → 居中并让目标标题（或主题）高亮约 1.8s；
 * - 维护跳转前快照栈：画布顶部显示「← 返回 · 来自 …」浮条，支持 Alt + ← 逐级回退；
 * - 切换文档时清空历史与定时器。
 */
export function MindLinkNavigator() {
  const flow = useReactFlow()
  const pendingJump = useEditorStore((s) => s.pendingLinkJump)
  const docType = useEditorStore((s) => s.doc?.type)
  const docId = useEditorStore((s) => s.doc?.id)

  const stackRef = useRef<JumpSnapshot[]>([])
  const lastTokenRef = useRef(0)
  const jumpSeqRef = useRef(0)
  const flashTimerRef = useRef<number | null>(null)
  const centerTimersRef = useRef<number[]>([])
  const goBackRef = useRef<() => void>(() => {})
  const [bar, setBar] = useState<{ fromLabel: string; depth: number } | null>(null)

  const clearCenterTimers = () => {
    for (const timer of centerTimersRef.current) window.clearTimeout(timer)
    centerTimersRef.current = []
  }

  const clearFlash = () => {
    if (flashTimerRef.current != null) {
      window.clearTimeout(flashTimerRef.current)
      flashTimerRef.current = null
    }
    useEditorStore.getState().clearLinkFlash()
  }

  /** 同步节点选中标记与 store 选中态（面板随选中主题切换） */
  const selectOnly = (nodeId: string | null) => {
    const state = useEditorStore.getState()
    const changes: NodeChange[] = []
    for (const node of state.nodes) {
      if (node.id !== nodeId && node.selected) {
        changes.push({ type: 'select', id: node.id, selected: false })
      }
      if (node.id === nodeId && !node.selected) {
        changes.push({ type: 'select', id: node.id, selected: true })
      }
    }
    if (changes.length) state.onNodesChange(changes)
    useEditorStore.getState().setSelected(nodeId, null)
  }

  // 卸载时清理所有计时器
  useEffect(
    () => () => {
      clearCenterTimers()
      if (flashTimerRef.current != null) window.clearTimeout(flashTimerRef.current)
    },
    [],
  )

  // 切换文档：清空返回栈、浮条与高亮
  useEffect(() => {
    stackRef.current = []
    lastTokenRef.current = 0
    jumpSeqRef.current += 1
    setBar(null)
    clearCenterTimers()
    clearFlash()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docId])

  // 消费跳转请求
  useEffect(() => {
    if (!pendingJump || docType !== 'mind') return
    if (pendingJump.token === lastTokenRef.current) return
    lastTokenRef.current = pendingJump.token
    const req = pendingJump
    const seq = ++jumpSeqRef.current
    // 清掉请求，避免无关重渲染重复触发
    useEditorStore.getState().consumeLinkJump(req.token)

    // 退出编辑态：先 blur 让内联编辑器提交当前修改，再关闭编辑
    if (useEditorStore.getState().editingNodeId) {
      const active = document.activeElement
      if (active instanceof HTMLElement) active.blur()
      useEditorStore.getState().setEditingNode(null)
    }

    let state = useEditorStore.getState()
    let targetNode = state.nodes.find(
      (n): n is MindNodeType => n.id === req.target.nodeId && n.type === 'mindNode',
    )
    // 目标主题已被删除：忽略本次跳转
    if (!targetNode) return

    // 跳转前快照（视口、选中主题、来源文字）
    const snapshot: JumpSnapshot = {
      viewport: flow.getViewport(),
      selectedNodeId: state.selectedNodeId,
      fromLabel: req.fromLabel,
    }

    // 1) 展开折叠的祖先分支（同步重排布局）
    state.expandMindAncestors(req.target.nodeId)

    // 2) 解析锚点：标题 / 关键字若被折叠标题遮住则展开；已改写 / 找不到时回退到整个主题
    state = useEditorStore.getState()
    targetNode = state.nodes.find(
      (n): n is MindNodeType => n.id === req.target.nodeId && n.type === 'mindNode',
    )
    if (!targetNode) return
    const outline = outlineForNode(targetNode)
    let resolvedHeadingKey: string | undefined
    let resolvedKeyword: string | undefined
    if (req.target.keyword) {
      const keyword = normalizeKeyword(req.target.keyword)
      if (keyword && keywordExistsInOutline(outline, keyword)) {
        resolvedKeyword = keyword
        const hiding = foldedKeysHidingKeyword(outline, keyword)
        if (hiding.length) state.expandFoldedHeadings(targetNode.id, hiding)
      }
    } else if (req.target.headingKey) {
      const heading = outline.headings.find((h) => h.key === req.target.headingKey)
      if (heading) {
        resolvedHeadingKey = heading.key
        const hiding = foldedKeysHidingIndex(outline, heading.index)
        if (hiding.length) state.expandFoldedHeadings(targetNode.id, hiding)
      }
    }

    // 3) 选中目标主题（右侧面板切换为目标主题的链接与大纲）
    selectOnly(targetNode.id)

    // 4) 记录返回栈并在画布顶部显示返回浮条
    stackRef.current = [...stackRef.current, snapshot].slice(-MAX_BACK_STACK)
    setBar({ fromLabel: req.fromLabel, depth: stackRef.current.length })

    // 5) 高亮目标标题行 / 关键字 / 整个主题（约 1.8s 后清除）
    clearFlash()
    const flashToken = useEditorStore
      .getState()
      .flashLinkTarget(targetNode.id, resolvedHeadingKey, resolvedKeyword)
    flashTimerRef.current = window.setTimeout(() => {
      useEditorStore.getState().clearLinkFlash(flashToken)
      flashTimerRef.current = null
    }, 1800)

    // 6) 等展开渲染与尺寸测量完成后，把画布居中到目标标题（没有标题则整个主题）
    clearCenterTimers()
    let attempts = 0
    const centerOnce = () => {
      if (jumpSeqRef.current !== seq) return
      const current = useEditorStore.getState()
      const node = current.nodes.find((n) => n.id === targetNode!.id)
      if (!node) return
      const wrapper = Array.from(
        document.querySelectorAll<HTMLElement>('.react-flow__node'),
      ).find((el) => el.getAttribute('data-id') === node.id)
      let rect: DOMRect | null = null
      if (wrapper) {
        if (resolvedKeyword) {
          const hit = Array.from(
            wrapper.querySelectorAll<HTMLElement>('.outline-keyword-link[data-keyword]'),
          ).find((el) => {
            if (el.getAttribute('data-keyword') !== resolvedKeyword) return false
            const r = el.getBoundingClientRect()
            return r.width > 0 && r.height > 0
          })
          if (hit) {
            const r = hit.getBoundingClientRect()
            if (r.width > 0 && r.height > 0) rect = r
          }
        }
        if (!rect && resolvedHeadingKey) {
          const row = Array.from(
            wrapper.querySelectorAll<HTMLElement>('.outline-heading[data-heading-key]'),
          ).find((el) => el.getAttribute('data-heading-key') === resolvedHeadingKey)
          if (row) {
            const r = row.getBoundingClientRect()
            if (r.width > 0 && r.height > 0) rect = r
          }
        }
        if (!rect) {
          const el = wrapper.querySelector<HTMLElement>('.mind-node') ?? wrapper
          const r = el.getBoundingClientRect()
          if (r.width > 0 && r.height > 0) rect = r
        }
      }
      if (!rect) {
        if (attempts < 10) {
          attempts += 1
          centerTimersRef.current.push(window.setTimeout(centerOnce, 70))
        }
        return
      }
      const point = flow.screenToFlowPosition({
        x: rect.left + rect.width / 2,
        y: rect.top + rect.height / 2,
      })
      const currentZoom = flow.getZoom() || 1
      // 目标达到可读缩放：缩放过小时放大到 ~0.95，否则保持当前缩放
      const zoom = currentZoom < 0.9 ? 0.95 : currentZoom
      void flow.setCenter(point.x, point.y, { zoom, duration: 260 })
    }
    centerTimersRef.current.push(window.setTimeout(centerOnce, 90))
  }, [pendingJump, docType, flow])

  /** 返回上一处（弹出返回栈）：恢复视口与选中主题；连续返回逐级回退 */
  const goBack = useCallback(() => {
    const entry = stackRef.current.pop()
    if (!entry) {
      setBar(null)
      return
    }
    jumpSeqRef.current += 1
    clearCenterTimers()
    clearFlash()
    const state = useEditorStore.getState()
    const restoreId =
      entry.selectedNodeId && state.nodes.some((n) => n.id === entry.selectedNodeId)
        ? entry.selectedNodeId
        : null
    selectOnly(restoreId)
    void flow.setViewport(entry.viewport, { duration: 260 })
    const top = stackRef.current[stackRef.current.length - 1]
    setBar(top ? { fromLabel: top.fromLabel, depth: stackRef.current.length } : null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flow])

  useEffect(() => {
    goBackRef.current = goBack
  }, [goBack])

  // Alt + ← 返回上一处（输入框 / 可编辑区域聚焦时不拦截）
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.altKey && e.key === 'ArrowLeft' && !e.ctrlKey && !e.metaKey && !e.shiftKey)) {
        return
      }
      const target = e.target as HTMLElement | null
      if (target && typeof target.closest === 'function') {
        if (target.closest('input, textarea, select, [contenteditable="true"]')) return
      }
      if (!stackRef.current.length) return
      e.preventDefault()
      goBackRef.current()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  if (docType !== 'mind' || !bar) return null

  return (
    <div className="link-back-bar nodrag nopan" role="status" aria-live="polite">
      <button
        type="button"
        className="link-back-btn"
        title="返回跳转前的位置（Alt + ←）"
        onClick={goBack}
      >
        ← 返回
      </button>
      <span className="link-back-text">
        来自 <b>{bar.fromLabel}</b>
      </span>
      <kbd className="link-back-key">Alt + ←</kbd>
    </div>
  )
}
