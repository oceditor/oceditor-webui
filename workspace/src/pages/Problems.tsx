import { useMemo, useState } from 'react'
import { useParams } from 'react-router-dom'
import { useAppStore } from '../app/store'
import {
  PROBLEM_SOURCE_LABELS,
  PROBLEM_SOURCES,
  useProblemsStore,
  visibleProblems,
  type ProblemSource
} from '../app/problemsStore'
import { ProblemsPanel } from '../components/ProblemsPanel'
import { EmptyState, PageHeader, cn } from '../components/ui'

/** 项目内「未解决的问题」标签页：与数据检查/冲突等弹窗共用同一套问题清单。 */
export function ProblemsPage() {
  const { pid } = useParams<{ pid?: string }>()
  const project = useAppStore((state) => state.project)
  const items = useProblemsStore((state) => state.items)
  const ignored = useProblemsStore((state) => state.ignored)
  const [source, setSource] = useState<ProblemSource | 'all'>('all')

  const projectId = project?.id ?? pid ?? null
  const all = useMemo(
    () => visibleProblems(items, projectId).filter((item) => !ignored[item.id]),
    [items, ignored, projectId]
  )
  const counts = useMemo(() => {
    const map: Partial<Record<ProblemSource, number>> = {}
    for (const item of all) map[item.source] = (map[item.source] ?? 0) + 1
    return map
  }, [all])
  const shown = source === 'all' ? all : all.filter((item) => item.source === source)

  return (
    <div>
      <PageHeader
        title="未解决的问题"
        description="数据检查、保存冲突、文章冲突、草稿恢复与保存失败都会汇总在这里；关掉弹窗也不会丢。"
      />
      <div className="mb-4 flex flex-wrap items-center gap-1.5 text-xs">
        <button
          type="button"
          onClick={() => setSource('all')}
          className={cn(
            'rounded-full border px-2.5 py-1 transition',
            source === 'all' ? 'border-accent bg-accent-soft text-accent' : 'border-line text-muted hover:text-ink'
          )}
        >
          全部 {all.length}
        </button>
        {PROBLEM_SOURCES.map((item) => (
          <button
            key={item}
            type="button"
            onClick={() => setSource(item)}
            className={cn(
              'rounded-full border px-2.5 py-1 transition',
              source === item ? 'border-accent bg-accent-soft text-accent' : 'border-line text-muted hover:text-ink'
            )}
          >
            {PROBLEM_SOURCE_LABELS[item]} {counts[item] ?? 0}
          </button>
        ))}
      </div>
      {shown.length === 0 ? (
        <EmptyState
          title="没有未解决的问题"
          description="当前工程的数据检查、保存冲突与保存失败都已处理完毕。"
        />
      ) : (
        <ProblemsPanel sources={source === 'all' ? undefined : [source]} />
      )}
      <p className="mt-3 text-[11px] text-muted">
        提示：问题清单只保存在本次会话内存里；重新打开工程后，数据检查与草稿/冲突状态会重新汇总到这里。
      </p>
    </div>
  )
}
