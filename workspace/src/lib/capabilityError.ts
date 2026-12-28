/** 能力名称（用于版本不匹配对话框左侧那一列）。 */
export const CAPABILITY_ACL = '用户权限控制'
export const CAPABILITY_CONTENT = '内容接口'
export const CAPABILITY_UNKNOWN = '该功能'

/**
 * 判断错误是否属于「服务端版本太旧 / 不支持该能力」而不是普通失败。
 * v2 RPC 会回 unknown_op；v1 或旧服务端文案可能是「未实现」/ not implemented。
 */
export function isUnsupportedCapabilityError(error: unknown): boolean {
  if (!error) return false
  const record = error as { code?: unknown; message?: unknown }
  const code = String(record.code ?? '').toLowerCase()
  const message = String(record.message ?? '')
  if (
    code === 'unknown_op' ||
    code === 'unknownop' ||
    code === 'not_implemented' ||
    code === 'unsupported_capability' ||
    code === 'content_unsupported'
  ) {
    return true
  }
  return /未实现/.test(message) || /unknown_op/i.test(message) || /not implemented/i.test(message)
}
