import { useCallback, useEffect, useMemo, useRef, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { useReactFlow, type NodeChange } from '@xyflow/react'
import { ChevronDown, ChevronUp, Search, X } from 'lucide-react'
import { useEditorStore } from '../store/editorStore'
import { useSearchStore } from '../store/searchStore'
import {
  getNodeTitlePath,
  listSearchScopes,
  searchMindNodes,
  type MindSearchHit,
  type MindSearchKind,
} from '../lib/mindSearch'
import { HighlightText } from './HighlightText'

const KIND_LABEL: Record<MindSearchKind, string> = {
  label: '主题',
  code: '代码',
  table: '表格',
  image: '图片',
}

/**
 * 思维导图分支搜索面板：浮在画布右上角。
 * - 范围可选「整个导图」或任意已开启分支搜索的主题；指定主题时可用「仅当前主题 / 含子主题」切换；
 * - 输入即实时匹配（主题文字、代码块、表格、图片名），命中的主题在画布上高亮；
 * - 当前项自动展开折叠的祖先、居中定位并选中；Enter / Shift+Enter 或上下按钮切换命中项；
 * - Esc 或关闭按钮退出并清除全部高亮。
 */
export function MindSearchPanel() {
  const nodes = useEditorStore((s) => s.nodes)
  const edges = useEditorStore((s) => s.edges)
  const doc = useEditorStore((s) => s.doc)
  const expandMindAncestors = useEditorStore((s) => s.expandMindAncestors)
  const flow = useReactFlow()

  const open = useSearchStore((s) => s.open)
  const scopeId = useSearchStore((s) => s.scopeId)
  const includeChildren = useSearchStore((s) => s.includeChildren)
  const query = useSearchStore((s) => s.query)
  const activeIndex = useSearchStore((s) => s.activeIndex)
  const activeNodeId = useSearchStore((s) => s.activeNodeId)
  const focusNonce = useSearchStore((s) => s.focusNonce)
  const closeSearch = useSearchStore((s) => s.closeSearch)
  const setScope = useSearchStore((s) => s.setScope)
  const setIncludeChildren = useSearchStore((s) => s.setIncludeChildren)
  const setQuery = useSearchStore((s) => s.setQuery)
  const setHits = useSearchStore((s) => s.setHits)
  const setActiveIndex = useSearchStore((s) => s.setActiveIndex)

  const inputRef = useRef<HTMLInputElement>(null)

  // 范围主题被删除后自动回退到整张导图
  const validScopeId = scopeId && nodes.some((n) => n.id === scopeId) ? scopeId : null
  useEffect(() => {
    if (!open) return
    if (scopeId && !nodes.some((n) => n.id === scopeId)) setScope(null)
  }, [open, scopeId, nodes, setScope])

  const scopeOptions = useMemo(() => listSearchScopes(nodes, edges), [nodes, edges])
  const computedHits = useMemo<MindSearchHit[]>(
    () =>
      query.trim()
        ? searchMindNodes(nodes, edges, validScopeId, includeChildren, query)
        : [],
    [nodes, edges, validScopeId, includeChildren, query],
  )

  // 同步命中结果到 store，供画布节点做命中高亮与当前项定位
  useEffect(() => {
    if (!open) return
    setHits(computedHits)
  }, [open, computedHits, setHits])

  // 打开或再次触发 Ctrl+F 时聚焦并全选输入框
  useEffect(() => {
    if (!open) return
    const el = inputRef.current
    if (!el) return
    el.focus()
    el.select()
  }, [open, focusNonce])

  /** 展开折叠祖先并居中定位到指定主题，同时选中它 */
  const revealNode = useCallback(
    (nodeId: string) => {
      expandMindAncestors(nodeId)
      const state = useEditorStore.getState()
      const node = state.nodes.find((n) => n.id === nodeId)
      if (!node) return
      const width = node.width ?? node.measured?.width ?? 180
      const height = node.height ?? node.measured?.height ?? 64
      const currentZoom = flow.getZoom() || 1
      const zoom = currentZoom < 0.85 ? 0.9 : currentZoom
      const centerX = node.position.x + width / 2
      const centerY = node.position.y + height / 2
      // 等布局结果同步到画布后再移动视口
      window.requestAnimationFrame(() => {
        flow.setCenter(centerX, centerY, { zoom, duration: 220 })
      })
      // 通过 React Flow 的 select 变更同步节点选中态与 selectedNodeId（属性面板随之切换）
      const changes: NodeChange[] = state.nodes
        .filter((n) => n.selected && n.id !== nodeId)
        .map((n) => ({ type: 'select', id: n.id, selected: false }))
      const targetSelected = Boolean(state.nodes.find((n) => n.id === nodeId)?.selected)
      if (!targetSelected) changes.push({ type: 'select', id: nodeId, selected: true })
      if (changes.length) state.onNodesChange(changes)
    },
    [expandMindAncestors, flow],
  )

  // 当前项变化时自动定位（输入、切换范围、节点内容变化后由 setHits 更新 activeNodeId）
  useEffect(() => {
    if (!open || !activeNodeId) return
    const timer = window.setTimeout(() => revealNode(activeNodeId), 70)
    return () => window.clearTimeout(timer)
  }, [open, activeNodeId, revealNode])

  // 关闭后清空高亮由 closeSearch 完成；卸载时兜底清理
  useEffect(() => () => useSearchStore.getState().closeSearch(), [])

  if (!open || doc?.type !== 'mind') return null

  const shownIndex =
    computedHits.length === 0
      ? -1
      : activeIndex >= 0 && activeIndex < computedHits.length
        ? activeIndex
        : 0

  const go = (delta: number) => {
    const list = computedHits
    if (!list.length) return
    const base = shownIndex < 0 ? -1 : shownIndex
    const next = (base + delta + list.length) % list.length
    setActiveIndex(next)
    revealNode(list[next].nodeId)
  }

  const onInputKeyDown = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
      // 搜索框内再按 Ctrl+F：全选当前关键词，不触发浏览器查找
      e.preventDefault()
      e.stopPropagation()
      e.currentTarget.select()
      return
    }
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      closeSearch()
    } else if (e.key === 'Enter') {
      e.preventDefault()
      e.stopPropagation()
      go(e.shiftKey ? -1 : 1)
    } else if (e.key === 'ArrowDown') {
      e.preventDefault()
      go(1)
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      go(-1)
    }
  }

  const currentScopeNode = validScopeId ? nodes.find((n) => n.id === validScopeId) : undefined
  const scopeInOptions = validScopeId ? scopeOptions.some((o) => o.id === validScopeId) : false
  const tempScopePath =
    validScopeId && !scopeInOptions ? getNodeTitlePath(nodes, edges, validScopeId) : null

  return (
    <div className="mind-search-panel nodrag nopan" role="search" aria-label="搜索思维导图主题与内容块">
      <div className="mind-search-row">
        <Search size={15} className="mind-search-icon" aria-hidden="true" />
        <input
          ref={inputRef}
          type="search"
          className="mind-search-input"
          placeholder="搜索主题文字、代码块、表格、图片名…"
          aria-label="搜索关键词"
          value={query}
          spellCheck={false}
          autoComplete="off"
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={onInputKeyDown}
        />
        <span className="mind-search-count" aria-live="polite" aria-label="匹配计数">
          {query.trim() && shownIndex >= 0 ? `${shownIndex + 1}/${computedHits.length}` : ''}
        </span>
        <button
          type="button"
          className="mind-search-btn"
          aria-label="上一个匹配"
          title="上一个匹配 (Shift+Enter)"
          disabled={computedHits.length === 0}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => go(-1)}
        >
          <ChevronUp size={16} />
        </button>
        <button
          type="button"
          className="mind-search-btn"
          aria-label="下一个匹配"
          title="下一个匹配 (Enter)"
          disabled={computedHits.length === 0}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => go(1)}
        >
          <ChevronDown size={16} />
        </button>
        <button
          type="button"
          className="mind-search-btn"
          aria-label="关闭搜索"
          title="关闭搜索 (Esc)"
          onClick={closeSearch}
        >
          <X size={16} />
        </button>
      </div>

      <div className="mind-search-scope-row">
        <label className="mind-search-scope-label">
          <span>范围</span>
          <select
            aria-label="搜索范围"
            value={validScopeId ?? ''}
            onChange={(e) => {
              setScope(e.target.value || null)
              // 选完范围把焦点交回输入框，方便直接继续输入或按 Enter 切换命中
              inputRef.current?.focus()
            }}
          >
            <option value="">整个导图</option>
            {scopeOptions.map((option) => (
              <option key={option.id} value={option.id}>
                {[option.path.join(' › '), option.title].filter(Boolean).join(' › ')}
              </option>
            ))}
            {validScopeId && tempScopePath && (
              <option value={validScopeId}>{`${tempScopePath.join(' › ')}（当前主题）`}</option>
            )}
          </select>
        </label>
        {validScopeId && (
          <div className="segmented mind-search-mode" role="group" aria-label="子主题范围">
            <button
              type="button"
              className={!includeChildren ? 'active' : ''}
              title="只搜索当前主题自身"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => setIncludeChildren(false)}
            >
              仅当前主题
            </button>
            <button
              type="button"
              className={includeChildren ? 'active' : ''}
              title="搜索当前主题及全部子主题"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => setIncludeChildren(true)}
            >
              含子主题
            </button>
          </div>
        )}
      </div>

      {query.trim() !== '' && (
        <div className="mind-search-results" aria-label="搜索结果">
          {computedHits.length === 0 ? (
            <div className="mind-search-empty">
              {currentScopeNode
                ? `在「${String(currentScopeNode.data.label || '当前主题').split('\n')[0]}」${
                    includeChildren ? '及其子主题' : ''
                  }中没有找到匹配内容`
                : '没有找到匹配的主题'}
            </div>
          ) : (
            computedHits.map((hit, index) => (
              <button
                key={hit.nodeId}
                type="button"
                className={`mind-search-result ${index === shownIndex ? 'active' : ''}`}
                title={hit.snippet}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  setActiveIndex(index)
                  revealNode(hit.nodeId)
                  inputRef.current?.focus()
                }}
              >
                <span className="mind-search-result-main">
                  <span className="mind-search-result-title">
                    <span className={`mind-search-kind kind-${hit.kind}`}>{KIND_LABEL[hit.kind]}</span>
                    <span className="mind-search-result-text">
                      <HighlightText text={hit.title} highlight={query} />
                    </span>
                  </span>
                  <span className="mind-search-result-meta">
                    {hit.path.length > 0 && (
                      <span className="mind-search-result-path">{hit.path.join(' › ')}</span>
                    )}
                    {hit.kind !== 'label' && (
                      <span className="mind-search-result-snippet">
                        <HighlightText text={hit.snippet} highlight={query} />
                      </span>
                    )}
                  </span>
                </span>
              </button>
            ))
          )}
        </div>
      )}
    </div>
  )
}
