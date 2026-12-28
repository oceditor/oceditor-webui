import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAppStore } from '../app/store'
import {
  clearLocalLogs,
  formatLogLine,
  getLogLevel,
  setLogLevel,
  useLogLevel,
  useLogs,
  type ClientLogEntry,
  type LogLevel
} from '../log/logger'
import { hasServerLogsPermission, useServerLogs } from '../log/serverLogs'
import { downloadBlob } from '../lib/download'
import { CLIENT_VERSION } from '../lib/appVersion'
import { Badge, Button, Input, cn } from '../components/ui'

const LEVEL_ORDER: Record<LogLevel, number> = { debug: 0, info: 1, warn: 2, error: 3 }
const MAX_ROWS = 1000

const LEVEL_LABEL: Record<LogLevel, string> = { debug: '调试', info: '信息', warn: '警告', error: '错误' }
const LEVEL_CLASS: Record<LogLevel, string> = {
  debug: 'text-muted',
  info: 'text-ink',
  warn: 'text-warning',
  error: 'text-danger'
}

const SOURCE_LABELS: Record<string, string> = {
  user: '用户',
  ui: '界面',
  store: '存储',
  data: '数据',
  net: '网络',
  rpc: '请求',
  auth: '认证',
  admin: '管理',
  backup: '备份',
  audit: '审计',
  console: '控制台',
  host: '宿主',
  mod: '模组',
  server: '服务端',
  aspnet: '框架'
}
const ALL_SOURCES = Object.keys(SOURCE_LABELS)

interface Row {
  key: string
  atMs: number
  atLabel: string
  level: LogLevel
  source: string
  message: string
  origin: 'local' | 'server'
  detail?: Record<string, unknown>
  rawAt: string
}

function clock(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

function fromLocal(entry: ClientLogEntry): Row {
  return {
    key: `local:${entry.id}`,
    atMs: entry.at,
    atLabel: clock(new Date(entry.at)),
    level: entry.level,
    source: entry.source,
    message: entry.message,
    origin: 'local',
    ...(entry.detail ? { detail: entry.detail } : {}),
    rawAt: new Date(entry.at).toISOString()
  }
}

export function LogsPage() {
  const mode = useAppStore((state) => state.connection.mode)
  const repo = useAppStore((state) => state.repo)
  const serverInfo = useAppStore((state) => state.serverInfo)
  const localEntries = useLogs()
  const logLevel = useLogLevel()
  const [viewLevel, setViewLevel] = useState<LogLevel | 'all'>(() => getLogLevel())
  const [sources, setSources] = useState<string[]>([])
  const [keyword, setKeyword] = useState('')
  const [autoScroll, setAutoScroll] = useState(true)
  const [expanded, setExpanded] = useState<Record<string, true>>({})
  const bottomRef = useRef<HTMLDivElement | null>(null)

  const canRead = mode === 'remote' && hasServerLogsPermission(serverInfo?.identity)
  const server = useServerLogs(repo, true, canRead)

  const rows = useMemo<Row[]>(() => {
    const merged: Row[] = localEntries.map(fromLocal)
    for (const entry of server.entries) {
      const ms = Date.parse(entry.at)
      merged.push({
        key: `server:${entry.seq}`,
        atMs: Number.isFinite(ms) ? ms : 0,
        atLabel: clock(Number.isFinite(ms) ? new Date(ms) : new Date(0)),
        level: entry.level,
        source: entry.source,
        message: entry.message,
        origin: 'server',
        rawAt: entry.at
      })
    }
    merged.sort((a, b) => a.atMs - b.atMs || (a.origin === b.origin ? 0 : a.origin === 'local' ? -1 : 1))
    const min = viewLevel === 'all' ? 0 : LEVEL_ORDER[viewLevel]
    const text = keyword.trim().toLowerCase()
    const filtered = merged.filter((row) => {
      if (LEVEL_ORDER[row.level] < min) return false
      if (sources.length > 0 && !sources.includes(row.source)) return false
      if (text && !row.message.toLowerCase().includes(text) && !row.source.toLowerCase().includes(text)) return false
      return true
    })
    return filtered.length > MAX_ROWS ? filtered.slice(filtered.length - MAX_ROWS) : filtered
  }, [localEntries, server.entries, viewLevel, sources, keyword])

  useEffect(() => {
    if (!autoScroll) return
    bottomRef.current?.scrollIntoView({ block: 'end' })
  }, [rows.length, autoScroll])

  const toggleSource = (source: string) => {
    setSources((prev) => (prev.includes(source) ? prev.filter((item) => item !== source) : [...prev, source]))
  }

  const handleExport = () => {
    const lines = rows.map((row) => {
      if (row.origin === 'local') {
        return formatLogLine({
          id: 0,
          at: row.atMs,
          level: row.level,
          source: row.source,
          message: row.message,
          ...(row.detail ? { detail: row.detail } : {})
        })
      }
      return `[${row.atLabel}] [${row.source}/${row.level.toUpperCase()}] ${row.message}`
    })
    const stamp = new Date()
    const pad = (value: number) => String(value).padStart(2, '0')
    const name = `oceditor-log-${stamp.getFullYear()}${pad(stamp.getMonth() + 1)}${pad(stamp.getDate())}-${pad(stamp.getHours())}${pad(stamp.getMinutes())}${pad(stamp.getSeconds())}.log`
    downloadBlob(new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' }), name)
  }

  const handleClearLocal = () => {
    clearLocalLogs()
    setExpanded({})
  }

  const serverStatusText =
    mode !== 'remote'
      ? '本地模式：仅显示本机日志'
      : !canRead
        ? '当前账号缺少 server.logs.read 权限，仅显示本机日志；可请管理员在角色权限中授予'
        : server.status === 'following'
          ? '正在跟随服务端日志（每 1.5 秒增量拉取）'
          : server.status === 'connecting'
            ? '正在连接服务端日志…'
            : server.status === 'no-permission'
              ? '当前账号缺少 server.logs.read 权限，仅显示本机日志'
              : server.status === 'error'
                ? `跟随服务端日志失败：${server.error ?? '未知错误'}`
                : '尚未开始跟随服务端日志'

  const totalText = `本机 ${localEntries.length} 条 · 服务端 ${server.entries.length} 条 · 当前显示 ${rows.length} 条（上限 ${MAX_ROWS}）`

  return (
    <div className="mx-auto max-w-5xl px-4 py-5 lg:px-8">
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Link to="/" className="btn btn-sm">
          返回
        </Link>
        <h1 className="page-title mr-auto">日志</h1>
        <Badge tone="neutral">当前级别 {logLevel}</Badge>
        <span className="font-mono text-[11px] text-muted">v{CLIENT_VERSION}</span>
      </div>

      <div
        className={cn(
          'mb-3 rounded-lg border px-3 py-2 text-xs',
          mode === 'remote' && canRead && server.status !== 'error'
            ? 'border-line bg-surface text-muted'
            : 'border-warning/40 bg-warning-soft/20 text-warning'
        )}
      >
        <div className="flex flex-wrap items-center gap-2">
          <span>{serverStatusText}</span>
          {mode === 'remote' && canRead && server.status === 'error' ? (
            <Button size="sm" onClick={() => window.location.reload()}>
              刷新重试
            </Button>
          ) : null}
        </div>
        <p className="mt-1 text-[11px] text-muted">
          服务端日志级别由服务端 config.yml 的 log-level 决定；只有服务端设为 debug 时才包含帧信封、握手与请求耗时细节。本机日志仅存在于内存，刷新页面即清空。
        </p>
      </div>

      <div className="mb-3 space-y-2 rounded-xl border border-line bg-surface p-3 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-muted">视图级别</span>
          <div className="flex flex-wrap gap-1">
            {(['all', 'debug', 'info', 'warn', 'error'] as const).map((level) => (
              <button
                key={level}
                type="button"
                onClick={() => setViewLevel(level)}
                className={cn(
                  'rounded-full border px-2.5 py-0.5 transition',
                  viewLevel === level ? 'border-accent bg-accent-soft text-accent' : 'border-line text-muted hover:text-ink'
                )}
              >
                {level === 'all' ? '全部' : LEVEL_LABEL[level]}
              </button>
            ))}
          </div>
          <span className="ml-auto flex items-center gap-2">
            <label className="flex cursor-pointer items-center gap-1.5 text-muted">
              <input
                type="checkbox"
                className="h-3.5 w-3.5 accent-[rgb(var(--accent))]"
                checked={logLevel === 'debug'}
                onChange={(event) => {
                  const next: LogLevel = event.target.checked ? 'debug' : 'info'
                  setLogLevel(next)
                }}
              />
              调试模式（本机输出 debug）
            </label>
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-muted">来源</span>
          {ALL_SOURCES.map((source) => (
            <button
              key={source}
              type="button"
              onClick={() => toggleSource(source)}
              className={cn(
                'rounded-full border px-2 py-0.5 transition',
                sources.includes(source) ? 'border-accent bg-accent-soft text-accent' : 'border-line text-muted hover:text-ink'
              )}
            >
              {SOURCE_LABELS[source]}
            </button>
          ))}
          {sources.length > 0 ? (
            <button type="button" className="text-[11px] text-accent" onClick={() => setSources([])}>
              清空来源筛选
            </button>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Input
            value={keyword}
            onChange={(event) => setKeyword(event.target.value)}
            placeholder="搜索关键字（消息或来源）"
            className="max-w-xs"
          />
          <label className="flex cursor-pointer items-center gap-1.5 text-muted">
            <input
              type="checkbox"
              className="h-3.5 w-3.5 accent-[rgb(var(--accent))]"
              checked={autoScroll}
              onChange={(event) => setAutoScroll(event.target.checked)}
            />
            自动滚动
          </label>
          <span className="ml-auto flex flex-wrap gap-1.5">
            {server.hasMoreOlder ? (
              <Button size="sm" onClick={() => void server.reloadOlder()}>
                加载更早的服务端日志
              </Button>
            ) : null}
            <Button size="sm" onClick={handleClearLocal}>
              清空本机
            </Button>
            <Button size="sm" variant="primary" onClick={handleExport}>
              导出
            </Button>
          </span>
        </div>
        <p className="text-[11px] text-muted">{totalText}</p>
      </div>

      <div className="overflow-hidden rounded-xl border border-line bg-surface">
        {rows.length === 0 ? (
          <p className="px-3 py-10 text-center text-xs text-muted">当前筛选条件下没有日志记录。</p>
        ) : (
          <ul className="max-h-[62vh] divide-y divide-line overflow-auto font-mono text-[11px]">
            {rows.map((row) => {
              const open = Boolean(expanded[row.key])
              return (
                <li key={row.key}>
                  <button
                    type="button"
                    className="flex w-full items-start gap-2 px-2.5 py-1.5 text-left hover:bg-raised/60"
                    onClick={() =>
                      setExpanded((prev) => {
                        if (prev[row.key]) {
                          const next = { ...prev }
                          delete next[row.key]
                          return next
                        }
                        return { ...prev, [row.key]: true }
                      })
                    }
                  >
                    <span className="shrink-0 text-muted">{row.atLabel}</span>
                    <span
                      className={cn(
                        'w-10 shrink-0 text-[10px]',
                        row.origin === 'local' ? 'text-accent' : 'text-success'
                      )}
                    >
                      {row.origin === 'local' ? '本机' : '服务端'}
                    </span>
                    <span className="w-12 shrink-0 truncate text-muted">[{SOURCE_LABELS[row.source] ?? row.source}]</span>
                    <span className={cn('w-9 shrink-0 text-[10px] font-semibold', LEVEL_CLASS[row.level])}>
                      {row.level.toUpperCase()}
                    </span>
                    <span className={cn('min-w-0 flex-1 whitespace-pre-wrap break-words', LEVEL_CLASS[row.level])}>
                      {row.message}
                    </span>
                  </button>
                  {open ? (
                    <div className="border-t border-line bg-raised/40 px-3 py-2 font-mono text-[11px] text-muted">
                      <p>完整时间：{row.rawAt}</p>
                      <p>来源：{row.source}（{SOURCE_LABELS[row.source] ?? '未知'}）· 级别：{row.level}</p>
                      {row.detail ? (
                        <pre className="mt-1 max-h-56 overflow-auto whitespace-pre-wrap break-all text-ink">
                          {JSON.stringify(row.detail, null, 2)}
                        </pre>
                      ) : null}
                    </div>
                  ) : null}
                </li>
              )
            })}
            <div ref={bottomRef} />
          </ul>
        )}
      </div>
    </div>
  )
}
