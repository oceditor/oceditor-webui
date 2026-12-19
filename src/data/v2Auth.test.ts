import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { protocolV2 } from '@oceditor/core'
import { RepositoryError, type ConnectionStatusDetail } from './repository'
import { createV2RpcClient } from './v2Client'
import type { RpcClient } from './wsClient'

const {
  FrameType,
  WS_SUBPROTOCOL_V2,
  decodeCbor,
  decodeFrame,
  encodeCbor,
  encodeCborStrings,
  encodeFrame
} = protocolV2

type Frame = Parameters<typeof encodeFrame>[0]

const TOKEN = 'correct-horse'
const SALT = new Uint8Array([9, 8, 7, 6, 5, 4, 3, 2, 1, 0, 11, 12, 13, 14, 15, 16])
const ITERATIONS = 10000

function base64(bytes: Uint8Array): string {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary)
}

async function proofHex(token: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(token),
    'PBKDF2',
    false,
    ['deriveBits']
  )
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: SALT as unknown as BufferSource,
      iterations: ITERATIONS,
      hash: 'SHA-256'
    },
    key,
    256
  )
  return Array.from(new Uint8Array(bits))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('')
}

type ServerMode = 'challenge' | 'legacy'

class AuthSocket {
  static readonly CONNECTING = 0
  static readonly OPEN = 1
  static readonly CLOSING = 2
  static readonly CLOSED = 3
  static instances: AuthSocket[] = []
  static mode: ServerMode = 'challenge'

  readyState = AuthSocket.CONNECTING
  binaryType: BinaryType = 'blob'
  bufferedAmount = 0
  onopen: ((event: unknown) => void) | null = null
  onmessage: ((event: { data: unknown }) => void) | null = null
  onclose: ((event: { code: number }) => void) | null = null
  onerror: ((event: unknown) => void) | null = null
  /** 记录 HELLO 里是否夹带了明文 token。 */
  readonly helloTokens: string[] = []
  proofs = 0

  constructor(
    readonly url: string,
    readonly protocols?: string[]
  ) {
    AuthSocket.instances.push(this)
    queueMicrotask(() => {
      if (this.readyState !== AuthSocket.CONNECTING) return
      this.readyState = AuthSocket.OPEN
      this.onopen?.({})
    })
  }

  send(data: string | ArrayBuffer | Uint8Array): void {
    if (typeof data === 'string') throw new Error('v2 不接受文本帧')
    const bytes = data instanceof Uint8Array ? data : new Uint8Array(data)
    void this.handle(decodeFrame(bytes))
  }

  close(code = 1000): void {
    if (this.readyState === AuthSocket.CLOSED) return
    this.readyState = AuthSocket.CLOSED
    queueMicrotask(() => this.onclose?.({ code }))
  }

  /** 模拟服务端突发断线。 */
  drop(code: number): void {
    if (this.readyState === AuthSocket.CLOSED) return
    this.readyState = AuthSocket.CLOSED
    queueMicrotask(() => this.onclose?.({ code }))
  }

  /** 模拟服务端 BYE + 1008 关闭；用字符串键编码，覆盖客户端对 x.legacy 的兼容读取。 */
  bye(closeCode: number, message: string): void {
    this.reply({
      type: FrameType.BYE,
      payload: encodeCbor({ code: 'bye', message, closeCode })
    })
    this.close(1008)
  }

  private reply(frame: Omit<Frame, 'connEpoch'>): void {
    const bytes = encodeFrame({ ...frame, connEpoch: 1 } as Frame)
    const copy = bytes.slice()
    queueMicrotask(() => this.onmessage?.({ data: copy.buffer }))
  }

  private ack(withChallenge: boolean): void {
    // 与 C# 服务端一致：用手写键编码，客户端需要摊平 x.legacy 才能读到
    this.reply({
      type: FrameType.HELLO_ACK,
      payload: encodeCbor({
        version: 2,
        encoding: 0,
        compAlg: 0,
        compThreshold: 1024,
        compMinRatio: 115,
        schemaHash: '3',
        server: { version: '0.3.0', dataDir: '/data', uptime: 1, wsPath: '/ws/v2' },
        modOps: [],
        caps: 0,
        ...(withChallenge
          ? {
              auth: {
                mode: 'pbkdf2-sha256',
                salt: base64(SALT),
                iterations: ITERATIONS,
                digest: 'sha256',
                required: true
              }
            }
          : {})
      })
    })
  }

  private async handle(frame: Frame): Promise<void> {
    if (frame.type === FrameType.HELLO) {
      const hello = decodeCbor(frame.payload ?? new Uint8Array()) as Record<string, unknown>
      const token = typeof hello.token === 'string' ? hello.token : ''
      if (token) this.helloTokens.push(token)

      if (AuthSocket.mode === 'legacy') {
        // 老服务端：只认 HELLO 里的 token
        if (token !== TOKEN) {
          this.bye(4401, 'token 无效')
          return
        }
        this.ack(false)
        return
      }
      this.ack(true)
      return
    }

    if (frame.type === FrameType.REQ && frame.opId === 33) {
      this.proofs += 1
      const body = decodeCbor(frame.payload ?? new Uint8Array()) as Record<string, unknown>
      const expected = await proofHex(TOKEN)
      if (body.authProof !== expected) {
        this.bye(4401, 'token 无效')
        return
      }
      this.reply({
        type: FrameType.RES,
        reqId: frame.reqId,
        payload: encodeCborStrings({ ok: true })
      })
      return
    }

    if (frame.type === FrameType.PING) {
      this.reply({ type: FrameType.PONG, corrId: frame.reqId, payload: frame.payload })
    }
  }
}

function client(baseUrl: string, token: string): RpcClient {
  return createV2RpcClient({
    baseUrl,
    token,
    protocol: 'v2',
    WebSocketImpl: AuthSocket as unknown as typeof WebSocket
  })
}

const SECURE = 'https://example.com:4318'
const PLAINTEXT_REMOTE = 'ws://192.168.1.5:4318'
const LOOPBACK = 'ws://127.0.0.1:4318'

beforeEach(() => {
  AuthSocket.instances = []
  AuthSocket.mode = 'challenge'
  vi.stubGlobal('fetch', () => Promise.reject(new TypeError('network down')))
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('v2 鉴权协商', () => {
  it('挑战模式下不发明文 token，只用服务端盐派生的证明', async () => {
    const rpc = client(SECURE, TOKEN)
    const info = await rpc.connect()
    expect(info.protocol).toBe('v2')
    const socket = AuthSocket.instances[0]!
    expect(socket.helloTokens).toEqual([])
    expect(socket.proofs).toBe(1)
    rpc.close()
  })

  it('证明错误时报 unauthorized，并保留 closeCode 4401', async () => {
    const rpc = client(SECURE, 'wrong-token')
    const error = (await rpc.connect().catch((reason: unknown) => reason)) as RepositoryError
    expect(error).toBeInstanceOf(RepositoryError)
    expect(error.code).toBe('unauthorized')
    expect(error.details).toMatchObject({ closeCode: 4401 })
    rpc.close()
  })

  it('老服务端没有挑战时在 TLS 上退化到 HELLO 带 token', async () => {
    AuthSocket.mode = 'legacy'
    const rpc = client(SECURE, TOKEN)
    await rpc.connect()
    // 第一次握手不带 token 被拒，第二次才带 token
    expect(AuthSocket.instances[0]!.helloTokens).toEqual([])
    const retried = AuthSocket.instances[1]!
    expect(retried.helloTokens).toEqual([TOKEN])
    expect(retried.proofs).toBe(0)
    rpc.close()
  })

  it('明文远端连接拒绝发送任何凭证', async () => {
    const rpc = client(PLAINTEXT_REMOTE, TOKEN)
    await expect(rpc.connect()).rejects.toMatchObject({ code: 'auth_requires_tls' })
    const socket = AuthSocket.instances[0]!
    expect(socket.helloTokens).toEqual([])
    expect(socket.proofs).toBe(0)
    rpc.close()
  })

  it('明文回环允许证明鉴权（token 仍不上线路）', async () => {
    const rpc = client(LOOPBACK, TOKEN)
    await rpc.connect()
    const socket = AuthSocket.instances[0]!
    expect(socket.helloTokens).toEqual([])
    expect(socket.proofs).toBe(1)
    rpc.close()
  })
})

describe('v2 重连策略', () => {
  const events: Array<{ state: string; detail: ConnectionStatusDetail }> = []

  function watch(rpc: RpcClient): void {
    events.length = 0
    rpc.onStateChange((state, detail) => {
      events.push({ state, detail })
    })
  }

  it('网络断开走指数退避重连，并在状态里给出次数与等待时间', async () => {
    vi.useFakeTimers()
    const rpc = client(SECURE, TOKEN)
    watch(rpc)
    await rpc.connect()
    AuthSocket.instances[0]!.drop(1006)
    await Promise.resolve()

    const reconnecting = events.find((event) => event.state === 'reconnecting')
    expect(reconnecting).toBeTruthy()
    expect(reconnecting?.detail.attempt).toBe(1)
    expect(reconnecting?.detail.delayMs).toBeGreaterThan(0)
    expect(reconnecting?.detail.maxAttempts).toBe(6)

    vi.advanceTimersByTime(reconnecting?.detail.delayMs ?? 0)
    await Promise.resolve()
    expect(AuthSocket.instances.length).toBeGreaterThan(1)
    rpc.close()
  })

  it('4401 不重连，直接给出终止状态', async () => {
    vi.useFakeTimers()
    const rpc = client(SECURE, TOKEN)
    watch(rpc)
    await rpc.connect()
    AuthSocket.instances[0]!.bye(4401, 'token 无效')
    await Promise.resolve()
    await Promise.resolve()

    const gaveUp = events.find((event) => event.detail.gaveUp)
    expect(gaveUp?.state).toBe('disconnected')
    expect(gaveUp?.detail.closeCode).toBe(4401)
    // 不应再排下一次重连
    expect(events.some((event) => event.state === 'reconnecting')).toBe(false)
    expect(gaveUp?.detail.nextRetryAt).toBeNull()
    rpc.close()
  })

  it('服务端重启（4409）可重连', async () => {
    vi.useFakeTimers()
    const rpc = client(SECURE, TOKEN)
    watch(rpc)
    await rpc.connect()
    AuthSocket.instances[0]!.bye(4409, 'bye')
    await Promise.resolve()
    await Promise.resolve()

    const reconnecting = events.find((event) => event.state === 'reconnecting')
    expect(reconnecting?.detail.attempt).toBe(1)
    rpc.close()
  })
})
