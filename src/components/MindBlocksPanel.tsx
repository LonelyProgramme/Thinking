import { useRef, useState, type ChangeEvent } from 'react'
import { Code2, Image as ImageIcon, Table2 } from 'lucide-react'
import { useEditorStore } from '../store/editorStore'
import { prepareImageFile } from '../lib/mindImage'

const MAX_IMAGE_BYTES = 15 * 1024 * 1024

/** 属性面板「内容块」区域：给当前思维导图主题插入代码块 / 图片 / 表格 */
export function MindBlocksPanel({ nodeId, blockCount }: { nodeId: string; blockCount: number }) {
  const addMindCodeBlock = useEditorStore((s) => s.addMindCodeBlock)
  const addMindImageBlock = useEditorStore((s) => s.addMindImageBlock)
  const addMindTableBlock = useEditorStore((s) => s.addMindTableBlock)
  const inputRef = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const onPickImages = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? [])
    e.target.value = ''
    if (!files.length) return
    setError('')
    setBusy(true)
    try {
      for (const file of files) {
        if (!file.type.startsWith('image/')) {
          setError('仅支持图片文件')
          continue
        }
        if (file.size > MAX_IMAGE_BYTES) {
          setError('图片过大（单张最大 15MB），请压缩后再插入')
          continue
        }
        try {
          const prepared = await prepareImageFile(file)
          addMindImageBlock(nodeId, {
            src: prepared.src,
            name: prepared.name,
            width: prepared.width,
            height: prepared.height,
          })
        } catch {
          setError('图片读取失败，请更换图片重试')
        }
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <div className="panel-heading spaced">
        <span>内容块</span>
      </div>
      <div className="button-row block-insert-row">
        <button
          type="button"
          className="secondary-btn"
          title="在主题内容下方插入代码块，插入后双击代码块填写代码"
          onClick={() => addMindCodeBlock(nodeId)}
        >
          <Code2 size={14} /> 代码块
        </button>
        <button
          type="button"
          className="secondary-btn"
          disabled={busy}
          title="插入图片（支持粘贴到文件选择框的常见图片格式，自动压缩到 1280px 内）"
          onClick={() => inputRef.current?.click()}
        >
          <ImageIcon size={14} /> {busy ? '处理中…' : '图片'}
        </button>
        <button
          type="button"
          className="secondary-btn"
          title="在主题内容下方插入表格，插入后双击表格编辑单元格"
          onClick={() => addMindTableBlock(nodeId)}
        >
          <Table2 size={14} /> 表格
        </button>
      </div>
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        multiple
        hidden
        aria-label="选择图片文件"
        onChange={(e) => void onPickImages(e)}
      />
      {error && (
        <p className="panel-hint block-insert-error" role="alert">
          {error}
        </p>
      )}
      <p className="panel-hint">
        {blockCount > 0
          ? `已插入 ${blockCount} 个内容块：双击代码块或表格可编辑，内容块右上角可编辑 / 更换图片 / 删除；编辑文字时也可直接粘贴截图，或把图片拖到主题上。`
          : '代码块、图片、表格会显示在主题文字下方，随文档一起保存和导出 JSON；编辑文字时可直接粘贴截图，也可把图片文件拖到主题上。'}
      </p>
    </>
  )
}
