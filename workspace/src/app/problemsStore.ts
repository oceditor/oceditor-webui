import { create } from 'zustand'
import type { EntityKind } from '@oceditor/core'

export type ProblemSource = 'data-check' | 'save-conflict' | 'article-conflict' | 'draft-recovery' | 'save-failure'

export const PROBLEM_SOURCE_LABELS: Record<ProblemSource, string> = {
  'data-check': '数据检查',
  'save-conflict': '保存冲突',
  'article-conflict': '文章冲突',
  'draft-recovery': '草稿恢复',
  'save-failure': '保存失败'
}

export const PROBLEM_SOURCES: readonly ProblemSource[] = [
  'data-check',
  'save-conflict',
  'article-conflict',
  'draft-recovery',
  'save-failure'
]

export type ProblemLocate =
  | { kind: 'entity'; entityKind: EntityKind; entityId: string }
  | { kind: 'article'; articleKind: 'document' | 'worldEntry' | 'currency' | 'chart'; articleId: string }
  | { kind: 'page'; path: string }
  | { kind: 'conflict' }
  | { kind: 'settings' }

export interface ProblemItem {
  /** 稳定 id（同来源重复发布时用于去重与忽略）。 */
  id: string
  source: ProblemSource
  /** 所属工程；跨工程的全局问题可不填。 */
  projectId?: string
  title: string
  description?: string
  severity: 'warning' | 'error'
  /** 数据检查里的「可安全修复」标记。 */
  safe?: boolean
  /** 数据检查原始路径，如 characters.chr_x.avatarAssetId。 */
  path?: string
  locate?: ProblemLocate
  createdAt: number
}

interface ProblemsState {
  items: ProblemItem[]
  ignored: Record<string, true>
  /** 同来源（且同工程）全量替换；被忽略的 id 不再出现。 */
  replaceSource(source: ProblemSource, projectId: string | null, items: ProblemItem[]): void
  remove(id: string): void
  ignore(id: string): void
  clearSource(source: ProblemSource, projectId?: string | null): void
  clearProject(projectId: string): void
  clearIgnored(): void
}

export const useProblemsStore = create<ProblemsState>((set) => ({
  items: [],
  ignored: {},
  replaceSource: (source, projectId, items) =>
    set((state) => {
      const rest = state.items.filter(
        (item) => !(item.source === source && (item.projectId ?? null) === projectId)
      )
      const fresh = items.filter((item) => !state.ignored[item.id])
      return { items: [...rest, ...fresh] }
    }),
  remove: (id) =>
    set((state) => {
      const next = state.items.filter((item) => item.id !== id)
      const { [id]: _removed, ...ignored } = state.ignored
      void _removed
      return { items: next, ignored }
    }),
  ignore: (id) =>
    set((state) => {
      const target = state.items.find((item) => item.id === id)
      if (!target) return {}
      return {
        items: state.items.filter((item) => item.id !== id),
        ignored: { ...state.ignored, [id]: true }
      }
    }),
  clearSource: (source, projectId) =>
    set((state) => ({
      items: state.items.filter(
        (item) => !(item.source === source && (projectId === undefined || (item.projectId ?? null) === projectId))
      )
    })),
  clearProject: (projectId) =>
    set((state) => ({
      items: state.items.filter((item) => item.projectId !== projectId)
    })),
  clearIgnored: () => set({ ignored: {} })
}))

/** 当前工程可见的问题（含不区分工程的全局问题），忽略项已排除。 */
export function visibleProblems(
  items: ProblemItem[],
  projectId: string | null | undefined
): ProblemItem[] {
  return items.filter((item) => !item.projectId || !projectId || item.projectId === projectId)
}
