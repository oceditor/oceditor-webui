import type {
  AuditLogEntry,
  AuditPage,
  ProjectAccess,
  ProjectMember,
  ProjectMemberCandidate
} from './repository'

/** 访问徽标文案。 */
export const PROJECT_ACCESS_LABELS: Record<ProjectAccess, string> = {
  owner: '所有者',
  write: '可写',
  read: '只读',
  none: '无权限'
}

/** 访问徽标配色（对应 Badge 的 tone）。 */
export const PROJECT_ACCESS_TONES: Record<
  ProjectAccess,
  'neutral' | 'accent' | 'success' | 'danger' | 'warning'
> = {
  owner: 'accent',
  write: 'success',
  read: 'warning',
  none: 'danger'
}

/** 审计动作 → 中文摘要；未知动作原样显示。 */
export function auditActionLabel(action: string): string {
  const known: Record<string, string> = {
    'auth.login': '登录成功',
    'auth.login.failed': '登录失败',
    'auth.logout': '退出登录',
    'project.create': '新建工程',
    'project.delete': '删除工程',
    'project.restore': '恢复工程',
    'project.import': '导入工程',
    'project.export': '导出工程',
    'project.member.grant': '授权成员',
    'project.member.revoke': '撤销成员',
    'project.member.takeown': '转移所有权',
    'project.access.denied': '越权被拒',
    'admin.session.revoke': '吊销会话',
    'admin.device.revoke': '吊销设备',
    'admin.user.create': '创建用户',
    'admin.user.update': '编辑用户',
    'admin.user.delete': '删除用户',
    'admin.user.password': '重置密码',
    'admin.user.role': '调整角色',
    'backup.restore': '还原备份',
    'maintenance.repair': '维护修复'
  }
  return known[action] ?? action
}

type Raw = Record<string, unknown>

function asRecord(value: unknown): Raw {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Raw) : {}
}

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback
}

function asOptionalString(value: unknown): string | null {
  return typeof value === 'string' ? value : null
}

function asList(value: unknown): unknown[] {
  return Array.isArray(value) ? value : []
}

function asAccess(value: unknown): ProjectMember['access'] {
  return value === 'owner' || value === 'write' ? value : 'read'
}

export function parseProjectMember(value: unknown): ProjectMember {
  const raw = asRecord(value)
  return {
    userId: asString(raw.userId),
    username: asString(raw.username),
    displayName: asString(raw.displayName),
    access: asAccess(raw.access),
    createdAt: asString(raw.createdAt),
    updatedAt: asString(raw.updatedAt)
  }
}

export function parseProjectMembers(value: unknown): ProjectMember[] {
  const raw = asRecord(value)
  return asList(raw.members).map(parseProjectMember)
}

export function parseProjectMemberCandidates(value: unknown): ProjectMemberCandidate[] {
  const raw = asRecord(value)
  return asList(raw.users).map((item) => {
    const row = asRecord(item)
    return {
      id: asString(row.id),
      username: asString(row.username),
      displayName: asString(row.displayName)
    }
  })
}

export function parseAuditLogEntry(value: unknown): AuditLogEntry {
  const raw = asRecord(value)
  const result = raw.result === 'denied' || raw.result === 'failed' ? raw.result : 'ok'
  return {
    id: asString(raw.id),
    at: asString(raw.at),
    actorId: asOptionalString(raw.actorId),
    actorName: asString(raw.actorName, '本机控制台'),
    action: asString(raw.action),
    projectId: asOptionalString(raw.projectId),
    target: asString(raw.target),
    result,
    ip: asOptionalString(raw.ip),
    details: asRecord(raw.details)
  }
}

export function parseAuditPage(value: unknown): AuditPage {
  const raw = asRecord(value)
  return {
    logs: asList(raw.logs).map(parseAuditLogEntry),
    hasMore: raw.hasMore === true
  }
}
