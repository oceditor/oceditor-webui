import { useEffect, useMemo, useRef, useState } from 'react'
import type { Project, WorldEntry } from '@oceditor/core'
import { useAppStore } from '../app/store'
import type { AssetUrlSource } from '../lib/exportImage'
import {
  DEFAULT_EXPORT_PREFS,
  EXPORT_PREFS_KEY,
  EXPORT_WIDTH_MAX,
  EXPORT_WIDTH_MIN,
  exportImageFilename,
  formatWatermarkText,
  loadAssetDataUrls,
  loadExportPrefs,
  renderNodeToPng,
  saveExportPrefs,
  waitForReady
} from '../lib/exportImage'
import { resolveExportPolicy, type WatermarkStyle } from '../lib/exportPolicy'
import { downloadBlob } from '../lib/download'
import { EntityImageCard } from './EntityImageCard'
import { Button, Checkbox, Field, Input, Modal, Select, cn } from './ui'

const WATERMARK_OPTIONS: ReadonlyArray<{ value: WatermarkStyle; label: string }> = [
  { value: 'off', label: '关闭' },
  { value: 'corner', label: '右下角角标' },
  { value: 'tile', label: '平铺' },
  { value: 'full', label: '全平铺' }
]

function todayLabel(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${date.getFullYear()}-${month}-${day}`
}

function readStoredPrefs(): ReturnType<typeof loadExportPrefs> | null {
  try {
    return localStorage.getItem(EXPORT_PREFS_KEY) === null ? null : loadExportPrefs()
  } catch {
    return null
  }
}

export function ExportImageDialog({
  open,
  onOpenChange,
  project,
  entry,
  repo
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  project: Project
  entry: WorldEntry
  repo: AssetUrlSource
}) {
  const projectAccess = useAppStore((state) => state.projectAccess)
  const toast = useAppStore((state) => state.toast)
  const policy = useMemo(() => resolveExportPolicy(project, projectAccess), [project, projectAccess])

  const [widthMode, setWidthMode] = useState<'1080' | '1440' | 'custom'>('1080')
  const [width, setWidth] = useState(DEFAULT_EXPORT_PREFS.width)
  const [watermark, setWatermark] = useState<WatermarkStyle>('off')
  const [opacity, setOpacity] = useState(DEFAULT_EXPORT_PREFS.opacity)
  const [text, setText] = useState(DEFAULT_EXPORT_PREFS.text)
  const [include, setInclude] = useState({ summary: true, fields: true, body: true, tags: true })
  const [assetUrls, setAssetUrls] = useState<Record<string, string>>({})
  const [exporting, setExporting] = useState(false)
  const [previewWidth, setPreviewWidth] = useState(420)

  const previewBoxRef = useRef<HTMLDivElement | null>(null)
  const captureHostRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!open) return
    const stored = readStoredPrefs()
    const initialWidth = stored?.width ?? DEFAULT_EXPORT_PREFS.width
    setWidth(initialWidth)
    setWidthMode(initialWidth === 1080 ? '1080' : initialWidth === 1440 ? '1440' : 'custom')
    if (policy.watermarkLocked) {
      setWatermark(policy.defaultWatermark)
      setOpacity(policy.watermarkOpacity)
      setText(policy.watermarkText)
    } else if (stored) {
      setWatermark(stored.watermark)
      setOpacity(stored.opacity)
      setText(stored.text)
    } else {
      setWatermark(policy.defaultWatermark)
      setOpacity(policy.watermarkOpacity)
      setText(policy.watermarkText)
    }
  }, [open, policy.watermarkLocked, policy.defaultWatermark, policy.watermarkOpacity, policy.watermarkText])

  useEffect(() => {
    if (!open) return
    let cancelled = false
    void loadAssetDataUrls(project, repo)
      .then((urls) => {
        if (!cancelled) setAssetUrls(urls)
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [open, project, repo])

  useEffect(() => {
    const box = previewBoxRef.current
    if (!open || !box || typeof ResizeObserver === 'undefined') return
    const update = () => setPreviewWidth(Math.max(160, Math.floor(box.clientWidth)))
    update()
    const observer = new ResizeObserver(update)
    observer.observe(box)
    return () => observer.disconnect()
  }, [open])

  const cardWatermark = {
    style: watermark,
    opacity,
    text: formatWatermarkText(text, {
      project: project.name,
      title: entry.title,
      date: todayLabel(new Date())
    })
  }

  const updateWidthMode = (mode: '1080' | '1440' | 'custom') => {
    setWidthMode(mode)
    if (mode === '1080') setWidth(1080)
    else if (mode === '1440') setWidth(1440)
  }

  const handleExport = async () => {
    const capture = captureHostRef.current?.firstElementChild as HTMLElement | null
    if (!capture) return
    setExporting(true)
    try {
      await waitForReady(capture)
      const dataUrl = await renderNodeToPng(capture, { width, pixelRatio: 2 })
      const response = await fetch(dataUrl)
      downloadBlob(await response.blob(), exportImageFilename(entry.title, new Date()))
      saveExportPrefs(
        policy.watermarkLocked
          ? { ...loadExportPrefs(), width }
          : { width, watermark, opacity, text }
      )
      toast('已导出图片', 'success')
    } catch (error) {
      toast(error instanceof Error && error.message ? error.message : '导出图片失败', 'error')
    } finally {
      setExporting(false)
    }
  }

  if (!policy.canExport) return null

  const scale = previewWidth / width
  const watermarkLocked = policy.watermarkLocked

  return (
    <>
      <Modal
        open={open}
        onOpenChange={onOpenChange}
        title="导出条目为图片"
        description={`「${entry.title}」将导出为 PNG 图片，可添加水印。`}
        wide
        footer={
          <>
            <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={exporting}>
              取消
            </Button>
            <Button variant="primary" onClick={() => void handleExport()} disabled={exporting}>
              {exporting ? '导出中…' : '导出 PNG'}
            </Button>
          </>
        }
      >
        <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_240px]">
          <div
            ref={previewBoxRef}
            className="h-[420px] overflow-auto rounded-lg border border-line bg-raised p-2"
          >
            <div
              style={{
                width,
                transform: `scale(${scale})`,
                transformOrigin: 'top left'
              }}
            >
              <EntityImageCard
                project={project}
                entry={entry}
                width={width}
                include={include}
                assetUrls={assetUrls}
                watermark={cardWatermark}
              />
            </div>
          </div>

          <div className="space-y-3">
            <Field label="图片宽度">
              <Select
                value={widthMode}
                onChange={(event) =>
                  updateWidthMode(event.target.value as '1080' | '1440' | 'custom')
                }
              >
                <option value="1080">1080 px</option>
                <option value="1440">1440 px</option>
                <option value="custom">自定义</option>
              </Select>
              {widthMode === 'custom' ? (
                <Input
                  type="number"
                  min={EXPORT_WIDTH_MIN}
                  max={EXPORT_WIDTH_MAX}
                  value={width}
                  className="mt-1.5"
                  onChange={(event) => {
                    const next = Number(event.target.value)
                    if (!Number.isFinite(next)) return
                    setWidth(
                      Math.min(EXPORT_WIDTH_MAX, Math.max(EXPORT_WIDTH_MIN, Math.round(next)))
                    )
                  }}
                />
              ) : null}
            </Field>

            <div className="space-y-1.5">
              <p className="text-xs font-medium text-ink">内容包括</p>
              <Checkbox
                checked={include.summary}
                onChange={(checked) => setInclude((prev) => ({ ...prev, summary: checked }))}
                label="摘要"
              />
              <Checkbox
                checked={include.fields}
                onChange={(checked) => setInclude((prev) => ({ ...prev, fields: checked }))}
                label="自定义字段"
              />
              <Checkbox
                checked={include.body}
                onChange={(checked) => setInclude((prev) => ({ ...prev, body: checked }))}
                label="正文"
              />
              <Checkbox
                checked={include.tags}
                onChange={(checked) => setInclude((prev) => ({ ...prev, tags: checked }))}
                label="标签"
              />
            </div>

            <div className="space-y-1.5">
              <p className="text-xs font-medium text-ink">水印</p>
              {WATERMARK_OPTIONS.map((option) => {
                const allowed = policy.allowedWatermarks.includes(option.value)
                return (
                  <label
                    key={option.value}
                    className={cn(
                      'flex cursor-pointer items-center gap-2 text-sm',
                      allowed ? 'text-ink' : 'cursor-not-allowed text-muted'
                    )}
                  >
                    <input
                      type="radio"
                      name="export-watermark"
                      className="h-4 w-4 accent-[rgb(var(--accent))]"
                      checked={watermark === option.value}
                      disabled={!allowed}
                      onChange={() => setWatermark(option.value)}
                    />
                    {option.label}
                  </label>
                )
              })}
              {watermarkLocked ? (
                <p className="text-[11px] leading-relaxed text-muted">
                  工程已强制水印，样式、文本与透明度已锁定。
                </p>
              ) : null}
            </div>

            <Field label={`不透明度 ${Math.round(opacity * 100)}%`}>
              <input
                type="range"
                min={0.05}
                max={1}
                step={0.01}
                value={opacity}
                disabled={watermarkLocked}
                onChange={(event) => setOpacity(Number(event.target.value))}
                className="w-full accent-[rgb(var(--accent))]"
              />
            </Field>

            <Field label="水印文本" hint="支持 {project} {title} {date}">
              <Input
                value={text}
                disabled={watermarkLocked}
                onChange={(event) => setText(event.target.value)}
              />
            </Field>
          </div>
        </div>
      </Modal>

      <div
        ref={captureHostRef}
        aria-hidden
        style={{ position: 'fixed', left: -99999, top: 0, width, pointerEvents: 'none' }}
      >
        <EntityImageCard
          project={project}
          entry={entry}
          width={width}
          include={include}
          assetUrls={assetUrls}
          watermark={cardWatermark}
        />
      </div>
    </>
  )
}
