import type { ExportImageSettings, Project, ProjectAccess } from '@oceditor/core'

export type WatermarkStyle = 'off' | 'corner' | 'tile' | 'full'

export const DEFAULT_EXPORT_IMAGE_SETTINGS: ExportImageSettings = {
  allowExport: true,
  forceWatermark: false,
  watermark: 'tile',
  watermarkText: 'OCEditor · {project} · {title}',
  watermarkOpacity: 0.18
}

const ALL_WATERMARKS: readonly WatermarkStyle[] = ['off', 'corner', 'tile', 'full']
const FORCED_WATERMARKS: readonly WatermarkStyle[] = ['corner', 'tile', 'full']

export interface ExportPolicy {
  canExport: boolean
  /** true：水印不可关，样式/文本/透明度锁定为工程设置。 */
  watermarkLocked: boolean
  allowedWatermarks: WatermarkStyle[]
  defaultWatermark: WatermarkStyle
  watermarkText: string
  watermarkOpacity: number
}

export function resolveExportImageSettings(
  raw?: Partial<ExportImageSettings> | null
): ExportImageSettings {
  return { ...DEFAULT_EXPORT_IMAGE_SETTINGS, ...(raw ?? {}) }
}

/** 按工程成员身份与工程导出策略，判定能否导出及水印限制。 */
export function resolveExportPolicy(project: Project, access: ProjectAccess | null): ExportPolicy {
  const settings = resolveExportImageSettings(project.settings.exportImage)
  const base = {
    watermarkText: settings.watermarkText,
    watermarkOpacity: settings.watermarkOpacity
  }
  if (access === 'owner' || access === null) {
    return {
      ...base,
      canExport: true,
      watermarkLocked: false,
      allowedWatermarks: [...ALL_WATERMARKS],
      defaultWatermark: 'off'
    }
  }
  if (!settings.allowExport) {
    return {
      ...base,
      canExport: false,
      watermarkLocked: false,
      allowedWatermarks: [],
      defaultWatermark: 'off'
    }
  }
  if (settings.forceWatermark) {
    return {
      ...base,
      canExport: true,
      watermarkLocked: true,
      allowedWatermarks: [...FORCED_WATERMARKS],
      defaultWatermark: settings.watermark
    }
  }
  return {
    ...base,
    canExport: true,
    watermarkLocked: false,
    allowedWatermarks: [...ALL_WATERMARKS],
    defaultWatermark: settings.watermark
  }
}
