import { toPng, toSvg } from 'html-to-image'
import { getNodesBounds, getViewportForBounds } from '@xyflow/react'
import type { Node } from '@xyflow/react'
import type { DiagramDoc } from '../types'
import { buildXMindFile } from './xmind'

function safeFileName(name: string): string {
  return (name || '未命名').replace(/[\\/:*?"<>|]/g, '_').slice(0, 80)
}

function triggerDownload(href: string, filename: string) {
  const a = document.createElement('a')
  a.href = href
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
}

/** 导出 XMind 文件：思维导图按原层级导出；流程图转为大纲式导图 */
export function downloadXMind(doc: DiagramDoc): void {
  const bytes = buildXMindFile(doc)
  const blob = new Blob([bytes], { type: 'application/octet-stream' })
  const url = URL.createObjectURL(blob)
  triggerDownload(url, `${safeFileName(doc.title)}.xmind`)
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function downloadJSON(doc: DiagramDoc): void {
  const blob = new Blob([JSON.stringify(doc, null, 2)], { type: 'application/json;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  triggerDownload(url, `${safeFileName(doc.title)}.json`)
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export async function readJSONFile(file: File): Promise<DiagramDoc> {
  const text = await file.text()
  const data = JSON.parse(text) as DiagramDoc
  if (!data || !Array.isArray(data.nodes) || !Array.isArray(data.edges) || !data.type) {
    throw new Error('文件格式不正确，缺少 nodes / edges / type 字段')
  }
  return data
}

interface RenderOptions {
  width: number
  height: number
  transform: string
  backgroundColor: string
}

async function renderImage(
  mode: 'png' | 'svg',
  nodes: Node[],
  element: HTMLElement,
): Promise<{ dataUrl: string; width: number; height: number }> {
  if (!nodes.length) throw new Error('画布为空，无法导出图片')

  const bounds = getNodesBounds(nodes)
  const width = Math.max(600, Math.ceil(bounds.width) + 160)
  const height = Math.max(400, Math.ceil(bounds.height) + 160)
  const viewport = getViewportForBounds(bounds, width, height, 0.5, 2, 0.1)
  const options: RenderOptions = {
    width,
    height,
    transform: `translate(${viewport.x}px, ${viewport.y}px) scale(${viewport.zoom})`,
    backgroundColor: '#ffffff',
  }
  const renderer = mode === 'png' ? toPng : toSvg
  const dataUrl = await renderer(element, {
    backgroundColor: options.backgroundColor,
    width: options.width,
    height: options.height,
    pixelRatio: mode === 'png' ? 2 : 1,
    style: {
      width: `${options.width}px`,
      height: `${options.height}px`,
      transform: options.transform,
    },
  })
  return { dataUrl, width, height }
}

export async function downloadPNG(nodes: Node[], title: string, element: HTMLElement): Promise<void> {
  const { dataUrl } = await renderImage('png', nodes, element)
  triggerDownload(dataUrl, `${safeFileName(title)}.png`)
}

export async function downloadSVG(nodes: Node[], title: string, element: HTMLElement): Promise<void> {
  const { dataUrl } = await renderImage('svg', nodes, element)
  triggerDownload(dataUrl, `${safeFileName(title)}.svg`)
}
