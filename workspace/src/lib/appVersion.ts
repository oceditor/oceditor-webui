declare const __APP_VERSION__: string | undefined

function injectedVersion(): string {
  return typeof __APP_VERSION__ === 'string' && __APP_VERSION__.trim()
    ? __APP_VERSION__.trim()
    : '0.0.0-dev'
}

/** 客户端版本：由构建时从 package.json 注入（vite define），不再手改常量。 */
export const CLIENT_VERSION = injectedVersion()

/**
 * 数据格式版本（schemaVersion）→ 客户端版本对照表。
 * 新增结构版本时只改这里；服务端有同口径的 SchemaVersions.cs，两处需保持一致。
 */
export const SCHEMA_CLIENT_VERSIONS: Readonly<Record<number, string>> = {
  3: '0.3.0',
  4: '0.3.0',
  5: '0.3.0',
  8: '0.3.1',
  9: '0.3.3'
}

/** 由数据格式版本查出对应的客户端版本（查不到返回 null）。 */
export function clientVersionForSchema(schemaVersion?: number | null): string | null {
  if (typeof schemaVersion !== 'number' || !Number.isFinite(schemaVersion)) return null
  return SCHEMA_CLIENT_VERSIONS[schemaVersion] ?? null
}

/** 服务端发行页：找不到对应 tag 时让用户自行选择版本。 */
export const RELEASE_LIST_URL = 'https://github.com/oceditor/oceditor-server/releases'

/** 兼容旧引用：默认发行列表页。 */
export const RELEASE_URL = RELEASE_LIST_URL

function normalizeVersion(version?: string | null): string | null {
  if (typeof version !== 'string') return null
  const trimmed = version.trim().replace(/^v/i, '')
  if (!/^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/.test(trimmed)) return null
  return trimmed
}

/** 对应版本的 Release 链接；拿不到合法版本号时退回发行列表页。 */
export function releaseTagUrl(version?: string | null): string {
  const normalized = normalizeVersion(version)
  if (!normalized) return RELEASE_LIST_URL
  return `${RELEASE_LIST_URL}/tag/v${normalized}`
}
