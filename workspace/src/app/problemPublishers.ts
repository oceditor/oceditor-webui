import { inspectProject, type Project } from '@oceditor/core'
import { problemPathToLocate } from '../lib/locate'
import type { ConflictInfo } from './store'
import { useProblemsStore, type ProblemItem } from './problemsStore'

const store = () => useProblemsStore.getState()

/** 运行数据检查并把结果写入问题清单（返回本次的问题列表）。 */
export function publishDataCheckProblems(project: Project): ProblemItem[] {
  const report = inspectProject(project)
  const now = Date.now()
  const items: ProblemItem[] = report.issues.map((issue, index) => ({
    id: `data-check:${project.id}:${index}:${issue.path}`,
    source: 'data-check',
    projectId: project.id,
    title: issue.message,
    description: issue.path,
    severity: issue.severity,
    safe: issue.safe,
    path: issue.path,
    locate: problemPathToLocate(issue.path),
    createdAt: now
  }))
  store().replaceSource('data-check', project.id, items)
  return items
}

/** 同步冲突：有冲突时发布，解决后传 null 清除。 */
export function publishSaveConflict(projectId: string, conflict: ConflictInfo | null): void {
  if (!conflict) {
    store().clearSource('save-conflict', projectId)
    return
  }
  const item: ProblemItem = {
    id: `save-conflict:${projectId}`,
    source: 'save-conflict',
    projectId,
    title: '本地与服务器的修改存在冲突',
    description: conflict.remoteLoadError
      ? `暂时读不到远端最新内容：${conflict.remoteLoadError}。可稍后重试。`
      : '本地有未推送的修改，服务器也有新的变化；需要确认保留哪一份。',
    severity: 'error',
    locate: { kind: 'conflict' },
    createdAt: Date.now()
  }
  store().replaceSource('save-conflict', projectId, [item])
}

/** 最近一次保存失败：保存成功或重试成功后传 null 清除。 */
export function publishSaveFailure(projectId: string, message: string | null): void {
  if (!message) {
    store().clearSource('save-failure', projectId)
    return
  }
  const item: ProblemItem = {
    id: `save-failure:${projectId}`,
    source: 'save-failure',
    projectId,
    title: '最近一次保存失败',
    description: message,
    severity: 'error',
    locate: { kind: 'page', path: `/p/${projectId}/overview` },
    createdAt: Date.now()
  }
  store().replaceSource('save-failure', projectId, [item])
}

export interface ArticleProblemRef {
  kind: 'document' | 'worldEntry' | 'currency' | 'chart'
  id: string
  nodeId?: string
}

/** 文章版本冲突。 */
export function publishArticleConflict(
  projectId: string,
  conflict: (ArticleProblemRef & { message: string }) | null
): void {
  if (!conflict) {
    store().clearSource('article-conflict', projectId)
    return
  }
  const item: ProblemItem = {
    id: `article-conflict:${projectId}:${conflict.kind}:${conflict.id}`,
    source: 'article-conflict',
    projectId,
    title: '文章在别处被更新了',
    description: '本地修改仍保存在本机草稿里，可以选择逐字段合并、采用远端或另存为新条目。',
    severity: 'error',
    locate: { kind: 'article', articleKind: conflict.kind, articleId: conflict.id },
    createdAt: Date.now()
  }
  store().replaceSource('article-conflict', projectId, [item])
}

/** 基于旧版本的本机草稿。 */
export function publishDraftRecovery(
  projectId: string,
  active: (ArticleProblemRef & { needsRecovery?: boolean; error?: string }) | null
): void {
  if (!active || !active.needsRecovery) {
    store().clearSource('draft-recovery', projectId)
    return
  }
  const item: ProblemItem = {
    id: `draft-recovery:${projectId}:${active.kind}:${active.id}`,
    source: 'draft-recovery',
    projectId,
    title: '检测到基于旧版本的本机草稿',
    description: active.error ?? '本机草稿基于旧版本，请确认是恢复草稿还是丢弃草稿。',
    severity: 'warning',
    locate: { kind: 'article', articleKind: active.kind, articleId: active.id },
    createdAt: Date.now()
  }
  store().replaceSource('draft-recovery', projectId, [item])
}
