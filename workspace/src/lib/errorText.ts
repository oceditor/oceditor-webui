import { RepositoryError } from '../data/repository'

export interface ErrorDescription {
  /** 给用户看的一句话说明（不含原始码）。 */
  title: string
  /** 告诉用户下一步该做什么。 */
  hint?: string
  /** 原始错误码（仅用于内部判断，不直接展示在标题里）。 */
  code?: string
}

interface ErrorCopy {
  title: string
  hint?: string
}

/** 错误码 → 中文说明 + 下一步动作。未知错误码回落到原始 message。 */
const COPY: Record<string, ErrorCopy> = {
  revision_conflict: {
    title: '内容已在别处更新',
    hint: '有另一处修改先写入了数据源，请处理同步冲突后再继续。'
  },
  forbidden: {
    title: '没有权限执行该操作',
    hint: '请联系管理员为当前账号授予对应权限。'
  },
  unauthorized: {
    title: '登录凭据无效或已失效',
    hint: '请重新登录后再试。'
  },
  session_expired: {
    title: '登录已过期',
    hint: '请重新登录后再试。'
  },
  rate_limited: {
    title: '尝试过于频繁',
    hint: '请稍等片刻再试。'
  },
  invalid_request: {
    title: '请求内容不合法',
    hint: '请检查填写的内容后重试。'
  },
  validation_failed: {
    title: '内容未通过校验',
    hint: '请检查填写的内容后重试。'
  },
  not_found: {
    title: '目标不存在',
    hint: '它可能已被删除，请刷新后重试。'
  },
  network_error: {
    title: '连接已断开',
    hint: '请检查网络或服务器状态后重试。'
  },
  asset_in_use: {
    title: '素材仍被引用，无法删除',
    hint: '请先解除引用后再删除。'
  },
  project_exists: {
    title: '工程已存在',
    hint: '请换个名称，或直接从工程列表打开。'
  },
  payload_too_large: {
    title: '内容过大',
    hint: '请拆分或压缩后重试。'
  },
  invalid_import: {
    title: '导入文件无法识别',
    hint: '请确认文件是 OCEditor 导出的 .oce 工程包。'
  },
  unknown_op: {
    title: '服务端版本不支持该功能',
    hint: '请升级服务端到与客户端相同的版本后重试。'
  },
  unknownop: {
    title: '服务端版本不支持该功能',
    hint: '请升级服务端到与客户端相同的版本后重试。'
  },
  not_implemented: {
    title: '服务端版本不支持该功能',
    hint: '请升级服务端到与客户端相同的版本后重试。'
  },
  unsupported_capability: {
    title: '服务端版本不支持该功能',
    hint: '请升级服务端到与客户端相同的版本后重试。'
  },
  content_unsupported: {
    title: '服务端版本不支持内容接口',
    hint: '请升级服务端到与客户端相同的版本后重试。'
  },
  internal_error: {
    title: '服务端内部出错',
    hint: '请稍后重试；若持续出现，请在「日志」或服务端终端中查看详情。'
  }
}

function readCode(error: unknown): string | undefined {
  if (!error || typeof error !== 'object') return undefined
  const code = (error as { code?: unknown }).code
  return typeof code === 'string' && code ? code : undefined
}

/** 把任意错误翻译成中文说明 + 下一步动作。 */
export function describeError(error: unknown): ErrorDescription {
  const code = readCode(error)
  const key = code?.toLowerCase()
  const copy = key ? COPY[key] : undefined
  if (copy) return { title: copy.title, ...(copy.hint ? { hint: copy.hint } : {}), ...(code ? { code } : {}) }
  const rawMessage =
    error instanceof RepositoryError
      ? error.message
      : error instanceof Error
        ? error.message
        : typeof error === 'string'
          ? error
          : ''
  return {
    title: rawMessage.trim() || '操作失败',
    ...(code ? { code } : {})
  }
}

/** 拼给 toast 用的一句话：可选前缀 + 中文说明 + 建议。 */
export function formatErrorToast(error: unknown, prefix?: string): string {
  const { title, hint } = describeError(error)
  const body = hint ? `${title}。${hint}` : title
  return prefix ? `${prefix}：${body}` : body
}

/** 原始错误详情（给「详情」折叠区与日志用）。 */
export function rawErrorDetail(error: unknown): string {
  if (error instanceof RepositoryError) {
    return JSON.stringify(
      {
        name: error.name,
        code: error.code,
        ...(error.status !== undefined ? { status: error.status } : {}),
        message: error.message,
        ...(error.details !== undefined ? { details: error.details } : {})
      },
      null,
      2
    )
  }
  if (error instanceof Error) {
    return JSON.stringify(
      {
        name: error.name,
        message: error.message,
        ...(readCode(error) ? { code: readCode(error) } : {}),
        ...(error.stack ? { stack: error.stack } : {})
      },
      null,
      2
    )
  }
  if (typeof error === 'string') return JSON.stringify({ message: error }, null, 2)
  try {
    return JSON.stringify(error, null, 2) ?? String(error)
  } catch {
    return String(error)
  }
}
