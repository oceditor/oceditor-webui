import { useCallback, useEffect, useState } from 'react'
import { useAppStore } from '../app/store'
import { formatErrorToast } from '../lib/errorText'
import { confirmDialog } from '../app/dialogStore'
import type { ProjectMember, ProjectMemberCandidate } from '../data/repository'
import { PROJECT_ACCESS_LABELS, PROJECT_ACCESS_TONES } from '../data/members'
import { AuditLogList } from './AuditLogList'
import { Badge, Button, Modal, Select, Spinner, cn } from './ui'

type Tab = 'members' | 'activity'

/** 工程成员管理：列表 / 添加 / 切换只读-可写 / 移除，以及本工程最近活动。 */
export function ProjectMembersDialog({
  open,
  onOpenChange,
  projectId
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  projectId: string
}) {
  const repo = useAppStore((state) => state.repo)
  const toast = useAppStore((state) => state.toast)
  const refreshProjects = useAppStore((state) => state.refreshProjects)

  const [tab, setTab] = useState<Tab>('members')
  const [members, setMembers] = useState<ProjectMember[]>([])
  const [candidates, setCandidates] = useState<ProjectMemberCandidate[]>([])
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [candidateId, setCandidateId] = useState('')
  const [access, setAccess] = useState<ProjectMember['access']>('read')

  const membersApi = repo.members
  const auditApi = repo.audit

  const load = useCallback(async () => {
    if (!membersApi) return
    setLoading(true)
    try {
      const [nextMembers, nextCandidates] = await Promise.all([
        membersApi.list(projectId),
        membersApi.candidates(projectId)
      ])
      setMembers(nextMembers)
      setCandidates(nextCandidates)
      setCandidateId((current) =>
        nextCandidates.some((item) => item.id === current) ? current : nextCandidates[0]?.id ?? ''
      )
    } catch (error) {
      toast(`读取成员失败：${formatErrorToast(error)}`, 'error')
    } finally {
      setLoading(false)
    }
  }, [membersApi, projectId, toast])

  useEffect(() => {
    if (!open) return
    setTab('members')
    void load()
  }, [open, load])

  const apply = async (key: string, action: () => Promise<ProjectMember[]>) => {
    setBusy(key)
    try {
      setMembers(await action())
      await refreshProjects()
      toast('成员已更新', 'success')
    } catch (error) {
      toast(formatErrorToast(error), 'error')
    } finally {
      setBusy(null)
    }
  }

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title="工程成员"
      description="默认只有所有者能进入工程；授权后成员可按“只读 / 可写”访问。"
      wide
    >
      <div className="mb-3 flex gap-1.5">
        {(
          [
            { id: 'members', label: '成员' },
            { id: 'activity', label: '最近活动' }
          ] as Array<{ id: Tab; label: string }>
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={cn(
              'rounded-full border px-3 py-1.5 text-sm transition',
              tab === item.id
                ? 'border-accent bg-accent-soft font-medium text-accent'
                : 'border-line text-muted hover:bg-raised hover:text-ink'
            )}
          >
            {item.label}
          </button>
        ))}
      </div>

      {!membersApi ? (
        <p className="text-sm text-muted">当前数据源不支持成员管理（本地工程默认全部权限）。</p>
      ) : tab === 'members' ? (
        loading && members.length === 0 ? (
          <Spinner label="载入成员…" />
        ) : (
          <div className="space-y-4">
            <ul className="divide-y divide-line rounded-xl border border-line">
              {members.map((member) => {
                const owner = member.access === 'owner'
                return (
                  <li
                    key={member.userId}
                    className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-sm"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-ink">{member.displayName || member.username}</span>
                        <span className="text-xs text-muted">{member.username}</span>
                        {owner ? (
                          <Badge tone={PROJECT_ACCESS_TONES.owner}>
                            {PROJECT_ACCESS_LABELS.owner}
                          </Badge>
                        ) : null}
                      </div>
                    </div>
                    {owner ? (
                      <span className="text-xs text-muted">所有者不可修改</span>
                    ) : (
                      <div className="flex items-center gap-2">
                        <Select
                          value={member.access}
                          disabled={busy !== null}
                          className="w-24"
                          onChange={(event) => {
                            const next = event.target.value as ProjectMember['access']
                            void apply(`access:${member.userId}`, () =>
                              membersApi.set(projectId, member.userId, next)
                            )
                          }}
                        >
                          <option value="read">只读</option>
                          <option value="write">可写</option>
                        </Select>
                        <Button
                          size="sm"
                          variant="danger"
                          disabled={busy !== null}
                          onClick={() => {
                            void (async () => {
                              if (!(await confirmDialog(`确认移除成员 ${member.username}？`, { danger: true }))) return
                              await apply(`remove:${member.userId}`, () =>
                                membersApi.remove(projectId, member.userId)
                              )
                            })()
                          }}
                        >
                          移除
                        </Button>
                      </div>
                    )}
                  </li>
                )
              })}
              {members.length === 0 ? (
                <li className="px-3 py-2.5 text-sm text-muted">暂无成员。</li>
              ) : null}
            </ul>

            <div className="flex flex-wrap items-end gap-2 rounded-xl border border-dashed border-line px-3 py-3">
              <label className="w-48 space-y-1">
                <span className="label">添加成员</span>
                <Select
                  value={candidateId}
                  disabled={busy !== null || candidates.length === 0}
                  onChange={(event) => setCandidateId(event.target.value)}
                >
                  {candidates.length === 0 ? <option value="">没有可添加的用户</option> : null}
                  {candidates.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.displayName || item.username}（{item.username}）
                    </option>
                  ))}
                </Select>
              </label>
              <label className="w-28 space-y-1">
                <span className="label">访问级别</span>
                <Select
                  value={access}
                  disabled={busy !== null}
                  onChange={(event) => setAccess(event.target.value as ProjectMember['access'])}
                >
                  <option value="read">只读</option>
                  <option value="write">可写</option>
                </Select>
              </label>
              <Button
                size="sm"
                variant="primary"
                disabled={busy !== null || !candidateId}
                onClick={() =>
                  void apply('add', async () => {
                    const next = await membersApi.set(projectId, candidateId, access)
                    setCandidates(await membersApi.candidates(projectId))
                    return next
                  })
                }
              >
                添加
              </Button>
            </div>
          </div>
        )
      ) : auditApi?.listForProject ? (
        <AuditLogList
          load={(filters) => auditApi.listForProject!(projectId, filters)}
          emptyHint="本工程的授权、越权被拒、导入导出等记录会显示在这里。"
        />
      ) : (
        <p className="text-sm text-muted">当前数据源不提供工程审计日志。</p>
      )}
    </Modal>
  )
}
