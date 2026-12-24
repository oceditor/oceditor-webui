import { useEffect, useState } from 'react'
import { CHART_MAX_DIMENSIONS, CHART_MIN_DIMENSIONS, defaultChartDimensions, type ChartDimension, type ChartTemplate } from '@oceditor/core'
import { useContentStore } from '../app/contentStore'
import { RadarChart } from './RadarChart'
import { Button, Field, Input, Textarea } from './ui'

export function ChartTemplateEditor({ template, onClose }: { template?: ChartTemplate; onClose?: () => void }) {
  const createTemplate = useContentStore((state) => state.createTemplate)
  const saveTemplate = useContentStore((state) => state.saveTemplate)
  const [title, setTitle] = useState(template?.title ?? '')
  const [description, setDescription] = useState(template?.description ?? '')
  const [dimensions, setDimensions] = useState<ChartDimension[]>(
    template?.dimensions ? template.dimensions.map((item) => ({ ...item })) : defaultChartDimensions(5)
  )
  const [message, setMessage] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!template) return
    setTitle(template.title)
    setDescription(template.description)
    setDimensions(template.dimensions.map((item) => ({ ...item })))
  }, [template])

  const updateDimension = (id: string, patch: Partial<ChartDimension>) => {
    setDimensions((prev) => prev.map((item) => (item.id === id ? { ...item, ...patch } : item)))
  }

  const addDimension = () => {
    if (dimensions.length >= CHART_MAX_DIMENSIONS) return
    setDimensions((prev) => [
      ...prev,
      {
        id: `dim_${Date.now().toString(36)}`,
        label: `维度 ${prev.length + 1}`,
        max: 10,
        order: prev.length,
        color: '#6366f1'
      }
    ])
  }

  const removeDimension = (id: string) => {
    if (dimensions.length <= CHART_MIN_DIMENSIONS) {
      setMessage(`至少保留 ${CHART_MIN_DIMENSIONS} 个维度`)
      return
    }
    setDimensions((prev) => prev.filter((item) => item.id !== id).map((item, index) => ({ ...item, order: index })))
  }

  const moveDimension = (index: number, direction: -1 | 1) => {
    const target = index + direction
    if (target < 0 || target >= dimensions.length) return
    setDimensions((prev) => {
      const next = [...prev]
      ;[next[index], next[target]] = [next[target]!, next[index]!]
      return next.map((item, position) => ({ ...item, order: position }))
    })
  }

  const save = async () => {
    setMessage('')
    if (!title.trim()) {
      setMessage('模板标题不能为空')
      return
    }
    if (dimensions.length < CHART_MIN_DIMENSIONS || dimensions.length > CHART_MAX_DIMENSIONS) {
      setMessage(`维度数量需在 ${CHART_MIN_DIMENSIONS}~${CHART_MAX_DIMENSIONS} 之间`)
      return
    }
    if (dimensions.some((item) => !item.label.trim() || !Number.isFinite(item.max) || item.max <= 0)) {
      setMessage('每个维度都需要名称与大于 0 的满分')
      return
    }
    setSaving(true)
    try {
      const ordered = dimensions.map((item, index) => ({ ...item, order: index }))
      if (template) {
        await saveTemplate(template, { title: title.trim(), description, dimensions: ordered })
      } else {
        await createTemplate(title.trim(), ordered)
        if (!description) {
          // 新建后再补描述
        }
      }
      setMessage('已保存')
      onClose?.()
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '保存失败')
    } finally {
      setSaving(false)
    }
  }

  const previewValues: Record<string, number> = {}
  for (const dim of dimensions) previewValues[dim.id] = dim.max * 0.7

  return (
    <div className="space-y-3 rounded-lg border border-line bg-surface p-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="模板标题">
          <Input value={title} onChange={(event) => setTitle(event.target.value)} placeholder="如：战斗五维" />
        </Field>
        <Field label="说明">
          <Textarea
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            rows={1}
            placeholder="模板用途（可选）"
          />
        </Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_260px]">
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="label">维度（{dimensions.length} 个，可自由增删与设置满分）</span>
            <Button size="sm" variant="ghost" onClick={addDimension} disabled={dimensions.length >= CHART_MAX_DIMENSIONS}>
              + 添加维度
            </Button>
          </div>
          {dimensions.map((dimension, index) => (
            <div key={dimension.id} className="flex flex-wrap items-center gap-1.5 rounded border border-line p-1.5">
              <Input
                aria-label="维度名称"
                className="h-8 min-w-24 flex-1 text-xs"
                value={dimension.label}
                onChange={(event) => updateDimension(dimension.id, { label: event.target.value })}
              />
              <Input
                aria-label="满分"
                type="number"
                min={0.1}
                step="any"
                className="h-8 w-20 text-xs"
                value={dimension.max}
                onChange={(event) => updateDimension(dimension.id, { max: Number(event.target.value) })}
              />
              <input
                aria-label="颜色"
                type="color"
                className="h-8 w-8 rounded border border-line"
                value={dimension.color ?? '#6366f1'}
                onChange={(event) => updateDimension(dimension.id, { color: event.target.value })}
              />
              <Button size="sm" variant="ghost" onClick={() => moveDimension(index, -1)} title="上移">
                ↑
              </Button>
              <Button size="sm" variant="ghost" onClick={() => moveDimension(index, 1)} title="下移">
                ↓
              </Button>
              <Button size="sm" variant="ghost" onClick={() => removeDimension(dimension.id)} title="删除维度">
                ✕
              </Button>
            </div>
          ))}
        </div>
        <div className="flex flex-col items-center gap-2">
          <RadarChart
            dimensions={dimensions}
            values={previewValues}
            style={{ shape: template?.style?.shape, levels: template?.style?.levels }}
          />
          <span className="text-[11px] text-muted">实时预览（各维度按自身满分归一化）</span>
        </div>
      </div>
      {message ? <p className="text-xs text-muted">{message}</p> : null}
      <div className="flex justify-end gap-2">
        {onClose ? (
          <Button variant="ghost" onClick={onClose}>
            取消
          </Button>
        ) : null}
        <Button variant="primary" disabled={saving} onClick={() => void save()}>
          {saving ? '保存中…' : '保存模板'}
        </Button>
      </div>
    </div>
  )
}
