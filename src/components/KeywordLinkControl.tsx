import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import { CornerDownRight, Link2, Search, X } from 'lucide-react'
import type { MindLinkAnchor, MindNodeType } from '../types'
import {
  anchorIdentity,
  buildNodeSummaries,
  keywordExistsInOutline,
  listAnchorCandidates,
  normalizeKeyword,
  outlineForNode,
  shortNodeTitle,
  type LinkCandidate,
} from '../lib/mindLinks'
import { useEditorStore } from '../store/editorStore'

/** 从当前浏览器选区取「选中文字 + 所在主题」；没有选中文字时返回空，由调用方回退到当前选中主题 */
function captureSelection(): { raw: string; nodeId: string | null } {
  const sel = window.getSelection()
  if (!sel || sel.rangeCount === 0) return { raw: '', nodeId: null }
  const raw = sel.isCollapsed ? '' : sel.toString()
  if (!raw.trim()) return { raw: '', nodeId: null }
  const anchor = sel.anchorNode
  const el =
    anchor && anchor.nodeType === Node.TEXT_NODE
      ? (anchor.parentElement as HTMLElement | null)
      : (anchor as HTMLElement | null)
  const wrapper = el && typeof el.closest === 'function' ? el.closest('.react-flow__node[data-id]') : null
  return { raw, nodeId: wrapper ? wrapper.getAttribute('data-id') : null }
}

/**
 * 顶部工具栏左侧的「关键字链接」入口：
 * - 在主题正文中选中文字后点击，自动带入关键字与所在主题；
 * - 选择目标主题 / 标题后，把该关键字与目标绑定为双向超链接；
 * - 点击正文中的关键字可跳转，目标端（主题底部 / 标题链环 / 右侧列表）可回跳定位。
 */
export function KeywordLinkControl() {
  const allNodes = useEditorStore((s) => s.nodes)
  const allEdges = useEditorStore((s) => s.edges)
  const links = useEditorStore((s) => s.links)
  const docType = useEditorStore((s) => s.doc?.type)
  const addMindLink = useEditorStore((s) => s.addMindLink)
  const flashLinkTarget = useEditorStore((s) => s.flashLinkTarget)

  const mindNodes = useMemo(
    () => allNodes.filter((n): n is MindNodeType => n.type === 'mindNode'),
    [allNodes],
  )
  /** 各主题摘要（父级路径 + 正文摘要 + 子主题数），用于区分同名主题 */
  const summaries = useMemo(
    () => buildNodeSummaries(mindNodes, allEdges),
    [mindNodes, allEdges],
  )

  const [open, setOpen] = useState(false)
  const [sourceId, setSourceId] = useState<string | null>(null)
  const [keyword, setKeyword] = useState('')
  const [query, setQuery] = useState('')
  const [target, setTarget] = useState<LinkCandidate | null>(null)
  const [hint, setHint] = useState('')
  const captureRef = useRef<{ raw: string; nodeId: string | null } | null>(null)
  const keywordInputRef = useRef<HTMLInputElement>(null)
  const targetInputRef = useRef<HTMLInputElement>(null)
  const flashTimerRef = useRef<number | null>(null)

  const sourceNode = useMemo(
    () => (sourceId ? mindNodes.find((n) => n.id === sourceId) ?? null : null),
    [mindNodes, sourceId],
  )
  const sourceOutline = useMemo(() => (sourceNode ? outlineForNode(sourceNode) : null), [sourceNode])
  const kwNorm = normalizeKeyword(keyword)
  const keywordFound = Boolean(sourceOutline && kwNorm && keywordExistsInOutline(sourceOutline, kwNorm))
  const sourceAnchor: MindLinkAnchor | null =
    sourceNode && kwNorm ? { nodeId: sourceNode.id, keyword: kwNorm } : null

  /** 同一主题中该关键字是否已有绑定（一个关键字只保留一条超链接） */
  const existingLink = useMemo(() => {
    if (!sourceAnchor) return null
    const key = anchorIdentity(sourceAnchor)
    return links.find((link) => anchorIdentity(link.a) === key || anchorIdentity(link.b) === key) ?? null
  }, [links, sourceAnchor])

  const candidates = useMemo(() => {
    if (!open) return []
    const list = listAnchorCandidates(mindNodes, query, null, 40, summaries)
    if (!sourceNode) return list
    // 不把「所在主题自身（整个主题）」作为目标；同主题内的标题仍可选
    return list.filter((cand) => !(cand.kind === 'node' && cand.nodeId === sourceNode.id))
  }, [open, mindNodes, query, sourceNode, summaries])

  // 打开时聚焦：已带有关键字则直接聚焦目标搜索框
  useEffect(() => {
    if (!open) return
    const timer = window.setTimeout(() => {
      if (normalizeKeyword(keyword)) targetInputRef.current?.focus()
      else keywordInputRef.current?.focus()
    }, 30)
    return () => window.clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  // 点击弹层外部 / 按 Escape 关闭
  useEffect(() => {
    if (!open) return
    const onPointerDown = (e: PointerEvent) => {
      const el = e.target as Element | null
      if (el && typeof el.closest === 'function' && el.closest('.kw-pop, [data-keyword-link-trigger]')) {
        return
      }
      setOpen(false)
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  useEffect(
    () => () => {
      if (flashTimerRef.current != null) window.clearTimeout(flashTimerRef.current)
    },
    [],
  )

  if (docType !== 'mind') return null

  const resetForm = () => {
    setKeyword('')
    setQuery('')
    setTarget(null)
    setHint('')
  }

  const onTriggerPointerDown = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return
    // pointerdown 早于浏览器处理选区折叠，优先在此记录选中文字
    const captured = captureSelection()
    if (captured.raw) captureRef.current = captured
  }

  const onTriggerMouseDown = (e: ReactMouseEvent<HTMLButtonElement>) => {
    // 保住正文选区：记录选中文字与所在主题，避免点击按钮后选区被清除
    e.preventDefault()
    const captured = captureSelection()
    const prev = captureRef.current
    if (captured.raw || !prev || !prev.raw) captureRef.current = captured
  }

  const onTriggerClick = () => {
    if (open) {
      setOpen(false)
      return
    }
    const captured = captureRef.current ?? captureSelection()
    captureRef.current = null
    const state = useEditorStore.getState()
    const nodesNow = state.nodes.filter((n): n is MindNodeType => n.type === 'mindNode')
    const pickedId =
      captured.nodeId && nodesNow.some((n) => n.id === captured.nodeId)
        ? captured.nodeId
        : state.selectedNodeId && nodesNow.some((n) => n.id === state.selectedNodeId)
          ? state.selectedNodeId
          : nodesNow.length === 1
            ? nodesNow[0].id
            : null
    setSourceId(pickedId)
    setKeyword(normalizeKeyword(captured.raw))
    setQuery('')
    setTarget(null)
    setHint('')
    setOpen(true)
  }

  const createLink = () => {
    if (!sourceNode) {
      setHint('请先选择关键字所在的主题')
      return
    }
    if (!kwNorm) {
      setHint('请输入关键字，或先在主题正文中选中文字')
      return
    }
    if (!keywordFound) {
      setHint('该主题内容中找不到这个关键字，请确认文字完全一致（区分大小写）')
      return
    }
    if (existingLink) {
      setHint('这个关键字已经绑定过链接，请先在右侧「双向链接」中解除原绑定')
      return
    }
    if (!target) {
      setHint('请选择要绑定的主题或标题')
      return
    }
    const ok = addMindLink({ nodeId: sourceNode.id, keyword: kwNorm }, target.anchor)
    if (!ok) {
      setHint('绑定失败：目标主题可能已被删除，或该链接已存在')
      return
    }
    // 绑定成功：短暂高亮正文中的关键字作为反馈，并关闭弹层
    if (flashTimerRef.current != null) window.clearTimeout(flashTimerRef.current)
    const token = flashLinkTarget(sourceNode.id, undefined, kwNorm)
    flashTimerRef.current = window.setTimeout(() => {
      useEditorStore.getState().clearLinkFlash(token)
      flashTimerRef.current = null
    }, 1800)
    setOpen(false)
    resetForm()
    setSourceId(null)
  }

  const tip = !sourceNode
    ? '请选择关键字所在的主题'
    : !kwNorm
      ? '输入关键字，或在主题正文中拖选文字后点击「关键字链接」自动填入'
      : !keywordFound
        ? '所填关键字必须出现在该主题正文中（区分大小写）'
        : existingLink
          ? '这个关键字已有链接，可先在右侧「双向链接」中解除后再绑定'
          : target
            ? `${shortNodeTitle(String(sourceNode.data.label ?? ''), 14)} › 「${kwNorm}」 ⇄ ${
                target.kind === 'node' ? target.nodeTitle : `${target.nodeTitle} › ${target.title}`
              }，两端同时生效`
            : `将「${kwNorm}」绑定到所选主题或标题；正文中的关键字会变成可点击链接`

  return (
    <div className="kw-wrap">
      <button
        type="button"
        className={`text-btn kw-link-btn${open ? ' active' : ''}`}
        data-keyword-link-trigger
        data-keep-text-selection
        aria-haspopup="dialog"
        aria-expanded={open}
        title="把选中的关键字绑定到主题或标题（双向跳转）"
        onPointerDown={onTriggerPointerDown}
        onMouseDown={onTriggerMouseDown}
        onClick={onTriggerClick}
      >
        <Link2 size={15} strokeWidth={2.2} aria-hidden="true" />
        关键字链接
      </button>

      {open && (
        <div
          className="kw-pop"
          role="dialog"
          aria-label="关键字超链接"
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.stopPropagation()
              setOpen(false)
            }
          }}
        >
          <div className="kw-pop-head">
            <span className="kw-pop-title">
              <Link2 size={14} strokeWidth={2.4} aria-hidden="true" />
              关键字超链接
            </span>
            <button
              type="button"
              className="kw-pop-close"
              aria-label="关闭"
              title="关闭"
              onClick={() => setOpen(false)}
            >
              <X size={14} aria-hidden="true" />
            </button>
          </div>
          <div className="kw-pop-sub">
            在主题正文中选中文字后点击「关键字链接」自动填入；绑定后点击正文中的关键字即可跳转，目标端也会出现回跳入口。
          </div>

          <div className="ml-field-label">所在主题</div>
          <select
            className="ml-select"
            aria-label="关键字所在主题"
            value={sourceId ?? ''}
            onChange={(e) => {
              setSourceId(e.target.value || null)
              setTarget(null)
              setHint('')
            }}
          >
            <option value="">请选择主题…</option>
            {mindNodes.map((node) => {
              const summary = summaries.get(node.id)
              const title = shortNodeTitle(String(node.data.label ?? ''), 26)
              const extra = [
                summary?.path ?? '',
                summary?.excerpt ? `${summary.excerpt.slice(0, 16)}${summary.excerpt.length > 16 ? '…' : ''}` : '',
              ]
                .filter(Boolean)
                .join(' · ')
              return (
                <option key={node.id} value={node.id}>
                  {extra ? `${title} · ${extra}` : title}
                </option>
              )
            })}
          </select>

          <div className="ml-field-label">关键字</div>
          <div
            className={`kw-keyword-field${kwNorm && sourceOutline && !keywordFound ? ' is-missing' : ''}`}
          >
            <input
              ref={keywordInputRef}
              type="text"
              value={keyword}
              maxLength={80}
              placeholder="如：Redis、执行计划…"
              aria-label="关键字"
              spellCheck={false}
              onChange={(e) => {
                setKeyword(e.target.value)
                setHint('')
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  if (target) createLink()
                  else targetInputRef.current?.focus()
                }
              }}
            />
            {keyword && (
              <button
                type="button"
                className="ml-search-clear"
                aria-label="清空关键字"
                title="清空关键字"
                onClick={() => {
                  setKeyword('')
                  setHint('')
                  keywordInputRef.current?.focus()
                }}
              >
                <X size={11} aria-hidden="true" />
              </button>
            )}
          </div>
          {kwNorm && sourceOutline && !keywordFound && (
            <div className="kw-inline-warn">该主题内容中未找到这个关键字</div>
          )}
          {kwNorm && sourceOutline && keywordFound && existingLink && (
            <div className="kw-inline-warn">这个关键字已经绑定过链接，可先在右侧「双向链接」中解除后再绑定</div>
          )}

          <div className="ml-field-label">绑定到</div>
          <div className="ml-search">
            <Search size={12} aria-hidden="true" />
            <input
              ref={targetInputRef}
              type="text"
              value={query}
              placeholder="搜索主题或标题…"
              aria-label="搜索要绑定的主题或标题"
              onChange={(e) => {
                setQuery(e.target.value)
                setTarget(null)
                setHint('')
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && target) {
                  e.preventDefault()
                  createLink()
                }
              }}
            />
            {query && (
              <button
                type="button"
                className="ml-search-clear"
                aria-label="清空搜索"
                title="清空搜索"
                onClick={() => {
                  setQuery('')
                  setTarget(null)
                }}
              >
                <X size={11} aria-hidden="true" />
              </button>
            )}
          </div>

          {candidates.length === 0 ? (
            <div className="ml-no-result">没有匹配的主题或标题</div>
          ) : (
            <div className="ml-cand-list kw-cand-list" role="listbox" aria-label="绑定目标">
              {candidates.map((cand) => {
                const key = anchorIdentity(cand.anchor)
                const active = Boolean(target && anchorIdentity(target.anchor) === key)
                const candPath = cand.path ? `位于 ${cand.path}` : '根主题'
                const candHint = [
                  cand.kind === 'node' ? `整个主题：${cand.nodeTitle}` : `${cand.nodeTitle} › ${cand.title}`,
                  cand.path ? `路径：${cand.path}` : '根主题',
                  cand.childCount > 0 ? `含 ${cand.childCount} 个子主题` : '',
                  cand.excerpt ? `摘要：${cand.excerpt}` : '',
                ]
                  .filter(Boolean)
                  .join('\n')
                return (
                  <button
                    key={key}
                    type="button"
                    role="option"
                    aria-selected={active}
                    className={`ml-cand${cand.kind === 'node' ? ' is-node' : ''}${
                      active ? ' is-active' : ''
                    }`}
                    title={candHint}
                    onClick={() => {
                      setTarget(cand)
                      setHint('')
                    }}
                  >
                    <span className="ml-cand-ico" aria-hidden="true">
                      {cand.kind === 'node' ? (
                        <span className="ml-cand-node-dot" />
                      ) : (
                        <CornerDownRight size={11} />
                      )}
                    </span>
                    <span className="ml-cand-text">
                      <span className="ml-cand-title">{cand.title}</span>
                      {cand.kind === 'heading' && (
                        <span className="ml-cand-sub">{cand.nodeTitle}</span>
                      )}
                      <span className="ml-cand-sum">
                        <span className="ml-cand-path">
                          {candPath}
                          {cand.childCount > 0 && (
                            <span className="ml-cand-count">· {cand.childCount} 个子主题</span>
                          )}
                        </span>
                        {cand.excerpt && (
                          <span className="ml-cand-excerpt">摘要：{cand.excerpt}</span>
                        )}
                      </span>
                    </span>
                    <span className={`ml-cand-tag${cand.kind === 'node' ? '' : ' is-heading'}`}>
                      {cand.kind === 'node' ? '整个主题' : `H${cand.level ?? 1}`}
                    </span>
                  </button>
                )
              })}
            </div>
          )}

          <div className="ml-form-actions">
            <button
              type="button"
              className="ml-primary-btn"
              disabled={!sourceNode || !kwNorm || !target}
              onClick={createLink}
            >
              绑定为超链接
            </button>
            <button type="button" className="ml-ghost-btn" onClick={() => setOpen(false)}>
              取消
            </button>
          </div>
          {hint ? (
            <div className="ml-form-error" role="alert">
              {hint}
            </div>
          ) : (
            <div className="ml-form-tip">{tip}</div>
          )}
        </div>
      )}
    </div>
  )
}
