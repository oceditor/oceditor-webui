import { describe, expect, it } from 'vitest'
import { hasServerLogsPermission, parseServerLogPage } from './serverLogs'

describe('服务端日志解析', () => {
  it('按 seq 升序解析合法条目并保留 hasMore', () => {
    const page = parseServerLogPage({
      logs: [
        { seq: 2, at: '2026-12-28T10:00:01.000Z', level: 'INFO', source: 'rpc', message: '第二条' },
        { seq: 1, at: '2026-12-28T10:00:00.000Z', level: 'warn', source: 'net', message: '第一条' }
      ],
      hasMore: true
    })
    expect(page.hasMore).toBe(true)
    expect(page.logs.map((item) => item.seq)).toEqual([1, 2])
    expect(page.logs[0]).toMatchObject({ level: 'warn', source: 'net', message: '第一条' })
    expect(page.logs[1]!.level).toBe('info')
  })

  it('缺省与非法字段兜底，不抛异常', () => {
    const page = parseServerLogPage({
      logs: [null, { seq: 'x' }, { seq: 3, level: 'unknown', message: 42 }]
    })
    expect(page.hasMore).toBe(false)
    expect(page.logs).toHaveLength(1)
    expect(page.logs[0]).toMatchObject({ seq: 3, level: 'info', source: 'server', message: '42' })
    expect(parseServerLogPage(null).logs).toEqual([])
  })

  it('权限判定只认可 server.logs.read', () => {
    expect(hasServerLogsPermission({ permissions: ['server.logs.read'] })).toBe(true)
    expect(hasServerLogsPermission({ permissions: ['server.status.read'] })).toBe(false)
    expect(hasServerLogsPermission(null)).toBe(false)
  })
})
