import type { WorkspaceHost } from '@oceditor/workspace'

/** 浏览器宿主：沿用 URL 参数 / localStorage，允许手动切换服务器，失败回落本地。 */
export const browserHost: WorkspaceHost = {
  mode: 'browser',
  connectionLabel: '远程',
  allowManualConnection: true
}
