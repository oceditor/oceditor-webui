import { useCallback, useEffect, useState } from 'react'
import type { AuditFilters, AuditLogEntry, AuditPage } from '../data/repository'
import { auditActionLabel } from '../data/members'
import { Badge, Button, EmptyState, Input, Select, Spinner, cn } from './ui'

const RESULT_LABELS: Record<AuditLogEntry['result'], string> = {
  ok: '成功',
  denied: '拒绝',
  failed: '失败'
}

const RESULT_TONES: Record<AuditLogEntry['result'], 'success' | 'warning' | 'danger'> = {
  ok: 'success',
  denied: 'warning',
  failed: 'danger'
}

function formatAt(iso: string): string {
  if (!iso) return '—'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return date.toLocaleString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  })
}

export interface AuditLogListProps {
  /** 数据源：服务器级或工程级。 */
  load: (filters: AuditFilters) => Promise<AuditPage>
  /** 显示筛选栏（动作前缀 / 结果 / 用户 / 工程 / 条数）。 */
  showFilters?: boolean
  users?: Array<{ id: string; name: string }>
  projects?: Array<{ id: string; name: string }>
  emptyHint?: string
  pageSize?: number
}

/** 审计日志列表：筛选、结果徽标、点击展开 details、按游标加载更多。 */
export function AuditLogList({
  load,
  showFilters,
  users,
  projects,
  emptyHint,
  pageSize = 50
}: AuditLogListProps) {
  const [logs, setLogs] = useState<AuditLogEntry[]>([])
  const [hasMore, setHasMore] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [expanded, setExpanded] = useState<string | null>(null)

  const [action, setAction] = useState('')
  const [result, setResult] = useState('')
  const [userId, setUserId] = useState('')
  const [projectId, setProjectId] = useState('')
  const [limit, setLimit] = useState(String(pageSize))

  const fetchPage = useCallback(
    async (before: string | undefined, append: boolean) => {
      setLoading(true)
      setError(null)
      try {
        const filters: AuditFilters = {
          limit: Number(limit) || pageSize,
          ...(before ? { before } : {}),
          ...(action.trim() ? { action: action.trim() } : {}),
          ...(result ? { result } : {}),
          ...(userId ? { userId } : {}),
          ...(projectId ? { projectId } : {})
        }
        const page = await load(filters)
        setLogs((current) => (append ? [...current, ...page.logs] : page.logs))
        setHasMore(page.hasMore)
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : String(cause))
      } finally {
        setLoading(false)
      }
    },
    [action, limit, load, pageSize, projectId, result, userId]
  )

  useEffect(() => {
    void fetchPage(undefined, false)
    // 仅在筛选条件变化时重新拉取
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [action, result, userId, projectId, limit])

  return (
    <div className="space-y-3">
      {showFilters ? (
        <div className="flex flex-wrap items-end gap-2">
          <label className="w-40 space-y-1">
            <span className="label">动作前缀</span>
            <Input
              value={action}
              placeholder="如 project."
              onChange={(event) => setAction(event.target.value)}
            />
          </label>
          <label className="w-28 space-y-1">
            <span className="label">结果</span>
            <Select value={result} onChange={(event) => setResult(event.target.value)}>
              <option value="">全部</option>
              <option value="ok">成功</option>
              <option value="denied">拒绝</option>
              <option value="failed">失败</option>
            </Select>
          </label>
          {users && users.length > 0 ? (
            <label className="w-40 space-y-1">
              <span className="label">操作者</span>
              <Select value={userId} onChange={(event) => setUserId(event.target.value)}>
                <option value="">全部</option>
                {users.map((user) => (
                  <option key={user.id} value={user.id}>
                    {user.name}
                  </option>
                ))}
              </Select>
            </label>
          ) : null}
          {projects && projects.length > 0 ? (
            <label className="w-44 space-y-1">
              <span className="label">工程</span>
              <Select value={projectId} onChange={(event) => setProjectId(event.target.value)}>
                <option value="">全部</option>
                {projects.map((project) => (
                  <option key={project.id} value={project.id}>
                    {project.name}
                  </option>
                ))}
              </Select>
            </label>
          ) : null}
          <label className="w-24 space-y-1">
            <span className="label">条数</span>
            <Select value={limit} onChange={(event) => setLimit(event.target.value)}>
              {[20, 50, 100, 200].map((size) => (
                <option key={size} value={String(size)}>
                  {size}
                </option>
              ))}
            </Select>
          </label>
          <Button size="sm" disabled={loading} onClick={() => void fetchPage(undefined, false)}>
            {loading ? '刷新中…' : '刷新'}
          </Button>
        </div>
      ) : null}

      {error ? (
        <p className="rounded-lg border border-danger/30 bg-danger-soft px-3 py-2 text-xs text-danger">
          {error}
        </p>
      ) : null}

      {logs.length === 0 ? (
        loading ? (
          <Spinner label="载入日志…" />
        ) : (
          <EmptyState title="暂无日志" description={emptyHint ?? '符合筛选条件的审计记录会显示在这里。'} />
        )
      ) : (
        <ul className="divide-y divide-line rounded-xl border border-line">
          {logs.map((entry) => (
            <li key={entry.id} className="px-3 py-2.5 text-sm">
              <button
                type="button"
                onClick={() => setExpanded((current) => (current === entry.id ? null : entry.id))}
                className="flex w-full flex-wrap items-center justify-between gap-2 text-left"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-ink">{auditActionLabel(entry.action)}</span>
                    <Badge tone={RESULT_TONES[entry.result]}>{RESULT_LABELS[entry.result]}</Badge>
                    <span className="text-xs text-muted">{entry.actorName}</span>
                  </div>
                  <p className="mt-0.5 break-all text-xs text-muted">
                    {formatAt(entry.at)}
                    {entry.projectId ? ` · 工程 ${entry.projectId}` : ''}
                    {entry.target ? ` · 目标 ${entry.target}` : ''}
                    {entry.ip ? ` · 来源 ${entry.ip}` : ''}
                  </p>
                </div>
                <span className="shrink-0 font-mono text-[11px] text-muted">{entry.action}</span>
              </button>
              {expanded === entry.id ? (
                <pre
                  className={cn(
                    'mt-2 overflow-auto rounded-lg bg-raised px-3 py-2 text-[11px] leading-relaxed text-muted',
                    'whitespace-pre-wrap break-all'
                  )}
                >
                  {JSON.stringify(entry.details ?? {}, null, 2)}
                </pre>
              ) : null}
            </li>
          ))}
        </ul>
      )}

      {hasMore ? (
        <div className="flex justify-center">
          <Button
            size="sm"
            disabled={loading}
            onClick={() => void fetchPage(logs[logs.length - 1]?.id, true)}
          >
            {loading ? '载入中…' : '加载更多'}
          </Button>
        </div>
      ) : null}
    </div>
  )
}
