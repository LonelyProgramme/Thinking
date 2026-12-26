import { useEffect, useMemo, useState } from 'react'
import { ArrowUpRight, CornerDownRight, Link2, Plus, Search, X } from 'lucide-react'
import type { MindLinkAnchor, MindNodeType } from '../types'
import { buildMindOutline, type MindOutlineNodeData } from '../lib/mindOutline'
import {
  anchorFullLabel,
  anchorIdentity,
  buildNodeSummaries,
  isKeywordAnchor,
  keywordExistsInOutline,
  listAnchorCandidates,
  outlineForNode,
  shortNodeTitle,
  type LinkCandidate,
} from '../lib/mindLinks'
import { useEditorStore } from '../store/editorStore'

interface Props {
  nodeId: string
  data: MindOutlineNodeData
}

/**
 * 右侧属性面板「双向链接」区：
 * - 列出与当前主题相关（任一端点在当前主题或其标题上）的链接；
 * - 新建：本端锚点可选「整个主题」或内容大纲里的任意标题；目标搜索全库主题 / 标题；
 * - 绑定后两端同时生效，可一键跳转（行尾 ↗）或解除绑定（×，两端同时解除）。
 */
export function MindLinksPanel({ nodeId, data }: Props) {
  const allNodes = useEditorStore((s) => s.nodes)
  const allEdges = useEditorStore((s) => s.edges)
  const links = useEditorStore((s) => s.links)
  const addMindLink = useEditorStore((s) => s.addMindLink)
  const removeMindLink = useEditorStore((s) => s.removeMindLink)
  const requestLinkJump = useEditorStore((s) => s.requestLinkJump)

  const mindNodes = useMemo(
    () => allNodes.filter((n): n is MindNodeType => n.type === 'mindNode'),
    [allNodes],
  )
  const nodeById = useMemo(() => new Map(mindNodes.map((n) => [n.id, n])), [mindNodes])
  /** 各主题摘要（父级路径 + 正文摘要 + 子主题数），用于区分同名主题 */
  const summaries = useMemo(
    () => buildNodeSummaries(mindNodes, allEdges),
    [mindNodes, allEdges],
  )

  const ownOutline = useMemo(
    () =>
      buildMindOutline({
        label: data.label,
        headingOverrides: data.headingOverrides,
        foldedHeadings: data.foldedHeadings,
      }),
    [data.label, data.headingOverrides, data.foldedHeadings],
  )
  const wholeAnchor: MindLinkAnchor = useMemo(
    () => ({ nodeId, label: shortNodeTitle(data.label, 24) }),
    [nodeId, data.label],
  )

  /** 本端可选锚点：整个主题 + 内容大纲中的全部标题 */
  const ownOptions = useMemo(() => {
    const list: Array<{ anchor: MindLinkAnchor; title: string; level?: number; kind: 'node' | 'heading' }> = [
      { anchor: wholeAnchor, title: '整个主题', kind: 'node' },
    ]
    for (const heading of ownOutline.headings) {
      const level = heading.headingLevel ?? 1
      list.push({
        anchor: {
          nodeId,
          headingKey: heading.key,
          label: heading.trimmed.slice(0, 80),
        },
        title: heading.trimmed,
        level,
        kind: 'heading',
      })
    }
    return list
  }, [nodeId, wholeAnchor, ownOutline])

  const [formOpen, setFormOpen] = useState(false)
  const [ownAnchorKey, setOwnAnchorKey] = useState(() => anchorIdentity(wholeAnchor))
  const [query, setQuery] = useState('')
  const [target, setTarget] = useState<LinkCandidate | null>(null)
  const [hint, setHint] = useState('')

  // 标题被改写 / 删除后，若所选本端标题锚点已失效则回退到「整个主题」
  useEffect(() => {
    if (!ownOptions.some((opt) => anchorIdentity(opt.anchor) === ownAnchorKey)) {
      setOwnAnchorKey(anchorIdentity(wholeAnchor))
      setTarget(null)
    }
  }, [ownOptions, ownAnchorKey, wholeAnchor])

  const ownOption = ownOptions.find((opt) => anchorIdentity(opt.anchor) === ownAnchorKey)
  const ownAnchor = ownOption?.anchor ?? wholeAnchor
  const ownShortLabel = ownAnchor.headingKey
    ? ownAnchor.label?.trim() || '标题'
    : '整个主题'

  const candidates = useMemo(
    () => (formOpen ? listAnchorCandidates(mindNodes, query, ownAnchor, 48, summaries) : []),
    [formOpen, mindNodes, query, ownAnchor, summaries],
  )

  /** 当前主题相关的有效链接（两端节点都还存在） */
  const ownLinks = useMemo(() => {
    const idSet = new Set(mindNodes.map((n) => n.id))
    return links.filter(
      (link) =>
        idSet.has(link.a.nodeId) &&
        idSet.has(link.b.nodeId) &&
        (link.a.nodeId === nodeId || link.b.nodeId === nodeId),
    )
  }, [links, mindNodes, nodeId])

  /** 各主题当前大纲（用于判断标题 / 关键字锚点是否已失效） */
  const outlineByNode = useMemo(() => {
    const map = new Map<string, ReturnType<typeof outlineForNode>>()
    for (const node of mindNodes) map.set(node.id, outlineForNode(node))
    return map
  }, [mindNodes])

  const resetForm = () => {
    setQuery('')
    setTarget(null)
    setHint('')
  }

  const toggleForm = () => {
    setFormOpen((open) => !open)
    resetForm()
  }

  const createLink = () => {
    if (!target) return
    const ok = addMindLink(ownAnchor, target.anchor)
    if (!ok) {
      setHint('该双向链接已存在，或目标主题已被删除')
      return
    }
    setFormOpen(false)
    resetForm()
  }

  return (
    <section className="ml-panel" aria-label="双向链接">
      <div className="ml-head">
        <span className="ml-head-title">
          <Link2 size={13} strokeWidth={2.4} aria-hidden="true" />
          双向链接
        </span>
        {ownLinks.length > 0 && <span className="ml-count">{ownLinks.length}</span>}
        <button
          type="button"
          className={`ml-new-btn${formOpen ? ' is-open' : ''}`}
          aria-expanded={formOpen}
          title={formOpen ? '收起新建表单' : '把本主题或某个标题绑定到其他主题 / 标题'}
          onClick={toggleForm}
        >
          <Plus size={11} strokeWidth={2.6} aria-hidden="true" />
          {formOpen ? '收起' : '新建'}
        </button>
      </div>

      {formOpen && (
        <div className="ml-form">
          <div className="ml-field-label">本端锚点</div>
          <select
            className="ml-select"
            aria-label="本端锚点"
            value={ownAnchorKey}
            onChange={(e) => {
              setOwnAnchorKey(e.target.value)
              setTarget(null)
              setHint('')
            }}
          >
            {ownOptions.map((opt) => {
              const key = anchorIdentity(opt.anchor)
              const label =
                opt.kind === 'node'
                  ? '整个主题'
                  : `↳ H${opt.level ?? 1} ${opt.title.length > 22 ? `${opt.title.slice(0, 22)}…` : opt.title}`
              return (
                <option key={key} value={key}>
                  {label}
                </option>
              )
            })}
          </select>

          <div className="ml-field-label">绑定到</div>
          <div className="ml-search">
            <Search size={12} aria-hidden="true" />
            <input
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
            <div className="ml-cand-list" role="listbox" aria-label="绑定目标">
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
              disabled={!target}
              onClick={createLink}
            >
              绑定为双向链接
            </button>
            <button type="button" className="ml-ghost-btn" onClick={toggleForm}>
              取消
            </button>
          </div>
          {hint ? (
            <div className="ml-form-error" role="alert">
              {hint}
            </div>
          ) : (
            <div className="ml-form-tip">
              {target
                ? `${ownShortLabel} ⇄ ${
                    target.kind === 'node'
                      ? target.nodeTitle
                      : `${target.nodeTitle} › ${target.title}`
                  }，两端同时生效`
                : `${
                    ownAnchor.headingKey
                      ? `${shortNodeTitle(data.label, 14)} › ${ownAnchor.label ?? '标题'}`
                      : shortNodeTitle(data.label, 16)
                  } 将绑定到所选目标；两端同时出现链接入口`}
            </div>
          )}
        </div>
      )}

      {ownLinks.length > 0 ? (
        <div className="ml-list">
          {formOpen && <div className="ml-field-label">已有链接</div>}
          {ownLinks.map((link) => {
            // 让当前主题作为本端显示；若两端都在当前主题，则按创建顺序展示
            let own = link.a
            let other = link.b
            if (link.a.nodeId !== nodeId && link.b.nodeId === nodeId) {
              own = link.b
              other = link.a
            }
            const ownLabel = isKeywordAnchor(own)
              ? `关键字「${own.keyword!.trim()}」`
              : own.headingKey
                ? own.label?.trim() || '标题'
                : '整个主题'
            const ownOutline = outlineByNode.get(own.nodeId)
            const ownMissing = Boolean(
              (own.headingKey &&
                !(ownOutline?.headings.some((h) => h.key === own.headingKey) ?? false)) ||
                (isKeywordAnchor(own) &&
                  !(ownOutline ? keywordExistsInOutline(ownOutline, own.keyword!) : false)),
            )
            const ownMissingLabel = isKeywordAnchor(own) ? '已失效' : '已改名'
            const ownMissingTip = isKeywordAnchor(own)
              ? `${ownLabel}（原关键字已不在正文中）`
              : `${ownLabel}（原标题已改名）`
            const otherFull = anchorFullLabel(other, nodeById)
            const targetExists = nodeById.has(other.nodeId)
            const otherOutline = outlineByNode.get(other.nodeId)
            const stale = Boolean(
              other.headingKey &&
                !(otherOutline?.headings.some((h) => h.key === other.headingKey) ?? false),
            )
            const keywordStale = Boolean(
              isKeywordAnchor(other) &&
                !(otherOutline ? keywordExistsInOutline(otherOutline, other.keyword!) : false),
            )
            const anchorMissing = stale || keywordStale
            const missingLabel = keywordStale ? '已失效' : '已改名'
            const missingTip = keywordStale
              ? `${otherFull}（原关键字已不在正文中，点击将定位到所在主题）`
              : `${otherFull}（原标题已改名，点击将定位到所在主题）`
            const fromLabel = anchorFullLabel(own, nodeById)
            const keywordRow = isKeywordAnchor(own) || isKeywordAnchor(other)
            const otherSummary =
              targetExists && other.nodeId !== nodeId ? summaries.get(other.nodeId) : undefined
            const targetPathText = otherSummary
              ? `${otherSummary.path ? `位于 ${otherSummary.path}` : '根主题'}${
                  otherSummary.childCount > 0 ? ` · ${otherSummary.childCount} 个子主题` : ''
                }`
              : ''
            const targetExcerpt = otherSummary?.excerpt ?? ''
            const otherHint = `${otherFull}${otherSummary?.path ? `（位于 ${otherSummary.path}）` : ''}${
              targetExcerpt ? `\n摘要：${targetExcerpt}` : ''
            }`
            return (
              <div key={link.id} className={`ml-row${keywordRow ? ' is-keyword' : ''}`}>
                <div className="ml-row-body">
                  <div className="ml-row-main">
                    <span
                      className={`ml-anchor${ownMissing ? ' is-stale' : ''}`}
                      title={ownMissing ? ownMissingTip : ownLabel}
                    >
                      {ownLabel}
                      {ownMissing && <em>{ownMissingLabel}</em>}
                    </span>
                    <span className="ml-arrow" aria-hidden="true">
                      ⇄
                    </span>
                    <span
                      className={`ml-target${anchorMissing ? ' is-stale' : ''}`}
                      title={anchorMissing ? missingTip : otherHint}
                    >
                      {otherFull}
                      {anchorMissing && <em>{missingLabel}</em>}
                    </span>
                  </div>
                  {(targetPathText || targetExcerpt) && (
                    <div className="ml-row-sum">
                      {targetPathText && (
                        <span className="ml-row-path" title={targetPathText}>
                          {targetPathText}
                        </span>
                      )}
                      {targetExcerpt && (
                        <span className="ml-row-excerpt" title={`摘要：${targetExcerpt}`}>
                          摘要：{targetExcerpt}
                        </span>
                      )}
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  className="ml-icon-btn"
                  aria-label={`跳转到 ${otherFull}`}
                  title={anchorMissing ? `跳转到 ${missingTip}` : `跳转到 ${otherHint}`}
                  disabled={!targetExists}
                  onClick={() => requestLinkJump(other, fromLabel)}
                >
                  <ArrowUpRight size={12} strokeWidth={2.4} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="ml-icon-btn is-danger"
                  aria-label="解除双向链接"
                  title="解除双向链接（两端同时解除）"
                  onClick={() => removeMindLink(link.id)}
                >
                  <X size={12} strokeWidth={2.4} aria-hidden="true" />
                </button>
              </div>
            )
          })}
        </div>
      ) : (
        !formOpen && (
          <div className="ml-empty">
            把本主题或正文标题绑定到其他主题 / 标题；也可用顶部工具栏「关键字链接」为正文中的关键字绑定跳转。绑定后两端同时出现跳转入口，点击即可互相跳转。
          </div>
        )
      )}

      {ownLinks.length > 0 && !formOpen && (
        <div className="ml-tip">
          点 <ArrowUpRight size={9} aria-hidden="true" /> 跳转，点 × 解除（两端同时解除）；正文标题旁的链环标记与带下划线的关键字也可直接跳转。
        </div>
      )}
    </section>
  )
}
