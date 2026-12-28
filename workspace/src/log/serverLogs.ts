import { useCallback, useEffect, useRef, useState } from 'react'
import type { Repository, ServerLogEntry, ServerLogFilters, ServerLogPage } from '../data/repository'
import { describeError } from '../lib/errorText'
import { logWarn } from './logger'

export type { ServerLogEntry, ServerLogFilters, ServerLogPage }

const POLL_MS = 1500
const MAX_BACKOFF_MS = 15000

export type ServerLogsStatus = 'idle' | 'connecting' | 'following' | 'no-permission' | 'error'

function normalizeLevel(value: unknown): ServerLogEntry['level'] {
  const text = String(value ?? '').toLowerCase()
  if (text === 'debug' || text === 'warn' || text === 'error' || text === 'info') return text
  return 'info'
}

/** 解析 admin.logs.list 的响应；字段缺失或非法时兜底，避免日志页白屏。 */
export function parseServerLogPage(raw: unknown): ServerLogPage {
  const record = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const rawLogs = Array.isArray(record.logs) ? record.logs : []
  const logs: ServerLogEntry[] = []
  for (const item of rawLogs) {
    if (!item || typeof item !== 'object') continue
    const row = item as Record<string, unknown>
    const seq = typeof row.seq === 'number' ? row.seq : Number(row.seq)
    if (!Number.isFinite(seq)) continue
    logs.push({
      seq,
      at: typeof row.at === 'string' ? row.at : new Date(0).toISOString(),
      level: normalizeLevel(row.level),
      source: typeof row.source === 'string' && row.source ? row.source : 'server',
      message: typeof row.message === 'string' ? row.message : String(row.message ?? '')
    })
  }
  logs.sort((a, b) => a.seq - b.seq)
  return { logs, hasMore: Boolean(record.hasMore) }
}

export function hasServerLogsPermission(identity?: { permissions?: string[] } | null): boolean {
  return Boolean(identity?.permissions?.includes('server.logs.read'))
}

function mergeEntries(a: ServerLogEntry[], b: ServerLogEntry[]): ServerLogEntry[] {
  const map = new Map<number, ServerLogEntry>()
  for (const item of a) map.set(item.seq, item)
  for (const item of b) map.set(item.seq, item)
  return Array.from(map.values()).sort((left, right) => left.seq - right.seq)
}

export interface ServerLogsState {
  entries: ServerLogEntry[]
  status: ServerLogsStatus
  error: string | null
  hasMoreOlder: boolean
  reloadOlder(): Promise<void>
}

/**
 * 跟随服务端运行日志：仅当日志页打开、连接为远程且账号拥有 server.logs.read 时启用。
 * 首次拉最近 200 条，之后每 1.5 秒用 afterSeq 增量拉取；页面不可见时暂停。
 */
export function useServerLogs(repo: Repository, enabled: boolean, canRead: boolean): ServerLogsState {
  const [entries, setEntries] = useState<ServerLogEntry[]>([])
  const [status, setStatus] = useState<ServerLogsStatus>('idle')
  const [error, setError] = useState<string | null>(null)
  const [hasMoreOlder, setHasMoreOlder] = useState(false)
  const lastSeqRef = useRef(0)
  const firstSeqRef = useRef<number | null>(null)
  const loadingOlderRef = useRef(false)

  useEffect(() => {
    if (!enabled) {
      setStatus('idle')
      return
    }
    const api = repo.logs
    if (!canRead || !api) {
      setStatus('no-permission')
      setError(null)
      return
    }
    let cancelled = false
    let timer: number | null = null
    let failures = 0

    const schedule = (delay: number) => {
      if (cancelled) return
      timer = window.setTimeout(() => void poll(), delay)
    }

    const handleFailure = (err: unknown) => {
      if (cancelled) return
      const code = (err as { code?: string } | null)?.code
      if (code === 'forbidden') {
        setStatus('no-permission')
        setError(null)
        return
      }
      failures += 1
      setStatus('error')
      setError(describeError(err).title)
      logWarn('net', '拉取服务端日志失败', { message: describeError(err).title })
      schedule(Math.min(POLL_MS * 2 ** failures, MAX_BACKOFF_MS))
    }

    const poll = async () => {
      if (cancelled) return
      if (typeof document !== 'undefined' && document.hidden) {
        schedule(POLL_MS)
        return
      }
      try {
        const page = await api.list({ limit: 200, afterSeq: lastSeqRef.current })
        if (cancelled) return
        if (page.logs.length > 0) {
          setEntries((prev) => mergeEntries(prev, page.logs))
          lastSeqRef.current = page.logs[page.logs.length - 1]!.seq
        }
        failures = 0
        setStatus('following')
        setError(null)
        schedule(POLL_MS)
      } catch (err) {
        handleFailure(err)
      }
    }

    const start = async () => {
      setStatus('connecting')
      try {
        const page = await api.list({ limit: 200 })
        if (cancelled) return
        setEntries(page.logs)
        lastSeqRef.current = page.logs.length > 0 ? page.logs[page.logs.length - 1]!.seq : 0
        firstSeqRef.current = page.logs.length > 0 ? page.logs[0]!.seq : null
        setHasMoreOlder(page.hasMore)
        failures = 0
        setStatus('following')
        setError(null)
        schedule(POLL_MS)
      } catch (err) {
        handleFailure(err)
      }
    }

    void start()
    return () => {
      cancelled = true
      if (timer !== null) window.clearTimeout(timer)
    }
  }, [repo, enabled, canRead])

  const reloadOlder = useCallback(async () => {
    const api = repo.logs
    if (!api || loadingOlderRef.current || firstSeqRef.current === null) return
    loadingOlderRef.current = true
    try {
      const page = await api.list({ limit: 200, beforeSeq: firstSeqRef.current })
      if (page.logs.length > 0) {
        setEntries((prev) => mergeEntries(page.logs, prev))
        firstSeqRef.current = page.logs[0]!.seq
      }
      setHasMoreOlder(page.hasMore)
    } catch (err) {
      setError(describeError(err).title)
      logWarn('net', '加载更早的服务端日志失败', { message: describeError(err).title })
    } finally {
      loadingOlderRef.current = false
    }
  }, [repo])

  return { entries, status, error, hasMoreOlder, reloadOlder }
}
