import { describe, expect, it } from 'vitest'
import type { ExportImageSettings, Project } from '@oceditor/core'
import { resolveExportPolicy } from './exportPolicy'

function projectWith(exportImage?: Partial<ExportImageSettings>): Project {
  return { settings: exportImage === undefined ? {} : { exportImage } } as unknown as Project
}

describe('导出图片策略', () => {
  it('工程未配置策略时按默认值兜底', () => {
    const policy = resolveExportPolicy(projectWith(), 'owner')
    expect(policy.canExport).toBe(true)
    expect(policy.watermarkLocked).toBe(false)
    expect(policy.watermarkText).toBe('OCEditor · {project} · {title}')
    expect(policy.watermarkOpacity).toBeCloseTo(0.18)
  })

  it('owner 与本地（access 为 null）不受工程策略限制', () => {
    const locked = projectWith({ allowExport: false, forceWatermark: true })
    for (const access of ['owner', null] as const) {
      const policy = resolveExportPolicy(locked, access)
      expect(policy.canExport).toBe(true)
      expect(policy.watermarkLocked).toBe(false)
      expect(policy.allowedWatermarks).toEqual(['off', 'corner', 'tile', 'full'])
      expect(policy.defaultWatermark).toBe('off')
    }
  })

  it('成员且 allowExport=false 时不能导出', () => {
    const policy = resolveExportPolicy(projectWith({ allowExport: false }), 'write')
    expect(policy.canExport).toBe(false)
    expect(policy.allowedWatermarks).toEqual([])
    expect(resolveExportPolicy(projectWith({ allowExport: false }), 'read').canExport).toBe(false)
  })

  it('成员且 forceWatermark=true 时锁定水印', () => {
    const policy = resolveExportPolicy(
      projectWith({
        allowExport: true,
        forceWatermark: true,
        watermark: 'full',
        watermarkText: '内部资料 · {title}',
        watermarkOpacity: 0.3
      }),
      'read'
    )
    expect(policy.canExport).toBe(true)
    expect(policy.watermarkLocked).toBe(true)
    expect(policy.allowedWatermarks).toEqual(['corner', 'tile', 'full'])
    expect(policy.defaultWatermark).toBe('full')
    expect(policy.watermarkText).toBe('内部资料 · {title}')
    expect(policy.watermarkOpacity).toBeCloseTo(0.3)
  })

  it('成员可导出且不强制水印时可自由选择（含关闭）', () => {
    const policy = resolveExportPolicy(
      projectWith({ allowExport: true, forceWatermark: false, watermark: 'corner' }),
      'write'
    )
    expect(policy.canExport).toBe(true)
    expect(policy.watermarkLocked).toBe(false)
    expect(policy.allowedWatermarks).toEqual(['off', 'corner', 'tile', 'full'])
    expect(policy.defaultWatermark).toBe('corner')
  })
})
