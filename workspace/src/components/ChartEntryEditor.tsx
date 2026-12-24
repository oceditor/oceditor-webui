import { useEffect, useState } from 'react'
import {
  normalizeChartValues,
  resolveChartDimensions,
  validateChartValues,
  type ChartEntry,
  type ChartTemplate
} from '@oceditor/core'
import { useContentStore } from '../app/contentStore'
import { RadarChart } from './RadarChart'
import { Button, Field, Input, Select, Textarea } from './ui'
import { ChartBindingPanel } from './ChartBindingPanel'

export function ChartEntryEditor({ chart, templates }: { chart: ChartEntry; templates: ChartTemplate[] }) {
  const saveChartEntry = useContentStore((state) => state.saveChartEntry)
  const [title, setTitle] = useState(chart.title)
  const [note, setNote] = useState(chart.note)
  const [templateId, setTemplateId] = useState(chart.templateId ?? '')
  const [values, setValues] = useState<Record<string, number>>({ ...chart.values })
  const [message, setMessage] = useState('')
  const template = templateId ? templates.find((item) => item.id === templateId) : undefined
  const dimensions = resolveChartDimensions(chart, template)
  const validation = validateChartValues(dimensions, values)
  const normalized = normalizeChartValues(dimensions, values)

  useEffect(() => {
    setTitle(chart.title)
    setNote(chart.note)
    setTemplateId(chart.templateId ?? '')
    setValues({ ...chart.values })
  }, [chart.id, chart.revision, chart.title, chart.note, chart.templateId, chart.values])

  const save = async () => {
    setMessage('')
    if (!title.trim()) {
      setMessage('标题不能为空')
      return
    }
    if (!validation.ok) {
      setMessage(validation.errors[0] ?? '分值非法')
      return
    }
    const patch: Record<string, unknown> = {
      title: title.trim(),
      note,
      values,
      dimensions: dimensions
    }
    if (templateId) patch.templateId = templateId
    await saveChartEntry(chart, patch, templateId ? [] : ['templateId'])
    setMessage('已保存')
  }

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="标题">
          <Input value={title} onChange={(event) => setTitle(event.target.value)} />
        </Field>
        <Field label="引用模板">
          <Select value={templateId} onChange={(event) => setTemplateId(event.target.value)}>
            <option value="">使用内联维度</option>
            {templates.map((item) => (
              <option key={item.id} value={item.id}>
                {item.title}（{item.dimensions.length} 维）
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <Field label="备注">
        <Textarea rows={2} value={note} onChange={(event) => setNote(event.target.value)} />
      </Field>
      {dimensions.length === 0 ? (
        <p className="text-xs text-muted">当前图表没有任何维度，请引用一个模板，或在五维图页面编辑模板。</p>
      ) : (
        <div className="grid gap-4 sm:grid-cols-[280px_minmax(0,1fr)]">
          <RadarChart dimensions={dimensions} values={normalized} style={template?.style} />
          <div className="space-y-2">
            {dimensions.map((dimension) => (
              <label key={dimension.id} className="flex items-center gap-2 text-xs">
                <span className="w-28 truncate text-muted">{dimension.label}</span>
                <Input
                  type="number"
                  min={0}
                  max={dimension.max}
                  step="any"
                  className="h-8 w-24 text-xs"
                  value={values[dimension.id] ?? 0}
                  onChange={(event) =>
                    setValues((prev) => ({ ...prev, [dimension.id]: Number(event.target.value) }))
                  }
                />
                <span className="text-muted">/ {dimension.max}</span>
              </label>
            ))}
            {validation.overMax.length > 0 ? (
              <p className="text-[11px] text-warning">有 {validation.overMax.length} 项超出满分，绘图按满分封顶，数值不会被静默删除。</p>
            ) : null}
            {!validation.ok ? <p className="text-[11px] text-danger">{validation.errors[0]}</p> : null}
          </div>
        </div>
      )}
      {message ? <p className="text-xs text-muted">{message}</p> : null}
      <div className="flex justify-end">
        <Button variant="primary" onClick={() => void save()}>
          保存五维图
        </Button>
      </div>
      {chart.target ? <ChartBindingPanel target={chart.target} title="实体绑定图表" /> : null}
    </div>
  )
}
