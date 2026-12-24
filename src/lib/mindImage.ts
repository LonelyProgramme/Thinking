/**
 * 主题图片块：读取本地图片文件并压缩为可内嵌的 data URL。
 * - 小图（≤ 300KB 且最长边 ≤ 1280px）保留原始 data URL；
 * - 大图按最长边 1280px 等比缩小：PNG 保留透明，其余统一转为 JPEG（质量 0.86）；
 * - 若 PNG 缩小后仍过大，则铺白底转 JPEG，避免文档体积膨胀。
 */

export interface PreparedImage {
  src: string
  /** 最终图片的自然宽度（px） */
  width: number
  /** 最终图片的自然高度（px） */
  height: number
  name: string
  mime: string
}

const MAX_DIMENSION = 1280
const KEEP_ORIGINAL_MAX_BYTES = 300 * 1024
const MAX_DATA_URL_LENGTH = 1_600_000

function readAsDataURL(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result || ''))
    reader.onerror = () => reject(new Error('读取图片失败'))
    reader.readAsDataURL(file)
  })
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('图片解码失败'))
    img.src = src
  })
}

export async function prepareImageFile(file: File): Promise<PreparedImage> {
  if (!file.type.startsWith('image/')) throw new Error('仅支持图片文件')
  const dataUrl = await readAsDataURL(file)
  if (!dataUrl.startsWith('data:image/')) throw new Error('仅支持图片文件')
  const img = await loadImage(dataUrl)
  const naturalWidth = img.naturalWidth || img.width
  const naturalHeight = img.naturalHeight || img.height
  if (!naturalWidth || !naturalHeight) throw new Error('无法读取图片尺寸')

  if (file.size <= KEEP_ORIGINAL_MAX_BYTES && Math.max(naturalWidth, naturalHeight) <= MAX_DIMENSION) {
    return {
      src: dataUrl,
      width: naturalWidth,
      height: naturalHeight,
      name: file.name,
      mime: file.type || 'image/png',
    }
  }

  const scale = Math.min(1, MAX_DIMENSION / Math.max(naturalWidth, naturalHeight))
  const width = Math.max(1, Math.round(naturalWidth * scale))
  const height = Math.max(1, Math.round(naturalHeight * scale))
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('当前浏览器不支持图片压缩')
  ctx.imageSmoothingQuality = 'high'

  const isPng = file.type === 'image/png'
  const draw = (opaqueBackground: boolean) => {
    ctx.clearRect(0, 0, width, height)
    if (opaqueBackground) {
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, width, height)
    }
    ctx.drawImage(img, 0, 0, width, height)
  }

  if (isPng) {
    draw(false)
    let png = canvas.toDataURL('image/png')
    if (png.length <= MAX_DATA_URL_LENGTH) {
      return { src: png, width, height, name: file.name, mime: 'image/png' }
    }
    draw(true)
    png = canvas.toDataURL('image/jpeg', 0.86)
    return { src: png, width, height, name: file.name, mime: 'image/jpeg' }
  }

  draw(true)
  const jpeg = canvas.toDataURL('image/jpeg', 0.86)
  return { src: jpeg, width, height, name: file.name, mime: 'image/jpeg' }
}
