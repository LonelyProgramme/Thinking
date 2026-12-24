import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent as ReactClipboardEvent,
  type FocusEvent as ReactFocusEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react'
import { createPortal } from 'react-dom'
import type { MindTheme, TextRun } from '../types'
import { useEditorStore } from '../store/editorStore'
import { MIND_THEMES } from '../lib/mindTheme'
import {
  clearRunStyles,
  formatRuns,
  normalizeRuns,
  runsFromLabel,
  runsInRange,
  runsText,
  runsToHtml,
  styleAtOffset,
  trimTrailingRuns,
  type RunStyleKey,
  type RunStylePatch,
} from '../lib/richText'
import {
  getSelectionOffsets,
  insertTextAtSelection,
  isSelectionInside,
  measureRangeRect,
  readRunsFromDom,
  restoreSelectionByOffsets,
  selectAllIn,
} from '../lib/richTextDom'
import { applyParagraphNumbering, detectParagraphNumbering } from '../lib/richTextNumbering'
import { prepareImageFile } from '../lib/mindImage'
import type { MindNumberFormat } from '../lib/mindNumbering'
import { SelectionToolbar, type SelectionStyles, type ToolbarAnchor } from './SelectionToolbar'

interface Props {
  id: string
  initial: string
  rich?: TextRun[]
}

interface BaseStyle {
  color: string
  fontSize: number
  bold: boolean
}

interface TextRange {
  start: number
  end: number
}

// 工具栏宽度约 400px（含段落编号按钮），居中定位时两侧需预留足够边距
const TOOLBAR_H_EDGE_MARGIN = 224

function readBaseStyle(el: HTMLElement): BaseStyle {
  const cs = window.getComputedStyle(el)
  const size = parseFloat(cs.fontSize)
  const weight = cs.fontWeight
  return {
    color: cs.color || '#1e293b',
    fontSize: Number.isFinite(size) ? Math.round(size) : 14,
    bold: weight === 'bold' || parseInt(weight, 10) >= 600,
  }
}

function stylesAt(runs: TextRun[], offset: number, base: BaseStyle): SelectionStyles {
  const style = styleAtOffset(runs, offset)
  return {
    bold: style.bold ?? base.bold,
    italic: style.italic ?? false,
    underline: style.underline ?? false,
    strikethrough: style.strikethrough ?? false,
    fontSize: style.fontSize ?? base.fontSize,
    color: style.color ?? base.color,
  }
}

/** 每个内置主题的“当前风格”色板（点击直接应用到选中文字） */
function styleSwatches(theme: MindTheme | undefined): string[] {
  const palette = MIND_THEMES[theme && MIND_THEMES[theme] ? theme : 'classic']
  return [palette.root[1], palette.first[0], palette.root[0], palette.first[1], palette.other[1], palette.edge]
}

function anchorFromRect(rect: DOMRect): ToolbarAnchor {
  const left = Math.max(
    TOOLBAR_H_EDGE_MARGIN,
    Math.min(window.innerWidth - TOOLBAR_H_EDGE_MARGIN, rect.left + rect.width / 2),
  )
  const placement: 'above' | 'below' = rect.top >= 64 ? 'above' : 'below'
  const top =
    placement === 'above'
      ? Math.max(8, rect.top - 10)
      : Math.min(window.innerHeight - 56, rect.bottom + 10)
  return { left, top, placement }
}

/**
 * 节点文字内联富文本编辑（contentEditable）：
 * - 双击进入，初始全选文字；选中部分文字时弹出悬浮格式工具栏（字号/加粗/斜体/删除线/下划线/颜色）；
 * - DOM 只保留文本与带行内样式的 span，提交时序列化成 TextRun[] 与纯文本 label；
 * - Enter 提交、Shift+Enter 换行、Escape 取消、点击编辑区/工具栏以外区域自动提交。
 */
export function InlineEditor({ id, initial, rich }: Props) {
  const updateNode = useEditorStore((s) => s.updateNode)
  const setEditingNode = useEditorStore((s) => s.setEditingNode)
  const addMindImageBlock = useEditorStore((s) => s.addMindImageBlock)
  const docTheme = useEditorStore((s) => s.doc?.theme)

  const rootRef = useRef<HTMLDivElement>(null)
  const doneRef = useRef(false)
  const readyRef = useRef(false)
  const composingRef = useRef(false)
  const baseRef = useRef<BaseStyle | null>(null)
  const activeRangeRef = useRef<TextRange | null>(null)
  const paletteOpenRef = useRef(false)
  const visibleRef = useRef(false)

  const [visible, setVisible] = useState(false)
  const [anchor, setAnchor] = useState<ToolbarAnchor | null>(null)
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [numbering, setNumbering] = useState<MindNumberFormat | null>(null)
  const [styles, setStyles] = useState<SelectionStyles>({
    bold: false,
    italic: false,
    underline: false,
    strikethrough: false,
    fontSize: 14,
    color: '#1e293b',
  })

  const initialRuns = useMemo(
    () => (rich && rich.length ? rich : runsFromLabel(initial)),
    [rich, initial],
  )
  const initialHtml = useMemo(() => runsToHtml(initialRuns), [initialRuns])
  const initialRich = useMemo(() => normalizeRuns(initialRuns), [initialRuns])
  const swatches = useMemo(() => styleSwatches(docTheme), [docTheme])

  useEffect(() => {
    paletteOpenRef.current = paletteOpen
  }, [paletteOpen])

  useEffect(() => {
    visibleRef.current = visible
  }, [visible])

  const hideToolbar = useCallback(() => {
    activeRangeRef.current = null
    setVisible(false)
    setPaletteOpen(false)
    paletteOpenRef.current = false
    setNumbering(null)
  }, [])

  /** 根据编辑区当前原生选区刷新工具栏状态与位置；选区折叠时隐藏工具栏 */
  const refreshFromSelection = useCallback(() => {
    const el = rootRef.current
    if (!el || doneRef.current) return
    const sel = getSelectionOffsets(el)
    // 选区不在编辑区内（例如焦点在调色板输入框）：保留上次保存的选区与工具栏
    if (!sel) return
    if (sel.collapsed) {
      hideToolbar()
      return
    }
    const base = baseRef.current ?? readBaseStyle(el)
    const runs = readRunsFromDom(el)
    const range = { start: sel.start, end: sel.end }
    activeRangeRef.current = range
    setStyles(stylesAt(runs, range.start, base))
    setNumbering(detectParagraphNumbering(runs, range.start, range.end))
    const rect = measureRangeRect(el, range.start, range.end)
    if (!rect || (rect.width === 0 && rect.height === 0)) {
      setVisible(false)
      return
    }
    setAnchor(anchorFromRect(rect))
    setVisible(true)
  }, [hideToolbar])

  /** 命令应用后按新的 runs + 选区刷新工具栏，不依赖 DOM 选区（焦点可能在输入框） */
  const updateToolbarFromRuns = useCallback((runs: TextRun[], range: TextRange, el: HTMLElement) => {
    const base = baseRef.current ?? readBaseStyle(el)
    setStyles(stylesAt(runs, range.start, base))
    setNumbering(detectParagraphNumbering(runs, range.start, range.end))
    const rect = measureRangeRect(el, range.start, range.end)
    if (rect && (rect.width > 0 || rect.height > 0)) {
      setAnchor(anchorFromRect(rect))
    }
  }, [])

  const applyPatch = useCallback(
    (patch: RunStylePatch, restoreFocus: boolean) => {
      const el = rootRef.current
      const range = activeRangeRef.current
      if (!el || !range) return
      const runs = readRunsFromDom(el)
      const next = formatRuns(runs, range.start, range.end, patch)
      el.innerHTML = runsToHtml(next)
      if (restoreFocus) restoreSelectionByOffsets(el, range.start, range.end, true)
      updateToolbarFromRuns(next, range, el)
    },
    [updateToolbarFromRuns],
  )

  const toggleStyle = useCallback(
    (key: RunStyleKey) => {
      const el = rootRef.current
      const range = activeRangeRef.current
      if (!el || !range) return
      refreshFromSelection()
      const activeRange = activeRangeRef.current
      if (!activeRange) return
      const runs = readRunsFromDom(el)
      const parts = runsInRange(runs, activeRange.start, activeRange.end)
      if (!parts.length) return
      const base = baseRef.current ?? readBaseStyle(el)
      const allOn = parts.every((run) =>
        key === 'bold' ? (run.bold ?? base.bold) : Boolean(run[key]),
      )
      applyPatch({ [key]: !allOn } as RunStylePatch, true)
    },
    [applyPatch, refreshFromSelection],
  )

  const clearFormat = useCallback(() => {
    const el = rootRef.current
    const range = activeRangeRef.current
    if (!el || !range) return
    const runs = readRunsFromDom(el)
    const next = clearRunStyles(runs, range.start, range.end)
    el.innerHTML = runsToHtml(next)
    restoreSelectionByOffsets(el, range.start, range.end, true)
    updateToolbarFromRuns(next, range, el)
  }, [updateToolbarFromRuns])

  /** 按段落添加/清除编号：作用于选区覆盖到的段落，编号沿用段落首字的局部样式 */
  const applyNumbering = useCallback(
    (format: MindNumberFormat | null) => {
      const el = rootRef.current
      const range = activeRangeRef.current
      if (!el || !range) return
      const runs = readRunsFromDom(el)
      const result = applyParagraphNumbering(runs, range.start, range.end, format)
      setNumbering(result.active)
      if (!result.changed) return
      el.innerHTML = runsToHtml(result.runs)
      activeRangeRef.current = result.range
      restoreSelectionByOffsets(el, result.range.start, result.range.end, true)
      updateToolbarFromRuns(result.runs, result.range, el)
    },
    [updateToolbarFromRuns],
  )

  const refocus = useCallback(() => {
    const el = rootRef.current
    if (!el) return
    el.focus({ preventScroll: true })
    const range = activeRangeRef.current
    if (range) restoreSelectionByOffsets(el, range.start, range.end, true)
  }, [])

  const togglePalette = useCallback(() => {
    setPaletteOpen((open) => {
      const next = !open
      paletteOpenRef.current = next
      return next
    })
  }, [])

  const finish = useCallback(
    (save: boolean) => {
      if (doneRef.current) return
      doneRef.current = true
      const el = rootRef.current
      if (save && el) {
        const trimmed = trimTrailingRuns(readRunsFromDom(el))
        const text = runsText(trimmed)
        if (text) {
          const nextRich = normalizeRuns(trimmed)
          const changed =
            text !== initial ||
            JSON.stringify(nextRich ?? null) !== JSON.stringify(initialRich ?? null)
          // rich 显式传入（可为 undefined），updateNode 据此保留或清除局部样式
          if (changed) updateNode(id, { label: text, rich: nextRich })
        }
      }
      setEditingNode(null)
    },
    [id, initial, initialRich, updateNode, setEditingNode],
  )
  const finishRef = useRef(finish)
  finishRef.current = finish

  // 进入编辑：聚焦并全选文字；稍后允许工具栏响应选区变化（避免刚进入就弹出）
  useEffect(() => {
    const el = rootRef.current
    if (!el) return
    baseRef.current = readBaseStyle(el)
    el.focus({ preventScroll: true })
    selectAllIn(el)
    const timer = window.setTimeout(() => {
      readyRef.current = true
    }, 100)
    return () => window.clearTimeout(timer)
  }, [])

  // 监听选区变化（鼠标拖选、Shift+方向键等）
  useEffect(() => {
    const onSelectionChange = () => {
      if (!readyRef.current || composingRef.current) return
      const el = rootRef.current
      if (!el) return
      if (document.activeElement !== el && !isSelectionInside(el)) return
      refreshFromSelection()
    }
    document.addEventListener('selectionchange', onSelectionChange)
    return () => document.removeEventListener('selectionchange', onSelectionChange)
  }, [refreshFromSelection])

  // 点击编辑区与工具栏以外的任何地方：先提交再让原点击生效
  useEffect(() => {
    const onOutsideStart = (event: Event) => {
      const target = event.target as Node | null
      const el = rootRef.current
      if (!el || !target) return
      if (el.contains(target)) return
      if (target instanceof Element && target.closest('[data-rich-toolbar]')) return
      finishRef.current(true)
    }
    document.addEventListener('mousedown', onOutsideStart, true)
    document.addEventListener('touchstart', onOutsideStart, true)
    return () => {
      document.removeEventListener('mousedown', onOutsideStart, true)
      document.removeEventListener('touchstart', onOutsideStart, true)
    }
  }, [])

  // 节点尺寸变化（字号调整、布局重排）或窗口缩放时重新定位工具栏
  useEffect(() => {
    const el = rootRef.current
    if (!el) return
    const reposition = () => {
      if (!visibleRef.current) return
      const range = activeRangeRef.current
      if (!range) return
      const rect = measureRangeRect(el, range.start, range.end)
      if (!rect || (rect.width === 0 && rect.height === 0)) return
      const next = anchorFromRect(rect)
      setAnchor((prev) =>
        prev && prev.left === next.left && prev.top === next.top && prev.placement === next.placement
          ? prev
          : next,
      )
    }
    const observer = new ResizeObserver(() => {
      window.requestAnimationFrame(reposition)
    })
    observer.observe(el)
    window.addEventListener('resize', reposition)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', reposition)
    }
  }, [])

  const onBlur = (e: ReactFocusEvent<HTMLDivElement>) => {
    const related = e.relatedTarget as Element | null
    if (related && typeof related.closest === 'function' && related.closest('[data-rich-toolbar]')) {
      return
    }
    finish(true)
  }

  const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    e.stopPropagation()
    if (e.nativeEvent.isComposing || composingRef.current) return
    const mod = e.ctrlKey || e.metaKey
    const key = e.key.toLowerCase()

    if (mod && !e.altKey && (key === 'b' || key === 'i' || key === 'u')) {
      e.preventDefault()
      toggleStyle(key === 'b' ? 'bold' : key === 'i' ? 'italic' : 'underline')
      return
    }
    if (mod && !e.altKey && key === 'a') {
      e.preventDefault()
      const el = rootRef.current
      if (el) {
        selectAllIn(el)
        readyRef.current = true
        refreshFromSelection()
      }
      return
    }
    if (e.key === 'Enter') {
      if (e.shiftKey) {
        e.preventDefault()
        const el = rootRef.current
        if (el) insertTextAtSelection(el, '\n')
        refreshFromSelection()
        return
      }
      e.preventDefault()
      finish(true)
    } else if (e.key === 'Escape') {
      e.preventDefault()
      if (paletteOpenRef.current) {
        setPaletteOpen(false)
        paletteOpenRef.current = false
        refocus()
      } else {
        finish(false)
      }
    } else if (e.key === 'Tab') {
      e.preventDefault()
      finish(true)
    }
  }

  const onPaste = (e: ReactClipboardEvent<HTMLDivElement>) => {
    e.preventDefault()
    const el = rootRef.current
    if (!el) return
    // 剪贴板里是图片（如截图）：作为图片块插入主题内容，不当作文字粘贴
    const imageFiles: File[] = []
    for (const item of Array.from(e.clipboardData?.items ?? [])) {
      if (item.kind === 'file' && item.type.startsWith('image/')) {
        const file = item.getAsFile()
        if (file) imageFiles.push(file)
      }
    }
    if (!imageFiles.length) {
      for (const file of Array.from(e.clipboardData?.files ?? [])) {
        if (file.type.startsWith('image/')) imageFiles.push(file)
      }
    }
    if (imageFiles.length) {
      // 仅思维导图主题支持图片块（文档类型由调用方保证；流程图节点不会出现主题）
      if (useEditorStore.getState().doc?.type !== 'mind') return
      void (async () => {
        for (const file of imageFiles) {
          try {
            const prepared = await prepareImageFile(file)
            addMindImageBlock(id, {
              src: prepared.src,
              name: prepared.name,
              width: prepared.width,
              height: prepared.height,
            })
          } catch {
            /* 无法解析的剪贴板图片忽略 */
          }
        }
      })()
      return
    }
    const text = e.clipboardData.getData('text/plain').replace(/\r\n?/g, '\n')
    if (!text) return
    if (insertTextAtSelection(el, text)) refreshFromSelection()
  }

  return (
    <>
      <div
        ref={rootRef}
        className="inline-editor nodrag nopan"
        contentEditable
        suppressContentEditableWarning
        spellCheck={false}
        role="textbox"
        aria-multiline="true"
        aria-label="编辑文字"
        dangerouslySetInnerHTML={{ __html: initialHtml }}
        onBlur={onBlur}
        onInput={() => {
          if (!composingRef.current && readyRef.current) refreshFromSelection()
        }}
        onCompositionStart={() => {
          composingRef.current = true
        }}
        onCompositionEnd={() => {
          composingRef.current = false
          if (readyRef.current) refreshFromSelection()
        }}
        onPaste={onPaste}
        onKeyDown={onKeyDown}
        onKeyUp={() => {
          if (composingRef.current || !readyRef.current) return
          refreshFromSelection()
        }}
        onMouseDown={(e) => e.stopPropagation()}
        onMouseUp={() => {
          readyRef.current = true
          refreshFromSelection()
        }}
        onDoubleClick={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
      />
      {visible &&
        anchor &&
        createPortal(
          <SelectionToolbar
            anchor={anchor}
            styles={styles}
            swatches={swatches}
            paletteOpen={paletteOpen}
            numbering={numbering}
            onTogglePalette={togglePalette}
            onToggleStyle={toggleStyle}
            onApplyPatch={applyPatch}
            onApplyNumbering={applyNumbering}
            onClearFormat={clearFormat}
            onRefocus={refocus}
          />,
          document.body,
        )}
    </>
  )
}
