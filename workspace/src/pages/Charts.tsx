import { useEffect, useMemo, useState } from 'react'
import { useParams } from 'react-router-dom'
import {
  ORDER_STEP,
  createChartEntry,
  createWorkNode,
  orderForNewNode,
  resolveChartDimensions,
  usageOfTemplate,
  type ChartEntry,
  type ChartTemplate
} from '@oceditor/core'
import { useContentStore } from '../app/contentStore'
import { useAppStore } from '../app/store'
import { confirmDialog } from '../app/dialogStore'
import { RadarChart } from '../components/RadarChart'
import { ChartTemplateEditor } from '../components/ChartTemplateEditor'
import { ChartEntryEditor } from '../components/ChartEntryEditor'
import { Badge, Button, Field, Modal, PageHeader, Select, cn } from '../components/ui'

export function ChartsPage() {
  const { pid } = useParams<{ pid: string }>()
  const shell = useContentStore((state) => state.shell)
  const projectId = useContentStore((state) => state.projectId)
  const status = useContentStore((state) => state.status)
  const openProject = useContentStore((state) => state.openProject)
  const templates = useContentStore((state) => state.chartTemplates)
  const loadChartTemplates = useContentStore((state) => state.loadChartTemplates)
  const createTemplate = useContentStore((state) => state.createTemplate)
  const deleteTemplate = useContentStore((state) => state.deleteTemplate)
  const repo = useAppStore((state) => state.repo)
  const projectAccess = useAppStore((state) => state.projectAccess)
  const [tab, setTab] = useState<'templates' | 'entries'>('templates')
  const [charts, setCharts] = useState<ChartEntry[]>([])
  const [editingTemplate, setEditingTemplate] = useState<ChartTemplate | null | undefined>(undefined)
  const [editingChart, setEditingChart] = useState<ChartEntry | null>(null)
  const [createError, setCreateError] = useState('')
  const [newWorkId, setNewWorkId] = useState('')
  const [templateFilter, setTemplateFilter] = useState('all')
  const readOnly = projectAccess === 'read'

  useEffect(() => {
    if (pid && (projectId !== pid || !shell)) void openProject(pid)
  }, [pid, projectId, shell, openProject])

  const loadCharts = async () => {
    if (!pid || !repo.content) return
    try {
      const list = await repo.content.listCharts(pid, { includeDeleted: false })
      setCharts(list)
    } catch {
      // 旧服务端降级时保持空列表
    }
  }

  useEffect(() => {
    if (!projectId) return
    void loadChartTemplates(true)
    void loadCharts()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId])

  const filteredCharts = useMemo(
    () =>
      charts.filter((chart) => {
        if (chromeFilter(templateFilter)) return true
        return chart.templateId === templateFilter
      }),
    [charts, templateFilter]
  )

  const createStandaloneChart = async () => {
    setCreateError('')
    if (!pid || !repo.content) return
    const template = templates.find((item) => item.id === templateFilter)
    const chart = createChartEntry({
      title: '新五维图',
      ...(template ? { templateId: template.id, dimensions: template.dimensions } : { dimensions: [] }),
      values: template ? Object.fromEntries(template.dimensions.map((dim) => [dim.id, 0])) : {}
    })
    const puts: Array<{ kind: 'chart' | 'workNode'; entity: ChartEntry | ReturnType<typeof createWorkNode> }> = [
      { kind: 'chart', entity: chart }
    ]
    if (newWorkId) {
      const work = shell?.works.find((item) => item.id === newWorkId)
      if (work) {
        const listed = await repo.content.listArticles(pid, { workId: newWorkId, mode: 'list', limit: 500 })
        const nodes = listed.items.map((item) => ({
          id: item.nodeId,
          workId: newWorkId,
          nodeType: item.nodeType,
          ...(item.targetKind ? { targetKind: item.targetKind } : {}),
          ...(item.targetId ? { targetId: item.targetId } : {}),
          ...(item.parentId ? { parentId: item.parentId } : {}),
          order: item.order,
          createdAt: item.updatedAt,
          updatedAt: item.updatedAt,
          revision: item.nodeRevision ?? 1
        }))
        const node = createWorkNode({
          workId: newWorkId,
          nodeType: 'article',
          targetKind: 'chart',
          targetId: chart.id,
          order: orderForNewNode(nodes as never, newWorkId, null)
        })
        puts.push({ kind: 'workNode', entity: node })
      }
    }
    try {
      await repo.content.commitContent(pid, { patches: [], puts: puts as never, deletes: [] })
      await loadCharts()
      setTab('entries')
      setEditingChart(chart)
    } catch (error) {
      setCreateError(error instanceof Error ? error.message : '创建失败')
    }
  }

  if (status === 'loading' && !shell) return <p className="text-sm text-muted">加载中…</p>

  return (
    <div>
      <PageHeader
        title="五维图"
        description="不固定为五维：可自由配置 3~64 个维度、各自满分与颜色；模板可绑定到角色、条目、货币、事件、地图与文档。"
        actions={
          <>
            <Button variant={tab === 'templates' ? 'primary' : 'outline'} size="sm" onClick={() => setTab('templates')}>
              模板
            </Button>
            <Button variant={tab === 'entries' ? 'primary' : 'outline'} size="sm" onClick={() => setTab('entries')}>
              图表条目
            </Button>
          </>
        }
      />

      {tab === 'templates' ? (
        <div className="space-y-4">
          <div className="flex items-center gap-2">
            <Button variant="primary" disabled={readOnly} onClick={() => setEditingTemplate(null)}>
              + 新建模板
            </Button>
          </div>
          {editingTemplate !== undefined ? (
            <Modal
              open={editingTemplate !== undefined}
              onOpenChange={(open) => {
                if (!open) setEditingTemplate(undefined)
              }}
              title={editingTemplate ? '编辑模板' : '新建五维图模板'}
              wide
            >
              <ChartTemplateEditor
                template={editingTemplate ?? undefined}
                onClose={() => {
                  setEditingTemplate(undefined)
                  void loadChartTemplates(true)
                  void loadCharts()
                }}
              />
            </Modal>
          ) : null}
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {templates.length === 0 ? (
              <p className="text-sm text-muted">暂无模板，点击“新建模板”创建可复用的维度模板。</p>
            ) : (
              templates.map((template) => {
                const usage = usageOfTemplate(charts, template.id)
                const previewValues: Record<string, number> = {}
                for (const dim of template.dimensions) previewValues[dim.id] = dim.max * 0.6
                return (
                  <div key={template.id} className="flex flex-col gap-2 rounded-xl border border-line bg-surface p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-semibold">{template.title}</h3>
                        <p className="text-xs text-muted">
                          {template.dimensions.length} 个维度 · 被 {usage} 张图表使用
                        </p>
                      </div>
                      <Badge tone={usage > 0 ? 'accent' : 'success'}>{usage > 0 ? '使用中' : '未使用'}</Badge>
                    </div>
                    {template.description ? <p className="text-xs text-muted">{template.description}</p> : null}
                    <div className="flex justify-center">
                      <RadarChart dimensions={template.dimensions} values={previewValues} size={200} padding={34} style={template.style} />
                    </div>
                    <div className="mt-auto flex flex-wrap gap-1.5">
                      <Button size="sm" disabled={readOnly} onClick={() => setEditingTemplate(template)}>
                        编辑
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={readOnly}
                        onClick={() => {
                          void createTemplate(`${template.title} 副本`, template.dimensions.map((item) => ({ ...item })))
                        }}
                      >
                        复制
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={readOnly}
                        onClick={() => {
                          const tip = usage > 0 ? `该模板正被 ${usage} 张图表使用，删除会先解除绑定并保留内联维度快照。继续？` : '确认删除该模板？'
                          void (async () => {
                            if (await confirmDialog(tip, { danger: true })) {
                              await deleteTemplate(template)
                              await loadCharts()
                            }
                          })()
                        }}
                      >
                        删除
                      </Button>
                    </div>
                  </div>
                )
              })
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-end gap-2 rounded-lg border border-line bg-surface p-3">
            <Field label="按模板筛选">
              <Select
                className="h-8 w-40 text-xs"
                value={templateFilter}
                onChange={(event) => setTemplateFilter(event.target.value)}
              >
                <option value="all">全部模板</option>
                {templates.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.title}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="新建时放入作品（可选）">
              <Select
                className="h-8 w-44 text-xs"
                value={newWorkId}
                onChange={(event) => setNewWorkId(event.target.value)}
              >
                <option value="">仅创建图表条目</option>
                {(shell?.works ?? []).map((work) => (
                  <option key={work.id} value={work.id}>
                    {work.title}
                  </option>
                ))}
              </Select>
            </Field>
            <Button variant="primary" size="sm" disabled={readOnly} onClick={() => void createStandaloneChart()}>
              + 新建单独五维图
            </Button>
            {createError ? <span className="text-xs text-danger">{createError}</span> : null}
          </div>

          {editingChart ? (
            <Modal open onOpenChange={() => setEditingChart(null)} title="编辑五维图" wide>
              <ChartEntryEditor
                chart={
                  charts.find((item) => item.id === editingChart.id)
                    ? { ...editingChart, ...charts.find((item) => item.id === editingChart.id)! }
                    : editingChart
                }
                templates={templates}
              />
              <div className="mt-3 flex justify-end">
                <Button
                  variant="ghost"
                  onClick={() => {
                    setEditingChart(null)
                    void loadCharts()
                  }}
                >
                  关闭并刷新
                </Button>
              </div>
            </Modal>
          ) : null}

          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {filteredCharts.length === 0 ? (
              <p className="text-sm text-muted">暂无五维图条目。</p>
            ) : (
              filteredCharts.map((chart) => {
                const template = chart.templateId ? templates.find((item) => item.id === chart.templateId) : undefined
                const dimensions = resolveChartDimensions(chart, template)
                const target = chart.target ? `${chart.target.kind}:${chart.target.id}` : '单独条目'
                return (
                  <button
                    key={chart.id}
                    type="button"
                    onClick={() => setEditingChart(chart)}
                    className={cn('flex flex-col gap-2 rounded-xl border border-line bg-surface p-3 text-left transition hover:border-accent/40')}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-semibold">{chart.title}</h3>
                        <p className="text-[11px] text-muted">
                          {template?.title ?? '内联维度'} · {chart.target ? '已绑定' : '单独条目'}
                        </p>
                      </div>
                      <Badge tone={chart.target ? 'accent' : 'success'}>{chart.target ? target : '独立'}</Badge>
                    </div>
                    <div className="flex justify-center">
                      <RadarChart dimensions={dimensions} values={chart.values} size={180} padding={32} style={template?.style} />
                    </div>
                  </button>
                )
              })
            )}
          </div>
          <p className="text-[11px] text-muted">
            提示：单个图表的删除/解除绑定可在实体编辑页的绑定面板或图表编辑器中完成；模板删除会自动解除绑定并保留内联维度快照。
          </p>
        </div>
      )}
    </div>
  )
}

function chromeFilter(value: string): boolean {
  return !value || value === 'all'
}

export { ORDER_STEP }
export type { ChartEntry }
