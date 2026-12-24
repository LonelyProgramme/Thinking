import type { MindBlock, MindCodeBlock, MindImageBlock, MindTableBlock } from '../types'

/**
 * 思维导图主题内容块（代码块 / 图片 / 表格）的数据工具：
 * - 数据以 data.blocks 数组保存在节点上，旧文档没有该字段时按空数组处理；
 * - 图片以 data URL 内嵌，导入/导出 JSON 与撤销重做都随文档一起复制；
 * - 内容块不参与主题宽度下限计算：手动宽度按层级统一生效，图片按容器宽度缩放，表格与代码块可横向滚动。
 */

/** 规范化表格行：至少 1 行 1 列、每行列数一致、单元格转字符串 */
export function normalizeTableRows(rows: unknown): string[][] {
  let list: string[][] = []
  if (Array.isArray(rows)) {
    list = rows
      .filter((row): row is unknown[] => Array.isArray(row))
      .map((row) => row.map((cell) => (typeof cell === 'string' ? cell : cell == null ? '' : String(cell))))
  }
  if (!list.length) list = [['']]
  const cols = Math.max(1, ...list.map((row) => row.length))
  return list.map((row) => {
    const next = row.slice(0, cols)
    while (next.length < cols) next.push('')
    return next
  })
}

function sanitizeColWidths(raw: unknown, cols: number): (number | null)[] | undefined {
  if (!Array.isArray(raw)) return undefined
  const out: (number | null)[] = []
  for (let i = 0; i < cols; i++) {
    const value = raw[i]
    if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
      out.push(Math.max(30, Math.min(800, Math.round(value))))
    } else {
      out.push(null)
    }
  }
  return out.some((w) => w != null) ? out : undefined
}

function sanitizeBlock(raw: unknown): MindBlock | null {
  if (!raw || typeof raw !== 'object') return null
  const item = raw as Record<string, unknown>
  if (typeof item.id !== 'string' || !item.id) return null
  const type = item.type

  if (type === 'code') {
    const block: MindCodeBlock = {
      id: item.id,
      type: 'code',
      text: typeof item.text === 'string' ? item.text : '',
    }
    if (typeof item.language === 'string' && item.language.trim()) block.language = item.language.trim()
    return block
  }

  if (type === 'image') {
    if (typeof item.src !== 'string' || !item.src) return null
    const block: MindImageBlock = { id: item.id, type: 'image', src: item.src }
    if (typeof item.name === 'string' && item.name) block.name = item.name
    if (typeof item.alt === 'string' && item.alt) block.alt = item.alt
    if (typeof item.width === 'number' && Number.isFinite(item.width) && item.width > 0) {
      block.width = Math.round(item.width)
    }
    if (typeof item.height === 'number' && Number.isFinite(item.height) && item.height > 0) {
      block.height = Math.round(item.height)
    }
    return block
  }

  if (type === 'table') {
    const rows = normalizeTableRows(item.rows)
    const cols = rows[0].length
    const block: MindTableBlock = {
      id: item.id,
      type: 'table',
      rows,
      header: item.header === true,
    }
    const colWidths = sanitizeColWidths(item.colWidths, cols)
    if (colWidths) block.colWidths = colWidths
    return block
  }

  return null
}

/** 读取节点上的内容块（过滤非法数据，表格维度自动归一化） */
export function getMindBlocks(data: unknown): MindBlock[] {
  const raw = data && typeof data === 'object' ? (data as Record<string, unknown>).blocks : undefined
  if (!Array.isArray(raw)) return []
  const out: MindBlock[] = []
  for (const item of raw) {
    const block = sanitizeBlock(item)
    if (block) out.push(block)
  }
  return out
}

/** 默认插入的代码块：空内容，由用户双击/点击编辑 */
export function createDefaultCodeBlock(id: string): MindCodeBlock {
  return { id, type: 'code', text: '' }
}

/** 默认插入的表格：2 行 2 列，首行为表头 */
export function createDefaultTableBlock(id: string): MindTableBlock {
  return {
    id,
    type: 'table',
    rows: [
      ['标题 1', '标题 2'],
      ['', ''],
    ],
    header: true,
  }
}

/** 导出 XMind 等纯文本场景下内容块的文字摘要 */
export function mindBlockPlainText(block: MindBlock): string {
  if (block.type === 'code') return block.text
  if (block.type === 'image') return `[图片${block.name ? `：${block.name}` : ''}]`
  const rows = normalizeTableRows(block.rows)
  return rows.map((row) => row.join(' | ')).join('\n')
}
