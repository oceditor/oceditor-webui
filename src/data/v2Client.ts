/**
 * 协议 v2（全二进制）客户端。
 *
 * 与 v1 的 wsClient 共用 RpcClient 契约，因此 remoteRepository 无需区分协议；
 * 具体选择由 createRpcClient({ protocol }) 负责（默认 auto，先试 v2 再回退 v1）。
 *
 * 鉴权：HELLO 不带 token，等服务端在 HELLO_ACK.auth 里下发盐再发 auth.proof；
 * 只有 wss（或不出网卡的回环明文）才允许鉴权，明文远端一律拒绝发送凭证。
 */
import { protocolV2 } from '@oceditor/core'
import {
  RepositoryError,
  type ConnectionState,
  type ConnectionStatusDetail,
  type ServerInfo
} from './repository'
import { parseEndpoint, toSocketUrl } from './endpoint'
import { backoffDelay, decideRetry, DEFAULT_BACKOFF } from './reconnect'
import {
  deriveAuthProof,
  inspectChannel,
  parseAuthChallenge,
  type AuthChallenge,
  type ChannelSecurity
} from './transportSecurity'
import { probeServer, CLOSE_CODE_MESSAGES, codeFromCloseCode, type ServerProbe } from './connectionIssue'
import type { DownloadedFile, RpcClient, RpcClientOptions } from './wsClient'

type V2Frame = Parameters<typeof protocolV2.encodeFrame>[0]
type OutboundFrame = Omit<V2Frame, 'connEpoch'> & { connEpoch?: number }
type OutboundHello = Record<string, unknown>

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
const MAX_RECONNECT_ATTEMPTS = DEFAULT_BACKOFF.maxAttempts
const CLIENT_VERSION = '0.2.0'
const SCHEMA_HASH = '3'
const AUTH_PROOF_OP = OP_IDS['auth.proof']
const AUTH_MODE = 'pbkdf2-sha256'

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

/** 连接期错误：把 closeCode 与服务端说明一起带上，供归因层使用。 */
function connectionError(
  code: string,
  message: string,
  extra: { closeCode?: number; serverMessage?: string; probe?: ServerProbe } = {}
): RepositoryError {
  const details: Record<string, unknown> = {}
  if (extra.closeCode !== undefined) details.closeCode = extra.closeCode
  if (extra.serverMessage) details.serverMessage = extra.serverMessage
  if (extra.probe) details.probe = extra.probe
  return new RepositoryError(message, code, undefined, Object.keys(details).length ? details : undefined)
}

/** 合同关闭码 → 客户端错误码。 */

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

/**
 * 读出业务 map。
 * 服务端（C#）目前用字符串键编码握手/关闭帧，解码器会把纯字符串键 map 归到
 * `x.legacy` 下（规范第 3 节的兼容规则），这里统一摊平，两种编码都能读。
 */
function readBusinessMap(value: unknown): Record<string, unknown> {
  if (!isStringKeyedObject(value)) return {}
  const extension = value.x
  if (isStringKeyedObject(extension) && isStringKeyedObject(extension.legacy)) {
    return extension.legacy
  }
  return value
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

interface ByeInfo {
  closeCode: number
  code?: string
  message?: string
}

function readBye(frame: V2Frame): ByeInfo {
  let closeCode = 0
  let code: string | undefined
  let message: string | undefined
  try {
    const body = readBusinessMap(decodePayload(frame))
    if (typeof body.closeCode === 'number') closeCode = body.closeCode
    if (typeof body.code === 'string') code = body.code
    if (typeof body.message === 'string') message = body.message
  } catch {
    closeCode = 0
  }
  return { closeCode, ...(code ? { code } : {}), ...(message ? { message } : {}) }
}

export function createV2RpcClient(options: RpcClientOptions): RpcClient {
  const wsUrl = toV2WsUrl(options.baseUrl)
  const token = options.token?.trim() ?? ''
  const Impl = options.WebSocketImpl ?? WebSocket
  const channel: ChannelSecurity = inspectChannel(options.baseUrl)

  let socket: WebSocket | null = null
  let info: ServerInfo | null = null
  let connectPromise: Promise<ServerInfo> | null = null
  let closedByUser = false
  let everConnected = false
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
  let lastBye: ByeInfo | null = null
  let lastErrorCode: string | undefined
  let sawAuthChallenge = false
  let usedLegacyToken = false
  let suppressReconnect = false
  const pending = new Map<number, PendingEntry>()
  const listeners = new Set<
    (state: ConnectionState, detail: ConnectionStatusDetail) => void
  >()
  let state: ConnectionState = 'disconnected'

  function detail(patch: Partial<ConnectionStatusDetail> = {}): ConnectionStatusDetail {
    return {
      state,
      attempt: reconnectAttempts,
      maxAttempts: MAX_RECONNECT_ATTEMPTS,
      delayMs: 0,
      nextRetryAt: null,
      retrying: state === 'reconnecting',
      gaveUp: false,
      ...(lastBye?.closeCode ? { closeCode: lastBye.closeCode } : {}),
      ...(lastErrorCode ? { errorCode: lastErrorCode } : {}),
      ...patch
    }
  }

  function emit(patch: Partial<ConnectionStatusDetail> = {}): void {
    const snapshot = detail(patch)
    for (const listener of listeners) {
      try {
        listener(state, snapshot)
      } catch {
        // 忽略订阅者异常
      }
    }
  }

  function setState(next: ConnectionState, patch: Partial<ConnectionStatusDetail> = {}): void {
    const changed = state !== next
    state = next
    if (changed || Object.keys(patch).length > 0) emit(patch)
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

  /** 只有可重试原因才排程；不可重试时把结论交给 UI 并停在这里。 */
  function scheduleReconnect(): void {
    if (closedByUser || suppressReconnect) return
    const decision = decideRetry(lastBye?.closeCode, lastErrorCode)
    if (!decision.retry) {
      setState('disconnected', { gaveUp: true, retrying: false, nextRetryAt: null })
      return
    }
    const attempt = reconnectAttempts + 1
    if (attempt > MAX_RECONNECT_ATTEMPTS) {
      setState('disconnected', { gaveUp: true, retrying: false, nextRetryAt: null })
      return
    }
    reconnectAttempts = attempt
    const delay = backoffDelay(attempt)
    setState('reconnecting', {
      attempt,
      delayMs: delay,
      nextRetryAt: Date.now() + delay,
      retrying: true
    })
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
    rejectAll(
      connectionError(codeFromCloseCode(lastBye?.closeCode), '连接已断开，请重试', {
        ...(lastBye?.closeCode ? { closeCode: lastBye.closeCode } : {})
      })
    )
    const wasConnected = everConnected
    setState('disconnected', { retrying: false, nextRetryAt: null })
    if (wasConnected && !closedByUser) scheduleReconnect()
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
      lastBye = readBye(frame)
      lastErrorCode = codeFromCloseCode(lastBye.closeCode)
      const code = codeFromCloseCode(lastBye.closeCode)
      rejectAll(
        connectionError(code, CLOSE_CODE_MESSAGES[lastBye.closeCode] ?? '服务器已关闭连接', {
          ...(lastBye.closeCode ? { closeCode: lastBye.closeCode } : {}),
          ...(lastBye.message ? { serverMessage: lastBye.message } : {})
        })
      )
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

  /** 用服务端下发的盐派生证明并完成鉴权。 */
  async function authenticate(challenge: AuthChallenge): Promise<void> {
    if (!token) throw connectionError('token_required', '服务端要求访问口令，但当前未填写 token')
    if (!channel.allowProof) {
      throw connectionError('auth_requires_tls', '明文连接不允许发送访问凭证', {
        serverMessage: channel.plaintextRemote
          ? '目标不是本机回环地址，请改用 wss:// 或把端口转发到 127.0.0.1'
          : undefined
      })
    }
    if (!globalThis.crypto?.subtle) {
      throw connectionError('auth_unsupported', '当前环境缺少 WebCrypto，无法派生口令证明')
    }
    const proof = await deriveAuthProof(token, challenge)
    const reqId = ++counter
    const answer = new Promise<unknown>((resolve, reject) => {
      requestEntry(reqId, 'call', REQUEST_TIMEOUT, resolve, reject)
    })
    sendFrame({
      type: FrameType.REQ,
      opId: AUTH_PROOF_OP,
      reqId,
      payload: encodeCbor({ authMode: challenge.mode, authProof: proof })
    })
    await answer
  }

  function openSocket(useLegacyToken: boolean): Promise<ServerInfo> {
    return new Promise<ServerInfo>((resolve, reject) => {
      let settled = false
      let ws: WebSocket
      try {
        ws = new Impl(wsUrl, [WS_SUBPROTOCOL_V2])
      } catch (error) {
        reject(
          connectionError(
            'network_error',
            `无法创建连接 ${wsUrl}：${error instanceof Error ? error.message : String(error)}`
          )
        )
        return
      }
      socket = ws
      ws.binaryType = 'arraybuffer'
      expectedEpoch = null
      lastBye = null
      lastErrorCode = undefined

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
          reject(connectionError('timeout', '连接服务器超时，请检查地址与网络'))
        )
      }, HANDSHAKE_TIMEOUT) as unknown as number

      const failWith = (error: RepositoryError): void => {
        finish(() => reject(error))
        try {
          ws.close()
        } catch {
          // 忽略
        }
      }

      const completeHandshake = (ack: Record<string, unknown>): void => {
        const server = readBusinessMap(ack.server)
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
        lastBye = null
        lastErrorCode = undefined
        startHeartbeat()
        setState('connected', { retrying: false, nextRetryAt: null, gaveUp: false })
        finish(() => resolve(info as ServerInfo))
      }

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
          const bye = readBye(frame)
          lastBye = bye
          const code = codeFromCloseCode(bye.closeCode)
          lastErrorCode = code
          finish(() =>
            reject(
              connectionError(code, CLOSE_CODE_MESSAGES[bye.closeCode] ?? '服务器拒绝了连接', {
                ...(bye.closeCode ? { closeCode: bye.closeCode } : {}),
                ...(bye.message ? { serverMessage: bye.message } : {})
              })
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
            ack = readBusinessMap(decodePayload(frame))
          } catch {
            ack = {}
          }
          connEpoch = frame.connEpoch
          expectedEpoch = frame.connEpoch
          const challenge = parseAuthChallenge(readBusinessMap(ack.auth))
          if (challenge?.required && !settled) {
            sawAuthChallenge = true
            void (async () => {
              try {
                await authenticate(challenge)
                completeHandshake(ack)
              } catch (error) {
                failWith(
                  error instanceof RepositoryError
                    ? error
                    : connectionError('unauthorized', '鉴权失败')
                )
              }
            })()
            return
          }
          completeHandshake(ack)
          return
        }

        handleFrame(frame)
      }

      ws.onclose = (event) => {
        const handshakePending = !settled
        const byeCode = lastBye?.closeCode ?? 0
        const closeCode = byeCode || event.code
        const code = codeFromCloseCode(closeCode === 1008 ? undefined : closeCode)
        const message =
          CLOSE_CODE_MESSAGES[closeCode] ??
          `无法连接服务器 ${options.baseUrl}（请确认服务已启动、端口可访问、使用同一协议）`
        lastErrorCode = code

        const buildError = (probe?: ServerProbe): RepositoryError =>
          connectionError(code, message, {
            ...(closeCode ? { closeCode } : {}),
            ...(lastBye?.message ? { serverMessage: lastBye.message } : {}),
            ...(probe ? { probe } : {})
          })

        if (handshakePending) {
          // 握手失败：探测一下是「连不上」还是「连得上但握手被拒」，用于归因
          void probeServer(wsUrl).then(
            (probe) => finish(() => reject(buildError(probe))),
            () => finish(() => reject(buildError()))
          )
        } else {
          finish(() => reject(buildError()))
        }

        if (typeof console !== 'undefined' && !closedByUser) {
          console.warn('[oceditor] v2 连接关闭', { url: wsUrl, closeCode, code })
        }
        handleClose()
      }

      ws.onerror = () => {
        // 浏览器随后会触发 onclose，由其统一处理
      }

      ws.onopen = () => {
        const hello: OutboundHello = {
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
          authModes: [AUTH_MODE],
          ...(useLegacyToken && token ? { token } : {})
        }
        try {
          sendFrame({ type: FrameType.HELLO, payload: encodeCbor(hello) })
        } catch (error) {
          finish(() =>
            reject(
              connectionError(
                'network_error',
                error instanceof Error ? error.message : '发送握手失败'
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
    usedLegacyToken = false
    sawAuthChallenge = false
    if (channel.blocked === 'mixed_content') {
      return Promise.reject(connectionError('mixed_content', 'https 页面不能连接 ws:// 明文地址'))
    }
    connectPromise = openSocket(false)
      .catch(async (error) => {
        if (!(error instanceof RepositoryError)) throw error
        // 明文远端带了 token：服务端一定是因为没收到凭证而拒绝，直接给出 TLS 建议
        if (error.code === 'unauthorized' && channel.plaintextRemote && token) {
          throw connectionError('auth_requires_tls', '明文连接不允许发送访问凭证', {
            serverMessage: '目标是远端明文地址；请改用 wss://，或把端口转发到本机回环'
          })
        }
        // 老服务端没有挑战能力：仅在 TLS 通道上退化回“HELLO 带 token”的旧路径。
        const legacyRetry =
          !sawAuthChallenge &&
          !usedLegacyToken &&
          Boolean(token) &&
          channel.allowRawToken &&
          (error.code === 'unauthorized' || error.code === 'token_required')
        if (!legacyRetry) throw error
        usedLegacyToken = true
        if (typeof console !== 'undefined') {
          console.warn('[oceditor] 服务端未提供鉴权挑战，退化到 TLS 上的旧认证路径')
        }
        return openSocket(true)
      })
      .finally(() => {
        connectPromise = null
      })
    return connectPromise
  }

  /** 立即重连一次（UI 上的“重试”按钮）。 */
  function reconnectNow(): Promise<ServerInfo> {
    closedByUser = false
    reconnectAttempts = 0
    stopTimers()
    suppressReconnect = true
    const current = socket
    socket = null
    info = null
    if (current) {
      try {
        current.close()
      } catch {
        // 忽略
      }
    }
    connectPromise = null
    const promise = connect()
    promise
      .catch(() => undefined)
      .finally(() => {
        suppressReconnect = false
      })
    return promise
  }

  async function ensureConnected(): Promise<void> {
    if (closedByUser) throw new RepositoryError('连接已关闭', 'network_error')
    if (socket && socket.readyState === 1 && info) return
    await connect()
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
    reconnect: reconnectNow,
    call: call as RpcClient['call'],
    upload: upload as RpcClient['upload'],
    download: download as RpcClient['download'],
    onStateChange(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    close() {
      closedByUser = true
      suppressReconnect = true
      stopTimers()
      rejectAll(new RepositoryError('连接已关闭', 'network_error'))
      const current = socket
      socket = null
      info = null
      setState('disconnected', { retrying: false, nextRetryAt: null })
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
