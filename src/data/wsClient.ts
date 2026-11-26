import {
  CHUNK_SIZE,
  WS_PATH,
  WS_SUBPROTOCOL,
  decodeChunkFrame,
  encodeChunkFrame,
  type BinaryOpName,
  type OpName,
  type RpcError,
  type ServerFrame,
  type ServerHello,
  type StreamMeta,
  type UploadOpName
} from '@oceditor/core'
import { RepositoryError, type ConnectionState, type ServerInfo } from './repository'

const HANDSHAKE_TIMEOUT = 10_000
const REQUEST_TIMEOUT = 30_000
const BINARY_TIMEOUT = 10 * 60_000
const HEARTBEAT_INTERVAL = 20_000
const BACKPRESSURE_BYTES = 4 * 1024 * 1024
const MAX_RECONNECT_DELAY = 30_000

export interface RpcClientOptions {
  baseUrl: string
  token?: string
  /** 测试可注入替代实现。 */
  WebSocketImpl?: typeof WebSocket
}

export interface DownloadedFile {
  blob: Blob
  filename: string
  mime: string
}

export interface RpcClient {
  readonly info: ServerInfo | null
  connect(): Promise<ServerInfo>
  call<T = unknown>(op: OpName, payload?: unknown): Promise<T>
  upload<T = unknown>(
    op: UploadOpName,
    payload: Record<string, unknown>,
    bytes: Uint8Array
  ): Promise<T>
  download(op: BinaryOpName, payload?: unknown): Promise<DownloadedFile>
  onStateChange(listener: (state: ConnectionState) => void): () => void
  close(): void
}

interface PendingEntry {
  resolve(value: unknown): void
  reject(error: unknown): void
  timer: number
  onUploadReady?: () => void
  stream?: { meta: StreamMeta | null; chunks: Uint8Array[] }
}

/** 把 http(s)/ws(s) 地址规范化为 WebSocket 入口。 */
export function toWsUrl(input: string): string {
  const trimmed = input.trim()
  const url = new URL(trimmed)
  const protocol = url.protocol === 'https:' || url.protocol === 'wss:' ? 'wss:' : 'ws:'
  return `${protocol}//${url.host}${WS_PATH}`
}

function toRepositoryError(error: RpcError): RepositoryError {
  const fallback: Record<string, string> = {
    revision_conflict: '版本冲突：数据已被其他窗口修改',
    asset_in_use: '资产仍被引用，无法删除',
    project_exists: '工程已存在',
    not_found: '目标不存在',
    unauthorized: '连接密钥无效',
    network_error: '连接已断开，请重试'
  }
  return new RepositoryError(
    error.message || fallback[error.code] || error.code,
    error.code,
    undefined,
    error.details
  )
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes as unknown as ArrayBuffer)
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('')
}

function concatChunks(chunks: Uint8Array[], total: number): Uint8Array {
  const merged = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    merged.set(chunk, offset)
    offset += chunk.byteLength
  }
  return merged
}

export function createRpcClient(options: RpcClientOptions): RpcClient {
  const wsUrl = toWsUrl(options.baseUrl)
  const token = options.token?.trim() ?? ''
  const Impl = options.WebSocketImpl ?? WebSocket

  let socket: WebSocket | null = null
  let info: ServerInfo | null = null
  let connectPromise: Promise<ServerInfo> | null = null
  let closedByUser = false
  let everConnected = false
  let reconnectAttempts = 0
  let reconnectTimer: number | null = null
  let heartbeatTimer: number | null = null
  let counter = 0
  const pending = new Map<string, PendingEntry>()
  const listeners = new Set<(state: ConnectionState) => void>()
  let state: ConnectionState = 'disconnected'

  function setState(next: ConnectionState): void {
    if (state === next) return
    state = next
    for (const listener of listeners) {
      try {
        listener(next)
      } catch {
        // 忽略订阅者异常
      }
    }
  }

  function send(frame: unknown): void {
    if (!socket || socket.readyState !== 1) {
      throw new RepositoryError('连接已断开，请重试', 'network_error')
    }
    socket.send(JSON.stringify(frame))
  }

  function sendBinary(bytes: Uint8Array): void {
    if (!socket || socket.readyState !== 1) {
      throw new RepositoryError('连接已断开，请重试', 'network_error')
    }
    socket.send(bytes)
  }

  function rejectAll(reason: unknown): void {
    for (const entry of pending.values()) {
      clearTimeout(entry.timer)
      entry.reject(reason)
    }
    pending.clear()
  }

  function stopTimers(): void {
    if (heartbeatTimer !== null) clearInterval(heartbeatTimer)
    heartbeatTimer = null
    if (reconnectTimer !== null) clearTimeout(reconnectTimer)
    reconnectTimer = null
  }

  function startHeartbeat(): void {
    if (heartbeatTimer !== null) clearInterval(heartbeatTimer)
    heartbeatTimer = setInterval(() => {
      if (!socket || socket.readyState !== 1) return
      try {
        send({ v: 1, type: 'ping', t: Date.now() })
      } catch {
        // 连接关闭由 onclose 处理
      }
    }, HEARTBEAT_INTERVAL) as unknown as number
  }

  function scheduleReconnect(): void {
    if (closedByUser) return
    setState('reconnecting')
    const delay = Math.min(1000 * 2 ** reconnectAttempts, MAX_RECONNECT_DELAY)
    reconnectAttempts += 1
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null
      connect().catch(() => {
        if (!closedByUser) scheduleReconnect()
      })
    }, delay) as unknown as number
  }

  function handleClose(): void {
    if (socket) socket = null
    info = null
    if (heartbeatTimer !== null) clearInterval(heartbeatTimer)
    heartbeatTimer = null
    rejectAll(new RepositoryError('连接已断开，请重试', 'network_error'))
    setState('disconnected')
    if (everConnected && !closedByUser) scheduleReconnect()
  }

  function handleFrame(frame: ServerFrame): void {
    if (frame.type === 'pong' || frame.type === 'hello-ack') return
    const entry = pending.get(frame.id)
    if (!entry) return

    if (frame.type === 'upload-ready') {
      entry.onUploadReady?.()
      return
    }

    if (frame.type === 'stream-begin') {
      entry.stream = { meta: frame.meta, chunks: [] }
      return
    }

    if (frame.type === 'stream-end') {
      pending.delete(frame.id)
      clearTimeout(entry.timer)
      const stream = entry.stream
      const total = stream ? stream.chunks.reduce((sum, chunk) => sum + chunk.byteLength, 0) : 0
      const bytes = stream ? concatChunks(stream.chunks, total) : new Uint8Array()
      const meta = stream?.meta
      entry.resolve({
        blob: new Blob([bytes as unknown as BlobPart], { type: meta?.mime ?? 'application/octet-stream' }),
        filename: meta?.filename ?? 'download',
        mime: meta?.mime ?? 'application/octet-stream'
      } satisfies DownloadedFile)
      return
    }

    pending.delete(frame.id)
    clearTimeout(entry.timer)
    if (frame.ok) entry.resolve(frame.payload)
    else entry.reject(toRepositoryError(frame.error))
  }

  function handleBinary(data: ArrayBuffer | Uint8Array): void {
    const bytes = data instanceof Uint8Array ? data : new Uint8Array(data)
    const decoded = decodeChunkFrame(bytes)
    if (!decoded) return
    pending.get(decoded.header.id)?.stream?.chunks.push(decoded.payload)
  }

  function openSocket(): Promise<ServerInfo> {
    return new Promise<ServerInfo>((resolve, reject) => {
      let settled = false
      let ws: WebSocket
      try {
        ws = new Impl(wsUrl, [WS_SUBPROTOCOL])
      } catch (error) {
        reject(
          new RepositoryError(
            `无法创建连接 ${wsUrl}：${error instanceof Error ? error.message : String(error)}`,
            'network_error'
          )
        )
        return
      }
      socket = ws
      ws.binaryType = 'arraybuffer'

      const finish = (fn: () => void): void => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        fn()
      }

      const timer = setTimeout(() => {
        try {
          ws.close()
        } catch {
          // 忽略
        }
        finish(() =>
          reject(new RepositoryError('连接服务器超时，请检查地址与网络', 'network_error'))
        )
      }, HANDSHAKE_TIMEOUT) as unknown as number

      ws.onmessage = (event) => {
        if (typeof event.data === 'string') {
          let frame: ServerFrame | null = null
          try {
            frame = JSON.parse(event.data) as ServerFrame
          } catch {
            return
          }
          if (frame.type === 'hello-ack') {
            const hello = frame.server as ServerHello
            info = { url: options.baseUrl, ...hello }
            everConnected = true
            reconnectAttempts = 0
            startHeartbeat()
            setState('connected')
            finish(() => resolve(info as ServerInfo))
            return
          }
          handleFrame(frame)
          return
        }
        handleBinary(event.data as ArrayBuffer)
      }

      ws.onclose = (event) => {
        const unauthorized = event.code === 4401
        finish(() =>
          reject(
            unauthorized
              ? new RepositoryError('连接密钥无效或已过期', 'unauthorized')
              : new RepositoryError(
                  `无法连接服务器 ${options.baseUrl}（请确认服务已启动、端口可访问、使用同一协议）`,
                  'network_error'
                )
          )
        )
        handleClose()
      }

      ws.onerror = () => {
        // 浏览器随后会触发 onclose，由其统一处理
      }

      ws.onopen = () => {
        try {
          ws.send(
            JSON.stringify({
              v: 1,
              type: 'hello',
              ...(token ? { token } : {}),
              client: { name: 'oceditor-webui', version: '0.2.0' }
            })
          )
        } catch (error) {
          finish(() =>
            reject(
              new RepositoryError(
                error instanceof Error ? error.message : '发送握手失败',
                'network_error'
              )
            )
          )
        }
      }
    })
  }

  function connect(): Promise<ServerInfo> {
    if (socket && socket.readyState === 1 && info) return Promise.resolve(info)
    if (connectPromise) return connectPromise
    closedByUser = false
    connectPromise = openSocket().finally(() => {
      connectPromise = null
    })
    return connectPromise
  }

  async function ensureConnected(): Promise<void> {
    if (closedByUser) throw new RepositoryError('连接已关闭', 'network_error')
    if (socket && socket.readyState === 1 && info) return
    await connect()
  }

  function requestEntry<T>(
    id: string,
    timeoutMs: number,
    stream = false
  ): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id)
        reject(new RepositoryError('请求超时', 'timeout'))
      }, timeoutMs) as unknown as number
      pending.set(id, {
        resolve: resolve as (value: unknown) => void,
        reject,
        timer,
        ...(stream ? { stream: { meta: null, chunks: [] } } : {})
      })
    })
  }

  async function call<T>(op: OpName, payload?: unknown): Promise<T> {
    await ensureConnected()
    const id = `req_${++counter}`
    const promise = requestEntry<T>(id, REQUEST_TIMEOUT)
    try {
      send({ v: 1, type: 'req', id, op, payload })
    } catch (error) {
      pending.delete(id)
      throw error
    }
    return promise
  }

  async function upload<T>(
    op: UploadOpName,
    payload: Record<string, unknown>,
    bytes: Uint8Array
  ): Promise<T> {
    await ensureConnected()
    const id = `up_${++counter}`
    const sha256 = await sha256Hex(bytes)
    let startSending: () => void = () => undefined
    const ready = new Promise<void>((resolve, reject) => {
      startSending = resolve
      const timer = setTimeout(() => {
        pending.delete(id)
        reject(new RepositoryError('上传等待服务端确认超时', 'timeout'))
      }, REQUEST_TIMEOUT) as unknown as number
      pending.set(id, {
        resolve: () => undefined,
        reject,
        timer,
        onUploadReady: () => {
          clearTimeout(timer)
          resolve()
        }
      })
    })

    try {
      send({
        v: 1,
        type: 'upload-begin',
        id,
        op,
        payload: { ...payload, size: bytes.byteLength }
      })
    } catch (error) {
      pending.delete(id)
      throw error
    }

    await ready

    const result = requestEntry<T>(id, BINARY_TIMEOUT)
    for (let offset = 0; offset < bytes.byteLength; offset += CHUNK_SIZE) {
      while (socket && socket.bufferedAmount > BACKPRESSURE_BYTES) {
        await new Promise((resolve) => setTimeout(resolve, 5))
      }
      const end = Math.min(offset + CHUNK_SIZE, bytes.byteLength)
      sendBinary(encodeChunkFrame({ id, seq: (offset / CHUNK_SIZE) | 0 }, bytes.subarray(offset, end)))
    }
    send({ v: 1, type: 'upload-end', id, size: bytes.byteLength, sha256 })
    return result
  }

  async function download(op: BinaryOpName, payload?: unknown): Promise<DownloadedFile> {
    await ensureConnected()
    const id = `dl_${++counter}`
    const promise = requestEntry<DownloadedFile>(id, BINARY_TIMEOUT, true)
    try {
      send({ v: 1, type: 'req', id, op, payload })
    } catch (error) {
      pending.delete(id)
      throw error
    }
    return promise
  }

  return {
    get info() {
      return info
    },
    connect,
    call,
    upload,
    download,
    onStateChange(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    close() {
      closedByUser = true
      stopTimers()
      rejectAll(new RepositoryError('连接已关闭', 'network_error'))
      const current = socket
      socket = null
      info = null
      setState('disconnected')
      if (current) {
        try {
          current.close()
        } catch {
          // 忽略
        }
      }
    }
  }
}
