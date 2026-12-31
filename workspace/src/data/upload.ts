/** 上传进度与取消选项。 */
export interface UploadOptions {
  signal?: AbortSignal
  onProgress?: (loaded: number, total: number) => void
}

/** 可流式分片读取的上传数据。 */
export type UploadData = Uint8Array | Blob

export function createAbortError(message = '上传已取消'): Error {
  const error = new Error(message)
  error.name = 'AbortError'
  return error
}

export function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError'
}
