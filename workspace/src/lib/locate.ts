import type { EntityKind, Project } from '@oceditor/core'
import type { ProblemLocate } from '../app/problemsStore'

const COLLECTION_TO_KIND: Record<string, EntityKind> = {
  characters: 'character',
  worldEntries: 'worldEntry',
  relations: 'relation',
  events: 'event',
  maps: 'map',
  documents: 'document',
  works: 'work',
  workNodes: 'workNode',
  currencies: 'currency',
  chartTemplates: 'chartTemplate',
  charts: 'chart'
}

/** 把数据检查的路径（如 characters.chr_x.avatarAssetId）解析成可定位目标。 */
export function problemPathToLocate(path: string): ProblemLocate | undefined {
  const [collection, id] = path.split('.')
  if (!collection) return undefined
  if (collection === 'settings') return { kind: 'settings' }
  const entityKind = COLLECTION_TO_KIND[collection]
  if (entityKind && id) return { kind: 'entity', entityKind, entityId: id }
  return undefined
}

function entityRoute(projectId: string, kind: EntityKind, id: string): string {
  switch (kind) {
    case 'character':
      return `/p/${projectId}/characters/${id}`
    case 'worldEntry':
      return `/p/${projectId}/world/${id}`
    case 'document':
      return `/p/${projectId}/write/${id}`
    case 'map':
      return `/p/${projectId}/maps/${id}`
    case 'event':
      return `/p/${projectId}/timeline`
    case 'relation':
      return `/p/${projectId}/graph`
    case 'chart':
      return `/p/${projectId}/charts`
    case 'chartTemplate':
      return `/p/${projectId}/charts`
    case 'work':
    case 'workNode':
    case 'currency':
      return `/p/${projectId}/works`
    default:
      return `/p/${projectId}/overview`
  }
}

/** 把问题定位目标翻译成路由（冲突类返回 null，由调用方唤起对应向导）。 */
export function locateRoute(
  project: Pick<Project, 'id'> | null | undefined,
  projectId: string | null | undefined,
  locate?: ProblemLocate
): string | null {
  const pid = project?.id ?? projectId
  if (!pid || !locate) return null
  switch (locate.kind) {
    case 'entity':
      return entityRoute(pid, locate.entityKind, locate.entityId)
    case 'article':
      return entityRoute(pid, locate.articleKind, locate.articleId)
    case 'page':
      return locate.path
    case 'conflict':
      return `/p/${pid}/overview`
    case 'settings':
      return `/p/${pid}/settings`
    default:
      return null
  }
}
