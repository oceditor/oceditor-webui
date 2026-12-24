import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import {
  WORK_KIND_DEFS,
  type ChartEntry,
  type ContentNodeSummary,
  type Currency,
  type WorkTargetKind
} from '@oceditor/core'
import { useContentStore } from '../app/contentStore'
import { useAppStore } from '../app/store'
import { ArticleTreePane } from '../components/ArticleTreePane'
import { ArticleDocumentEditor } from '../components/ArticleDocumentEditor'
import { WorldEntryEditor } from '../components/WorldEntryEditor'
import { CurrencyEditor } from '../components/CurrencyEditor'
import { ChartEntryEditor } from '../components/ChartEntryEditor'
import { ArticleConflictDialog } from '../components/ArticleConflictDialog'
import { Badge, Button, Input, cn } from '../components/ui'

function findNodeInPages(
  pages: Record<string, { items: ContentNodeSummary[] }>,
  workId: string,
  nodeId: string
): ContentNodeSummary | undefined {
  for (const [key, page] of Object.entries(pages)) {
    if (!key.startsWith(`${workId}|`)) continue
    const found = page.items.find((item) => item.nodeId === nodeId)
    if (found) return found
  }
  return undefined
}

const TARGET_LABELS: Record<WorkTargetKind, string> = {
  document: '新建长文',
  worldEntry: '新建概念',
  currency: '新建货币',
  chart: '新建五维图'
}

export function WorkEditorPage() {
  const { pid, workId, nodeId } = useParams<{ pid: string; workId: string; nodeId?: string }>()
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()
  const shell = useContentStore((state) => state.shell)
  const projectId = useContentStore((state) => state.projectId)
  const status = useContentStore((state) => state.status)
  const error = useContentStore((state) => state.error)
  const openProject = useContentStore((state) => state.openProject)
  const selectWork = useContentStore((state) => state.selectWork)
  const selectView = useContentStore((state) => state.selectView)
  const loadMoreView = useContentStore((state) => state.loadMoreView)
  const loadChildren = useContentStore((state) => state.loadChildren)
  const loadUnassigned = useContentStore((state) => state.loadUnassigned)
  const pages = useContentStore((state) => state.pages)
  const viewResults = useContentStore((state) => state.viewResults)
  const activeWorkId = useContentStore((state) => state.activeWorkId)
  const activeNodeId = useContentStore((state) => state.activeNodeId)
  const activeViewByWork = useContentStore((state) => state.activeViewByWork)
  const activeArticle = useContentStore((state) => state.activeArticle)
  const activeSave = useContentStore((state) => state.commitActive)
  const saveDraftNow = useContentStore((state) => state.saveDraftNow)
  const discardLocal = useContentStore((state) => state.discardLocalArticleChanges)
  const createArticle = useContentStore((state) => state.createArticle)
  const createFolder = useContentStore((state) => state.createFolder)
  const openArticle = useContentStore((state) => state.openArticle)
  const searchState = useContentStore((state) => state.search)
  const searchArticles = useContentStore((state) => state.searchArticles)
  const clearSearch = useContentStore((state) => state.clearSearch)
  const currencies = useContentStore((state) => state.currencies)
  const chartTemplates = useContentStore((state) => state.chartTemplates)
  const projectAccess = useAppStore((state) => state.projectAccess)
  const [query, setQuery] = useState('')
  const [unassigned, setUnassigned] = useState<ContentNodeSummary[]>([])

  const work = shell?.works.find((item) => item.id === workId)
  const readOnly = projectAccess === 'read'
  const activeViewId = workId ? activeViewByWork[workId] ?? work?.defaultViewId ?? 'vw_tree' : 'vw_tree'
  const activeView = work?.views.find((item) => item.id === activeViewId) ?? work?.views[0]

  useEffect(() => {
    if (pid && (projectId !== pid || !shell)) void openProject(pid)
  }, [pid, projectId, shell, openProject])

  useEffect(() => {
    if (!pid || !workId || !shell) return
    if (shell.works.some((item) => item.id === workId) && activeWorkId !== workId) {
      void selectWork(workId)
    }
  }, [pid, workId, shell, activeWorkId, selectWork])

  useEffect(() => {
    if (!workId || !nodeId || activeWorkId !== workId) return
    const node = findNodeInPages(pages, workId, nodeId)
    if (node) {
      if (node.nodeType === 'article' && node.targetKind && node.targetId) {
        void openArticle(node.targetKind, node.targetId, node.nodeId)
      }
      return
    }
    void loadChildren(workId, null)
    const focus = searchParams.get('focus')
    if (focus) {
      void loadUnassigned(workId).then((result) => {
        const item = result.items.find((entry) => entry.targetId === focus)
        if (item?.targetKind && item.targetId) void openArticle(item.targetKind, item.targetId)
      })
    }
  }, [workId, nodeId, activeWorkId, pages, openArticle, loadChildren, loadUnassigned, searchParams])

  useEffect(() => {
    const timer = setTimeout(() => {
      if (!workId) return
      if (query.trim()) void searchArticles(query, searchState.workScoped ? workId : undefined)
      else clearSearch()
    }, 250)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, workId])

  const selectedFolder = useMemo(() => {
    if (!workId || !activeNodeId) return undefined
    const node = findNodeInPages(pages, workId, activeNodeId)
    return node?.nodeType === 'folder' ? node : undefined
  }, [pages, workId, activeNodeId])

  if (status === 'loading' && !shell) return <p className="text-sm text-muted">正在加载工程…</p>
  if (!shell || !work) {
    return (
      <div className="space-y-2">
        <p className="text-sm text-muted">{error ? `加载失败：${error}` : '作品不存在或已删除。'}</p>
        <Link className="text-xs text-accent" to={`/p/${pid}/works`}>
          返回作品列表
        </Link>
      </div>
    )
  }
  if (!projectId || !workId) return null

  const allowed = WORK_KIND_DEFS[work.kind].allowedTargetKinds
  const effectiveCurrency =
    activeArticle && activeArticle.kind === 'currency'
      ? ({ ...(activeArticle.entity as Currency), ...activeArticle.dirtyFields } as Currency)
      : null
  const effectiveChart =
    activeArticle && activeArticle.kind === 'chart'
      ? ({ ...(activeArticle.entity as ChartEntry), ...activeArticle.dirtyFields } as ChartEntry)
      : null

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Link to={`/p/${pid}/works`} className="text-xs text-muted hover:text-ink">
          作品
        </Link>
        <span className="text-xs text-muted">/</span>
        <span className="text-sm font-semibold">{work.title}</span>
        <Badge tone="accent">{WORK_KIND_DEFS[work.kind].label}</Badge>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {activeArticle ? (
            <Badge
              tone={
                activeArticle.saveState === 'saved'
                  ? 'success'
                  : activeArticle.saveState === 'error'
                    ? 'danger'
                    : 'warning'
              }
            >
              {activeArticle.saveState === 'saved'
                ? '已保存'
                : activeArticle.saveState === 'saving'
                  ? '保存中…'
                  : activeArticle.saveState === 'error'
                    ? '保存/草稿异常'
                    : '有未保存修改'}
            </Badge>
          ) : null}
          {activeArticle ? (
            <Button size="sm" variant="primary" disabled={readOnly || activeArticle.dirtyFields === undefined} onClick={() => void activeSave()}>
              保存
            </Button>
          ) : null}
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              void loadUnassigned(workId).then((result) => setUnassigned(result.items))
            }}
          >
            未归档
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1 border-b border-line pb-2">
        {(shell.works ?? []).map((item) => (
          <Link
            key={item.id}
            to={`/p/${pid}/works/${item.id}`}
            className={cn(
              'rounded px-2 py-1 text-xs transition hover:bg-raised',
              item.id === workId ? 'bg-accent-soft text-accent' : 'text-muted'
            )}
          >
            {item.title}
          </Link>
        ))}
        <span className="mx-1 h-4 w-px bg-line" />
        {work.views.map((view) => (
          <button
            key={view.id}
            type="button"
            onClick={() => void selectView(workId, view)}
            className={cn(
              'rounded px-2 py-1 text-xs transition hover:bg-raised',
              view.id === activeView?.id ? 'bg-accent-soft text-accent' : 'text-muted'
            )}
          >
            {view.name}
          </button>
        ))}
        <span className="mx-1 h-4 w-px bg-line" />
        <Button
          size="sm"
          variant="ghost"
          disabled={readOnly}
          onClick={() => {
            const title = typeof window !== 'undefined' ? window.prompt('目录名称', '新目录') : null
            if (title) void createFolder(workId, selectedFolder?.nodeId ?? null, title)
          }}
        >
          + 目录
        </Button>
        {allowed.map((targetKind) => (
          <Button
            key={targetKind}
            size="sm"
            variant="ghost"
            disabled={readOnly}
            onClick={() => void createArticle(workId, targetKind, selectedFolder?.nodeId ?? null)}
          >
            + {TARGET_LABELS[targetKind]}
          </Button>
        ))}
        <div className="relative ml-auto w-56">
          <Input
            className="h-8 text-xs"
            placeholder={searchState.workScoped ? '搜索当前作品…' : '搜索整个工程…'}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          {searchState.query ? (
            <div className="absolute right-0 top-9 z-20 max-h-64 w-72 overflow-auto rounded-lg border border-line bg-surface p-1 shadow-lg">
              <div className="flex items-center justify-between px-2 py-1 text-[11px] text-muted">
                <span>
                  {searchState.loading ? '搜索中…' : `${searchState.items.length} 条结果`}
                  {searchState.error ? `（${searchState.error}）` : ''}
                </span>
                <button
                  type="button"
                  className="text-accent"
                  onClick={() => {
                    setQuery('')
                    clearSearch()
                  }}
                >
                  清除
                </button>
              </div>
              {searchState.items.map((item) => (
                <button
                  key={`${item.kind}:${item.id}`}
                  type="button"
                  className="block w-full rounded px-2 py-1.5 text-left text-xs hover:bg-raised"
                  onClick={() => {
                    if (item.workId && item.nodeId) {
                      navigate(`/p/${pid}/works/${item.workId}/${item.nodeId}`)
                    } else if (item.kind === 'document' || item.kind === 'worldEntry' || item.kind === 'currency' || item.kind === 'chart') {
                      void openArticle(item.kind, item.id)
                    }
                  }}
                >
                  <div className="truncate font-medium">{item.title}</div>
                  <div className="truncate text-[11px] text-muted">
                    {item.kind} · {item.snippet}
                  </div>
                </button>
              ))}
            </div>
          ) : null}
        </div>
      </div>

      {unassigned.length > 0 ? (
        <div className="rounded-lg border border-warning/40 bg-warning-soft/30 p-2 text-xs">
          <div className="mb-1 flex items-center justify-between">
            <span className="font-medium">未归档文章（{unassigned.length}）</span>
            <button type="button" className="text-accent" onClick={() => setUnassigned([])}>
              收起
            </button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {unassigned.map((item) => (
              <button
                key={`${item.targetKind}:${item.targetId}`}
                type="button"
                className="rounded border border-line bg-surface px-2 py-1 hover:border-accent/40"
                onClick={() => {
                  if (item.targetKind && item.targetId) void openArticle(item.targetKind, item.targetId)
                }}
              >
                {item.title}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-[280px_minmax(0,1fr)] xl:grid-cols-[280px_minmax(0,1fr)_250px]">
        <aside className="min-h-[520px] rounded-xl border border-line bg-surface p-3">
          <ArticleTreePane workId={workId} viewId={activeView?.id} />
          {activeView?.mode !== 'tree' ? (
            <div className="mt-2 flex justify-center">
              {(viewResults[`${workId}|${activeView?.id ?? 'vw_tree'}`]?.hasMore ?? false) ? (
                <Button size="sm" variant="ghost" onClick={() => activeView && void loadMoreView(workId, activeView)}>
                  加载更多
                </Button>
              ) : null}
            </div>
          ) : null}
        </aside>

        <section className="min-w-0 rounded-xl border border-line bg-surface p-4">
          {activeArticle ? (
            <div className="space-y-3">
              {activeArticle.needsRecovery ? (
                <div className="rounded-md border border-warning/40 bg-warning-soft/40 p-2 text-xs">
                  检测到基于旧版本的本机草稿（本地基于 {activeArticle.draftBaseRevision}，远端当前{' '}
                  {activeArticle.baseRevision}）。请选择：
                  <span className="ml-2 inline-flex gap-2">
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        // 保留草稿并继续编辑
                        useContentStore.setState((state) =>
                          state.activeArticle
                            ? { activeArticle: { ...state.activeArticle, needsRecovery: false, saveState: 'dirty' } }
                            : {}
                        )
                      }}
                    >
                      恢复草稿
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => void discardLocal()}>
                      丢弃草稿
                    </Button>
                  </span>
                </div>
              ) : null}
              {activeArticle.saveState === 'error' && !activeArticle.needsRecovery ? (
                <p className="rounded-md border border-danger/30 bg-danger-soft p-2 text-xs text-danger">
                  {activeArticle.error ?? '保存失败'}
                </p>
              ) : null}
              {activeArticle.kind === 'document' ? <ArticleDocumentEditor article={activeArticle} /> : null}
              {activeArticle.kind === 'worldEntry' ? <WorldEntryEditor article={activeArticle} /> : null}
              {activeArticle.kind === 'currency' && effectiveCurrency ? (
                <CurrencyEditor
                  currency={effectiveCurrency}
                  currencies={currencies.some((item) => item.id === effectiveCurrency.id) ? currencies : [...currencies, effectiveCurrency]}
                  onChange={(patch) => useContentStore.getState().updateArticle(patch)}
                />
              ) : null}
              {activeArticle.kind === 'chart' && effectiveChart ? (
                <ChartEntryEditor chart={effectiveChart} templates={chartTemplates} />
              ) : null}
            </div>
          ) : (
            <div className="space-y-4">
              <h2 className="text-lg font-semibold">{work.title}</h2>
              <p className="text-sm text-muted">{work.description || '从左侧目录树选择文章，或新建内容开始创作。'}</p>
              <div className="grid gap-2 sm:grid-cols-2">
                {allowed.map((targetKind) => (
                  <Button
                    key={targetKind}
                    disabled={readOnly}
                    onClick={() => void createArticle(workId, targetKind, selectedFolder?.nodeId ?? null)}
                  >
                    {TARGET_LABELS[targetKind]}
                  </Button>
                ))}
              </div>
              {selectedFolder ? (
                <p className="text-xs text-muted">当前选中目录：{selectedFolder.title}（新建内容将放入该目录）</p>
              ) : null}
            </div>
          )}
        </section>

        <aside className="space-y-3 rounded-xl border border-line bg-surface p-3 text-xs">
          <h3 className="text-sm font-semibold">文章信息</h3>
          {activeArticle ? (
            <>
              <p>
                <span className="text-muted">类型：</span>
                {activeArticle.kind}
              </p>
              <p>
                <span className="text-muted">节点：</span>
                {activeArticle.nodeId ?? '未归档'}
              </p>
              <p>
                <span className="text-muted">实体版本：</span>
                {activeArticle.baseRevision}
              </p>
              <p>
                <span className="text-muted">段落/字数：</span>
                {String(
                  (activeArticle.entity as { wordCount?: number }).wordCount ??
                    (activeArticle.entity as { bodyText?: string }).bodyText?.length ??
                    0
                )}
              </p>
              <p>
                <span className="text-muted">最近更新：</span>
                {new Date(activeArticle.entity.updatedAt).toLocaleString('zh-CN')}
              </p>
              {Object.keys(activeArticle.dirtyFields).length > 0 ? (
                <p className="text-warning">待提交字段：{Object.keys(activeArticle.dirtyFields).join('、')}</p>
              ) : null}
              <div className="flex flex-wrap gap-1.5">
                <Button size="sm" variant="ghost" onClick={() => void saveDraftNow()}>
                  保存本机草稿
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={Object.keys(activeArticle.dirtyFields).length === 0}
                  onClick={() => {
                    if (typeof window !== 'undefined' && window.confirm('恢复为上次提交版本？本机草稿会被清除。')) {
                      void discardLocal()
                    }
                  }}
                >
                  恢复上次提交
                </Button>
              </div>
            </>
          ) : (
            <p className="text-muted">未选中文章。</p>
          )}
          <div className="border-t border-line pt-2 text-[11px] text-muted">
            快捷键：Ctrl/⌘ + S 保存当前文章；草稿 500ms 防抖落盘。
          </div>
        </aside>
      </div>
      <ArticleConflictDialog />
    </div>
  )
}

export type { Currency }
