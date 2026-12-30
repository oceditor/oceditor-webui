import { describe, expect, it } from 'vitest'
import {
  DEFAULT_EXPORT_PREFS,
  buildWatermarkTileDataUrl,
  exportImageFilename,
  formatWatermarkText,
  resolveExportPrefs
} from './exportImage'

describe('导出图片纯函数', () => {
  it('水印文本按占位符替换并保留未知占位符', () => {
    const text = formatWatermarkText('OCEditor · {project} · {title} · {date} · {unknown}', {
      project: '星海',
      title: '提瓦特',
      date: '2026-12-30'
    })
    expect(text).toBe('OCEditor · 星海 · 提瓦特 · 2026-12-30 · {unknown}')
  })

  it('导出文件名清洗非法字符并带日期', () => {
    const date = new Date(2026, 11, 30)
    expect(exportImageFilename('提瓦特/风神:传', date)).toBe('提瓦特_风神_传-20261230.png')
    expect(exportImageFilename('   ', date)).toBe('entry-20261230.png')
  })

  it('平铺水印生成 SVG data URL 且转义文字', () => {
    const url = buildWatermarkTileDataUrl({
      text: 'OCEditor <A&B>',
      angle: -30,
      fontSize: 24,
      tileWidth: 300,
      tileHeight: 160,
      opacity: 0.2
    })
    expect(url.startsWith('data:image/svg+xml;charset=utf-8,')).toBe(true)
    const svg = decodeURIComponent(url.slice('data:image/svg+xml;charset=utf-8,'.length))
    expect(svg).toContain('OCEditor &lt;A&amp;B&gt;')
    expect(svg).toContain('rotate(-30')
    expect(svg).toContain('fill-opacity="0.2"')
  })

  it('本地偏好缺失或格式错误时回退默认值并裁剪宽度', () => {
    expect(resolveExportPrefs(null)).toEqual(DEFAULT_EXPORT_PREFS)
    expect(resolveExportPrefs({ width: 99999, watermark: 'bogus', opacity: 5, text: 3 })).toEqual({
      ...DEFAULT_EXPORT_PREFS,
      width: 2400
    })
    expect(resolveExportPrefs({ width: 100, watermark: 'full', opacity: 0.5, text: '内测' })).toEqual({
      width: 480,
      watermark: 'full',
      opacity: 0.5,
      text: '内测'
    })
  })
})
