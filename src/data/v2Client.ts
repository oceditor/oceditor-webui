/**
 * 协议 v2（全二进制）客户端。
 *
 * 与 v1 的 wsClient 共用 RpcClient 契约，因此 remoteRepository 无需区分协议；
 * 具体选择由 createRpcClient({ protocol }) 负责（默认 auto，先试 v2 再回退 v1）。
 */
import { protocolV2 } from '@oceditor/core'
import { RepositoryError, type ConnectionState, type ServerInfo } from './repository'
import { parseEndpoint, toSocketUrl } from './endpoint'
import type { DownloadedFile, RpcClient, RpcClientOptions } from './wsClient'

type V2Frame = Parameters<typeof protocolV2.encodeFrame>[0]
type OutboundFrame = Omit<V2Frame, 'connEpoch'> & { connEpoch?: number }

const {
  Compression,
  Encoding,
  ERROR_NAMES,
  FrameType,
  OP_IDS,
  PROTOCOL_LIMITS,
  WS_PATH_V2,
  WS_SUBPROTOCOL_V2,
  decodeCbor,
  decodeFrame,
  encodeCbor,
  encodeFrame,
  inflateFrame,
  maybeCompress
} = protocolV2

const HANDSHAKE_TIMEOUT = 10_000
const REQUEST_TIMEOUT = 30_000
const BINARY_TIMEOUT = 10 * 60_000
const HEARTBEAT_INTERVAL = 20_000
const BACKPRESSURE_BYTES = 4 * 1024 * 1024
const MAX_RECONNECT_DELAY = 30_000
const CLIENT_VERSION = '0.2.0'
const SCHEMA_HASH = '3'

/** 把裸主机、host:port、http(s)/ws(s) 地址规范化为 v2 WebSocket 入口。 */
export function toV2WsUrl(input: string): string {
  return toSocketUrl(parseEndpoint(input), WS_PATH_V2)
}

function toRepositoryError(error: {
  code: string
  message: string
  details?: unknown
}): RepositoryError {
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

function decodePayload(frame: V2Frame): unknown {
  const bytes = frame.payload
  if (!bytes || bytes.byteLength === 0) return null
  const encoding = frame.flags?.encoding ?? Encoding.CBOR
  if (encoding === Encoding.RAW) return bytes
  if (encoding === Encoding.JSON) return JSON.parse(new TextDecoder().decode(bytes))
  return decodeCbor(bytes)
}

function errorFromFrame(frame: V2Frame): RepositoryError {
  let body: Record<string, unknown> | null = null
  try {
    const decoded = decodePayload(frame)
    if (decoded && typeof decoded === 'object' && !(decoded instanceof Uint8Array)) {
      body = decoded as Record<string, unknown>
    }
  } catch {
    body = null
  }
  const status = frame.statusCode ?? 0
  const code =
    typeof body?.code === 'string'
      ? body.code
      : ((ERROR_NAMES[status] as string | undefined) ?? 'internal_error')
  const message =
    typeof body?.message === 'string'
      ? body.message
      : (ERROR_NAMES[status] ?? `请求失败（${status}）`)
  return toRepositoryError({ code, message, details: body?.details })
}

function isStringKeyedObject(value: unknown): value is Record<string, unknown> {
  return (
    Boolean(value) &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    !(value instanceof Uint8Array)
  )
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

interface DownloadState {
  meta: { mime?: string; filename?: string; size?: number } | null
  chunks: Uint8Array[]
  nextSeq: number
}

type PendingPhase = 'call' | 'download' | 'upload-ready' | 'upload-result'

interface PendingEntry {
  phase: PendingPhase
  timer: number
  resolve(value: unknown): void
  reject(error: unknown): void
  onReady?: (value: unknown) => void
  stream?: DownloadState
}

export function createV2RpcClient(options: RpcClientOptions): RpcClient {
  const wsUrl = toV2WsUrl(options.baseUrl)
  const token = options.token?.trim() ?? ''
  const Impl = options.WebSocketImpl ?? WebSocket

  let socket: WebSocket | null = null
  let info: ServerInfo | null = null
  let connectPromise: Promise<ServerInfo> | null = null
  let closedByUser = false
  let everConnected = false
  let authFailed = false
  let reconnectAttempts = 0
  let reconnectTimer: number | null = null
  let heartbeatTimer: number | null = null
  let counter = 0
  let connEpoch = 0
  let compression = Compression.NONE as number
  let compThreshold = 1024
  let minRatio = 115
  let heartbeatMs = HEARTBEAT_INTERVAL
  let expectedEpoch: number | null = null
  const pending = new Map<number, PendingEntry>()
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

  function encodeOutbound(frame: V2Frame): Uint8Array {
    let prepared = frame
    if (frame.type !== FrameType.STREAM && compression === Compression.DEFLATE) {
      prepared = maybeCompress(frame, {
        algorithm: Compression.DEFLATE,
        threshold: compThreshold,
        minRatio
      })
    }
    return encodeFrame(prepared)
  }

  function sendFrame(frame: OutboundFrame): void {
    if (!socket || socket.readyState !== 1) {
      throw new RepositoryError('连接已断开，请重试', 'network_error')
    }
    socket.send(encodeOutbound({ ...frame, connEpoch: frame.connEpoch ?? connEpoch }))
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
        sendFrame({
          type: FrameType.PING,
          reqId: ++counter,
          payload: encodeCbor({ t: Date.now() })
        })
      } catch {
        // 连接关闭由 onclose 处理
      }
    }, heartbeatMs) as unknown as number
  }

  function scheduleReconnect(): void {
    if (closedByUser || authFailed) return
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

  function completeDownload(reqId: number, entry: PendingEntry): void {
    pending.delete(reqId)
    clearTimeout(entry.timer)
    const stream = entry.stream
    const total = stream ? stream.chunks.reduce((sum, chunk) => sum + chunk.byteLength, 0) : 0
    const bytes = stream ? concatChunks(stream.chunks, total) : new Uint8Array()
    const meta = stream?.meta
    entry.resolve({
      blob: new Blob([bytes as unknown as BlobPart], {
        type: meta?.mime ?? 'application/octet-stream'
      }),
      filename: meta?.filename ?? 'download',
      mime: meta?.mime ?? 'application/octet-stream'
    } satisfies DownloadedFile)
  }

  function handleFrame(frame: V2Frame): void {
    if (expectedEpoch !== null && frame.connEpoch !== 0 && frame.connEpoch !== expectedEpoch) return

    if (
      frame.type === FrameType.PONG ||
      frame.type === FrameType.EVENT ||
      frame.type === FrameType.EXT
    )
      return

    if (frame.type === FrameType.BYE) {
      let closeCode = 0
      try {
        const body = decodePayload(frame)
        if (isStringKeyedObject(body) && typeof body.closeCode === 'number')
          closeCode = body.closeCode
      } catch {
        closeCode = 0
      }
      if (closeCode === 4401) authFailed = true
      const reason =
        closeCode === 4401
          ? new RepositoryError('连接密钥无效或已过期', 'unauthorized')
          : new RepositoryError('服务器已关闭连接', 'network_error')
      rejectAll(reason)
      return
    }

    const logical = inflateFrame(frame)

    if (frame.type === FrameType.STREAM) {
      const reqId = (frame.reqId ?? frame.corrId ?? 0) as number
      const entry = pending.get(reqId)
      if (!entry?.stream) return
      if (frame.seq === undefined || frame.seq !== entry.stream.nextSeq) {
        pending.delete(reqId)
        clearTimeout(entry.timer)
        entry.reject(new RepositoryError('分片序号不连续', 'invalid_frame'))
        return
      }
      entry.stream.chunks.push(logical.payload ?? new Uint8Array(0))
      entry.stream.nextSeq += 1
      if (frame.flags?.more) return
      completeDownload(reqId, entry)
      return
    }

    if (frame.type !== FrameType.RES) return
    const reqId = frame.reqId ?? 0
    const entry = pending.get(reqId)
    if (!entry) return

    if (frame.flags?.hasStatus) {
      pending.delete(reqId)
      clearTimeout(entry.timer)
      entry.reject(errorFromFrame(frame))
      return
    }

    let payload: unknown = null
    try {
      payload = decodePayload(logical)
    } catch (error) {
      pending.delete(reqId)
      clearTimeout(entry.timer)
      entry.reject(
        new RepositoryError(
          error instanceof Error ? error.message : '响应载荷解析失败',
          'invalid_frame'
        )
      )
      return
    }

    if (entry.phase === 'download') {
      const meta = isStringKeyedObject(payload) ? payload.streamMeta : null
      if (isStringKeyedObject(meta)) {
        entry.stream = {
          meta: {
            mime: typeof meta.mime === 'string' ? meta.mime : undefined,
            filename: typeof meta.filename === 'string' ? meta.filename : undefined,
            size: typeof meta.size === 'number' ? meta.size : undefined
          },
          chunks: [],
          nextSeq: 0
        }
        clearTimeout(entry.timer)
        entry.timer = setTimeout(() => {
          pending.delete(reqId)
          entry.reject(new RepositoryError('下载超时', 'timeout'))
        }, BINARY_TIMEOUT) as unknown as number
        return
      }
      pending.delete(reqId)
      clearTimeout(entry.timer)
      entry.resolve(payload)
      return
    }

    if (entry.phase === 'upload-ready') {
      entry.phase = 'upload-result'
      clearTimeout(entry.timer)
      entry.timer = setTimeout(() => {
        pending.delete(reqId)
        entry.reject(new RepositoryError('上传超时', 'timeout'))
      }, BINARY_TIMEOUT) as unknown as number
      entry.onReady?.(payload)
      return
    }

    pending.delete(reqId)
    clearTimeout(entry.timer)
    entry.resolve(payload)
  }

  function handleBinary(data: ArrayBuffer | Uint8Array): void {
    const bytes = data instanceof Uint8Array ? data : new Uint8Array(data)
    let frame: V2Frame
    try {
      frame = decodeFrame(bytes)
    } catch {
      return
    }
    handleFrame(frame)
  }

  function openSocket(): Promise<ServerInfo> {
    return new Promise<ServerInfo>((resolve, reject) => {
      let settled = false
      let ws: WebSocket
      try {
        ws = new Impl(wsUrl, [WS_SUBPROTOCOL_V2])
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
      expectedEpoch = null
      authFailed = false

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
        if (typeof event.data === 'string') return
        const bytes =
          event.data instanceof Uint8Array ? event.data : new Uint8Array(event.data as ArrayBuffer)
        let frame: V2Frame
        try {
          frame = decodeFrame(bytes)
        } catch {
          return
        }

        if (frame.type === FrameType.BYE && !settled) {
          let closeCode = 0
          try {
            const body = decodePayload(frame)
            if (isStringKeyedObject(body) && typeof body.closeCode === 'number')
              closeCode = body.closeCode
          } catch {
            closeCode = 0
          }
          if (closeCode === 4401) authFailed = true
          finish(() =>
            reject(
              closeCode === 4401
                ? new RepositoryError('连接密钥无效或已过期', 'unauthorized')
                : new RepositoryError('服务器拒绝了连接', 'network_error')
            )
          )
          try {
            ws.close()
          } catch {
            // 忽略
          }
          return
        }

        if (frame.type === FrameType.HELLO_ACK) {
          let ack: Record<string, unknown> = {}
          try {
            const decoded = decodePayload(frame)
            if (isStringKeyedObject(decoded)) ack = decoded
          } catch {
            ack = {}
          }
          const server = isStringKeyedObject(ack.server) ? ack.server : {}
          connEpoch = frame.connEpoch
          expectedEpoch = frame.connEpoch
          compression = typeof ack.compAlg === 'number' ? ack.compAlg : Compression.NONE
          compThreshold = typeof ack.compThreshold === 'number' ? ack.compThreshold : 1024
          minRatio = typeof ack.compMinRatio === 'number' ? ack.compMinRatio : 115
          const heartbeatSec = typeof ack.heartbeatSec === 'number' ? ack.heartbeatSec : 20
          heartbeatMs = Math.max(5, Math.min(60, heartbeatSec)) * 1000
          info = {
            url: options.baseUrl,
            status: 'ok',
            protocol: 'v2',
            version: String(server.version ?? ack.version ?? 'unknown'),
            dataDir: typeof server.dataDir === 'string' ? server.dataDir : '',
            uptime: typeof server.uptime === 'number' ? server.uptime : 0,
            ...(typeof server.apiVersion === 'number' ? { apiVersion: server.apiVersion } : {}),
            ...(Array.isArray(server.formats) ? { formats: server.formats as string[] } : {}),
            ...(typeof server.maxAssetBytes === 'number'
              ? { maxAssetBytes: server.maxAssetBytes }
              : {}),
            ...(typeof server.wsPath === 'string' ? { wsPath: server.wsPath } : {}),
            ...(typeof ack.degraded === 'string' ? { degraded: ack.degraded } : {})
          }
          everConnected = true
          reconnectAttempts = 0
          startHeartbeat()
          setState('connected')
          finish(() => resolve(info as ServerInfo))
          return
        }

        handleFrame(frame)
      }

      ws.onclose = (event) => {
        const unauthorized = authFailed || event.code === 4401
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
          sendFrame({
            type: FrameType.HELLO,
            payload: encodeCbor({
              versions: [2],
              encodings: [Encoding.CBOR, Encoding.RAW],
              compAlgs: [Compression.DEFLATE],
              compLevel: 6,
              maxFrame: PROTOCOL_LIMITS.maxFrameBytes,
              maxInflate: PROTOCOL_LIMITS.maxInflateBytes,
              schemaHash: SCHEMA_HASH,
              capBits: 0,
              platform: 'web',
              heartbeatSec: 20,
              clientName: 'oceditor-webui',
              clientVersion: CLIENT_VERSION,
              ...(token ? { token } : {})
            })
          })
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

  function requestEntry(
    reqId: number,
    phase: PendingPhase,
    timeoutMs: number,
    resolve: (value: unknown) => void,
    reject: (error: unknown) => void
  ): void {
    const timer = setTimeout(() => {
      pending.delete(reqId)
      reject(new RepositoryError('请求超时', 'timeout'))
    }, timeoutMs) as unknown as number
    pending.set(reqId, { phase, timer, resolve, reject })
  }

  async function call<T>(op: string, payload?: unknown): Promise<T> {
    await ensureConnected()
    const reqId = ++counter
    const promise = new Promise<T>((resolve, reject) => {
      requestEntry(reqId, 'call', REQUEST_TIMEOUT, resolve as (value: unknown) => void, reject)
    })
    try {
      sendFrame({
        type: FrameType.REQ,
        opId: OP_IDS[op as keyof typeof OP_IDS],
        reqId,
        payload: payload === undefined ? new Uint8Array(0) : encodeCbor(payload)
      })
    } catch (error) {
      pending.delete(reqId)
      throw error
    }
    return promise
  }

  async function upload<T>(
    op: string,
    payload: Record<string, unknown>,
    bytes: Uint8Array
  ): Promise<T> {
    await ensureConnected()
    const reqId = ++counter

    let resolveReady: (value: unknown) => void = () => undefined
    let rejectReady: (error: unknown) => void = () => undefined
    let resolveFinal: (value: unknown) => void = () => undefined
    let rejectFinal: (error: unknown) => void = () => undefined

    const ready = new Promise<Record<string, unknown>>((resolve, reject) => {
      resolveReady = (value) => resolve(isStringKeyedObject(value) ? value : {})
      rejectReady = reject
    })
    const final = new Promise<T>((resolve, reject) => {
      resolveFinal = resolve as (value: unknown) => void
      rejectFinal = reject
    })
    final.catch(() => undefined)

    const timer = setTimeout(() => {
      pending.delete(reqId)
      const error = new RepositoryError('上传等待服务端确认超时', 'timeout')
      rejectReady(error)
      rejectFinal(error)
    }, REQUEST_TIMEOUT) as unknown as number

    pending.set(reqId, {
      phase: 'upload-ready',
      timer,
      resolve: resolveFinal,
      reject: (error) => {
        rejectReady(error)
        rejectFinal(error)
      },
      onReady: (value) => resolveReady(value)
    })

    try {
      sendFrame({
        type: FrameType.REQ,
        opId: OP_IDS[op as keyof typeof OP_IDS],
        reqId,
        payload: encodeCbor({ ...payload, size: bytes.byteLength })
      })
    } catch (error) {
      pending.delete(reqId)
      clearTimeout(timer)
      rejectReady(error)
      rejectFinal(error)
      throw error
    }

    const readyInfo = await ready
    const streamId = typeof readyInfo.streamId === 'number' ? readyInfo.streamId : reqId
    const maxBytes =
      typeof readyInfo.maxBytes === 'number' ? readyInfo.maxBytes : PROTOCOL_LIMITS.chunkSize
    const chunkSize = Math.max(1, Math.min(maxBytes, PROTOCOL_LIMITS.chunkSize))
    const chunks = bytes.byteLength === 0 ? 1 : Math.ceil(bytes.byteLength / chunkSize)

    for (let seq = 0; seq < chunks; seq += 1) {
      while (socket && socket.bufferedAmount > BACKPRESSURE_BYTES) {
        await new Promise((resolve) => setTimeout(resolve, 5))
      }
      const offset = seq * chunkSize
      const end = Math.min(offset + chunkSize, bytes.byteLength)
      const chunk = bytes.byteLength === 0 ? new Uint8Array(0) : bytes.subarray(offset, end)
      try {
        sendFrame({
          type: FrameType.STREAM,
          reqId,
          streamId,
          seq,
          payload: chunk,
          flags: { more: seq + 1 < chunks }
        })
      } catch (error) {
        pending.delete(reqId)
        clearTimeout(timer)
        rejectFinal(error)
        throw error
      }
    }

    const result = await final
    return result as T
  }

  async function download(op: string, payload?: unknown): Promise<DownloadedFile> {
    await ensureConnected()
    const reqId = ++counter
    const promise = new Promise<DownloadedFile>((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(reqId)
        reject(new RepositoryError('下载超时', 'timeout'))
      }, BINARY_TIMEOUT) as unknown as number
      pending.set(reqId, {
        phase: 'download',
        timer,
        resolve: resolve as (value: unknown) => void,
        reject,
        stream: { meta: null, chunks: [], nextSeq: 0 }
      })
    })
    try {
      sendFrame({
        type: FrameType.REQ,
        opId: OP_IDS[op as keyof typeof OP_IDS],
        reqId,
        payload: payload === undefined ? new Uint8Array(0) : encodeCbor(payload)
      })
    } catch (error) {
      pending.delete(reqId)
      throw error
    }
    return promise
  }

  return {
    get info() {
      return info
    },
    connect,
    call: call as RpcClient['call'],
    upload: upload as RpcClient['upload'],
    download: download as RpcClient['download'],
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
