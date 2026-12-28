import { describe, expect, it } from 'vitest'
import {
  CAPABILITY_ACL,
  CAPABILITY_AUDIT,
  CAPABILITY_BACKUPS,
  CAPABILITY_CONTENT,
  CAPABILITY_LOGS,
  CAPABILITY_MAINTENANCE,
  CAPABILITY_MEMBERS,
  CAPABILITY_UNKNOWN,
  capabilityForOp,
  isUnsupportedCapabilityError
} from './capabilityError'

describe('版本不匹配能力映射', () => {
  it('按 op 前缀映射到对应能力名称', () => {
    expect(capabilityForOp('admin.users.list')).toBe(CAPABILITY_ACL)
    expect(capabilityForOp('admin.roles.delete')).toBe(CAPABILITY_ACL)
    expect(capabilityForOp('admin.status')).toBe(CAPABILITY_ACL)
    expect(capabilityForOp('admin.audit.list')).toBe(CAPABILITY_AUDIT)
    expect(capabilityForOp('projects.audit.list')).toBe(CAPABILITY_AUDIT)
    expect(capabilityForOp('backups.restore')).toBe(CAPABILITY_BACKUPS)
    expect(capabilityForOp('projects.members.list')).toBe(CAPABILITY_MEMBERS)
    expect(capabilityForOp('content.shell')).toBe(CAPABILITY_CONTENT)
    expect(capabilityForOp('maintenance.report')).toBe(CAPABILITY_MAINTENANCE)
    expect(capabilityForOp('admin.logs.list')).toBe(CAPABILITY_LOGS)
    expect(capabilityForOp('projects.list')).toBe(CAPABILITY_UNKNOWN)
    expect(capabilityForOp('')).toBe(CAPABILITY_UNKNOWN)
  })

  it('识别服务端不支持类错误，普通错误不算', () => {
    expect(isUnsupportedCapabilityError({ code: 'unknown_op' })).toBe(true)
    expect(isUnsupportedCapabilityError({ code: 'content_unsupported' })).toBe(true)
    expect(isUnsupportedCapabilityError({ message: '该操作未实现' })).toBe(true)
    expect(isUnsupportedCapabilityError({ code: 'forbidden', message: '缺少权限' })).toBe(false)
    expect(isUnsupportedCapabilityError(null)).toBe(false)
  })
})
