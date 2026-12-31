import { ContentRevisionConflictError, RevisionConflictError } from '@oceditor/core'

export type RevisionConflict = RevisionConflictError | ContentRevisionConflictError

/** 统一判定版本冲突：工程整包 revision 冲突与内容实体 revision 冲突。 */
export function isRevisionConflict(error: unknown): error is RevisionConflict {
  return error instanceof RevisionConflictError || error instanceof ContentRevisionConflictError
}

/** 工程级版本冲突（提交工程批次时抛出）。 */
export function projectRevisionConflict(error: unknown): RevisionConflictError | null {
  return isRevisionConflict(error) && error instanceof RevisionConflictError ? error : null
}

/** 内容级版本冲突（按需文章实体提交时抛出）。 */
export function contentRevisionConflict(error: unknown): ContentRevisionConflictError | null {
  return isRevisionConflict(error) && error instanceof ContentRevisionConflictError ? error : null
}
