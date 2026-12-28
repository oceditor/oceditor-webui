import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { WORK_KINDS, WORK_KIND_DEFS, sortWorks, type Work, type WorkKind } from '@oceditor/core'
import { useContentStore } from '../app/contentStore'
import { useAppStore } from '../app/store'
import { confirmDialog, promptDialog } from '../app/dialogStore'
import { Badge, Button, Field, Input, Modal, PageHeader, Select, Textarea } from '../components/ui'

export function WorksPage() {
  const { pid } = useParams<{ pid: string }>()
  const navigate = useNavigate()
  const shell = useContentStore((state) => state.shell)
  const status = useContentStore((state) => state.status)
  const error = useContentStore((state) => state.error)
  const openProject = useContentStore((state) => state.openProject)
  const createWork = useContentStore((state) => state.createWork)
  const saveWork = useContentStore((state) => state.saveWork)
  const deleteWork = useContentStore((state) => state.deleteWork)
  const reorderWork = useContentStore((state) => state.reorderWork)
  const projectAccess = useAppStore((state) => state.projectAccess)
  const [createOpen, setCreateOpen] = useState(false)
  const [kind, setKind] = useState<WorkKind>('novel')
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [busy, setBusy] = useState(false)
  const [filterKind, setFilterKind] = useState<string>('all')

  useEffect(() => {
    if (pid && (useContentStore.getState().projectId !== pid || !useContentStore.getState().shell)) {
      void openProject(pid)
    }
  }, [pid, openProject])

  const readOnly = projectAccess === 'read'

  const handleCreate = async () => {
    if (!title.trim()) return
    setBusy(true)
    try {
      const work = await createWork(kind, title.trim())
      if (work) {
        if (description.trim()) await saveWork(work, { description: description.trim() })
        setCreateOpen(false)
        setTitle('')
        setDescription('')
        navigate(`/p/${pid}/works/${work.id}`)
      }
    } finally {
      setBusy(false)
    }
  }

  if (status === 'loading' && !shell) {
    return <p className="text-sm text-muted">正在加载作品…</p>
  }
  if (error && !shell) {
    return <p className="text-sm text-danger">加载失败：{error}</p>
  }

  const works = sortWorks(shell?.works ?? []).filter((work) => filterKind === 'all' || work.kind === filterKind)

  return (
    <div>
      <PageHeader
        title="作品"
        description="一个工程可包含多部小说、世界观文档库、设定集、角色志与年表，共享同一世界观数据库。"
        actions={
          <>
            <Select value={filterKind} onChange={(event) => setFilterKind(event.target.value)} className="h-8 w-32 text-xs">
              <option value="all">全部类型</option>
              {WORK_KINDS.map((item) => (
                <option key={item} value={item}>
                  {WORK_KIND_DEFS[item].label}
                </option>
              ))}
            </Select>
            <Button variant="primary" disabled={readOnly} onClick={() => setCreateOpen(true)}>
              + 新建作品
            </Button>
          </>
        }
      />

      {works.length === 0 ? (
        <div className="rounded-lg border border-dashed border-line p-8 text-center text-sm text-muted">
          暂无作品，点击“新建作品”开始。
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {works.map((work, index) => (
            <div key={work.id} className="flex flex-col gap-3 rounded-xl border border-line bg-surface p-4">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="truncate text-base font-semibold">{work.title}</h2>
                  <p className="mt-1 text-xs text-muted">
                    {WORK_KIND_DEFS[work.kind].label} · {work.articleKind === 'document' ? '长文作品' : '概念条目'}
                  </p>
                </div>
                <Badge tone={work.status === 'active' ? 'success' : 'warning'}>
                  {work.status === 'active' ? '进行中' : '已归档'}
                </Badge>
              </div>
              <p className="min-h-[2.5rem] whitespace-pre-wrap text-xs text-muted">
                {work.description || '（暂无简介）'}
              </p>
              <div className="text-[11px] text-muted">
                默认视图：{work.views.find((view) => view.id === work.defaultViewId)?.name ?? work.views[0]?.name ?? '目录树'} ·
                共 {work.views.length} 个视图 · 更新于 {new Date(work.updatedAt).toLocaleString('zh-CN')}
              </div>
              <div className="mt-auto flex flex-wrap items-center gap-1.5">
                <Button
                  size="sm"
                  variant="primary"
                  onClick={() => navigate(`/p/${pid}/works/${work.id}`)}
                >
                  进入作品
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={readOnly}
                  onClick={() => {
                    void (async () => {
                      const next = await promptDialog('作品名称', { defaultValue: work.title })
                      if (next && next !== work.title) await saveWork(work, { title: next })
                    })()
                  }}
                >
                  重命名
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={readOnly}
                  onClick={() =>
                    void saveWork(work, { status: work.status === 'active' ? 'archived' : 'active' })
                  }
                >
                  {work.status === 'active' ? '归档' : '恢复'}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={readOnly || index === 0}
                  onClick={() => void reorderWork(work, -1)}
                  title="上移"
                >
                  ↑
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={readOnly || index === works.length - 1}
                  onClick={() => void reorderWork(work, 1)}
                  title="下移"
                >
                  ↓
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={readOnly || works.length <= 1}
                  onClick={() => {
                    void (async () => {
                      if (await confirmDialog(`删除作品「${work.title}」？文章不会物理删除。`, { danger: true })) {
                        await deleteWork(work)
                      }
                    })()
                  }}
                >
                  删除
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}

      <Modal
        open={createOpen}
        onOpenChange={setCreateOpen}
        title="新建作品"
        description="选择作品类型；世界文档库可放置概念条目、长文、货币与五维图，其余作品以长文为主并可绑定五维图。"
        footer={
          <>
            <Button variant="ghost" onClick={() => setCreateOpen(false)}>
              取消
            </Button>
            <Button variant="primary" disabled={!title.trim() || busy} onClick={() => void handleCreate()}>
              {busy ? '创建中…' : '创建并进入'}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <Field label="作品类型">
            <Select value={kind} onChange={(event) => setKind(event.target.value as WorkKind)}>
              {WORK_KINDS.map((item) => (
                <option key={item} value={item}>
                  {WORK_KIND_DEFS[item].label}（{WORK_KIND_DEFS[item].allowedTargetKinds.join(' / ')}）
                </option>
              ))}
            </Select>
          </Field>
          <Field label="作品名称">
            <Input value={title} onChange={(event) => setTitle(event.target.value)} placeholder="例如：第二部小说" />
          </Field>
          <Field label="简介">
            <Textarea rows={2} value={description} onChange={(event) => setDescription(event.target.value)} />
          </Field>
        </div>
      </Modal>
    </div>
  )
}

export type { Work }
