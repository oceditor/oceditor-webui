import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  clearLocalLogs,
  exportLogsText,
  formatLogLine,
  getLogsSnapshot,
  logInfo,
  logWarn,
  redactLogText,
  setLogLevel
} from './logger'

describe('本机日志模块', () => {
  beforeEach(() => {
    clearLocalLogs()
    setLogLevel('info')
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    clearLocalLogs()
    setLogLevel('info')
  })

  it('脱敏密钥、密码、令牌与邀请码', () => {
    const text = redactLogText('apikey ocp_abc123DEF password=hunter2 密码:123456 token=tok_1 invite abcd-efgh-2345-wxyz')
    expect(text).not.toContain('ocp_abc123DEF')
    expect(text).toContain('ocp_***')
    expect(text).not.toContain('hunter2')
    expect(text).toContain('password=***')
    expect(text).not.toContain('123456')
    expect(text).not.toContain('tok_1')
    expect(text).toContain('***-****-****-****')
  })

  it('按最低级别过滤：info 级别下 debug 不入缓冲', () => {
    setLogLevel('warn')
    logInfo('user', '被过滤的信息')
    logWarn('net', '保留的警告')
    const entries = getLogsSnapshot()
    expect(entries).toHaveLength(1)
    expect(entries[0]!.level).toBe('warn')
    expect(entries[0]!.message).toBe('保留的警告')
  })

  it('环形缓冲最多保留 2000 条并丢弃最旧记录', () => {
    setLogLevel('debug')
    for (let index = 0; index < 2005; index += 1) logInfo('store', `第 ${index} 条`)
    const entries = getLogsSnapshot()
    expect(entries).toHaveLength(2000)
    expect(entries[0]!.message).toBe('第 5 条')
    expect(entries[entries.length - 1]!.message).toBe('第 2004 条')
  })

  it('格式化与导出文本带来源与级别', () => {
    setLogLevel('info')
    logWarn('rpc', '请求被拒绝', { op: 'admin.logs.list' })
    const entry = getLogsSnapshot()[0]!
    const line = formatLogLine(entry)
    expect(line).toMatch(/^\[\d{2}:\d{2}:\d{2}\] \[rpc\/WARN\] 请求被拒绝 op=admin\.logs\.list$/)
    const exported = exportLogsText([entry])
    expect(exported).toContain('[rpc/WARN] 请求被拒绝')
    expect(exported).toContain('detail={"op":"admin.logs.list"}')
  })

  it('级别持久化到 localStorage', () => {
    const store = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value)
    })
    setLogLevel('debug')
    expect(store.get('oceditor.logLevel')).toBe('debug')
  })
})
