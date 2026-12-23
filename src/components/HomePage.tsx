import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react'
import {
  FileJson,
  FileUp,
  FolderOpen,
  GitBranch,
  LayoutTemplate,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  Upload,
  Workflow,
  X,
} from 'lucide-react'
import type { DiagramDoc, DiagramType, DocMeta } from '../types'
import { getDoc as loadDocFromDB, listDocs, putDoc, removeDoc } from '../lib/db'
import { uid } from '../lib/id'
import { createMindNode } from '../lib/factory'
import { readJSONFile } from '../lib/exporter'
import { readXMindFile } from '../lib/xmindImport'
import { formatTime } from '../lib/format'
import { TEMPLATE_CATEGORIES, TEMPLATES, type TemplateDef } from '../lib/templates'
import { TemplatePreview } from './TemplatePreview'

const TEMPLATE_TABS: { key: string; label: string }[] = [
  { key: 'all', label: '精选推荐' },
  { key: 'flow', label: '流程图' },
  { key: 'mind', label: '思维导图' },
  ...TEMPLATE_CATEGORIES.map((c) => ({ key: c, label: c })),
]

interface Props {
  onOpen: (id: string) => void
}

type Tab = 'files' | 'templates' | 'trash'

const TAB_SUBTITLE: Record<Tab, string> = {
  files: '所有文档保存在本地浏览器中，自动保存',
  templates: '挑一个模板快速开始，创建后可自由修改',
  trash: '移入回收站的文件可还原或彻底删除',
}

export function HomePage({ onOpen }: Props) {
  const [docs, setDocs] = useState<DocMeta[]>([])
  const [loading, setLoading] = useState(true)
  const [tab, setTab] = useState<Tab>('files')
  const [keyword, setKeyword] = useState('')
  const [tplTab, setTplTab] = useState('all')
  const fileRef = useRef<HTMLInputElement>(null)
  const xmindRef = useRef<HTMLInputElement>(null)

  const refresh = useCallback(async () => {
    try {
      setDocs(await listDocs())
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  const files = useMemo(
    () => docs.filter((d) => !d.trashedAt && d.title.toLowerCase().includes(keyword.trim().toLowerCase())),
    [docs, keyword],
  )
  const trashed = useMemo(
    () => docs.filter((d) => d.trashedAt && d.title.toLowerCase().includes(keyword.trim().toLowerCase())),
    [docs, keyword],
  )
  const fileCount = docs.filter((d) => !d.trashedAt).length
  const trashCount = docs.filter((d) => d.trashedAt).length

  const templates = useMemo(() => {
    const kw = keyword.trim().toLowerCase()
    return TEMPLATES.filter((t) => {
      if (tplTab === 'flow' && t.type !== 'flow') return false
      if (tplTab === 'mind' && t.type !== 'mind') return false
      if (tplTab !== 'all' && tplTab !== 'flow' && tplTab !== 'mind' && t.category !== tplTab) return false
      if (!kw) return true
      return `${t.name} ${t.description} ${t.category}`.toLowerCase().includes(kw)
    })
  }, [tplTab, keyword])

  const createBlank = async (type: DiagramType) => {
    const now = Date.now()
    const doc: DiagramDoc = {
      id: uid('doc'),
      title: type === 'flow' ? '未命名流程图' : '未命名思维导图',
      type,
      createdAt: now,
      updatedAt: now,
      nodes: [],
      edges: [],
      theme: type === 'mind' ? 'classic' : undefined,
      mindStructure: type === 'mind' ? 'both' : undefined,
    }
    if (type === 'mind') doc.nodes = [createMindNode('中心主题', 0, 'classic')]
    await putDoc(doc)
    onOpen(doc.id)
  }

  const createFromTemplate = async (tpl: TemplateDef) => {
    const now = Date.now()
    const built = tpl.build()
    const doc: DiagramDoc = {
      id: uid('doc'),
      title: tpl.name,
      type: tpl.type,
      createdAt: now,
      updatedAt: now,
      nodes: built.nodes,
      edges: built.edges,
      theme: built.theme,
      mindStructure: built.mindStructure,
    }
    await putDoc(doc)
    onOpen(doc.id)
  }

  const renameDoc = async (meta: DocMeta) => {
    const name = window.prompt('重命名文档', meta.title)
    if (!name || !name.trim()) return
    const full = await loadDocFromDB(meta.id)
    if (!full) return
    await putDoc({ ...full, title: name.trim(), updatedAt: Date.now() })
    await refresh()
  }

  const trashDoc = async (meta: DocMeta) => {
    if (!window.confirm(`将「${meta.title}」移入回收站？`)) return
    const full = await loadDocFromDB(meta.id)
    if (!full) return
    await putDoc({ ...full, trashedAt: Date.now() })
    await refresh()
  }

  const restoreDoc = async (meta: DocMeta) => {
    const full = await loadDocFromDB(meta.id)
    if (!full) return
    await putDoc({ ...full, trashedAt: undefined, updatedAt: Date.now() })
    await refresh()
  }

  const deleteForever = async (meta: DocMeta) => {
    if (!window.confirm(`彻底删除「${meta.title}」？此操作不可恢复。`)) return
    await removeDoc(meta.id)
    await refresh()
  }

  const emptyTrash = async () => {
    if (!window.confirm('清空回收站？所有文件将被彻底删除，不可恢复。')) return
    for (const meta of docs.filter((d) => d.trashedAt)) {
      await removeDoc(meta.id)
    }
    await refresh()
  }

  const handleImport = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    try {
      const imported = await readJSONFile(file)
      const now = Date.now()
      const doc: DiagramDoc = {
        ...imported,
        id: uid('doc'),
        title: `${imported.title || '导入的文档'} (导入)`,
        createdAt: now,
        updatedAt: now,
        trashedAt: undefined,
      }
      await putDoc(doc)
      await refresh()
      onOpen(doc.id)
    } catch (err) {
      alert(`导入失败：${err instanceof Error ? err.message : String(err)}`)
    }
  }

  const handleImportXMind = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    try {
      const result = await readXMindFile(file)
      const now = Date.now()
      const doc: DiagramDoc = {
        ...result.doc,
        id: uid('doc'),
        createdAt: now,
        updatedAt: now,
        trashedAt: undefined,
      }
      await putDoc(doc)
      await refresh()
      if (result.sheetCount > 1) {
        alert(`该文件包含 ${result.sheetCount} 个画布，已导入画布「${result.sheetTitle}」。`)
      }
      onOpen(doc.id)
    } catch (err) {
      alert(`导入失败：${err instanceof Error ? err.message : String(err)}`)
    }
  }

  return (
    <div className="home-page">
      <aside className="home-sidebar">
        <div className="brand">
          <span className="brand-mark">
            <Workflow size={20} />
          </span>
          <div>
            <div className="brand-name">Thinking</div>
            <div className="brand-sub">思维流程图</div>
          </div>
        </div>

        <nav className="home-nav">
          <button className={`nav-item ${tab === 'files' ? 'active' : ''}`} onClick={() => setTab('files')}>
            <FolderOpen size={17} />
            <span>我的文件</span>
            <span className="nav-count">{fileCount}</span>
          </button>
          <button
            className={`nav-item ${tab === 'templates' ? 'active' : ''}`}
            onClick={() => setTab('templates')}
          >
            <LayoutTemplate size={17} />
            <span>模板库</span>
            <span className="nav-count">{TEMPLATES.length}</span>
          </button>
          <button className={`nav-item ${tab === 'trash' ? 'active' : ''}`} onClick={() => setTab('trash')}>
            <Trash2 size={17} />
            <span>回收站</span>
            <span className="nav-count">{trashCount}</span>
          </button>
        </nav>

        <div className="sidebar-foot">
          本地存储 · 无需登录
          <br />
          数据仅保存在当前浏览器
        </div>
      </aside>

      <main className="home-main">
        <header className="home-topbar">
          <div>
            <h1>
              {tab === 'files' ? '我的文件' : tab === 'templates' ? '模板库' : '回收站'}
            </h1>
            <p className="home-sub">{TAB_SUBTITLE[tab]}</p>
          </div>
          <div className="home-actions">
            <div className="search-box">
              <Search size={15} />
              <input
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
                placeholder={tab === 'templates' ? '搜索模板' : tab === 'trash' ? '搜索回收站' : '搜索文件'}
              />
              {keyword && (
                <button className="search-clear" onClick={() => setKeyword('')} title="清空">
                  <X size={14} />
                </button>
              )}
            </div>
            {tab === 'files' && (
              <>
                <button
                  className="ghost-btn"
                  onClick={() => xmindRef.current?.click()}
                  title="导入 XMind 文件（.xmind），自动生成一份思维导图"
                >
                  <FileUp size={15} /> 导入 XMind
                </button>
                <button className="ghost-btn" onClick={() => fileRef.current?.click()}>
                  <Upload size={15} /> 导入 JSON
                </button>
                <button className="primary-btn" onClick={() => void createBlank('flow')}>
                  <Plus size={15} /> 新建流程图
                </button>
                <button className="primary-btn soft" onClick={() => void createBlank('mind')}>
                  <Plus size={15} /> 新建思维导图
                </button>
              </>
            )}
            {tab === 'trash' && trashCount > 0 && (
              <button className="ghost-btn danger" onClick={() => void emptyTrash()}>
                <Trash2 size={15} /> 清空回收站
              </button>
            )}
          </div>
        </header>

        {tab === 'files' && (
          <>
            {loading ? (
              <p className="home-empty-text">正在加载…</p>
            ) : files.length === 0 ? (
              <div className="home-empty">
                <div className="empty-illustration">
                  <FileJson size={30} />
                </div>
                <h2>{keyword ? '没有匹配的文件' : '还没有文件'}</h2>
                <p>{keyword ? '换个关键词试试' : '从空白创建，或从模板库挑一个开始'}</p>
                {!keyword && (
                  <div className="empty-actions">
                    <button className="primary-btn" onClick={() => void createBlank('flow')}>
                      <Plus size={15} /> 新建流程图
                    </button>
                    <button className="primary-btn soft" onClick={() => void createBlank('mind')}>
                      <Plus size={15} /> 新建思维导图
                    </button>
                    <button className="ghost-btn" onClick={() => setTab('templates')}>
                      <LayoutTemplate size={15} /> 浏览模板
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="doc-grid">
                {files.map((meta) => (
                  <div
                    key={meta.id}
                    className="doc-card"
                    onClick={() => onOpen(meta.id)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') onOpen(meta.id)
                    }}
                  >
                    <div className={`doc-thumb ${meta.type}`}>
                      {meta.type === 'flow' ? <Workflow size={24} /> : <GitBranch size={24} />}
                    </div>
                    <div className="doc-info">
                      <div className="doc-title">{meta.title}</div>
                      <div className="doc-meta">
                        {meta.type === 'flow' ? '流程图' : '思维导图'} · {formatTime(meta.updatedAt)}
                      </div>
                    </div>
                    <div className="doc-actions">
                      <button
                        title="重命名"
                        onClick={(e) => {
                          e.stopPropagation()
                          void renameDoc(meta)
                        }}
                      >
                        <Pencil size={15} />
                      </button>
                      <button
                        title="移入回收站"
                        onClick={(e) => {
                          e.stopPropagation()
                          void trashDoc(meta)
                        }}
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        )}

        {tab === 'templates' && (
          <>
            <div className="template-tabs" role="tablist" aria-label="模板分类">
              {TEMPLATE_TABS.map((t) => (
                <button
                  key={t.key}
                  role="tab"
                  aria-selected={tplTab === t.key}
                  className={`template-tab ${tplTab === t.key ? 'active' : ''}`}
                  onClick={() => setTplTab(t.key)}
                >
                  {t.label}
                </button>
              ))}
            </div>
            {templates.length === 0 ? (
              <div className="home-empty">
                <div className="empty-illustration">
                  <LayoutTemplate size={28} />
                </div>
                <h2>没有匹配的模板</h2>
                <p>换个关键词或切换分类看看</p>
              </div>
            ) : (
              <div className="template-grid">
                {templates.map((tpl) => (
                  <button
                    key={tpl.id}
                    className="template-card"
                    onClick={() => void createFromTemplate(tpl)}
                    title={`使用「${tpl.name}」模板`}
                  >
                    <div className="template-cover">
                      <TemplatePreview tpl={tpl} />
                    </div>
                    <div className="template-body">
                      <strong>{tpl.name}</strong>
                      <p>{tpl.description}</p>
                    </div>
                    <div className="template-foot">
                      <span
                        className="template-tag"
                        style={{ color: tpl.accent, background: `${tpl.accent}14` }}
                      >
                        {tpl.type === 'flow' ? '流程图' : '思维导图'} · {tpl.category}
                      </span>
                      <span className="template-use">
                        <Plus size={14} /> 使用
                      </span>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </>
        )}

        {tab === 'trash' && (
          <>
            {loading ? (
              <p className="home-empty-text">正在加载…</p>
            ) : trashed.length === 0 ? (
              <div className="home-empty">
                <div className="empty-illustration">
                  <Trash2 size={28} />
                </div>
                <h2>{keyword ? '没有匹配的文件' : '回收站是空的'}</h2>
                <p>{keyword ? '换个关键词试试' : '删除的文件会暂存在这里'}</p>
              </div>
            ) : (
              <div className="trash-list">
                {trashed.map((meta) => (
                  <div key={meta.id} className="trash-row">
                    <div className={`doc-thumb small ${meta.type}`}>
                      {meta.type === 'flow' ? <Workflow size={18} /> : <GitBranch size={18} />}
                    </div>
                    <div className="doc-info">
                      <div className="doc-title">{meta.title}</div>
                      <div className="doc-meta">
                        {meta.type === 'flow' ? '流程图' : '思维导图'} · 删除于{' '}
                        {formatTime(meta.trashedAt || meta.updatedAt)}
                      </div>
                    </div>
                    <button className="ghost-btn" onClick={() => void restoreDoc(meta)}>
                      <RotateCcw size={14} /> 还原
                    </button>
                    <button className="ghost-btn danger" onClick={() => void deleteForever(meta)}>
                      <X size={14} /> 彻底删除
                    </button>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </main>

      <input
        ref={fileRef}
        type="file"
        accept="application/json,.json"
        hidden
        onChange={(e) => void handleImport(e)}
      />
      <input
        ref={xmindRef}
        type="file"
        accept=".xmind"
        hidden
        onChange={(e) => void handleImportXMind(e)}
      />
    </div>
  )
}
