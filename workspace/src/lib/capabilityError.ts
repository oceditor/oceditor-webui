/** 能力名称（用于版本不匹配对话框左侧那一列），集中在本文件维护。 */
export const CAPABILITY_ACL = '用户权限控制'
export const CAPABILITY_CONTENT = '内容接口'
export const CAPABILITY_BACKUPS = '数据备份'
export const CAPABILITY_AUDIT = '审计日志'
export const CAPABILITY_MEMBERS = '工程成员'
export const CAPABILITY_MAINTENANCE = '维护工具'
export const CAPABILITY_LOGS = '运行日志'
export const CAPABILITY_UNKNOWN = '该功能'

/**
 * 判断错误是否属于「服务端版本太旧 / 不支持该能力」而不是普通失败。
 * v2 RPC 会回 unknown_op；v1 或旧服务端文案可能是「未实现」/ not implemented。
 */
export function isUnsupportedCapabilityError(error: unknown): boolean {
  if (!error) return false
  const record = error as { code?: unknown; message?: unknown }
  const code = String(record.code ?? '').toLowerCase()
  const message = String(record.message ?? '')
  if (
    code === 'unknown_op' ||
    code === 'unknownop' ||
    code === 'not_implemented' ||
    code === 'unsupported_capability' ||
    code === 'content_unsupported'
  ) {
    return true
  }
  return /未实现/.test(message) || /unknown_op/i.test(message) || /not implemented/i.test(message)
}

/** 协议 op 名 → 版本不匹配对话框里展示的能力名称。 */
export function capabilityForOp(op: string): string {
  const name = String(op ?? '').trim()
  if (!name) return CAPABILITY_UNKNOWN
  if (name === 'admin.audit.list' || name.startsWith('projects.audit.')) return CAPABILITY_AUDIT
  if (
    name.startsWith('admin.users.') ||
    name.startsWith('admin.roles.') ||
    name.startsWith('admin.permissions.') ||
    name.startsWith('admin.sessions.') ||
    name.startsWith('admin.devices.') ||
    name.startsWith('admin.invites.') ||
    name === 'admin.status'
  ) {
    return CAPABILITY_ACL
  }
  if (name === 'admin.logs.list') return CAPABILITY_LOGS
  if (name.startsWith('backups.')) return CAPABILITY_BACKUPS
  if (name.startsWith('projects.members.')) return CAPABILITY_MEMBERS
  if (name.startsWith('content.')) return CAPABILITY_CONTENT
  if (name.startsWith('maintenance.')) return CAPABILITY_MAINTENANCE
  return CAPABILITY_UNKNOWN
}
