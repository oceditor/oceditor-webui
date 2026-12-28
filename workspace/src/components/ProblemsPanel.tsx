import { useMemo } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useAppStore } from '../app/store'
import { useContentStore } from '../app/contentStore'
import {
  PROBLEM_SOURCE_LABELS,
  useProblemsStore,
  visibleProblems,
  type ProblemItem,
  type ProblemSource
} from '../app/problemsStore'
import { publishDataCheckProblems } from '../app/problemPublishers'
import { locateRoute } from '../lib/locate'
import { Button, cn } from './ui'

const SEVERITY_DOT: Record<ProblemItem['severity'], string> = {
  error: 'bg-danger',
  warning: 'bg-warning'
}

const SOURCE_TONE: Record<ProblemSource, 'danger' | 'warning' | 'neutral'> = {
  'data-check': 'warning',
  'save-conflict': 'danger',
  'article-conflict': 'danger',
  'draft-recovery': 'warning',
  'save-failure': 'danger'
}

/** 问题清单面板：数据检查弹窗与「未解决的问题」标签页共用。 */
export function ProblemsPanel({
  sources,
  onLocate,
  compact
}: {
  sources?: ProblemSource[]
  onLocate?: () => void
  compact?: boolean
}) {
  const { pid } = useParams<{ pid?: string }>()
  const navigate = useNavigate()
  const project = useAppStore((state) => state.project)
  const items = useProblemsStore((state) => state.items)
  const ignored = useProblemsStore((state) => state.ignored)
  const projectId = project?.id ?? pid ?? null

  const list = useMemo(() => {
    const base = visibleProblems(items, projectId).filter((item) => !ignored[item.id])
    const filtered = sources ? base.filter((item) => sources.includes(item.source)) : base
    return [...filtered].sort((a, b) => a.createdAt - b.createdAt)
  }, [items, ignored, projectId, sources])

  const locate = (item: ProblemItem) => {
    const target = item.locate
    if (!target) return
    if (target.kind === 'conflict') {
      useAppStore.getState().showConflict()
      onLocate?.()
      return
    }
    if (target.kind === 'article') {
      void useContentStore.getState().openArticle(target.articleKind, target.articleId)
      const route =
        target.articleKind === 'document'
          ? `/p/${projectId}/write/${target.articleId}`
          : target.articleKind === 'worldEntry'
            ? `/p/${projectId}/world/${target.articleId}`
            : locateRoute(project, projectId, target)
      if (route) navigate(route)
      onLocate?.()
      return
    }
    const route = locateRoute(project, projectId, target)
    if (route) {
      navigate(route)
      onLocate?.()
    }
  }

  const repairDataCheck = (item: ProblemItem) => {
    const store = useAppStore.getState()
    const result = store.applyRepair(true)
    const current = useAppStore.getState().project
    if (current) publishDataCheckProblems(current)
    if (!result) return
    if (result.fixed === 0) {
      store.toast('没有可自动修复的安全项', 'info')
    } else {
      store.toast(`已修复 ${result.fixed} 项数据问题`, 'success')
    }
    void item
  }

  const retrySave = () => {
    const content = useContentStore.getState()
    if (content.activeArticle && content.activeArticle.saveState === 'error') {
      void content.commitActive()
    } else {
      void useAppStore.getState().flush()
    }
  }

  if (list.length === 0) {
    return <p className="py-6 text-center text-xs text-muted">没有未解决的问题。</p>
  }

  return (
    <ul className={cn('space-y-1.5', compact ? 'max-h-64 overflow-auto' : '')}>
      {list.map((item) => (
        <li
          key={item.id}
          className="rounded-lg border border-line bg-surface px-2.5 py-2 text-xs"
        >
          <div className="flex flex-wrap items-start gap-2">
            <span className={cn('mt-1.5 inline-block h-1.5 w-1.5 shrink-0 rounded-full', SEVERITY_DOT[item.severity])} />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <span
                  className={cn(
                    'rounded px-1.5 py-0.5 text-[10px] font-medium',
                    SOURCE_TONE[item.source] === 'danger'
                      ? 'bg-danger-soft text-danger'
                      : SOURCE_TONE[item.source] === 'warning'
                        ? 'bg-warning-soft text-warning'
                        : 'bg-raised text-muted'
                  )}
                >
                  {PROBLEM_SOURCE_LABELS[item.source]}
                </span>
                <span className="font-medium text-ink">{item.title}</span>
                {item.source === 'data-check' ? (
                  <span className={item.safe ? 'text-[10px] text-success' : 'text-[10px] text-warning'}>
                    {item.safe ? '可修复' : '需确认'}
                  </span>
                ) : null}
              </div>
              {item.description ? (
                <p className="mt-1 break-all text-[11px] leading-relaxed text-muted">{item.description}</p>
              ) : null}
              {item.source === 'data-check' && item.path ? (
                <p className="mt-0.5 break-all font-mono text-[10px] text-muted">{item.path}</p>
              ) : null}
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-1">
              {item.source === 'data-check' && item.safe ? (
                <Button size="sm" variant="primary" onClick={() => repairDataCheck(item)}>
                  自动修复
                </Button>
              ) : null}
              {item.source === 'save-conflict' ? (
                <Button size="sm" variant="primary" onClick={() => useAppStore.getState().showConflict()}>
                  处理冲突
                </Button>
              ) : null}
              {item.source === 'article-conflict' ? (
                <Button size="sm" variant="primary" onClick={() => useContentStore.getState().showArticleConflict()}>
                  处理冲突
                </Button>
              ) : null}
              {item.source === 'draft-recovery' ? (
                <>
                  <Button size="sm" variant="primary" onClick={() => useContentStore.getState().acceptRecoveredDraft()}>
                    恢复草稿
                  </Button>
                  <Button size="sm" onClick={() => void useContentStore.getState().discardLocalArticleChanges()}>
                    丢弃草稿
                  </Button>
                </>
              ) : null}
              {item.source === 'save-failure' ? (
                <Button size="sm" variant="primary" onClick={retrySave}>
                  重试保存
                </Button>
              ) : null}
              {item.source !== 'save-conflict' && item.source !== 'article-conflict' ? (
                <Button size="sm" onClick={() => locate(item)}>
                  定位
                </Button>
              ) : null}
              <Button size="sm" variant="ghost" onClick={() => useProblemsStore.getState().ignore(item.id)}>
                忽略
              </Button>
            </div>
          </div>
        </li>
      ))}
    </ul>
  )
}
