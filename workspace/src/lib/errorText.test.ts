import { describe, expect, it } from 'vitest'
import { RepositoryError } from '../data/repository'
import { describeError, formatErrorToast, rawErrorDetail } from './errorText'

describe('错误文案人性化', () => {
  it('已知错误码翻译成中文说明与下一步动作，不把原始码放进标题', () => {
    const described = describeError(new RepositoryError('forbidden', 'forbidden', 403))
    expect(described.title).toBe('没有权限执行该操作')
    expect(described.hint).toContain('管理员')
    expect(described.code).toBe('forbidden')
    expect(described.title).not.toContain('forbidden')
  })

  it('服务端缺少能力时提示升级服务端', () => {
    const described = describeError(new RepositoryError('unknown_op', 'unknown_op'))
    expect(described.title).toContain('服务端版本不支持')
    expect(described.hint).toContain('升级服务端')
  })

  it('未知错误码回落到原始 message', () => {
    const described = describeError(new RepositoryError('磁盘已满', 'disk_full', 500))
    expect(described.title).toBe('磁盘已满')
    expect(described.code).toBe('disk_full')
  })

  it('前缀与建议拼成一句可读提示', () => {
    const text = formatErrorToast(new RepositoryError('x', 'network_error'), '保存失败')
    expect(text.startsWith('保存失败：连接已断开')).toBe(true)
  })

  it('原始详情是可解析的 JSON', () => {
    const raw = rawErrorDetail(new RepositoryError('详情', 'forbidden', 403, { check: 'permission' }))
    const parsed = JSON.parse(raw)
    expect(parsed).toMatchObject({ code: 'forbidden', status: 403, message: '详情', details: { check: 'permission' } })
  })
})
