import { useAppStore } from '../app/store'
import { CLIENT_VERSION } from '../lib/appVersion'
import { Badge } from './ui'

/**
 * 客户端 / 服务端版本并排显示（编辑文章或条目时使用）：
 * 版本不一致时以警告色提示，悬停说明原因。
 */
export function VersionBadge() {
  const mode = useAppStore((state) => state.connection.mode)
  const serverVersion = useAppStore((state) => state.serverInfo?.version)
  if (mode !== 'remote') {
    return (
      <span title={`客户端版本 v${CLIENT_VERSION}`}>
        <Badge tone="neutral">客户端 v{CLIENT_VERSION} · 本地模式</Badge>
      </span>
    )
  }
  const normalized = serverVersion?.trim()
  const mismatch = Boolean(normalized && normalized !== CLIENT_VERSION)
  return (
    <span title={mismatch ? '客户端与服务端版本不一致，部分功能可能不可用；请把两端升级到同一版本。' : undefined}>
      <Badge tone={mismatch ? 'warning' : 'neutral'}>
        客户端 v{CLIENT_VERSION} · 服务端 {normalized ? `v${normalized}` : '版本未知'}
        {mismatch ? ' · 版本不一致' : ''}
      </Badge>
    </span>
  )
}
