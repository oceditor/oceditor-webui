import { useEffect, useMemo, useState } from 'react'
import {
  normalizeChartValues,
  resolveChartDimensions,
  validateChartValues,
  type ChartEntry,
  type ChartTarget,
  type ChartTemplate
} from '@oceditor/core'
import { useContentStore } from '../app/contentStore'
import { confirmDialog } from '../app/dialogStore'
import { RadarChart } from './RadarChart'
import { Button, Field, Select } from './ui'

function bindingKey(target: ChartTarget): string {
  return `${target.kind}:${target.id}`
}

/** 空绑定列表的稳定引用：选择器里不能每次返回新的 `[]`，否则 useSyncExternalStore 会陷入无限重渲染。 */
const EMPTY_BINDINGS: ChartEntry[] = []

/** 五维图模板绑定面板：复用在角色、世界观条目、货币、事件、地图、文档等实体编辑区。 */
export function ChartBindingPanel({ target, title = '五维图绑定' }: { target: ChartTarget; title?: string }) {
  const templates = useContentStore((state) => state.chartTemplates)
  const bindings = useContentStore((state) => state.chartBindings[bindingKey(target)] ?? EMPTY_BINDINGS)
  const loadChartTemplates = useContentStore((state) => state.loadChartTemplates)
  const loadChartsForTarget = useContentStore((state) => state.loadChartsForTarget)
  const bindTemplate = useContentStore((state) => state.bindTemplate)
  const updateChartValues = useContentStore((state) => state.updateChartValues)
  const deleteChart = useContentStore((state) => state.deleteChart)
  const [selectedTemplate, setSelectedTemplate] = useState('')
  const [drafts, setDrafts] = useState<Record<string, Record<string, number>>>({})
  const [error, setError] = useState('')

  useEffect(() => {
    void loadChartTemplates()
    void loadChartsForTarget(target)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target.kind, target.id])

  useEffect(() => {
    setDrafts((prev) => {
      const next: Record<string, Record<string, number>> = {}
      for (const chart of bindings) {
        next[chart.id] = prev[chart.id] ? { ...chart.values, ...prev[chart.id] } : { ...chart.values }
      }
      return next
    })
  }, [bindings])

  const availableTemplates = useMemo(
    () => templates.filter((template) => !bindings.some((chart) => chart.templateId === template.id)),
    [templates, bindings]
  )

  const handleBind = async () => {
    if (!selectedTemplate) return
    setError('')
    const created = await bindTemplate(target, selectedTemplate)
    if (!created) setError('绑定失败（同一模板可能已绑定）')
    else setSelectedTemplate('')
  }

  return (
    <section className="space-y-3 rounded-lg border border-line bg-surface p-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">{title}</h3>
        <div className="flex items-center gap-1.5">
          <Select
            aria-label="选择模板"
            value={selectedTemplate}
            onChange={(event) => setSelectedTemplate(event.target.value)}
            className="h-8 text-xs"
          >
            <option value="">选择模板…</option>
            {availableTemplates.map((template) => (
              <option key={template.id} value={template.id}>
                {template.title}（{template.dimensions.length} 维）
              </option>
            ))}
          </Select>
          <Button size="sm" variant="primary" disabled={!selectedTemplate} onClick={() => void handleBind()}>
            绑定模板
          </Button>
        </div>
      </div>
      {error ? <p className="text-xs text-danger">{error}</p> : null}
      {bindings.length === 0 ? (
        <p className="text-xs text-muted">尚未绑定五维图模板，可从右上角选择模板并填写分值。</p>
      ) : (
        <div className="space-y-3">
          {bindings.map((chart) => {
            const template = chart.templateId
              ? templates.find((item) => item.id === chart.templateId)
              : undefined
            const dimensions = resolveChartDimensions(chart, template)
            const values = drafts[chart.id] ?? chart.values
            const validation = validateChartValues(dimensions, values)
            const normalized = normalizeChartValues(dimensions, values)
            return (
              <div key={chart.id} className="rounded-md border border-line p-3">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs">
                    <span className="font-medium">{chart.title}</span>
                    <span className="ml-2 text-muted">{template?.title ?? '内联维度'}</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Button
                      size="sm"
                      variant="primary"
                      disabled={!validation.ok}
                      onClick={() => void updateChartValues(chart, values)}
                    >
                      保存分值
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        void (async () => {
                          if (await confirmDialog(`解除「${chart.title}」绑定？`, { danger: true })) {
                            await deleteChart(chart)
                          }
                        })()
                      }}
                    >
                      解除绑定
                    </Button>
                  </div>
                </div>
                <div className="grid gap-3 sm:grid-cols-[260px_minmax(0,1fr)]">
                  <RadarChart dimensions={dimensions} values={normalized} style={template?.style} />
                  <div className="space-y-1.5">
                    {dimensions.map((dimension) => (
                      <label key={dimension.id} className="flex items-center gap-2 text-xs">
                        <span className="w-24 truncate text-muted">{dimension.label}</span>
                        <input
                          type="number"
                          min={0}
                          max={dimension.max}
                          step="any"
                          className="input h-7 w-24"
                          value={values[dimension.id] ?? 0}
                          onChange={(event) => {
                            const next = Number(event.target.value)
                            setDrafts((prev) => ({
                              ...prev,
                              [chart.id]: { ...(prev[chart.id] ?? chart.values), [dimension.id]: next }
                            }))
                          }}
                        />
                        <span className="text-[11px] text-muted">/ {dimension.max}</span>
                      </label>
                    ))}
                    {validation.overMax.length > 0 ? (
                      <p className="text-[11px] text-warning">有 {validation.overMax.length} 项超出满分，绘图按满分封顶。</p>
                    ) : null}
                    {!validation.ok ? <p className="text-[11px] text-danger">{validation.errors[0]}</p> : null}
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </section>
  )
}

export type { ChartEntry, ChartTemplate }
