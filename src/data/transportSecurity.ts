/**
 * 通道安全策略与访问口令派生。
 *
 * 口令（token）永远不进入明文 WS：服务端在 HELLO_ACK 里下发每条连接独有的
 * salt 与 KDF 参数，客户端据此算出一段证明（PBKDF2-HMAC-SHA256），只发送证明。
 * 只有在 wss 通道上才允许退回到「直接发送 token」的旧路径（老服务端没有挑战能力）。
 */
import { RepositoryError } from './repository'
import { parseEndpoint } from './endpoint'

/** 判定为“本机回环”的主机名；回环流量不出网卡，允许在明文通道上做证明鉴权。 */
export function isLoopbackHost(host: string): boolean {
  const value = host.toLowerCase()
  return (
    value === 'localhost' ||
    value === '::1' ||
    value === '0:0:0:0:0:0:0:1' ||
    value.endsWith('.localhost') ||
    /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(value)
  )
}

export type ChannelBlockedReason = 'mixed_content'

export interface ChannelSecurity {
  readonly secure: boolean
  readonly loopback: boolean
  /** 允许用 salt 派生证明完成鉴权：TLS，或不出网卡的回环明文。 */
  readonly allowProof: boolean
  /** 允许直接发送明文 token：仅 TLS。 */
  readonly allowRawToken: boolean
  /** 页面环境与目标冲突（例如 https 页面连 ws://）。 */
  readonly blocked?: ChannelBlockedReason
  /** 明文且非回环，只能做无鉴权连接。 */
  readonly plaintextRemote: boolean
}

export interface ChannelEnv {
  /** 页面协议，默认读 `location.protocol`。 */
  pageProtocol?: string
}

/** 解析目标地址并给出该通道的鉴权允许范围；地址非法时抛 `invalid_url`。 */
export function inspectChannel(input: string, env: ChannelEnv = {}): ChannelSecurity {
  const target = parseEndpoint(input)
  const secure = target.secure
  const loopback = isLoopbackHost(target.host)
  const pageProtocol =
    env.pageProtocol ?? (typeof location === 'undefined' ? '' : location.protocol)
  const blocked: ChannelBlockedReason | undefined =
    !secure && pageProtocol === 'https:' && !loopback ? 'mixed_content' : undefined
  return {
    secure,
    loopback,
    allowProof: secure || loopback,
    allowRawToken: secure,
    plaintextRemote: !secure && !loopback,
    ...(blocked ? { blocked } : {})
  }
}

/** HELLO_ACK.auth：服务端下发的挑战参数。 */
export interface AuthChallenge {
  readonly mode: string
  readonly salt: Uint8Array
  readonly iterations: number
  readonly digest: 'SHA-256'
  readonly required: boolean
}

const SUPPORTED_MODES = new Set(['pbkdf2-sha256'])

function base64ToBytes(value: string): Uint8Array {
  const binary = atob(value)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index)
  return bytes
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('')
}

function isStringKeyedObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

/** 解析 HELLO_ACK.auth；不支持的模式或缺失字段返回 null（按老服务端处理）。 */
export function parseAuthChallenge(value: unknown): AuthChallenge | null {
  if (!isStringKeyedObject(value)) return null
  // 解码器会把纯字符串键 map 归到 x.legacy，这里兼容两种编码
  const extension = value.x
  const source =
    isStringKeyedObject(extension) && isStringKeyedObject(extension.legacy)
      ? extension.legacy
      : value
  const mode = typeof source.mode === 'string' ? source.mode : 'pbkdf2-sha256'
  if (!SUPPORTED_MODES.has(mode)) return null
  const saltText = typeof source.salt === 'string' ? source.salt : ''
  if (!saltText) return null
  let salt: Uint8Array
  try {
    salt = base64ToBytes(saltText)
  } catch {
    return null
  }
  if (salt.byteLength < 8) return null
  const iterations = typeof source.iterations === 'number' ? source.iterations : 120000
  if (!Number.isFinite(iterations) || iterations < 10000 || iterations > 1000000) return null
  return {
    mode,
    salt,
    iterations: Math.round(iterations),
    digest: 'SHA-256',
    required: source.required !== false
  }
}

/** PBKDF2 派生出 32 字节证明，返回小写十六进制串。 */
export async function deriveAuthProof(token: string, challenge: AuthChallenge): Promise<string> {
  const subtle = globalThis.crypto?.subtle
  if (!subtle) {
    throw new RepositoryError(
      '当前环境不支持 WebCrypto，无法派生访问口令证明；请通过 https 或 localhost 打开页面',
      'auth_unsupported'
    )
  }
  const encoder = new TextEncoder()
  const key = await subtle.importKey('raw', encoder.encode(token), 'PBKDF2', false, ['deriveBits'])
  const bits = await subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: challenge.salt as unknown as BufferSource,
      iterations: challenge.iterations,
      hash: challenge.digest
    },
    key,
    256
  )
  return bytesToHex(new Uint8Array(bits))
}

export { bytesToHex, base64ToBytes }
