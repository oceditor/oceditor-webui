import { useSyncExternalStore } from 'react'

export type LogLevel = 'debug' | 'info' | 'warn' | 'error'

export interface ClientLogEntry {
  id: number
  at: number
  level: LogLevel
  source: string
  message: string
  detail?: Record<string, unknown>
}

const LEVEL_ORDER: Record<LogLevel, number> = { debug: 0, info: 1, warn: 2, error: 3 }
const CAPACITY = 2000
const LEVEL_KEY = 'oceditor.logLevel'

let entries: ClientLogEntry[] = []
let seq = 0
const listeners = new Set<() => void>()

function loadLevel(): LogLevel {
  try {
    const raw = localStorage.getItem(LEVEL_KEY)
    if (raw === 'debug' || raw === 'info' || raw === 'warn' || raw === 'error') return raw
  } catch {
    // localStorage 不可用时用默认级别
  }
  return 'info'
}

let minLevel: LogLevel = loadLevel()

function emit(): void {
  for (const listener of listeners) {
    try {
      listener()
    } catch {
      // 忽略订阅者异常
    }
  }
}

function redactValue(value: unknown): unknown {
  if (typeof value === 'string') return redactLogText(value)
  if (Array.isArray(value)) return value.map(redactValue)
  if (value && typeof value === 'object') {
    const result: Record<string, unknown> = {}
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      result[key] = /token|secret|password|passwd|key/i.test(key) ? '***' : redactValue(item)
    }
    return result
  }
  return value
}

/** 统一脱敏：凭据、令牌、引导码与邀请码形态一律打码。 */
export function redactLogText(text: string): string {
  if (!text) return text
  return text
    .replace(/(ocb|ocp|oci)_[A-Za-z0-9_]+/g, '$1_***')
    .replace(/密码\s*[:：=]\s*\S+/g, '密码=***')
    .replace(/(password|passwd|pwd)\s*[:=]\s*\S+/gi, '$1=***')
    .replace(/(sessionToken|authKey|secret|token)\s*[:=]\s*\S+/gi, '$1=***')
    .replace(/\b[a-z2-9]{4}(?:-[a-z2-9]{4}){3}\b/g, '***-****-****-****')
}

export function getLogLevel(): LogLevel {
  return minLevel
}

export function setLogLevel(level: LogLevel): void {
  minLevel = level
  try {
    localStorage.setItem(LEVEL_KEY, level)
  } catch {
    // 忽略持久化失败
  }
  emit()
}

export function subscribeLogs(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function getLogsSnapshot(): ClientLogEntry[] {
  return entries
}

export function getLogLevelSnapshot(): LogLevel {
  return minLevel
}

export function useLogs(): ClientLogEntry[] {
  return useSyncExternalStore(subscribeLogs, getLogsSnapshot, getLogsSnapshot)
}

export function useLogLevel(): LogLevel {
  return useSyncExternalStore(subscribeLogs, getLogLevelSnapshot, getLogLevelSnapshot)
}

export function log(level: LogLevel, source: string, message: string, detail?: Record<string, unknown>): void {
  if (LEVEL_ORDER[level] < LEVEL_ORDER[minLevel]) return
  const entry: ClientLogEntry = {
    id: ++seq,
    at: Date.now(),
    level,
    source: source || 'ui',
    message: redactLogText(message),
    ...(detail ? { detail: redactValue(detail) as Record<string, unknown> } : {})
  }
  entries = [...entries, entry]
  if (entries.length > CAPACITY) entries = entries.slice(entries.length - CAPACITY)
  emit()
  try {
    const sink = console[level] as (...args: unknown[]) => void
    if (typeof sink === 'function') {
      sink.call(console, `[oceditor][${entry.source}] ${entry.message}`, detail ?? '')
    }
  } catch {
    // 忽略控制台不可用
  }
}

export function logDebug(source: string, message: string, detail?: Record<string, unknown>): void {
  log('debug', source, message, detail)
}

export function logInfo(source: string, message: string, detail?: Record<string, unknown>): void {
  log('info', source, message, detail)
}

export function logWarn(source: string, message: string, detail?: Record<string, unknown>): void {
  log('warn', source, message, detail)
}

export function logError(source: string, message: string, detail?: Record<string, unknown>): void {
  log('error', source, message, detail)
}

export function clearLocalLogs(): void {
  entries = []
  emit()
}

function clockOf(at: number): string {
  const date = new Date(at)
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

/** Minecraft 风格行格式：[HH:mm:ss] [source/LEVEL] message（detail 以 key=value 追加）。 */
export function formatLogLine(entry: ClientLogEntry): string {
  const head = `[${clockOf(entry.at)}] [${entry.source}/${entry.level.toUpperCase()}] ${entry.message}`
  if (!entry.detail || Object.keys(entry.detail).length === 0) return head
  const extras = Object.entries(entry.detail)
    .map(([key, value]) => `${key}=${typeof value === 'string' ? value : JSON.stringify(value)}`)
    .join(' ')
  return `${head} ${extras}`
}

export function exportLogsText(list: ClientLogEntry[]): string {
  return list
    .map((entry) => {
      const line = formatLogLine(entry)
      if (!entry.detail || Object.keys(entry.detail).length === 0) return line
      return `${line}\n  detail=${JSON.stringify(entry.detail)}`
    })
    .join('\n')
}

let captureInstalled = false

/** 幂等安装全局错误捕获：未捕获异常与未处理的 Promise 拒绝都进入本机日志。 */
export function installGlobalErrorCapture(source = 'ui'): void {
  if (captureInstalled || typeof window === 'undefined') return
  captureInstalled = true
  window.addEventListener('error', (event) => {
    const error = event.error instanceof Error ? event.error : null
    logError(source, `未捕获异常：${event.message || (error ? error.message : '未知错误')}`, {
      ...(event.filename ? { file: `${event.filename}:${event.lineno}:${event.colno}` } : {}),
      ...(error?.stack ? { stack: error.stack } : {})
    })
  })
  window.addEventListener('unhandledrejection', (event) => {
    const reason = event.reason
    const message = reason instanceof Error ? reason.message : String(reason)
    logError(source, `未处理的异步错误：${message}`, {
      ...(reason instanceof Error && reason.stack ? { stack: reason.stack } : {})
    })
  })
}
