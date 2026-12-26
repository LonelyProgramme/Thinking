import type { TextRun } from '../types'
import { FOLD_ANCHOR, mergeRuns, runsText } from './richText'

/**
 * contentEditable 富文本编辑的 DOM 读写辅助：
 * 编辑区内部只保留文本节点和带行内样式的 <span>（换行用真实 \n 文本 + pre-wrap 展示），
 * 这样 DOM ↔ TextRun[] 的转换可逆、可预测。
 */

function parseStyleElement(el: HTMLElement, inherited: Omit<TextRun, 'text'>): Omit<TextRun, 'text'> {
  const next = { ...inherited }
  const tag = el.tagName.toLowerCase()
  const st = el.style

  if (st.color) next.color = st.color
  if (st.fontSize) {
    const px = parseFloat(st.fontSize)
    if (Number.isFinite(px) && px > 0) next.fontSize = Math.round(px * 100) / 100
  }
  if (st.fontWeight) {
    const w = st.fontWeight.toLowerCase()
    next.bold = w === 'bold' || w === 'bolder' || parseInt(w, 10) >= 600
  }
  if (st.fontStyle) {
    next.italic = st.fontStyle === 'italic' || st.fontStyle === 'oblique'
  }
  const deco = `${st.textDecorationLine || ''} ${st.textDecoration || ''}`
  if (deco.trim()) {
    next.underline = deco.includes('underline')
    next.strikethrough = deco.includes('line-through')
  }

  if (tag === 'b' || tag === 'strong') next.bold = true
  if (tag === 'i' || tag === 'em') next.italic = true
  if (tag === 'u') next.underline = true
  if (tag === 's' || tag === 'strike' || tag === 'del') next.strikethrough = true
  return next
}

/** 读取 contentEditable（或其片段）里的文字与局部样式 */
export function readRunsFromDom(root: Node): TextRun[] {
  const runs: TextRun[] = []

  const push = (text: string, style: Omit<TextRun, 'text'>) => {
    if (!text) return
    const run: TextRun = { text, ...style }
    runs.push(run)
  }

  const walk = (node: Node, style: Omit<TextRun, 'text'>) => {
    if (node.nodeType === Node.TEXT_NODE) {
      push(node.textContent || '', style)
      return
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return
    const el = node as HTMLElement
    const tag = el.tagName.toLowerCase()
    if (tag === 'br') {
      push('\n', style)
      return
    }
    // 标题折叠占位条：在 runs 中视为 1 个锚点字符（不读取其显示文字），便于偏移与变换保持一致
    if (el.getAttribute('data-ce-ui') === 'fold') {
      push(FOLD_ANCHOR, {})
      return
    }
    const nextStyle = parseStyleElement(el, style)
    // 粘贴等极端情况下可能出现的块级结构：按换行保留
    const isBlock = tag === 'div' || tag === 'p'
    if (isBlock && runs.length) push('\n', nextStyle)
    for (const child of Array.from(el.childNodes)) walk(child, nextStyle)
  }

  if (root.nodeType === Node.TEXT_NODE) {
    walk(root, {})
  } else {
    // 元素或 DocumentFragment：从子节点开始遍历，根节点自身不带样式
    for (const child of Array.from(root.childNodes)) walk(child, {})
  }
  return mergeRuns(runs)
}

function currentSelection(): Selection | null {
  if (typeof window === 'undefined') return null
  return window.getSelection()
}

export function isSelectionInside(root: HTMLElement): boolean {
  const sel = currentSelection()
  if (!sel || sel.rangeCount === 0) return false
  const range = sel.getRangeAt(0)
  return root.contains(range.startContainer) && root.contains(range.endContainer)
}

/** 读取当前选区在节点纯文本中的字符偏移（按起始/结束排序） */
export function getSelectionOffsets(root: HTMLElement): { start: number; end: number; collapsed: boolean } | null {
  const sel = currentSelection()
  if (!sel || sel.rangeCount === 0) return null
  const range = sel.getRangeAt(0)
  if (!root.contains(range.startContainer) || !root.contains(range.endContainer)) return null
  const start = offsetOfPoint(root, range.startContainer, range.startOffset)
  const end = offsetOfPoint(root, range.endContainer, range.endOffset)
  return { start: Math.min(start, end), end: Math.max(start, end), collapsed: start === end }
}

/** 某 DOM 位置对应的纯文本偏移：借助 Range 截取前段内容再序列化，天然处理跨 span 与换行 */
function offsetOfPoint(root: HTMLElement, container: Node, offset: number): number {
  const range = document.createRange()
  range.selectNodeContents(root)
  try {
    range.setEnd(container, offset)
  } catch {
    return runsText(readRunsFromDom(root)).length
  }
  const frag = range.cloneContents()
  return runsText(readRunsFromDom(frag)).length
}

interface TextPoint {
  node: Node
  offset: number
}

/** 折叠占位条在文本偏移中按 1 个锚点字符计（内部显示文字不计入） */
function isFoldUi(el: Element): boolean {
  return el.getAttribute('data-ce-ui') === 'fold'
}

function locateOffset(root: HTMLElement, target: number): TextPoint {
  let total = 0
  let lastText: Text | null = null
  let result: TextPoint | null = null

  const visit = (node: Node): boolean => {
    if (node.nodeType === Node.TEXT_NODE) {
      const text = node.textContent || ''
      const len = text.length
      if (target <= total + len) {
        result = { node, offset: Math.max(0, Math.min(len, target - total)) }
        return true
      }
      total += len
      lastText = node as Text
      return false
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return false
    const el = node as Element
    // 文本节点按字符数计；<br> 与折叠占位条各按 1 个字符计（与序列化规则一致）
    if (el.tagName === 'BR' || isFoldUi(el)) {
      const parent = el.parentNode
      if (parent) {
        const index = Array.prototype.indexOf.call(parent.childNodes, el)
        if (target <= total) {
          result = { node: parent, offset: index }
          return true
        }
        if (target <= total + 1) {
          result = { node: parent, offset: index + 1 }
          return true
        }
      }
      total += 1
      return false
    }
    for (const child of Array.from(node.childNodes)) {
      if (visit(child)) return true
    }
    return false
  }

  for (const child of Array.from(root.childNodes)) {
    if (visit(child)) break
  }
  if (result) return result
  if (lastText) {
    const node = lastText as Text
    return { node, offset: (node.textContent || '').length }
  }
  return { node: root, offset: 0 }
}

/** 按纯文本偏移恢复选区；focus 为 true 时把焦点交还编辑区 */
export function restoreSelectionByOffsets(
  root: HTMLElement,
  start: number,
  end: number,
  focus = true,
): void {
  if (focus && document.activeElement !== root) {
    root.focus({ preventScroll: true })
  }
  const sel = currentSelection()
  if (!sel) return
  const a = locateOffset(root, start)
  const b = locateOffset(root, end)
  const range = document.createRange()
  try {
    range.setStart(a.node, a.offset)
    range.setEnd(b.node, b.offset)
  } catch {
    return
  }
  sel.removeAllRanges()
  sel.addRange(range)
}

/** 计算 [start, end) 文字在屏幕上的包围盒（用于悬浮工具栏定位），与当前焦点无关 */
export function measureRangeRect(root: HTMLElement, start: number, end: number): DOMRect | null {
  const a = locateOffset(root, start)
  const b = locateOffset(root, end)
  const range = document.createRange()
  try {
    range.setStart(a.node, a.offset)
    range.setEnd(b.node, b.offset)
  } catch {
    return null
  }
  const rect = range.getBoundingClientRect()
  if (rect.width === 0 && rect.height === 0) {
    const rects = range.getClientRects()
    return rects.length ? rects[0] : null
  }
  return rect
}

export function selectAllIn(root: HTMLElement): void {
  const sel = currentSelection()
  if (!sel) return
  const range = document.createRange()
  range.selectNodeContents(root)
  sel.removeAllRanges()
  sel.addRange(range)
}

/** 判断光标之后是否还有可见内容（文字或换行）；用于在末尾换行时补占位 <br> */
function hasContentAfter(root: HTMLElement, range: Range): boolean {
  const tail = document.createRange()
  try {
    tail.setStart(range.endContainer, range.endOffset)
    tail.setEnd(root, root.childNodes.length)
  } catch {
    return true
  }
  const frag = tail.cloneContents()
  const walker = document.createTreeWalker(frag, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
    acceptNode(node) {
      if (node.nodeType === Node.TEXT_NODE) return NodeFilter.FILTER_ACCEPT
      if (node.nodeType === Node.ELEMENT_NODE) {
        const el = node as Element
        if (el.tagName === 'BR') return NodeFilter.FILTER_ACCEPT
        // 折叠占位条不算“光标之后的可见内容”，整棵跳过
        if (isFoldUi(el)) return NodeFilter.FILTER_REJECT
      }
      return NodeFilter.FILTER_SKIP
    },
  })
  let node: Node | null = walker.nextNode()
  while (node) {
    if (node.nodeType === Node.TEXT_NODE) {
      if ((node.textContent || '').length > 0) return true
    } else {
      return true
    }
    node = walker.nextNode()
  }
  return false
}

/**
 * 在选区处插入纯文本（Shift+Enter 换行、纯文本粘贴），失败返回 false。
 * 换行统一转成 <br>；如果换行落在内容末尾，会额外补一个占位 <br> 并把光标放在两者之间，
 * 否则 contentEditable 会把光标归一化到换行前，导致接着输入的文字跑到换行前面。
 */
export function insertTextAtSelection(root: HTMLElement, text: string): boolean {
  const sel = currentSelection()
  if (!sel || sel.rangeCount === 0) return false
  const range = sel.getRangeAt(0)
  if (!root.contains(range.startContainer) || !root.contains(range.endContainer)) return false
  range.deleteContents()
  const atTail = !hasContentAfter(root, range)
  const normalized = text.replace(/\r\n?/g, '\n')
  const lines = normalized.split('\n')
  for (let i = 0; i < lines.length; i++) {
    if (i > 0) {
      const br = document.createElement('br')
      range.insertNode(br)
      range.setStartAfter(br)
      range.collapse(true)
    }
    if (lines[i]) {
      const node = document.createTextNode(lines[i])
      range.insertNode(node)
      range.setStartAfter(node)
      range.collapse(true)
    }
  }
  // 末尾换行：补一个不可见的占位 <br>，光标停在占位符之前（新的一行）
  if (atTail && normalized.endsWith('\n')) {
    const placeholder = document.createElement('br')
    range.insertNode(placeholder)
    range.setStartBefore(placeholder)
    range.collapse(true)
  }
  sel.removeAllRanges()
  sel.addRange(range)
  return true
}
