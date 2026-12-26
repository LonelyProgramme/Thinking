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
import type { MindHeadingOverride, MindTheme, TextRun } from '../types'
import { useEditorStore } from '../store/editorStore'
import { MIND_THEMES } from '../lib/mindTheme'
import {
  applyHeadingAction,
  buildMindOutline,
  getSelectionHeadingInfo,
  type HeadingApplyAction,
  type SelectionHeadingInfo,
} from '../lib/mindOutline'
import {
  buildEditFoldSetup,
  composeFullRuns,
  expandEditFold,
  foldChipHtml,
  resolveFoldedKeys,
  runsToEditorHtml,
  type EditFold,
} from '../lib/mindEditFolds'
import {
  FOLD_ANCHOR,
  clearRunStyles,
  formatRuns,
  normalizeRuns,
  runsFromLabel,
  runsInRange,
  runsText,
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
  /** 现有手动标题覆盖（编辑中应用「标题」菜单后随内容一起提交） */
  headingOverrides?: MindHeadingOverride[]
  /** 现有折叠标题列表（编辑时折叠区间不展开，仍以占位条显示） */
  foldedHeadings?: string[]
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

// 工具栏宽度约 460px（含段落编号、标题菜单按钮），居中定位时两侧需预留足够边距
const TOOLBAR_H_EDGE_MARGIN = 268

const EMPTY_HEADING_INFO: SelectionHeadingInfo = {
  selection: [],
  allHeading: false,
  level: null,
  mixed: false,
}

/** 标题覆盖的规范化签名：用于判断编辑期间是否改动过（忽略顺序） */
function overrideSignature(list: MindHeadingOverride[]): string {
  return list
    .map((o) => `${o.level}|${o.occurrence}|${o.text}`)
    .sort()
    .join('\n')
}

function copyOverrides(list: MindHeadingOverride[] | undefined): MindHeadingOverride[] {
  if (!list || !list.length) return []
  return list
    .filter((o) => o && typeof o.text === 'string' && o.text.trim() !== '')
    .map((o) => ({ text: o.text.trim(), occurrence: o.occurrence, level: o.level }))
}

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
export function InlineEditor({ id, initial, rich, headingOverrides, foldedHeadings }: Props) {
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
  const [headingInfo, setHeadingInfo] = useState<SelectionHeadingInfo>(EMPTY_HEADING_INFO)

  const initialRuns = useMemo(
    () => (rich && rich.length ? rich : runsFromLabel(initial)),
    [rich, initial],
  )
  const initialOverrides = useMemo(() => copyOverrides(headingOverrides), [headingOverrides])
  // 进入编辑时按现有折叠状态把隐藏区间抽到 folds 中：编辑区只渲染可见文字 + 占位条
  const initialFoldSetup = useMemo(() => {
    const outline = buildMindOutline({
      label: initial,
      headingOverrides: initialOverrides,
      foldedHeadings,
    })
    return {
      ...buildEditFoldSetup(outline, initialRuns),
      initialFoldedKeys: outline.foldedKeys,
    }
  }, [initial, initialRuns, initialOverrides, foldedHeadings])
  const initialHtml = useMemo(
    () => runsToEditorHtml(initialFoldSetup.visibleRuns, initialFoldSetup.folds),
    [initialFoldSetup],
  )
  const initialRich = useMemo(() => normalizeRuns(initialRuns), [initialRuns])
  const overridesRef = useRef<MindHeadingOverride[]>(initialOverrides)
  const foldsRef = useRef<EditFold[]>(initialFoldSetup.folds)
  const initialFoldedKeysRef = useRef<string[]>(initialFoldSetup.initialFoldedKeys)
  const initialNestedKeysRef = useRef<string[]>(initialFoldSetup.nestedKeys)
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
    setHeadingInfo(EMPTY_HEADING_INFO)
  }, [])

  /** 生成编辑区 HTML：把 runs 中的锚点字符还原成折叠占位条 */
  const renderHtml = useCallback(
    (runs: TextRun[]) => runsToEditorHtml(runs, foldsRef.current),
    [],
  )

  /**
   * 修复被浏览器误删的折叠占位条（如全选后删除、退格跨越占位条等）：
   * 在隐藏内容不受影响的前提下，把缺失的占位条补回光标处。
   */
  const syncFoldAnchors = useCallback((el: HTMLElement): boolean => {
    const folds = foldsRef.current
    if (!folds.length) return false
    const present = new Set<string>()
    el.querySelectorAll('[data-ce-ui="fold"]').forEach((node) => {
      const id = node.getAttribute('data-ce-fold')
      if (id != null) present.add(id)
    })
    const missing = folds.filter((fold) => !present.has(String(fold.id)))
    if (!missing.length) return false

    const sel = window.getSelection()
    let range: Range | null = null
    if (sel && sel.rangeCount > 0) {
      const current = sel.getRangeAt(0)
      if (el.contains(current.endContainer)) {
        const endEl =
          current.endContainer.nodeType === Node.ELEMENT_NODE
            ? (current.endContainer as Element)
            : current.endContainer.parentElement
        const insideChip = endEl && el.contains(endEl) ? endEl.closest('[data-ce-ui="fold"]') : null
        range = document.createRange()
        if (insideChip) {
          range.setStartAfter(insideChip)
        } else {
          range.setStart(current.endContainer, current.endOffset)
        }
        range.collapse(true)
      }
    }
    if (!range) {
      range = document.createRange()
      range.selectNodeContents(el)
      range.collapse(false)
    }
    for (const fold of missing) {
      const holder = document.createElement('span')
      holder.innerHTML = foldChipHtml(fold)
      const node = holder.firstElementChild
      if (!node) continue
      range.insertNode(node)
      range.setStartAfter(node)
      range.collapse(true)
    }
    if (sel) {
      sel.removeAllRanges()
      sel.addRange(range)
    }
    return true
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
    // 标题识别基于完整文本（含被折叠隐藏的段落），选区偏移需从可见文字映射回完整文本
    const full = composeFullRuns(runs, foldsRef.current)
    setHeadingInfo(
      getSelectionHeadingInfo(
        full.text,
        full.mapOffset(range.start),
        full.mapOffset(range.end),
        overridesRef.current,
      ),
    )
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
    const full = composeFullRuns(runs, foldsRef.current)
    setHeadingInfo(
      getSelectionHeadingInfo(
        full.text,
        full.mapOffset(range.start),
        full.mapOffset(range.end),
        overridesRef.current,
      ),
    )
    const rect = measureRangeRect(el, range.start, range.end)
    if (rect && (rect.width > 0 || rect.height > 0)) {
      setAnchor(anchorFromRect(rect))
    }
  }, [])

  /** 编辑中点击占位条展开对应标题：把隐藏内容还原为可见文字，继续编辑（提交后持久化为已展开） */
  const expandFoldAt = useCallback(
    (index: number) => {
      const el = rootRef.current
      if (!el) return
      syncFoldAnchors(el)
      const runs = readRunsFromDom(el)
      const expanded = expandEditFold(runs, foldsRef.current, index)
      if (!expanded) return
      foldsRef.current = expanded.folds
      el.innerHTML = runsToEditorHtml(expanded.runs, expanded.folds)
      restoreSelectionByOffsets(el, expanded.caret, expanded.caret, true)
      activeRangeRef.current = null
      setVisible(false)
      setPaletteOpen(false)
      paletteOpenRef.current = false
      setNumbering(null)
      setHeadingInfo(EMPTY_HEADING_INFO)
      readyRef.current = true
    },
    [syncFoldAnchors],
  )

  const applyPatch = useCallback(
    (patch: RunStylePatch, restoreFocus: boolean) => {
      const el = rootRef.current
      const range = activeRangeRef.current
      if (!el || !range) return
      syncFoldAnchors(el)
      const runs = readRunsFromDom(el)
      const next = formatRuns(runs, range.start, range.end, patch)
      el.innerHTML = renderHtml(next)
      if (restoreFocus) restoreSelectionByOffsets(el, range.start, range.end, true)
      updateToolbarFromRuns(next, range, el)
    },
    [renderHtml, syncFoldAnchors, updateToolbarFromRuns],
  )

  const toggleStyle = useCallback(
    (key: RunStyleKey) => {
      const el = rootRef.current
      const range = activeRangeRef.current
      if (!el || !range) return
      syncFoldAnchors(el)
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
    [applyPatch, refreshFromSelection, syncFoldAnchors],
  )

  const clearFormat = useCallback(() => {
    const el = rootRef.current
    const range = activeRangeRef.current
    if (!el || !range) return
    syncFoldAnchors(el)
    const runs = readRunsFromDom(el)
    const next = clearRunStyles(runs, range.start, range.end)
    el.innerHTML = renderHtml(next)
    restoreSelectionByOffsets(el, range.start, range.end, true)
    updateToolbarFromRuns(next, range, el)
  }, [renderHtml, syncFoldAnchors, updateToolbarFromRuns])

  /** 按段落添加/清除编号：作用于选区覆盖到的段落，编号沿用段落首字的局部样式 */
  const applyNumbering = useCallback(
    (format: MindNumberFormat | null) => {
      const el = rootRef.current
      const range = activeRangeRef.current
      if (!el || !range) return
      syncFoldAnchors(el)
      const runs = readRunsFromDom(el)
      const result = applyParagraphNumbering(runs, range.start, range.end, format)
      setNumbering(result.active)
      if (!result.changed) return
      el.innerHTML = renderHtml(result.runs)
      activeRangeRef.current = result.range
      restoreSelectionByOffsets(el, result.range.start, result.range.end, true)
      updateToolbarFromRuns(result.runs, result.range, el)
    },
    [renderHtml, syncFoldAnchors, updateToolbarFromRuns],
  )

  const refocus = useCallback(() => {
    const el = rootRef.current
    if (!el) return
    el.focus({ preventScroll: true })
    const range = activeRangeRef.current
    if (range) restoreSelectionByOffsets(el, range.start, range.end, true)
  }, [])

  /** 把选区覆盖到的段落设为标题 / 取消标题 / 恢复自动识别（编辑中仅记在 overridesRef，提交时保存） */
  const applyHeading = useCallback(
    (action: HeadingApplyAction) => {
      const el = rootRef.current
      const range = activeRangeRef.current
      if (!el || !range) return
      syncFoldAnchors(el)
      const runs = readRunsFromDom(el)
      const full = composeFullRuns(runs, foldsRef.current)
      const start = full.mapOffset(range.start)
      const end = full.mapOffset(range.end)
      const next = applyHeadingAction(full.text, start, end, overridesRef.current, action)
      overridesRef.current = next ?? []
      setHeadingInfo(
        getSelectionHeadingInfo(full.text, start, end, overridesRef.current),
      )
      refocus()
    },
    [refocus, syncFoldAnchors],
  )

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
        syncFoldAnchors(el)
        // 把可见文字（含锚点）与折叠隐藏内容拼回完整内容后再保存
        const visible = readRunsFromDom(el)
        const full = composeFullRuns(visible, foldsRef.current)
        const trimmed = trimTrailingRuns(full.runs)
        const text = runsText(trimmed)
        if (text) {
          const nextRich = normalizeRuns(trimmed)
          const nextOverrides = overridesRef.current.length ? overridesRef.current : undefined
          const anchorCount = Math.min(full.sentinelPositions.length, foldsRef.current.length)
          const anchorStarts = full.sentinelPositions
            .slice(0, anchorCount)
            .map((pos) => full.mapOffset(pos))
          const nextFolded = resolveFoldedKeys(
            text,
            nextOverrides,
            anchorStarts,
            initialNestedKeysRef.current,
          )
          const foldedChanged =
            JSON.stringify(nextFolded ?? []) !== JSON.stringify(initialFoldedKeysRef.current)
          const changed =
            text !== initial ||
            JSON.stringify(nextRich ?? null) !== JSON.stringify(initialRich ?? null) ||
            overrideSignature(overridesRef.current) !== overrideSignature(initialOverrides) ||
            foldedChanged
          // rich / headingOverrides / foldedHeadings 显式传入（可为 undefined），updateNode 据此保留或清除
          if (changed) {
            updateNode(id, {
              label: text,
              rich: nextRich,
              headingOverrides: nextOverrides,
              foldedHeadings: nextFolded,
            })
          }
        }
      }
      setEditingNode(null)
    },
    [id, initial, initialRich, initialOverrides, updateNode, setEditingNode, syncFoldAnchors],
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
      // 顶部工具栏「关键字链接」按钮：先保留当前选区，点击时读取选中文字后再提交
      if (target instanceof Element && target.closest('[data-keep-text-selection]')) return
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
        if (el) {
          insertTextAtSelection(el, '\n')
          syncFoldAnchors(el)
        }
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
    if (insertTextAtSelection(el, text)) {
      syncFoldAnchors(el)
      refreshFromSelection()
    }
  }

  /** 复制范围包含折叠占位条时，用完整文本（含隐藏内容、不含占位条文案）写剪贴板 */
  const onCopy = (e: ReactClipboardEvent<HTMLDivElement>) => {
    const el = rootRef.current
    if (!el) return
    const sel = getSelectionOffsets(el)
    if (!sel || sel.collapsed) return
    const runs = readRunsFromDom(el)
    if (!runsText(runs).slice(sel.start, sel.end).includes(FOLD_ANCHOR)) return
    const full = composeFullRuns(runs, foldsRef.current)
    const copied = runsText(
      runsInRange(full.runs, full.mapOffset(sel.start), full.mapOffset(sel.end)),
    )
    e.preventDefault()
    e.clipboardData.setData('text/plain', copied)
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
        onCopy={onCopy}
        onInput={() => {
          if (composingRef.current) return
          const el = rootRef.current
          if (el) syncFoldAnchors(el)
          if (readyRef.current) refreshFromSelection()
        }}
        onCompositionStart={() => {
          composingRef.current = true
        }}
        onCompositionEnd={() => {
          composingRef.current = false
          const el = rootRef.current
          if (el) syncFoldAnchors(el)
          if (readyRef.current) refreshFromSelection()
        }}
        onPaste={onPaste}
        onKeyDown={onKeyDown}
        onKeyUp={() => {
          if (composingRef.current || !readyRef.current) return
          refreshFromSelection()
        }}
        onMouseDown={(e) => {
          e.stopPropagation()
          const target = e.target as Element | null
          const chip = target && typeof target.closest === 'function' ? target.closest('[data-ce-ui="fold"]') : null
          if (chip && rootRef.current?.contains(chip)) {
            // 点击占位条仅展开对应标题，不移动光标、不退出编辑
            e.preventDefault()
            const foldId = Number(chip.getAttribute('data-ce-fold'))
            const index = foldsRef.current.findIndex((fold) => fold.id === foldId)
            if (index >= 0) expandFoldAt(index)
          }
        }}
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
            heading={headingInfo}
            onTogglePalette={togglePalette}
            onToggleStyle={toggleStyle}
            onApplyPatch={applyPatch}
            onApplyNumbering={applyNumbering}
            onApplyHeading={applyHeading}
            onClearFormat={clearFormat}
            onRefocus={refocus}
          />,
          document.body,
        )}
    </>
  )
}
