import { useEffect, useState, type CSSProperties, type MouseEvent as ReactMouseEvent } from 'react'
import { Bold, ChevronDown, Italic, Strikethrough, Underline } from 'lucide-react'
import {
  TEXT_COLOR_PALETTE,
  colorValueToCss,
  parseCssColor,
  type RunStyleKey,
  type RunStylePatch,
} from '../lib/richText'
import type { MindNumberFormat } from '../lib/mindNumbering'
import type { HeadingApplyAction, SelectionHeadingInfo } from '../lib/mindOutline'

export interface ToolbarAnchor {
  /** 工具栏水平中心（已夹在视口内） */
  left: number
  /** placement=above：选区上方锚点（工具栏底边贴住）；below：选区下方锚点（工具栏顶边贴住） */
  top: number
  placement: 'above' | 'below'
}

export interface SelectionStyles {
  bold: boolean
  italic: boolean
  underline: boolean
  strikethrough: boolean
  fontSize: number
  color: string
}

interface Props {
  anchor: ToolbarAnchor
  styles: SelectionStyles
  swatches: string[]
  paletteOpen: boolean
  /** 选中段落当前的编号格式（一致时高亮对应按钮） */
  numbering: MindNumberFormat | null
  /** 选中段落当前的标题状态 */
  heading: SelectionHeadingInfo
  onTogglePalette: () => void
  onToggleStyle: (key: RunStyleKey) => void
  onApplyPatch: (patch: RunStylePatch, restoreFocus: boolean) => void
  /** 给选中文字所在段落添加编号；传 null 清除编号前缀 */
  onApplyNumbering: (format: MindNumberFormat | null) => void
  /** 把选中段落设为标题 / 取消标题 / 恢复自动识别 */
  onApplyHeading: (action: HeadingApplyAction) => void
  onClearFormat: () => void
  onRefocus: () => void
}

const SIZE_OPTIONS = [10, 12, 14, 16, 18, 20, 22, 24, 28, 32, 36, 40, 48]
const NUMBER_OPTIONS: { format: MindNumberFormat; label: string; title: string; aria: string }[] = [
  { format: 'arabic', label: '1.', title: '按段落编号：1. 2. 3.', aria: '数字编号 1.' },
  { format: 'roman', label: 'I.', title: '按段落编号：I. II. III.（罗马数字，最大 3999）', aria: '罗马数字编号 I.' },
  { format: 'bullet', label: '·', title: '按段落编号：· 项目符号', aria: '圆点编号 ·' },
]
const TOOLBAR_HEIGHT = 44
const PALETTE_HEIGHT = 336
const HEADING_MENU_HEIGHT = 252

function clampAlphaPercent(raw: string): number {
  const value = parseFloat(raw)
  if (!Number.isFinite(value)) return 100
  return Math.max(0, Math.min(100, value))
}

function preventBlur(e: ReactMouseEvent) {
  // 保持编辑区焦点与选区，点击按钮/色块不触发失焦提交
  e.preventDefault()
}

export function SelectionToolbar({
  anchor,
  styles,
  swatches,
  paletteOpen,
  numbering,
  heading,
  onTogglePalette,
  onToggleStyle,
  onApplyPatch,
  onApplyNumbering,
  onApplyHeading,
  onClearFormat,
  onRefocus,
}: Props) {
  const current = parseCssColor(styles.color)
  const [hexDraft, setHexDraft] = useState((current?.hex.slice(1) ?? 'FFFFFF').toUpperCase())
  const [alphaDraft, setAlphaDraft] = useState(String(Math.round((current?.alpha ?? 1) * 100)))
  const [headingOpen, setHeadingOpen] = useState(false)

  // 选区/标题状态真正变化（或工具栏位置变化）时才收起标题菜单；
  // 用内容签名比较，避免 selectionchange 重建对象导致菜单刚打开就被关闭
  const headingMenuKey = [
    heading.allHeading ? '1' : '0',
    heading.level ?? '',
    heading.mixed ? '1' : '0',
    heading.selection.map((p) => `${p.index}:${p.key}`).join(','),
    anchor.left,
    anchor.top,
    anchor.placement,
  ].join('|')

  useEffect(() => {
    setHeadingOpen(false)
  }, [headingMenuKey])

  // 调色板打开或选区颜色变化（点色块、原生取色器等）时同步输入框
  useEffect(() => {
    if (!paletteOpen) return
    const parsed = parseCssColor(styles.color)
    if (!parsed) return
    setHexDraft(parsed.hex.slice(1))
    setAlphaDraft(String(Math.round(parsed.alpha * 100)))
  }, [paletteOpen, styles.color])

  const validHex = /^[0-9A-F]{6}$/.test(hexDraft)
  const previewCss = validHex
    ? colorValueToCss({ hex: `#${hexDraft}`, alpha: clampAlphaPercent(alphaDraft) / 100 })
    : styles.color

  const roundedSize = Math.round(styles.fontSize)
  const sizes = SIZE_OPTIONS.includes(roundedSize)
    ? SIZE_OPTIONS
    : [...SIZE_OPTIONS, roundedSize].sort((a, b) => a - b)

  const paletteSide: 'above' | 'below' =
    anchor.placement === 'above'
      ? anchor.top - TOOLBAR_HEIGHT - 12 >= PALETTE_HEIGHT
        ? 'above'
        : 'below'
      : anchor.top - 12 >= PALETTE_HEIGHT
        ? 'above'
        : 'below'
  const headingSide: 'above' | 'below' =
    anchor.placement === 'above'
      ? anchor.top - TOOLBAR_HEIGHT - 12 >= HEADING_MENU_HEIGHT
        ? 'above'
        : 'below'
      : anchor.top - 12 >= HEADING_MENU_HEIGHT
        ? 'above'
        : 'below'
  const headingAny = heading.selection.some((p) => p.headingLevel !== null)
  const headingHasOverride = heading.selection.some((p) => p.overrideLevel !== null)
  const headingUniform = heading.allHeading && !heading.mixed && heading.level !== null
  const headingStatus = heading.allHeading
    ? heading.mixed || heading.level === null
      ? '多级标题'
      : `${heading.level} 级标题`
    : headingAny
      ? '部分为标题'
      : '正文'
  const closeHeadingMenu = () => setHeadingOpen(false)
  const toggleHeadingMenu = () => {
    if (paletteOpen) onTogglePalette()
    setHeadingOpen((open) => !open)
  }

  const applyHex = (hexRaw: string, alphaPercent: number, restoreFocus: boolean) => {
    const parsed = parseCssColor(hexRaw.startsWith('#') ? hexRaw : `#${hexRaw}`)
    if (!parsed) return
    const alpha = Math.max(0, Math.min(1, clampAlphaPercent(String(alphaPercent)) / 100))
    onApplyPatch({ color: colorValueToCss({ hex: parsed.hex, alpha }) }, restoreFocus)
  }

  const chooseSwatch = (color: string) => {
    const parsed = parseCssColor(color)
    if (!parsed) return
    const hex = parsed.hex.slice(1)
    setHexDraft(hex)
    setAlphaDraft('100')
    onApplyPatch({ color: colorValueToCss({ hex: parsed.hex, alpha: 1 }) }, true)
  }

  const commitHexInput = (restoreFocus: boolean) => {
    if (!validHex) {
      const parsed = parseCssColor(styles.color)
      if (parsed) setHexDraft(parsed.hex.slice(1))
      return
    }
    applyHex(hexDraft, clampAlphaPercent(alphaDraft), restoreFocus)
  }

  const commitAlphaInput = (restoreFocus: boolean) => {
    if (alphaDraft === '') {
      const parsed = parseCssColor(styles.color)
      setAlphaDraft(String(Math.round((parsed?.alpha ?? 1) * 100)))
      return
    }
    const clamped = clampAlphaPercent(alphaDraft)
    setAlphaDraft(String(Math.round(clamped)))
    if (validHex) applyHex(hexDraft, clamped, restoreFocus)
  }

  return (
    <div data-rich-toolbar className="rich-toolbar-root" data-placement={anchor.placement} style={{ left: anchor.left, top: anchor.top }}>
      <div className="rich-toolbar" role="toolbar" aria-label="文字格式工具栏">
        <div className="rt-size" title="字号">
          <span className="rt-aa">Aa</span>
          <select
            className="rt-size-select"
            value={String(roundedSize)}
            aria-label="字号"
            onChange={(e) => {
              const value = Number(e.target.value)
              if (Number.isFinite(value)) onApplyPatch({ fontSize: value }, true)
            }}
          >
            {sizes.map((size) => (
              <option key={size} value={size}>
                {size}
              </option>
            ))}
          </select>
        </div>
        <span className="rt-divider" />
        <button
          type="button"
          className={`rt-btn ${styles.bold ? 'active' : ''}`}
          aria-label="加粗"
          aria-pressed={styles.bold}
          title="加粗 (Ctrl+B)"
          onMouseDown={preventBlur}
          onClick={() => onToggleStyle('bold')}
        >
          <Bold size={16} />
        </button>
        <button
          type="button"
          className={`rt-btn ${styles.italic ? 'active' : ''}`}
          aria-label="斜体"
          aria-pressed={styles.italic}
          title="斜体 (Ctrl+I)"
          onMouseDown={preventBlur}
          onClick={() => onToggleStyle('italic')}
        >
          <Italic size={16} />
        </button>
        <button
          type="button"
          className={`rt-btn ${styles.strikethrough ? 'active' : ''}`}
          aria-label="删除线"
          aria-pressed={styles.strikethrough}
          title="删除线"
          onMouseDown={preventBlur}
          onClick={() => onToggleStyle('strikethrough')}
        >
          <Strikethrough size={16} />
        </button>
        <button
          type="button"
          className={`rt-btn ${styles.underline ? 'active' : ''}`}
          aria-label="下划线"
          aria-pressed={styles.underline}
          title="下划线 (Ctrl+U)"
          onMouseDown={preventBlur}
          onClick={() => onToggleStyle('underline')}
        >
          <Underline size={16} />
        </button>
        <button
          type="button"
          className={`rt-btn rt-color-btn ${paletteOpen ? 'active' : ''}`}
          aria-label="文字颜色"
          aria-expanded={paletteOpen}
          title="文字颜色"
          onMouseDown={preventBlur}
          onClick={() => {
            setHeadingOpen(false)
            onTogglePalette()
          }}
        >
          <span className="rt-color-dot" style={{ background: styles.color }} />
        </button>
        <span className="rt-divider" />
        {NUMBER_OPTIONS.map((item) => (
          <button
            key={item.format}
            type="button"
            className={`rt-btn rt-num-btn ${numbering === item.format ? 'active' : ''}`}
            data-format={item.format}
            aria-label={item.aria}
            aria-pressed={numbering === item.format}
            title={item.title}
            onMouseDown={preventBlur}
            onClick={() => onApplyNumbering(item.format)}
          >
            {item.label}
          </button>
        ))}
        <button
          type="button"
          className="rt-btn rt-num-clear"
          aria-label="清除编号"
          title="清除编号：去掉所选段落开头的编号前缀"
          onMouseDown={preventBlur}
          onClick={() => onApplyNumbering(null)}
        >
          清除编号
        </button>
        <span className="rt-divider" />
        <div className="rt-heading">
          <button
            type="button"
            className={`rt-btn rt-heading-btn ${headingAny ? 'active' : ''}`}
            aria-label="标题级别"
            aria-haspopup="menu"
            aria-expanded={headingOpen}
            title="把所选段落设为标题（会随编号自动识别，也可在这里手动修改）"
            onMouseDown={preventBlur}
            onClick={toggleHeadingMenu}
          >
            <span>{headingUniform && heading.level ? `H${heading.level}` : '标题'}</span>
            <ChevronDown size={12} />
          </button>
          {headingOpen && (
            <div
              className="rt-heading-menu"
              data-side={headingSide}
              role="menu"
              aria-label="标题级别"
            >
              <div className="rt-heading-status">
                已选 {heading.selection.length} 段 · {headingStatus}
              </div>
              {([1, 2, 3] as const).map((level) => (
                <button
                  key={level}
                  type="button"
                  role="menuitemradio"
                  aria-checked={headingUniform && heading.level === level}
                  className={`rt-heading-item${headingUniform && heading.level === level ? ' active' : ''}`}
                  onMouseDown={preventBlur}
                  onClick={() => {
                    closeHeadingMenu()
                    onApplyHeading(level)
                  }}
                >
                  <span className="rt-h-badge">{`H${level}`}</span>
                  <span className="rt-h-name">{`${level} 级标题`}</span>
                  <span className={`rt-h-sample rt-h${level}`}>标题</span>
                </button>
              ))}
              <div className="rt-menu-sep" />
              <button
                type="button"
                role="menuitem"
                className="rt-heading-item rt-heading-plain"
                disabled={!headingAny}
                onMouseDown={preventBlur}
                onClick={() => {
                  closeHeadingMenu()
                  onApplyHeading(0)
                }}
              >
                取消标题
              </button>
              <button
                type="button"
                role="menuitem"
                className="rt-heading-item rt-heading-plain"
                disabled={!headingHasOverride}
                title="清除手动设置，恢复按编号自动识别"
                onMouseDown={preventBlur}
                onClick={() => {
                  closeHeadingMenu()
                  onApplyHeading('auto')
                }}
              >
                恢复自动识别
              </button>
              <div className="rt-heading-tip">
                自动识别「7 包」「1.1 概述」「一、背景」等编号行；再次点击同级标题可取消
              </div>
            </div>
          )}
        </div>
      </div>

      {paletteOpen && (
        <div className="rich-palette" data-side={paletteSide} role="dialog" aria-label="文字颜色">
          <div className="rt-swatch-grid">
            {TEXT_COLOR_PALETTE.map((color) => {
              const parsed = parseCssColor(color)
              const active = parsed && current && parsed.hex === current.hex && current.alpha >= 0.999
              return (
                <button
                  key={color}
                  type="button"
                  className={`rt-swatch ${active ? 'active' : ''}`}
                  style={{ background: color }}
                  title={color}
                  aria-label={`颜色 ${color}`}
                  onMouseDown={preventBlur}
                  onClick={() => chooseSwatch(color)}
                />
              )
            })}
          </div>

          <div className="rt-color-controls">
            <label className="rt-hex-field" title="十六进制颜色，如 F5222D">
              <span>#</span>
              <input
                value={hexDraft}
                maxLength={6}
                spellCheck={false}
                aria-label="十六进制颜色"
                onChange={(e) => {
                  const next = e.target.value.replace(/[^0-9a-fA-F]/g, '').toUpperCase().slice(0, 6)
                  setHexDraft(next)
                  if (/^[0-9A-F]{6}$/.test(next)) applyHex(next, clampAlphaPercent(alphaDraft), false)
                }}
                onBlur={() => commitHexInput(false)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    commitHexInput(true)
                  } else if (e.key === 'Escape') {
                    e.preventDefault()
                    onRefocus()
                  }
                }}
              />
            </label>
            <label className="rt-alpha-field" title="不透明度 0 ~ 100%">
              <input
                value={alphaDraft}
                inputMode="numeric"
                maxLength={3}
                aria-label="不透明度百分比"
                onChange={(e) => {
                  const next = e.target.value.replace(/[^\d]/g, '').slice(0, 3)
                  setAlphaDraft(next)
                  if (next !== '' && /^[0-9A-F]{6}$/.test(hexDraft)) {
                    applyHex(hexDraft, clampAlphaPercent(next), false)
                  }
                }}
                onBlur={() => commitAlphaInput(false)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    commitAlphaInput(true)
                  } else if (e.key === 'Escape') {
                    e.preventDefault()
                    onRefocus()
                  }
                }}
              />
              <span>%</span>
            </label>
            <span className="rt-preview" style={{ background: previewCss }} title="当前颜色预览" />
            <label className="rt-wheel" title="自定义颜色">
              <input
                type="color"
                value={validHex ? `#${hexDraft}` : '#FFFFFF'}
                aria-label="自定义颜色"
                onChange={(e) => {
                  const hex = e.target.value.replace('#', '').toUpperCase()
                  if (/^[0-9A-F]{6}$/.test(hex)) {
                    setHexDraft(hex)
                    applyHex(hex, clampAlphaPercent(alphaDraft), false)
                  }
                }}
              />
            </label>
          </div>

          {swatches.length > 0 && (
            <div className="rt-style-section">
              <div className="rt-section-title">
                <ChevronDown size={12} /> 当前风格
              </div>
              <div className="rt-style-swatches">
                {swatches.map((color, index) => (
                  <button
                    key={`${color}-${index}`}
                    type="button"
                    className="rt-style-swatch"
                    style={{ background: color }}
                    title={`应用 ${color}`}
                    aria-label={`应用 ${color}`}
                    onMouseDown={preventBlur}
                    onClick={() => chooseSwatch(color)}
                  />
                ))}
              </div>
            </div>
          )}

          <div className="rt-palette-foot">
            <button
              type="button"
              className="rt-text-btn"
              onMouseDown={preventBlur}
              onClick={() => onApplyPatch({ color: null }, true)}
            >
              清除文字颜色
            </button>
            <button
              type="button"
              className="rt-text-btn"
              onMouseDown={preventBlur}
              onClick={() => onClearFormat()}
            >
              清除选中格式
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
