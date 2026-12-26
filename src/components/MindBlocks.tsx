import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'
import { Pencil, Plus, RefreshCw, Trash2 } from 'lucide-react'
import type { MindBlock, MindCodeBlock, MindImageBlock, MindTableBlock } from '../types'
import { useEditorStore } from '../store/editorStore'
import { normalizeTableRows } from '../lib/mindBlocks'
import { prepareImageFile } from '../lib/mindImage'
import { HighlightText } from './HighlightText'

const CODE_LANGUAGES = [
  'javascript',
  'typescript',
  'python',
  'bash',
  'shell',
  'sql',
  'json',
  'html',
  'css',
  'java',
  'go',
  'c',
  'cpp',
  'rust',
  'yaml',
  'markdown',
  'text',
]

interface MindBlocksProps {
  nodeId: string
  blocks: MindBlock[]
  /** 主题文字是否存在（控制内容块上方的间距） */
  hasText: boolean
  /** 搜索关键词：代码块 / 表格内的命中片段高亮 */
  highlight?: string
}

interface BlockDialogShellProps {
  title: string
  children: ReactNode
  onCancel: () => void
  onSave?: () => void
}

/** 内容块编辑弹窗外壳：遮罩阻止事件冒泡到画布节点，Esc 取消、Ctrl+Enter 保存 */
function BlockDialogShell({ title, children, onCancel, onSave }: BlockDialogShellProps) {
  return (
    <div
      className="block-dialog-backdrop nodrag nopan"
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault()
          e.stopPropagation()
          onCancel()
        } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && onSave) {
          e.preventDefault()
          e.stopPropagation()
          onSave()
        }
      }}
    >
      <div className="block-dialog" role="dialog" aria-modal="true" aria-label={title}>
        <div className="block-dialog-head">
          <span>{title}</span>
          <button type="button" className="block-dialog-close" aria-label="关闭" onClick={onCancel}>
            ×
          </button>
        </div>
        <div className="block-dialog-body">{children}</div>
        <div className="block-dialog-foot">
          <button type="button" className="secondary-btn" onClick={onCancel}>
            取消
          </button>
          {onSave && (
            <button type="button" className="primary-btn" onClick={onSave}>
              保存
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

interface CodeDialogProps {
  block: MindCodeBlock
  onCancel: () => void
  onSave: (patch: { text: string; language: string }) => void
}

function CodeBlockDialog({ block, onCancel, onSave }: CodeDialogProps) {
  const [text, setText] = useState(block.text)
  const [language, setLanguage] = useState(block.language ?? '')
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    const el = textareaRef.current
    if (!el) return
    el.focus()
    const end = el.value.length
    el.setSelectionRange(end, end)
  }, [])

  const onTab = (e: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key !== 'Tab') return
    e.preventDefault()
    const el = e.currentTarget
    const start = el.selectionStart
    const end = el.selectionEnd
    const next = `${text.slice(0, start)}  ${text.slice(end)}`
    setText(next)
    window.requestAnimationFrame(() => {
      el.selectionStart = el.selectionEnd = start + 2
    })
  }

  return (
    <BlockDialogShell title="编辑代码块" onCancel={onCancel} onSave={() => onSave({ text, language })}>
      <div className="block-dialog-row">
        <label className="block-dialog-field">
          <span>语言</span>
          <input
            type="text"
            list="mind-code-language-list"
            value={language}
            onChange={(e) => setLanguage(e.target.value)}
            placeholder="javascript / python / bash…（可留空）"
            aria-label="代码语言"
          />
        </label>
        <datalist id="mind-code-language-list">
          {CODE_LANGUAGES.map((lang) => (
            <option key={lang} value={lang} />
          ))}
        </datalist>
      </div>
      <textarea
        ref={textareaRef}
        className="block-code-textarea"
        value={text}
        spellCheck={false}
        placeholder="在这里输入或粘贴代码…"
        aria-label="代码内容"
        onChange={(e) => setText(e.target.value)}
        onKeyDown={onTab}
      />
      <div className="block-dialog-hint">Tab 插入 2 个空格缩进；Ctrl + Enter 保存，Esc 取消</div>
    </BlockDialogShell>
  )
}

interface TableDialogProps {
  block: MindTableBlock
  onCancel: () => void
  onSave: (patch: { rows: string[][]; header: boolean; colWidths: (number | null)[] }) => void
}

function TableBlockDialog({ block, onCancel, onSave }: TableDialogProps) {
  const initial = useMemo(() => {
    const rows = normalizeTableRows(block.rows)
    const cols = rows[0].length
    const widths: (number | null)[] = Array.from({ length: cols }, (_, i) => {
      const w = block.colWidths?.[i]
      return typeof w === 'number' && w > 0 ? Math.round(w) : null
    })
    return { rows, widths }
  }, [block])
  const [rows, setRows] = useState<string[][]>(initial.rows)
  const [header, setHeader] = useState(block.header === true)
  const [widths, setWidths] = useState<(number | null)[]>(initial.widths)
  const gridRef = useRef<HTMLDivElement>(null)
  const cols = rows[0]?.length ?? 1

  useEffect(() => {
    const input = gridRef.current?.querySelector('input')
    input?.focus()
  }, [])

  const updateCell = (r: number, c: number, value: string) => {
    setRows((prev) => prev.map((row, ri) => (ri === r ? row.map((cell, ci) => (ci === c ? value : cell)) : row)))
  }
  const addRow = () => setRows((prev) => [...prev, Array.from({ length: cols }, () => '')])
  const removeRow = (r: number) => {
    if (rows.length <= 1) return
    setRows((prev) => prev.filter((_, i) => i !== r))
  }
  const addCol = () => {
    setRows((prev) => prev.map((row) => [...row, '']))
    setWidths((prev) => [...prev, null])
  }
  const removeCol = (c: number) => {
    if (cols <= 1) return
    setRows((prev) => prev.map((row) => row.filter((_, i) => i !== c)))
    setWidths((prev) => prev.filter((_, i) => i !== c))
  }
  const submit = () => {
    onSave({
      rows: rows.map((row) => row.slice()),
      header,
      colWidths: widths.map((w) => (typeof w === 'number' && Number.isFinite(w) && w > 0 ? Math.round(w) : null)),
    })
  }

  return (
    <BlockDialogShell title="编辑表格" onCancel={onCancel} onSave={submit}>
      <div className="tbl-toolbar">
        <button type="button" className="secondary-btn tbl-tool-btn" onClick={addRow}>
          <Plus size={13} /> 添加行
        </button>
        <button type="button" className="secondary-btn tbl-tool-btn" onClick={addCol}>
          <Plus size={13} /> 添加列
        </button>
        <label className="tbl-header-toggle">
          <input type="checkbox" checked={header} onChange={(e) => setHeader(e.target.checked)} />
          <span>首行作为表头</span>
        </label>
      </div>

      <div
        className="tbl-col-config"
        style={{ gridTemplateColumns: `repeat(${cols}, minmax(88px, 1fr)) 26px` }}
        aria-label="列宽设置"
      >
        {widths.map((w, c) => (
          <div className="tbl-col-field" key={c}>
            <input
              type="number"
              min={30}
              max={800}
              step={10}
              placeholder={`列 ${c + 1} 宽`}
              value={w ?? ''}
              aria-label={`第 ${c + 1} 列宽度`}
              onChange={(e) => {
                const raw = e.target.value
                const next = raw === '' ? null : Math.max(30, Math.min(800, Number(raw) || 30))
                setWidths((prev) => prev.map((item, i) => (i === c ? next : item)))
              }}
            />
            <button
              type="button"
              className="tbl-icon-btn"
              title="删除该列"
              aria-label={`删除第 ${c + 1} 列`}
              disabled={cols <= 1}
              onClick={() => removeCol(c)}
            >
              ×
            </button>
          </div>
        ))}
        <span />
      </div>

      <div className="tbl-edit-scroll" ref={gridRef}>
        <table className="tbl-edit-table">
          <tbody>
            {rows.map((row, r) => (
              <tr key={r}>
                {row.map((cell, c) => (
                  <td key={c} className={header && r === 0 ? 'is-head' : ''}>
                    <input
                      type="text"
                      value={cell}
                      aria-label={`第 ${r + 1} 行第 ${c + 1} 列`}
                      placeholder={header && r === 0 ? '表头' : ''}
                      onChange={(e) => updateCell(r, c, e.target.value)}
                    />
                  </td>
                ))}
                <td className="tbl-row-op">
                  <button
                    type="button"
                    className="tbl-icon-btn"
                    title="删除该行"
                    aria-label={`删除第 ${r + 1} 行`}
                    disabled={rows.length <= 1}
                    onClick={() => removeRow(r)}
                  >
                    ×
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="block-dialog-hint">列宽留空表示自动分配；Ctrl + Enter 保存，Esc 取消</div>
    </BlockDialogShell>
  )
}

/**
 * 主题内容块渲染：代码块 / 图片 / 表格按顺序显示在主题文字下方。
 * - 双击代码块或表格（或右上角编辑按钮）打开编辑弹窗；
 * - 图片右上角可更换或删除；
 * - 双击内容块不会冒泡触发主题文字编辑。
 */
export function MindBlocks({ nodeId, blocks, hasText, highlight }: MindBlocksProps) {
  const updateMindBlock = useEditorStore((s) => s.updateMindBlock)
  const removeMindBlock = useEditorStore((s) => s.removeMindBlock)
  const [editing, setEditing] = useState<{ id: string; type: 'code' | 'table' } | null>(null)
  const [replaceId, setReplaceId] = useState<string | null>(null)
  const [error, setError] = useState('')
  const replaceInputRef = useRef<HTMLInputElement>(null)
  const editingBlock = editing ? blocks.find((b) => b.id === editing.id) : undefined

  const pickReplace = (blockId: string) => {
    setError('')
    setReplaceId(blockId)
    const input = replaceInputRef.current
    if (!input) return
    input.value = ''
    input.click()
  }

  const onReplaceFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    const id = replaceId
    e.target.value = ''
    setReplaceId(null)
    if (!file || !id) return
    try {
      const prepared = await prepareImageFile(file)
      updateMindBlock(nodeId, id, {
        src: prepared.src,
        name: prepared.name,
        width: prepared.width,
        height: prepared.height,
      })
      setError('')
    } catch {
      setError('图片读取失败，请更换图片重试')
    }
  }

  const renderCode = (block: MindCodeBlock) => (
    <div
      key={block.id}
      className="mind-block mind-block-code nodrag nopan"
      data-block-id={block.id}
      data-block-type="code"
      onDoubleClick={(e) => {
        e.stopPropagation()
        setEditing({ id: block.id, type: 'code' })
      }}
    >
      <div className="mind-block-head">
        <span className="mind-block-lang">{block.language || '代码'}</span>
        <span className="mind-block-actions nodrag nopan">
          <button
            type="button"
            className="mind-block-btn"
            title="编辑代码块"
            aria-label="编辑代码块"
            onClick={(e) => {
              e.stopPropagation()
              setEditing({ id: block.id, type: 'code' })
            }}
          >
            <Pencil size={12} />
          </button>
          <button
            type="button"
            className="mind-block-btn"
            title="删除代码块"
            aria-label="删除代码块"
            onClick={(e) => {
              e.stopPropagation()
              removeMindBlock(nodeId, block.id)
            }}
          >
            <Trash2 size={12} />
          </button>
        </span>
      </div>
      {block.text ? (
        <pre className="mind-code-pre">
          <code>
            <HighlightText text={block.text} highlight={highlight} />
          </code>
        </pre>
      ) : (
        <div className="mind-block-empty">空代码块：双击或点击编辑填写代码</div>
      )}
    </div>
  )

  const renderTable = (block: MindTableBlock) => {
    const rows = normalizeTableRows(block.rows)
    const cols = rows[0].length
    const header = block.header === true
    return (
      <div
        key={block.id}
        className="mind-block mind-block-table nodrag nopan"
        data-block-id={block.id}
        data-block-type="table"
        onDoubleClick={(e) => {
          e.stopPropagation()
          setEditing({ id: block.id, type: 'table' })
        }}
      >
        <div className="mind-table-scroll nowheel">
          <table className="mind-table">
            {block.colWidths && block.colWidths.length > 0 && (
              <colgroup>
                {rows[0].map((_, c) => {
                  const w = block.colWidths?.[c]
                  return <col key={c} style={typeof w === 'number' && w > 0 ? { width: w } : undefined} />
                })}
              </colgroup>
            )}
            {header ? (
              <>
                <thead>
                  <tr>
                    {rows[0].map((cell, c) => (
                      <th key={c} scope="col">
                        <HighlightText text={cell} highlight={highlight} />
                      </th>
                    ))}
                  </tr>
                </thead>
                {rows.length > 1 && (
                  <tbody>
                    {rows.slice(1).map((row, r) => (
                      <tr key={r}>
                        {row.slice(0, cols).map((cell, c) => (
                          <td key={c}>
                            <HighlightText text={cell} highlight={highlight} />
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                )}
              </>
            ) : (
              <tbody>
                {rows.map((row, r) => (
                  <tr key={r}>
                    {row.map((cell, c) => (
                      <td key={c}>
                        <HighlightText text={cell} highlight={highlight} />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            )}
          </table>
        </div>
        <span className="mind-block-actions nodrag nopan">
          <button
            type="button"
            className="mind-block-btn"
            title="编辑表格"
            aria-label="编辑表格"
            onClick={(e) => {
              e.stopPropagation()
              setEditing({ id: block.id, type: 'table' })
            }}
          >
            <Pencil size={12} />
          </button>
          <button
            type="button"
            className="mind-block-btn"
            title="删除表格"
            aria-label="删除表格"
            onClick={(e) => {
              e.stopPropagation()
              removeMindBlock(nodeId, block.id)
            }}
          >
            <Trash2 size={12} />
          </button>
        </span>
      </div>
    )
  }

  const renderImage = (block: MindImageBlock) => (
    <div
      key={block.id}
      className="mind-block mind-block-image nodrag nopan"
      data-block-id={block.id}
      data-block-type="image"
      onDoubleClick={(e) => e.stopPropagation()}
    >
      <img src={block.src} alt={block.alt || block.name || '主题图片'} draggable={false} />
      <span className="mind-block-actions nodrag nopan">
        <button
          type="button"
          className="mind-block-btn"
          title="更换图片"
          aria-label="更换图片"
          onClick={(e) => {
            e.stopPropagation()
            pickReplace(block.id)
          }}
        >
          <RefreshCw size={12} />
        </button>
        <button
          type="button"
          className="mind-block-btn"
          title="删除图片"
          aria-label="删除图片"
          onClick={(e) => {
            e.stopPropagation()
            removeMindBlock(nodeId, block.id)
          }}
        >
          <Trash2 size={12} />
        </button>
      </span>
    </div>
  )

  return (
    <div className={`mind-blocks ${hasText ? 'has-text' : ''}`} onDoubleClick={(e) => e.stopPropagation()}>
      {blocks.map((block) => {
        if (block.type === 'code') return renderCode(block)
        if (block.type === 'table') return renderTable(block)
        return renderImage(block)
      })}
      <input
        ref={replaceInputRef}
        type="file"
        accept="image/*"
        className="mind-block-file-input"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => void onReplaceFile(e)}
      />
      {error && (
        <div className="mind-block-error" role="alert">
          {error}
        </div>
      )}
      {editing &&
        editingBlock &&
        editingBlock.type === 'code' &&
        createPortal(
          <CodeBlockDialog
            key={editingBlock.id}
            block={editingBlock}
            onCancel={() => setEditing(null)}
            onSave={(patch) => {
              updateMindBlock(nodeId, editingBlock.id, patch)
              setEditing(null)
            }}
          />,
          document.body,
        )}
      {editing &&
        editingBlock &&
        editingBlock.type === 'table' &&
        createPortal(
          <TableBlockDialog
            key={editingBlock.id}
            block={editingBlock}
            onCancel={() => setEditing(null)}
            onSave={(patch) => {
              updateMindBlock(nodeId, editingBlock.id, patch)
              setEditing(null)
            }}
          />,
          document.body,
        )}
    </div>
  )
}
