import { safeFileName, type Project } from '@oceditor/core'
import { toPng } from 'html-to-image'
import { blobBytes, dataUrl } from '../data/repository'
import type { WatermarkStyle } from './exportPolicy'

export const EXPORT_PREFS_KEY = 'oceditor.exportImage.v1'
export const EXPORT_WIDTH_MIN = 480
export const EXPORT_WIDTH_MAX = 2400
export const MAX_CANVAS_HEIGHT = 16000

export interface ExportPrefs {
  width: number
  watermark: WatermarkStyle
  opacity: number
  text: string
}

export const DEFAULT_EXPORT_PREFS: ExportPrefs = {
  width: 1080,
  watermark: 'off',
  opacity: 0.18,
  text: 'OCEditor · {project} · {title}'
}

const WATERMARK_STYLES: readonly WatermarkStyle[] = ['off', 'corner', 'tile', 'full']

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

function resolveOpacity(raw: unknown, fallback: number): number {
  return typeof raw === 'number' && Number.isFinite(raw) && raw >= 0.05 && raw <= 1 ? raw : fallback
}

export function resolveExportPrefs(raw: unknown): ExportPrefs {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_EXPORT_PREFS }
  const record = raw as Record<string, unknown>
  const width =
    typeof record.width === 'number' && Number.isFinite(record.width)
      ? clamp(Math.round(record.width), EXPORT_WIDTH_MIN, EXPORT_WIDTH_MAX)
      : DEFAULT_EXPORT_PREFS.width
  const watermark = WATERMARK_STYLES.includes(record.watermark as WatermarkStyle)
    ? (record.watermark as WatermarkStyle)
    : DEFAULT_EXPORT_PREFS.watermark
  const opacity = resolveOpacity(record.opacity, DEFAULT_EXPORT_PREFS.opacity)
  const text = typeof record.text === 'string' ? record.text : DEFAULT_EXPORT_PREFS.text
  return { width, watermark, opacity, text }
}

export function loadExportPrefs(): ExportPrefs {
  try {
    return resolveExportPrefs(JSON.parse(localStorage.getItem(EXPORT_PREFS_KEY) ?? 'null'))
  } catch {
    return { ...DEFAULT_EXPORT_PREFS }
  }
}

export function saveExportPrefs(prefs: ExportPrefs): void {
  try {
    localStorage.setItem(EXPORT_PREFS_KEY, JSON.stringify(prefs))
  } catch {
    // localStorage 不可用时仅保留内存态
  }
}

export function formatWatermarkText(
  template: string,
  vars: { project: string; title: string; date: string }
): string {
  return template.replace(/\{(project|title|date)\}/g, (_, key: string) =>
    String(vars[key as keyof typeof vars] ?? '')
  )
}

export function formatDateStamp(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}${month}${day}`
}

export function exportImageFilename(title: string, date: Date): string {
  const base = safeFileName(title.trim() || 'entry', 'entry')
  return `${base}-${formatDateStamp(date)}.png`
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

export interface WatermarkTileOptions {
  text: string
  angle: number
  fontSize: number
  tileWidth: number
  tileHeight: number
  opacity: number
}

/** 生成平铺水印的背景图（data URL），文字按角度旋转铺在一个 tile 内。 */
export function buildWatermarkTileDataUrl(options: WatermarkTileOptions): string {
  const { text, angle, fontSize, tileWidth, tileHeight, opacity } = options
  const cx = tileWidth / 2
  const cy = tileHeight / 2
  const fontFamily = "-apple-system, BlinkMacSystemFont, 'Segoe UI', 'Microsoft YaHei', sans-serif"
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${tileWidth}" height="${tileHeight}" ` +
    `viewBox="0 0 ${tileWidth} ${tileHeight}">` +
    `<text x="${cx}" y="${cy}" transform="rotate(${angle} ${cx} ${cy})" ` +
    `text-anchor="middle" dominant-baseline="middle" font-family="${fontFamily}" ` +
    `font-size="${fontSize}" fill="rgb(31,35,40)" fill-opacity="${opacity}">${escapeXml(text)}</text>` +
    `</svg>`
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}

export interface AssetUrlSource {
  assetUrl(projectId: string, assetId: string): Promise<string>
}

/** 把工程资产逐个转成 data URL，正文图片才能在 foreignObject 中画出；单个资产失败直接跳过。 */
export async function loadAssetDataUrls(
  project: Project,
  source: AssetUrlSource
): Promise<Record<string, string>> {
  const urls: Record<string, string> = {}
  for (const meta of project.assetIndex) {
    try {
      const url = await source.assetUrl(project.id, meta.id)
      urls[meta.id] = dataUrl(meta.mime, await blobBytes(url))
    } catch {
      // 缺失的资产不阻塞导出
    }
  }
  return urls
}

/** 等待字体与节点内图片加载完成，避免截到空白图。 */
export async function waitForReady(node: HTMLElement): Promise<void> {
  if (typeof document !== 'undefined' && 'fonts' in document) {
    await document.fonts.ready.catch(() => undefined)
  }
  const images = Array.from(node.querySelectorAll('img'))
  await Promise.all(
    images.map((img) => {
      if (img.complete && img.naturalWidth > 0) return Promise.resolve()
      return new Promise<void>((resolve) => {
        const done = () => resolve()
        img.addEventListener('load', done, { once: true })
        img.addEventListener('error', done, { once: true })
        setTimeout(done, 3000)
      })
    })
  )
}

export interface RenderPngOptions {
  width: number
  pixelRatio?: number
  backgroundColor?: string
}

/** DOM → PNG data URL；超高内容自动降低 pixelRatio，仍超画布上限则报错。 */
export async function renderNodeToPng(node: HTMLElement, options: RenderPngOptions): Promise<string> {
  const { width, pixelRatio = 2, backgroundColor = '#ffffff' } = options
  const height = Math.max(node.scrollHeight, node.offsetHeight, 1)
  let ratio = pixelRatio
  while (ratio > 1 && height * ratio > MAX_CANVAS_HEIGHT) ratio = Math.max(1, Math.round((ratio - 0.25) * 100) / 100)
  if (height * ratio > MAX_CANVAS_HEIGHT) {
    throw new Error('内容过长，无法导出为单张图片，请缩短正文或减少字段')
  }
  return toPng(node, { width, pixelRatio: ratio, backgroundColor, cacheBust: true })
}
