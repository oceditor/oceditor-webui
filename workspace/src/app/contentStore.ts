import { create } from 'zustand'
import {
  bindingCreatable,
  computeMovePatch,
  createChartEntry,
  createChartTemplate,
  createCurrency,
  createDocument,
  createFolderNode,
  createWork,
  createWorkNode,
  createWorldEntry,
  defaultChartDimensions,
  nextWorkOrder,
  nowIso,
  orderForNewNode,
  restoreSubtreePatches,
  softDeleteSubtreePatches,
  sortWorks,
  usageOfTemplate,
  WORK_KIND_DEFS,
  type ChartEntry,
  type ChartTarget,
  type ChartTemplate,
  type ContentCommitBatch,
  type ContentCommitResult,
  type ContentDraft,
  type ContentListResult,
  type ContentNodeSummary,
  type ContentQuery,
  type Currency,
  type DocumentDoc,
  type EntityPatch,
  type ProjectShell,
  type SearchResultItem,
  type Settings,
  type Work,
  type WorkKind,
  type WorkNode,
  type WorkTargetKind,
  type WorkView,
  type WorldEntry
} from '@oceditor/core'
import type { Repository } from '../data/repository'
import { useAppStore } from './store'
import {
  applyArticleConflictChoices,
  buildArticleConflictPlan,
  type ArticleConflictPlan,
  type MergeSide
} from './conflictMerge'
import { contentRevisionConflict } from './conflictErrors'
import { formatErrorToast } from '../lib/errorText'
import { publishArticleConflict, publishDraftRecovery } from './problemPublishers'
import { showVersionMismatch } from './versionMismatchStore'
import { CAPABILITY_CONTENT } from '../lib/capabilityError'

export type ContentArticleKind = 'document' | 'worldEntry' | 'currency' | 'chart'
export type ContentEntity = DocumentDoc | WorldEntry | Currency | ChartEntry

/** 文章冲突向导里字段的中文名（自定义字段用项目字段定义补足）。 */
export const ARTICLE_FIELD_LABELS: Record<string, string> = {
  title: '标题',
  summary: '摘要',
  contentText: '正文',
  bodyText: '正文',
  description: '简介',
  status: '状态',
  tags: '标签',
  parentId: '父级',
  categoryId: '分类',
  aliases: '别名',
  code: '代码',
  symbol: '符号',
  note: '备注',
  values: '数值'
}

export interface ContentTreePage {
  items: ContentNodeSummary[]
  nextCursor?: string
  hasMore: boolean
  loading: boolean
  loadedAt: number
}

export interface ActiveArticleState {
  kind: ContentArticleKind
  id: string
  nodeId?: string
  entity: ContentEntity
  baseRevision: number
  dirtyFields: Record<string, unknown>
  saveState: 'saved' | 'dirty' | 'saving' | 'error'
  error?: string
  draftSeq: number
  needsRecovery?: boolean
  draftBaseRevision?: number
  draftUpdatedAt?: string
}

export interface ArticleConflictState {
  kind: ContentArticleKind
  id: string
  nodeId?: string
  localFields: Record<string, unknown>
  baseRevision: number
  message: string
  remoteSummary?: ContentNodeSummary
  /** 远端最新实体（用于逐字段对比与合并）。 */
  remoteEntity?: ContentEntity
  /** 逐字段对比计划（与项目级冲突共用 conflictMerge 字段模型）。 */
  plan?: ArticleConflictPlan
}

export interface ContentSearchState {
  query: string
  workScoped: boolean
  loading: boolean
  items: SearchResultItem[]
  nextCursor?: string
  error?: string
}

interface ContentStoreState {
  projectId: string | null
  shell: ProjectShell | null
  status: 'idle' | 'loading' | 'ready' | 'error'
  error: string | null
  contentUnsupported: boolean
  activeWorkId: string | null
  activeNodeId: string | null
  activeViewByWork: Record<string, string>
  pages: Record<string, ContentTreePage>
  viewResults: Record<string, ContentListResult & { loading: boolean; viewId: string; workId: string }>
  expanded: Record<string, boolean>
  activeArticle: ActiveArticleState | null
  conflict: ArticleConflictState | null
  /** 最近一次文章冲突；关闭弹窗后保留，供「未解决的问题」重新打开。 */
  lastConflict: ArticleConflictState | null
  currencies: Currency[]
  chartTemplates: ChartTemplate[]
  chartBindings: Record<string, ChartEntry[]>
  search: ContentSearchState
  restoreTick: number

  openProject(projectId: string): Promise<void>
  reloadAllAfterRestore(): Promise<void>
  selectWork(workId: string, viewId?: string): Promise<void>
  selectView(workId: string, view: WorkView): Promise<void>
  loadMoreView(workId: string, view: WorkView): Promise<void>
  loadChildren(workId: string, parentId?: string | null, options?: { force?: boolean }): Promise<void>
  toggleExpanded(nodeId: string, workId?: string): void
  loadUnassigned(workId: string): Promise<ContentListResult>
  openArticle(kind: ContentArticleKind, id: string, nodeId?: string): Promise<void>
  closeArticle(): void
  updateArticle(fields: Record<string, unknown>): void
  saveDraftNow(): Promise<void>
  commitActive(): Promise<void>
  discardLocalArticleChanges(): Promise<void>
  loadRemoteForConflict(kind: ContentArticleKind, id: string): Promise<void>
  saveLocalAsNewArticle(): Promise<void>
  /** 按逐字段选择合成文章合并结果并提交。 */
  resolveArticleConflict(choices: Record<string, MergeSide>): Promise<void>
  /** 重新打开已稍后处理的文章冲突向导。 */
  showArticleConflict(): void
  /** 采用基于旧版本的本机草稿继续编辑。 */
  acceptRecoveredDraft(): void
  dismissConflict(): void
  createArticle(workId: string, targetKind: WorkTargetKind, parentId?: string | null, title?: string): Promise<void>
  createFolder(workId: string, parentId?: string | null, title?: string): Promise<void>
  renameNode(node: ContentNodeSummary, title: string): Promise<void>
  moveNode(nodeId: string, workId: string, targetParentId: string | null, targetIndex?: number): Promise<void>
  deleteNode(node: ContentNodeSummary): Promise<void>
  restoreNode(summary: ContentNodeSummary): Promise<void>
  purgeNode(summary: ContentNodeSummary): Promise<void>
  createWork(kind: WorkKind, title?: string): Promise<Work | null>
  saveWork(work: Work, patch: Partial<Pick<Work, 'title' | 'description' | 'status' | 'order' | 'views' | 'defaultViewId' | 'color' | 'icon'>>): Promise<void>
  deleteWork(work: Work): Promise<void>
  reorderWork(work: Work, direction: -1 | 1): Promise<void>
  loadCurrencies(): Promise<Currency[]>
  loadChartTemplates(force?: boolean): Promise<ChartTemplate[]>
  loadChartsForTarget(target: ChartTarget): Promise<ChartEntry[]>
  bindTemplate(target: ChartTarget, templateId: string, title?: string): Promise<ChartEntry | null>
  updateChartValues(chart: ChartEntry, values: Record<string, number>): Promise<void>
  saveChartEntry(chart: ChartEntry, patch: Record<string, unknown>, unset?: string[]): Promise<void>
  deleteChart(chart: ChartEntry): Promise<void>
  createTemplate(title?: string, dimensions?: ReturnType<typeof defaultChartDimensions>): Promise<ChartTemplate | null>
  saveTemplate(template: ChartTemplate, patch: Partial<Pick<ChartTemplate, 'title' | 'description' | 'dimensions' | 'style' | 'tags' | 'status'>>): Promise<void>
  deleteTemplate(template: ChartTemplate): Promise<void>
  refreshTemplatesAfterSave(): Promise<void>
  searchArticles(q: string, workId?: string): Promise<void>
  clearSearch(): void
  refreshWorkPages(workId: string): Promise<void>
}

const DRAFT_DEBOUNCE_MS = 500
const LOCAL_COMMIT_DEBOUNCE_MS = 800

let draftTimer: ReturnType<typeof setTimeout> | null = null
let commitTimer: ReturnType<typeof setTimeout> | null = null

function contentOf(repo: Repository) {
  return repo.content
}

function pageKey(workId: string, parentId?: string | null): string {
  return `${workId}|${parentId ?? ''}`
}

function viewKey(workId: string, viewId: string): string {
  return `${workId}|${viewId}`
}

function targetKey(target: ChartTarget): string {
  return `${target.kind}:${target.id}`
}

function expandedStorageKey(projectId: string, workId: string): string {
  return `oceditor.tree.${projectId}.${workId}`
}

function loadExpanded(projectId: string, workId: string): Record<string, boolean> {
  try {
    const raw = localStorage.getItem(expandedStorageKey(projectId, workId))
    if (!raw) return {}
    const parsed = JSON.parse(raw) as string[]
    const result: Record<string, boolean> = {}
    for (const id of parsed) result[id] = true
    return result
  } catch {
    return {}
  }
}

function saveExpanded(projectId: string, workId: string, expanded: Record<string, boolean>): void {
  try {
    localStorage.setItem(
      expandedStorageKey(projectId, workId),
      JSON.stringify(Object.keys(expanded).filter((id) => expanded[id]))
    )
  } catch {
    // localStorage 不可用时忽略
  }
}

function flattenKnownNodes(pages: Record<string, ContentTreePage>, workId: string): WorkNode[] {
  const nodes: WorkNode[] = []
  const seen = new Set<string>()
  for (const [key, page] of Object.entries(pages)) {
    if (!key.startsWith(`${workId}|`)) continue
    for (const item of page.items) {
      if (seen.has(item.nodeId)) continue
      seen.add(item.nodeId)
      nodes.push({
        id: item.nodeId,
        workId: item.workId || workId,
        nodeType: item.nodeType,
        ...(item.targetKind ? { targetKind: item.targetKind } : {}),
        ...(item.targetId ? { targetId: item.targetId } : {}),
        ...(item.parentId ? { parentId: item.parentId } : {}),
        order: item.order,
        ...(item.nodeType === 'folder' ? { title: item.title } : {}),
        ...(item.deletedAt ? { deletedAt: item.deletedAt } : {}),
        createdAt: item.updatedAt,
        updatedAt: item.updatedAt,
        revision: item.nodeRevision ?? 1
      })
    }
  }
  return nodes
}

function summariesToTreeNodes(items: ContentNodeSummary[], workId: string): WorkNode[] {
  return items.map((item) => ({
    id: item.nodeId,
    workId: item.workId || workId,
    nodeType: item.nodeType,
    ...(item.targetKind ? { targetKind: item.targetKind } : {}),
    ...(item.targetId ? { targetId: item.targetId } : {}),
    ...(item.parentId ? { parentId: item.parentId } : {}),
    order: item.order,
    ...(item.nodeType === 'folder' ? { title: item.title } : {}),
    ...(item.deletedAt ? { deletedAt: item.deletedAt } : {}),
    createdAt: item.updatedAt,
    updatedAt: item.updatedAt,
    revision: item.nodeRevision ?? 1
  }))
}

function applySummariesToState(
  state: Pick<ContentStoreState, 'pages' | 'viewResults'>,
  summaries: ContentNodeSummary[]
): Pick<ContentStoreState, 'pages' | 'viewResults'> {
  if (summaries.length === 0) return { pages: state.pages, viewResults: state.viewResults }
  const byNode = new Map(summaries.filter((s) => s.nodeId).map((s) => [s.nodeId, s]))
  const byArticle = new Map(
    summaries.filter((s) => s.targetKind && s.targetId).map((s) => [`${s.targetKind}:${s.targetId}`, s])
  )
  const updateItems = (items: ContentNodeSummary[]): ContentNodeSummary[] =>
    items.map((item) => {
      const summary =
        byNode.get(item.nodeId) ??
        (item.targetKind && item.targetId ? byArticle.get(`${item.targetKind}:${item.targetId}`) : undefined)
      if (!summary) return item
      return { ...item, ...summary, nodeId: item.nodeId || summary.nodeId }
    })
  const nextPages: Record<string, ContentTreePage> = {}
  for (const [key, page] of Object.entries(state.pages)) {
    nextPages[key] = { ...page, items: updateItems(page.items) }
  }
  const nextViews: ContentStoreState['viewResults'] = {}
  for (const [key, result] of Object.entries(state.viewResults)) {
    nextViews[key] = { ...result, items: updateItems(result.items) }
  }
  return { pages: nextPages, viewResults: nextViews }
}

async function readDraft(repo: Repository, projectId: string, kind: string, id: string): Promise<ContentDraft | undefined> {
  const content = contentOf(repo)
  if (!content?.readArticleDraft) return undefined
  try {
    return await content.readArticleDraft(projectId, kind, id)
  } catch {
    return undefined
  }
}

async function saveDraft(repo: Repository, draft: ContentDraft): Promise<void> {
  const content = contentOf(repo)
  if (!content?.saveArticleDraft) return
  try {
    await content.saveArticleDraft(draft.projectId, draft)
  } catch {
    // 草稿持久化失败不阻断编辑
  }
}

async function deleteDraft(repo: Repository, projectId: string, kind: string, id: string): Promise<void> {
  const content = contentOf(repo)
  if (!content?.deleteArticleDraft) return
  try {
    await content.deleteArticleDraft(projectId, kind, id)
  } catch {
    // ignore
  }
}

function clearTimers(): void {
  if (draftTimer) {
    clearTimeout(draftTimer)
    draftTimer = null
  }
  if (commitTimer) {
    clearTimeout(commitTimer)
    commitTimer = null
  }
}

export const useContentStore = create<ContentStoreState>((set, get) => {
  const repo = (): Repository => useAppStore.getState().repo
  const content = () => contentOf(repo())

  const handleContentError = (error: unknown): void => {
    if (error instanceof Error && (error as { code?: string }).code === 'content_unsupported') {
      set({ contentUnsupported: true })
      showVersionMismatch(CAPABILITY_CONTENT)
    }
  }

  const articleConflictLabels = (): Record<string, string> => {
    const labels: Record<string, string> = {}
    for (const def of get().shell?.settings.fieldDefs ?? []) labels[def.id] = def.label
    Object.assign(labels, ARTICLE_FIELD_LABELS)
    return labels
  }

  const buildArticlePlan = (
    baseEntity: ContentEntity,
    localFields: Record<string, unknown>,
    remoteEntity: ContentEntity
  ): ArticleConflictPlan =>
    buildArticleConflictPlan(
      baseEntity as unknown as Record<string, unknown>,
      localFields,
      remoteEntity as unknown as Record<string, unknown>,
      articleConflictLabels()
    )

  const patchState = async (batch: ContentCommitBatch): Promise<ContentCommitResult> => {
    const c = content()
    if (!c) throw new Error('当前数据源不支持按需内容接口')
    const projectId = get().projectId
    if (!projectId) throw new Error('尚未打开工程')
    try {
      const result = await c.commitContent(projectId, batch)
      const { pages, viewResults } = applySummariesToState(get(), result.summaries)
      const updates: Partial<ContentStoreState> = { pages, viewResults }
      const currencySummaries = result.summaries.filter((s) => s.targetKind === 'currency' && s.currency)
      if (currencySummaries.length > 0) {
        const map = new Map(get().currencies.map((item) => [item.id, item]))
        for (const summary of currencySummaries) {
          if (summary.currency) map.set(summary.currency.id, summary.currency)
        }
        updates.currencies = Array.from(map.values())
      }
      set(updates)
      return result
    } catch (error) {
      handleContentError(error)
      throw error
    }
  }

  const refreshWorkPages = async (workId: string): Promise<void> => {
    const current = get()
    const keys = Object.keys(current.pages).filter((key) => key.startsWith(`${workId}|`))
    await Promise.all(
      keys.map(async (key) => {
        const parentId = key.slice(workId.length + 1)
        await get().loadChildren(workId, parentId || null, { force: true })
      })
    )
    const viewEntries = Object.entries(current.viewResults).filter(([, value]) => value.workId === workId)
    const work = get().shell?.works.find((item) => item.id === workId)
    if (work) {
      for (const [, value] of viewEntries) {
        const view = work.views.find((item) => item.id === value.viewId)
        if (view) await get().selectView(workId, view)
      }
    }
  }

  return {
    projectId: null,
    shell: null,
    status: 'idle',
    error: null,
    contentUnsupported: false,
    activeWorkId: null,
    activeNodeId: null,
    activeViewByWork: {},
    pages: {},
    viewResults: {},
    expanded: {},
    activeArticle: null,
    conflict: null,
    lastConflict: null,
    currencies: [],
    chartTemplates: [],
    chartBindings: {},
    search: { query: '', workScoped: true, loading: false, items: [] },
    restoreTick: 0,

    async openProject(projectId) {
      clearTimers()
      const c = content()
      if (!c) {
        set({ projectId, status: 'error', error: '当前数据源不支持按需内容接口', contentUnsupported: true })
        return
      }
      set({
        projectId,
        shell: null,
        status: 'loading',
        error: null,
        contentUnsupported: false,
        activeWorkId: null,
        activeNodeId: null,
        activeViewByWork: {},
        pages: {},
        viewResults: {},
        expanded: {},
        activeArticle: null,
        conflict: null,
        lastConflict: null,
        currencies: [],
        chartTemplates: [],
        chartBindings: {},
        search: { query: '', workScoped: true, loading: false, items: [] }
      })
      try {
        const shell = await c.loadShell(projectId)
        const works = sortWorks(shell.works)
        set({ shell: { ...shell, works }, status: 'ready' })
        const firstWork = works[0]
        if (firstWork) await get().selectWork(firstWork.id)
      } catch (error) {
        handleContentError(error)
        set({ status: 'error', error: formatErrorToast(error) })
      }
    },

    async reloadAllAfterRestore() {
      const projectId = get().projectId
      if (!projectId) return
      await get().openProject(projectId)
      set((state) => ({ restoreTick: state.restoreTick + 1 }))
    },

    async selectWork(workId, viewId) {
      const shell = get().shell
      const work = shell?.works.find((item) => item.id === workId)
      if (!work) return
      const projectId = get().projectId ?? ''
      const expanded = projectId ? loadExpanded(projectId, workId) : {}
      const view = viewId ? work.views.find((item) => item.id === viewId) : undefined
      set((state) => ({
        activeWorkId: workId,
        activeNodeId: null,
        activeArticle: null,
        expanded: { ...state.expanded, ...expanded },
        activeViewByWork: { ...state.activeViewByWork, [workId]: view?.id ?? work.defaultViewId ?? work.views[0]?.id ?? 'vw_tree' }
      }))
      const defaultView = view ?? work.views.find((item) => item.id === (work.defaultViewId ?? 'vw_tree')) ?? work.views[0]
      if (defaultView && defaultView.mode === 'list') {
        await get().selectView(workId, defaultView)
      } else {
        await get().loadChildren(workId, null)
      }
    },

    async loadChildren(workId, parentId, options) {
      const key = pageKey(workId, parentId ?? null)
      const existing = get().pages[key]
      if (existing && existing.loadedAt > 0 && !options?.force && !existing.loading) return
      const c = content()
      const projectId = get().projectId
      if (!c || !projectId) return
      set((state) => ({
        pages: {
          ...state.pages,
          [key]: {
            ...(state.pages[key] ?? { items: [], hasMore: false, loading: true, loadedAt: 0 }),
            loading: true
          }
        }
      }))
      try {
        const result = await c.listArticles(projectId, {
          workId,
          mode: 'tree',
          parentId: parentId ?? null,
          sort: 'manual',
          limit: 100
        })
        set((state) => ({
          pages: {
            ...state.pages,
            [key]: { ...result, loading: false, loadedAt: Date.now() }
          }
        }))
      } catch (error) {
        handleContentError(error)
        set((state) => ({
          pages: {
            ...state.pages,
            [key]: {
              ...(state.pages[key] ?? { items: [], hasMore: false, loadedAt: 0 }),
              loading: false,
              loadedAt: Date.now()
            }
          },
          error: formatErrorToast(error)
        }))
      }
    },

    toggleExpanded(nodeId, workId) {
      const state = get()
      const next = { ...state.expanded }
      if (next[nodeId]) delete next[nodeId]
      else next[nodeId] = true
      set({ expanded: next, activeNodeId: nodeId })
      const projectId = state.projectId
      const work = workId ?? state.activeWorkId
      if (projectId && work) saveExpanded(projectId, work, next)
      if (next[nodeId] && work) void get().loadChildren(work, nodeId)
    },

    async selectView(workId, view) {
      const c = content()
      const projectId = get().projectId
      if (!c || !projectId) return
      const key = viewKey(workId, view.id)
      set((state) => ({
        activeViewByWork: { ...state.activeViewByWork, [workId]: view.id },
        viewResults: {
          ...state.viewResults,
          [key]: { ...(state.viewResults[key] ?? { items: [], hasMore: false }), loading: true, viewId: view.id, workId }
        }
      }))
      try {
        const query: ContentQuery = {
          workId,
          mode: view.mode,
          ...(view.mode === 'tree' ? { parentId: null } : {}),
          sort: view.sort,
          groupBy: view.groupBy,
          ...(view.filter ? { filter: view.filter } : {}),
          limit: 100
        }
        const result = await c.listArticles(projectId, query)
        set((state) => ({
          viewResults: {
            ...state.viewResults,
            [key]: { ...result, loading: false, viewId: view.id, workId }
          }
        }))
      } catch (error) {
        handleContentError(error)
        set((state) => ({
          viewResults: {
            ...state.viewResults,
            [key]: {
              ...(state.viewResults[key] ?? { items: [], hasMore: false, viewId: view.id, workId }),
              loading: false
            }
          },
          error: formatErrorToast(error)
        }))
      }
    },

    async loadMoreView(workId, view) {
      const c = content()
      const projectId = get().projectId
      if (!c || !projectId) return
      const key = viewKey(workId, view.id)
      const current = get().viewResults[key]
      if (!current?.hasMore || !current.nextCursor) return
      try {
        const result = await c.listArticles(projectId, {
          workId,
          mode: view.mode,
          ...(view.mode === 'tree' ? { parentId: null } : {}),
          sort: view.sort,
          groupBy: view.groupBy,
          ...(view.filter ? { filter: view.filter } : {}),
          limit: 100,
          cursor: current.nextCursor
        })
        set((state) => ({
          viewResults: {
            ...state.viewResults,
            [key]: {
              ...result,
              items: [...current.items, ...result.items],
              loading: false,
              viewId: view.id,
              workId
            }
          }
        }))
      } catch (error) {
        handleContentError(error)
      }
    },

    async loadUnassigned(workId) {
      const c = content()
      const projectId = get().projectId
      if (!c || !projectId) return { items: [], hasMore: false }
      try {
        return await c.listArticles(projectId, {
          scope: 'unassigned',
          mode: 'list',
          workId,
          sort: 'updatedAt',
          limit: 100
        })
      } catch (error) {
        handleContentError(error)
        return { items: [], hasMore: false }
      }
    },

    async openArticle(kind, id, nodeId) {
      const c = content()
      const projectId = get().projectId
      if (!c || !projectId) return
      clearTimers()
      try {
        const entity = await c.readArticle(projectId, kind, id)
        const draft = await readDraft(repo(), projectId, kind, id)
        const baseRevision = entity.revision
        let dirtyFields: Record<string, unknown> = {}
        let needsRecovery = false
        let draftSeq = 0
        let draftBaseRevision: number | undefined
        let draftUpdatedAt: string | undefined
        if (draft && draft.dirty && Object.keys(draft.setFields ?? {}).length > 0) {
          if (draft.baseRevision === baseRevision) {
            dirtyFields = { ...draft.setFields }
            draftSeq = draft.seq
            draftBaseRevision = draft.baseRevision
            draftUpdatedAt = draft.updatedAt
          } else {
            needsRecovery = true
            dirtyFields = { ...draft.setFields }
            draftBaseRevision = draft.baseRevision
            draftUpdatedAt = draft.updatedAt
          }
        }
        set({
          activeArticle: {
            kind,
            id,
            ...(nodeId ? { nodeId } : {}),
            entity,
            baseRevision,
            dirtyFields,
            saveState: needsRecovery ? 'error' : Object.keys(dirtyFields).length > 0 ? 'dirty' : 'saved',
            draftSeq,
            ...(needsRecovery ? { needsRecovery, error: '本机草稿基于旧版本，请确认是否恢复' } : {}),
            ...(draftBaseRevision !== undefined ? { draftBaseRevision } : {}),
            ...(draftUpdatedAt ? { draftUpdatedAt } : {})
          },
          activeNodeId: nodeId ?? get().activeNodeId,
          conflict: null
        })
        const opened = get().activeArticle
        publishDraftRecovery(projectId, opened && opened.needsRecovery ? { ...opened } : null)
        void get().loadChartTemplates().then(() =>
          get().loadChartsForTarget({ kind, id } as ChartTarget).catch(() => undefined)
        )
      } catch (error) {
        handleContentError(error)
        set({ error: formatErrorToast(error) })
      }
    },

    closeArticle() {
      clearTimers()
      const active = get().activeArticle
      const projectId = get().projectId
      if (active && active.saveState === 'dirty') void get().saveDraftNow()
      set({ activeArticle: null, conflict: null, lastConflict: null })
      if (projectId) {
        publishDraftRecovery(projectId, null)
      }
    },

    updateArticle(fields) {
      const active = get().activeArticle
      if (!active) return
      const nextSeq = active.draftSeq + 1
      const dirtyFields = { ...active.dirtyFields, ...fields }
      set({
        activeArticle: {
          ...active,
          dirtyFields,
          saveState: 'dirty',
          draftSeq: nextSeq,
          error: undefined
        }
      })
      if (draftTimer) clearTimeout(draftTimer)
      draftTimer = setTimeout(() => {
        draftTimer = null
        void get().saveDraftNow()
      }, DRAFT_DEBOUNCE_MS)
      const mode = repo().mode
      if (commitTimer) clearTimeout(commitTimer)
      if (mode === 'local') {
        commitTimer = setTimeout(() => {
          commitTimer = null
          void get().commitActive()
        }, LOCAL_COMMIT_DEBOUNCE_MS)
      }
    },

    async saveDraftNow() {
      const active = get().activeArticle
      const projectId = get().projectId
      if (!active || !projectId) return
      if (Object.keys(active.dirtyFields).length === 0) return
      const draft: ContentDraft = {
        projectId,
        kind: active.kind,
        id: active.id,
        baseRevision: active.baseRevision,
        setFields: { ...active.dirtyFields },
        updatedAt: nowIso(),
        seq: active.draftSeq,
        dirty: true
      }
      await saveDraft(repo(), draft)
    },

    async commitActive() {
      const active = get().activeArticle
      const projectId = get().projectId
      if (!active || !projectId) return
      if (Object.keys(active.dirtyFields).length === 0) return
      if (active.saveState === 'saving') return
      const sentFields = { ...active.dirtyFields }
      const sentSeq = active.draftSeq
      set({ activeArticle: { ...active, saveState: 'saving', error: undefined } })
      try {
        const patch: EntityPatch = {
          kind: active.kind,
          id: active.id,
          baseRevision: active.baseRevision,
          set: sentFields
        }
        const result = await patchState({ patches: [patch], puts: [], deletes: [] })
        const latest = get().activeArticle
        if (!latest || latest.kind !== active.kind || latest.id !== active.id) return
        const newRevision = result.entityRevisions[`${active.kind}:${active.id}`] ?? latest.baseRevision
        const remaining: Record<string, unknown> = {}
        for (const [key, value] of Object.entries(latest.dirtyFields)) {
          if (!(key in sentFields) || JSON.stringify(sentFields[key]) !== JSON.stringify(value)) {
            remaining[key] = value
          }
        }
        const mergedEntity = { ...latest.entity, ...sentFields, revision: newRevision, updatedAt: result.committedAt } as ContentEntity
        const hasRemaining = Object.keys(remaining).length > 0
        if (latest.draftSeq === sentSeq) {
          const draft = await readDraft(repo(), projectId, active.kind, active.id)
          if (!draft || draft.seq <= sentSeq) {
            await deleteDraft(repo(), projectId, active.kind, active.id)
          }
        }
        set({
          activeArticle: {
            ...latest,
            entity: mergedEntity,
            baseRevision: newRevision,
            dirtyFields: remaining,
            saveState: hasRemaining ? 'dirty' : 'saved',
            error: undefined,
            needsRecovery: false
          }
        })
        if (hasRemaining) {
          if (commitTimer) clearTimeout(commitTimer)
          commitTimer = setTimeout(() => {
            commitTimer = null
            void get().commitActive()
          }, LOCAL_COMMIT_DEBOUNCE_MS)
        }
      } catch (error) {
        const latest = get().activeArticle
        if (!latest) return
        const conflictError = contentRevisionConflict(error)
        if (conflictError) {
          let remoteSummary: ContentNodeSummary | undefined
          let remoteEntity: ContentEntity | undefined
          const c = content()
          if (c && projectId) {
            try {
              const remote = await c.readArticle(projectId, active.kind, active.id)
              remoteEntity = remote
              remoteSummary = {
                nodeId: active.nodeId ?? '',
                workId: get().activeWorkId ?? '',
                nodeType: 'article',
                order: 0,
                targetKind: active.kind,
                targetId: active.id,
                title: String((remote as unknown as { title?: string }).title ?? ''),
                childCount: 0,
                updatedAt: remote.updatedAt,
                revision: remote.revision,
                summary: `远端版本 ${remote.revision}，本地基于 ${active.baseRevision}`
              } as ContentNodeSummary
            } catch {
              // ignore
            }
          }
          const localFields = { ...latest.dirtyFields }
          const conflictState: ArticleConflictState = {
            kind: active.kind,
            id: active.id,
            ...(active.nodeId ? { nodeId: active.nodeId } : {}),
            localFields,
            baseRevision: active.baseRevision,
            message: conflictError.message,
            ...(remoteSummary ? { remoteSummary } : {}),
            ...(remoteEntity ? { remoteEntity } : {}),
            ...(remoteEntity ? { plan: buildArticlePlan(active.entity, localFields, remoteEntity) } : {})
          }
          set({
            activeArticle: {
              ...latest,
              saveState: 'error',
              error: '该文章已在别处更新，请选择处理方式（本地草稿已保留）'
            },
            conflict: conflictState,
            lastConflict: conflictState
          })
          await get().saveDraftNow()
        } else {
          set({
            activeArticle: { ...latest, saveState: 'error', error: formatErrorToast(error) }
          })
          await get().saveDraftNow()
        }
      }
    },

    async discardLocalArticleChanges() {
      const active = get().activeArticle
      const projectId = get().projectId
      if (!active || !projectId) return
      await deleteDraft(repo(), projectId, active.kind, active.id)
      set({
        activeArticle: {
          ...active,
          dirtyFields: {},
          saveState: 'saved',
          error: undefined,
          needsRecovery: false
        },
        conflict: null,
        lastConflict: null
      })
      publishDraftRecovery(projectId, null)
    },

    async loadRemoteForConflict(kind, id) {
      const c = content()
      const projectId = get().projectId
      if (!c || !projectId) return
      const active = get().activeArticle
      const projectIdSafe = projectId
      if (active && Object.keys(active.dirtyFields).length > 0) {
        const backup: ContentDraft = {
          projectId: projectIdSafe,
          kind,
          id,
          baseRevision: active.baseRevision,
          setFields: { ...active.dirtyFields },
          updatedAt: nowIso(),
          seq: active.draftSeq + 1,
          dirty: true
        }
        await saveDraft(repo(), backup)
      }
      await deleteDraft(repo(), projectIdSafe, kind, id)
      const remote = await c.readArticle(projectIdSafe, kind, id)
      set({
        activeArticle: active
          ? {
              ...active,
              entity: remote,
              baseRevision: remote.revision,
              dirtyFields: {},
              saveState: 'saved',
              error: undefined,
              needsRecovery: false
            }
          : null,
        conflict: null,
        lastConflict: null
      })
      publishDraftRecovery(projectIdSafe, null)
    },

    async saveLocalAsNewArticle() {
      const conflict = get().conflict
      const c = content()
      const projectId = get().projectId
      if (!conflict || !c || !projectId) return
      const activeWorkId = get().activeWorkId
      if (!activeWorkId) {
        set({ conflict: null, lastConflict: null })
        return
      }
      const shell = get().shell
      const work = shell?.works.find((item) => item.id === activeWorkId)
      const parentId = get().activeArticle?.nodeId
        ? get().pages[pageKey(activeWorkId, null)]?.items.find((item) => item.nodeId === get().activeArticle?.nodeId)?.parentId
        : undefined
      const title = typeof conflict.localFields.title === 'string' ? `${conflict.localFields.title}（副本）` : '冲突副本'
      const targetKind = conflict.kind
      let article: ContentEntity
      if (targetKind === 'document') article = { ...createDocument({ title }), ...conflict.localFields, id: createDocument().id, revision: 1 } as DocumentDoc
      else if (targetKind === 'worldEntry') {
        article = {
          ...createWorldEntry({ categoryId: shell?.settings.categories[0]?.id ?? 'cat_other', title }),
          ...conflict.localFields,
          id: createWorldEntry({ categoryId: 'cat_other' }).id,
          revision: 1
        } as WorldEntry
      } else if (targetKind === 'currency') {
        article = { ...createCurrency({ title }), ...conflict.localFields, id: createCurrency().id, revision: 1 } as Currency
      } else {
        article = { ...createChartEntry({ title }), ...conflict.localFields, id: createChartEntry().id, revision: 1 } as ChartEntry
      }
      const nodes = flattenKnownNodes(get().pages, activeWorkId)
      const node = createWorkNode({
        workId: activeWorkId,
        nodeType: 'article',
        targetKind,
        targetId: article.id,
        ...(parentId ? { parentId } : {}),
        order: orderForNewNode(nodes, activeWorkId, parentId)
      })
      const allowed = work && WORK_KIND_DEFS[work.kind].allowedTargetKinds.includes(targetKind)
      const usedTargetKind: WorkTargetKind | undefined = allowed ? targetKind : undefined
      if (!usedTargetKind) {
        set({ conflict: null, lastConflict: null })
        return
      }
      await patchState({
        patches: [],
        puts: [
          { kind: targetKind, entity: article },
          { kind: 'workNode', entity: { ...node, targetKind: usedTargetKind, targetId: article.id } }
        ],
        deletes: []
      })
      const projectIdForDraft = projectId
      await deleteDraft(repo(), projectIdForDraft, conflict.kind, conflict.id)
      const latest = get().activeArticle
      if (latest && latest.id === conflict.id) {
        set({ activeArticle: { ...latest, dirtyFields: {}, saveState: 'saved', error: undefined } })
      }
      set({ conflict: null, lastConflict: null })
      publishDraftRecovery(projectId, null)
      await get().loadChildren(activeWorkId, parentId ?? null, { force: true })
      await get().openArticle(targetKind, article.id, node.id)
    },

    async resolveArticleConflict(choices) {
      const conflict = get().conflict
      const active = get().activeArticle
      const projectId = get().projectId
      const c = content()
      if (!conflict || !active || !projectId || !c) return
      let remoteEntity = conflict.remoteEntity
      if (!remoteEntity) {
        try {
          remoteEntity = await c.readArticle(projectId, conflict.kind, conflict.id)
        } catch (error) {
          set({ activeArticle: { ...active, saveState: 'error', error: formatErrorToast(error, '读取远端版本失败') } })
          return
        }
      }
      const plan = conflict.plan ?? buildArticlePlan(active.entity, conflict.localFields, remoteEntity)
      let setFields: Record<string, unknown>
      try {
        setFields = applyArticleConflictChoices(conflict.localFields, plan, choices)
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        set({ activeArticle: { ...active, saveState: 'error', error: message } })
        return
      }
      if (Object.keys(setFields).length === 0) {
        await deleteDraft(repo(), projectId, conflict.kind, conflict.id)
        const latest = get().activeArticle
        set({
          activeArticle:
            latest && latest.id === conflict.id
              ? {
                  ...latest,
                  entity: remoteEntity,
                  baseRevision: remoteEntity.revision,
                  dirtyFields: {},
                  saveState: 'saved',
                  error: undefined,
                  needsRecovery: false
                }
              : latest,
          conflict: null,
          lastConflict: null
        })
        publishDraftRecovery(projectId, null)
        useAppStore.getState().toast('已采用远端的版本', 'info')
        return
      }
      set({ activeArticle: { ...active, saveState: 'saving', error: undefined } })
      try {
        const result = await patchState({
          patches: [{ kind: conflict.kind, id: conflict.id, baseRevision: remoteEntity.revision, set: setFields }],
          puts: [],
          deletes: []
        })
        const newRevision = result.entityRevisions[`${conflict.kind}:${conflict.id}`] ?? remoteEntity.revision
        const mergedEntity = {
          ...remoteEntity,
          ...setFields,
          revision: newRevision,
          updatedAt: result.committedAt
        } as ContentEntity
        await deleteDraft(repo(), projectId, conflict.kind, conflict.id)
        const latest = get().activeArticle
        set({
          activeArticle:
            latest && latest.id === conflict.id
              ? {
                  ...latest,
                  entity: mergedEntity,
                  baseRevision: newRevision,
                  dirtyFields: {},
                  saveState: 'saved',
                  error: undefined,
                  needsRecovery: false
                }
              : latest,
          conflict: null,
          lastConflict: null
        })
        publishDraftRecovery(projectId, null)
        useAppStore.getState().toast('已按你的选择合并文章修改', 'success')
      } catch (error) {
        if (contentRevisionConflict(error)) {
          try {
            const latestRemote = await c.readArticle(projectId, conflict.kind, conflict.id)
            const latest = get().activeArticle
            const refreshed: ArticleConflictState = {
              ...conflict,
              remoteEntity: latestRemote,
              baseRevision: latestRemote.revision,
              message: '远端再次更新，请重新选择保留的内容',
              plan: buildArticlePlan(active.entity, conflict.localFields, latestRemote)
            }
            set({
              conflict: refreshed,
              lastConflict: refreshed,
              activeArticle:
                latest && latest.id === conflict.id
                  ? { ...latest, saveState: 'error', error: '远端再次更新，请重新选择保留的内容' }
                  : latest
            })
            useAppStore.getState().toast('远端再次更新，请重新确认要保留的内容', 'error')
            return
          } catch {
            // 落到下面的通用失败提示
          }
        }
        const latest = get().activeArticle
        const message = formatErrorToast(error, '合并文章失败')
        set({
          activeArticle: latest && latest.id === conflict.id ? { ...latest, saveState: 'error', error: message } : latest
        })
        useAppStore.getState().toast(message, 'error')
      }
    },

    showArticleConflict() {
      const last = get().lastConflict
      if (!last) return
      set({ conflict: last })
    },

    acceptRecoveredDraft() {
      const active = get().activeArticle
      const projectId = get().projectId
      if (!active || !active.needsRecovery) return
      set({
        activeArticle: { ...active, needsRecovery: false, saveState: 'dirty', error: undefined }
      })
      if (projectId) publishDraftRecovery(projectId, null)
    },

    dismissConflict() {
      const current = get().conflict ?? get().lastConflict
      set({ conflict: null, ...(current ? { lastConflict: current } : {}) })
    },

    async createArticle(workId, targetKind, parentId, title) {
      const shell = get().shell
      const projectId = get().projectId
      if (!shell || !projectId) return
      const work = shell.works.find((item) => item.id === workId)
      if (work && !WORK_KIND_DEFS[work.kind].allowedTargetKinds.includes(targetKind)) return
      let article: ContentEntity
      if (targetKind === 'worldEntry') {
        article = createWorldEntry({
          categoryId: shell.settings.categories[0]?.id ?? 'cat_other',
          title: title ?? '新条目'
        })
      } else if (targetKind === 'currency') {
        article = createCurrency({ title: title ?? '新货币' })
      } else if (targetKind === 'chart') {
        article = createChartEntry({ title: title ?? '新五维图', dimensions: defaultChartDimensions(5) })
      } else {
        article = createDocument({ title: title ?? '新章节' })
      }
      const nodes = flattenKnownNodes(get().pages, workId)
      const node = createWorkNode({
        workId,
        nodeType: 'article',
        targetKind,
        targetId: article.id,
        ...(parentId ? { parentId } : {}),
        order: orderForNewNode(nodes, workId, parentId)
      })
      const result = await patchState({
        patches: [],
        puts: [
          { kind: targetKind, entity: article },
          { kind: 'workNode', entity: node }
        ],
        deletes: []
      })
      const newRevision = result.entityRevisions[`${targetKind}:${article.id}`] ?? 1
      await get().loadChildren(workId, parentId ?? null, { force: true })
      if (parentId) set((state) => ({ expanded: { ...state.expanded, [parentId]: true } }))
      await get().openArticle(targetKind, article.id, node.id)
      void newRevision
    },

    async createFolder(workId, parentId, title) {
      const nodes = flattenKnownNodes(get().pages, workId)
      const folder = createFolderNode({
        workId,
        title: title ?? '新目录',
        ...(parentId ? { parentId } : {}),
        order: orderForNewNode(nodes, workId, parentId)
      })
      const result = await patchState({
        patches: [],
        puts: [{ kind: 'workNode', entity: folder }],
        deletes: []
      })
      await get().loadChildren(workId, parentId ?? null, { force: true })
      if (parentId) set((state) => ({ expanded: { ...state.expanded, [parentId]: true } }))
      void result
    },

    async renameNode(node, title) {
      const result = await patchState({
        patches: [
          {
            kind: 'workNode',
            id: node.nodeId,
            baseRevision: node.nodeRevision ?? 1,
            set: { title }
          }
        ],
        puts: [],
        deletes: []
      })
      void result
    },

    async moveNode(nodeId, workId, targetParentId, targetIndex) {
      const c = content()
      const projectId = get().projectId
      if (!c || !projectId) return
      const listed = await c.listArticles(projectId, { workId, mode: 'list', limit: 500, sort: 'manual' })
      const nodes = summariesToTreeNodes(listed.items, workId)
      const patches = computeMovePatch(nodes, nodeId, targetParentId, targetIndex)
      const revisionById = new Map(listed.items.map((item) => [item.nodeId, item.nodeRevision ?? 1]))
      const entityPatches: EntityPatch[] = []
      for (const item of patches) {
        const baseRevision = revisionById.get(item.id)
        if (baseRevision === undefined) continue
        const set: Record<string, unknown> = { order: item.order }
        const unset: string[] = []
        if (item.parentId === null) unset.push('parentId')
        else if (item.parentId !== undefined) set.parentId = item.parentId
        entityPatches.push({ kind: 'workNode', id: item.id, baseRevision, set, ...(unset.length ? { unset } : {}) })
      }
      if (entityPatches.length === 0) return
      await patchState({ patches: entityPatches, puts: [], deletes: [] })
      await get().refreshWorkPages(workId)
    },

    async deleteNode(node) {
      const c = content()
      const projectId = get().projectId
      if (!c || !projectId || !node.workId) return
      const listed = await c.listArticles(projectId, { workId: node.workId, mode: 'list', limit: 500, sort: 'manual' })
      const nodes = summariesToTreeNodes(listed.items, node.workId)
      const treePatches = softDeleteSubtreePatches(nodes, node.nodeId)
      const summaryByNode = new Map(listed.items.map((item) => [item.nodeId, item]))
      const patches: EntityPatch[] = []
      for (const item of treePatches) {
        if (item.kind === 'workNode') {
          const summary = summaryByNode.get(item.id)
          const baseRevision = summary?.nodeRevision ?? 1
          patches.push({ kind: 'workNode', id: item.id, baseRevision, set: item.set ?? {}, ...(item.unset ? { unset: item.unset } : {}) })
        } else {
          const summary = listed.items.find((entry) => entry.targetKind === item.kind && entry.targetId === item.id)
          const baseRevision = summary?.revision ?? 1
          patches.push({ kind: item.kind, id: item.id, baseRevision, set: item.set ?? {}, ...(item.unset ? { unset: item.unset } : {}) })
        }
      }
      await patchState({ patches, puts: [], deletes: [] })
      if (get().activeArticle?.id === node.targetId) set({ activeArticle: null })
      await get().refreshWorkPages(node.workId)
    },

    async restoreNode(summary) {
      const c = content()
      const projectId = get().projectId
      if (!c || !projectId || !summary.workId) return
      const listed = await c.listArticles(projectId, {
        workId: summary.workId,
        mode: 'list',
        limit: 500,
        sort: 'manual',
        includeDeleted: true
      })
      const nodes = summariesToTreeNodes(listed.items, summary.workId)
      const treePatches = restoreSubtreePatches(nodes, summary.nodeId)
      const summaryByNode = new Map(listed.items.map((item) => [item.nodeId, item]))
      const patches: EntityPatch[] = []
      for (const item of treePatches) {
        if (item.kind === 'workNode') {
          const entry = summaryByNode.get(item.id)
          patches.push({
            kind: 'workNode',
            id: item.id,
            baseRevision: entry?.nodeRevision ?? 1,
            set: item.set ?? {},
            ...(item.unset ? { unset: item.unset } : {})
          })
        } else {
          const entry = listed.items.find((row) => row.targetKind === item.kind && row.targetId === item.id)
          patches.push({
            kind: item.kind,
            id: item.id,
            baseRevision: entry?.revision ?? 1,
            set: item.set ?? {},
            ...(item.unset ? { unset: item.unset } : {})
          })
        }
      }
      await patchState({ patches, puts: [], deletes: [] })
      await get().refreshWorkPages(summary.workId)
    },

    async purgeNode(summary) {
      if (!summary.nodeId) return
      const deletes: ContentCommitBatch['deletes'] = [
        { kind: 'workNode', id: summary.nodeId, baseRevision: summary.nodeRevision ?? 1 }
      ]
      if (summary.targetKind && summary.targetId) {
        deletes.push({ kind: summary.targetKind, id: summary.targetId, baseRevision: summary.revision ?? 1 })
      }
      await patchState({ patches: [], puts: [], deletes })
      if (summary.workId) await get().refreshWorkPages(summary.workId)
    },

    async createWork(kind, title) {
      const shell = get().shell
      if (!shell) return null
      const work = createWork({
        kind,
        title: title ?? `新${WORK_KIND_DEFS[kind].label}`,
        order: nextWorkOrder(shell.works)
      })
      const result = await patchState({ patches: [], puts: [{ kind: 'work', entity: work }], deletes: [] })
      const revision = result.entityRevisions[`work:${work.id}`] ?? 1
      const created = { ...work, revision }
      const c = content()
      const projectId = get().projectId
      if (c && projectId) {
        const fresh = await c.loadShell(projectId)
        set({ shell: { ...fresh, works: sortWorks(fresh.works) } })
      } else {
        set({ shell: { ...shell, works: sortWorks([...shell.works, created]) } })
      }
      return created
    },

    async saveWork(work, patch) {
      await patchState({
        patches: [{ kind: 'work', id: work.id, baseRevision: work.revision, set: patch }],
        puts: [],
        deletes: []
      })
      const c = content()
      const projectId = get().projectId
      if (c && projectId) {
        const fresh = await c.loadShell(projectId)
        set({ shell: { ...fresh, works: sortWorks(fresh.works) } })
      }
    },

    async deleteWork(work) {
      await get().saveWork(work, { status: 'archived' })
      const c = content()
      const projectId = get().projectId
      const freshShell = get().shell
      const active = freshShell?.works.find((item) => item.id === work.id)
      if (active) {
        await patchState({
          patches: [{ kind: 'work', id: work.id, baseRevision: active.revision, set: { deletedAt: nowIso() } }],
          puts: [],
          deletes: []
        })
      }
      if (c && projectId) {
        const fresh = await c.loadShell(projectId)
        const works = sortWorks(fresh.works)
        set({ shell: { ...fresh, works } })
        if (get().activeWorkId === work.id) {
          const next = works[0]
          if (next) await get().selectWork(next.id)
          else set({ activeWorkId: null })
        }
      }
    },

    async reorderWork(work, direction) {
      const shell = get().shell
      if (!shell) return
      const ordered = sortWorks(shell.works).filter((item) => item.status === 'active')
      const index = ordered.findIndex((item) => item.id === work.id)
      const target = index + direction
      if (index < 0 || target < 0 || target >= ordered.length) return
      const swapped = [...ordered]
      ;[swapped[index], swapped[target]] = [swapped[target]!, swapped[index]!]
      const patches: EntityPatch[] = []
      const baseRevisions = new Map(shell.works.map((item) => [item.id, item.revision]))
      swapped.forEach((item, position) => {
        if (item.order === position) return
        patches.push({
          kind: 'work',
          id: item.id,
          baseRevision: baseRevisions.get(item.id) ?? 1,
          set: { order: position }
        })
      })
      if (patches.length === 0) return
      await patchState({ patches, puts: [], deletes: [] })
      const c = content()
      const projectId = get().projectId
      if (c && projectId) {
        const fresh = await c.loadShell(projectId)
        set({ shell: { ...fresh, works: sortWorks(fresh.works) } })
      }
    },

    async loadCurrencies() {
      const c = content()
      const projectId = get().projectId
      const shell = get().shell
      if (!c || !projectId || !shell) return []
      const worldbook = shell.works.find((w) => w.kind === 'worldbook') ?? shell.works[0]
      if (!worldbook) return []
      try {
        const result = await c.listArticles(projectId, {
          workId: worldbook.id,
          mode: 'list',
          filter: { targetKinds: ['currency'] },
          limit: 500
        })
        const currencies = result.items.map((item) => item.currency).filter((item): item is Currency => Boolean(item))
        set({ currencies })
        return currencies
      } catch (error) {
        handleContentError(error)
        return []
      }
    },

    async loadChartTemplates(force) {
      if (!force && get().chartTemplates.length > 0) return get().chartTemplates
      const c = content()
      const projectId = get().projectId
      if (!c || !projectId) return []
      try {
        const templates = await c.listChartTemplates(projectId)
        set({ chartTemplates: templates })
        return templates
      } catch (error) {
        handleContentError(error)
        return []
      }
    },

    async loadChartsForTarget(target) {
      const c = content()
      const projectId = get().projectId
      if (!c || !projectId) return []
      try {
        const charts = await c.listCharts(projectId, { targetKind: target.kind, targetId: target.id })
        set((state) => ({
          chartBindings: { ...state.chartBindings, [targetKey(target)]: charts }
        }))
        return charts
      } catch (error) {
        handleContentError(error)
        return []
      }
    },

    async bindTemplate(target, templateId, title) {
      const templates = await get().loadChartTemplates()
      const template = templates.find((item) => item.id === templateId)
      if (!template) return null
      const existing = get().chartBindings[targetKey(target)] ?? (await get().loadChartsForTarget(target))
      if (!bindingCreatable(existing, target, templateId)) {
        set({ error: '该实体已绑定此模板' })
        return null
      }
      const values: Record<string, number> = {}
      for (const dim of template.dimensions) values[dim.id] = 0
      const chart = createChartEntry({
        title: title ?? `${template.title}`,
        templateId: template.id,
        dimensions: template.dimensions,
        target,
        values
      })
      const result = await patchState({ patches: [], puts: [{ kind: 'chart', entity: chart }], deletes: [] })
      const revision = result.entityRevisions[`chart:${chart.id}`] ?? 1
      const created = { ...chart, revision }
      set((state) => ({
        chartBindings: {
          ...state.chartBindings,
          [targetKey(target)]: [...(state.chartBindings[targetKey(target)] ?? existing), created]
        }
      }))
      return created
    },

    async updateChartValues(chart, values) {
      await get().saveChartEntry(chart, { values })
      if (chart.target) await get().loadChartsForTarget(chart.target)
    },

    async saveChartEntry(chart, patch, unset) {
      const result = await patchState({
        patches: [
          {
            kind: 'chart',
            id: chart.id,
            baseRevision: chart.revision,
            set: patch,
            ...(unset && unset.length ? { unset } : {})
          }
        ],
        puts: [],
        deletes: []
      })
      const revision = result.entityRevisions[`chart:${chart.id}`] ?? chart.revision + 1
      if (chart.target) await get().loadChartsForTarget(chart.target)
      void revision
    },

    async deleteChart(chart) {
      await get().saveChartEntry(chart, { deletedAt: nowIso() })
      const projectId = get().projectId
      const c = content()
      if (c && projectId) {
        try {
          const all = await c.listCharts(projectId, {})
          set((state) => {
            const next = { ...state.chartBindings }
            for (const [key, list] of Object.entries(next)) {
              next[key] = list.filter((item) => item.id !== chart.id)
            }
            void all
            return { chartBindings: next }
          })
        } catch {
          // ignore
        }
      }
    },

    async createTemplate(title, dimensions) {
      const template = createChartTemplate({
        title: title ?? '新五维图模板',
        dimensions: dimensions ?? defaultChartDimensions(5)
      })
      const result = await patchState({ patches: [], puts: [{ kind: 'chartTemplate', entity: template }], deletes: [] })
      const revision = result.entityRevisions[`chartTemplate:${template.id}`] ?? 1
      const created = { ...template, revision }
      set((state) => ({ chartTemplates: [created, ...state.chartTemplates] }))
      return created
    },

    async saveTemplate(template, patch) {
      const result = await patchState({
        patches: [{ kind: 'chartTemplate', id: template.id, baseRevision: template.revision, set: patch }],
        puts: [],
        deletes: []
      })
      const revision = result.entityRevisions[`chartTemplate:${template.id}`] ?? template.revision + 1
      set((state) => ({
        chartTemplates: state.chartTemplates.map((item) =>
          item.id === template.id ? { ...item, ...patch, revision, updatedAt: result.committedAt } : item
        )
      }))
    },

    async deleteTemplate(template) {
      const c = content()
      const projectId = get().projectId
      if (!c || !projectId) return
      const charts = await c.listCharts(projectId, { templateId: template.id })
      const patches: EntityPatch[] = []
      for (const chart of charts) {
        patches.push({
          kind: 'chart',
          id: chart.id,
          baseRevision: chart.revision,
          set: { dimensions: template.dimensions },
          unset: ['templateId']
        })
      }
      patches.push({
        kind: 'chartTemplate',
        id: template.id,
        baseRevision: template.revision,
        set: { deletedAt: nowIso() }
      })
      await patchState({ patches, puts: [], deletes: [] })
      set((state) => ({
        chartTemplates: state.chartTemplates.filter((item) => item.id !== template.id)
      }))
      const latest = get().chartTemplates
      const usage = usageOfTemplate([], template.id)
      void usage
      void latest
    },

    async refreshTemplatesAfterSave() {
      await get().loadChartTemplates(true)
    },

    async searchArticles(q, workId) {
      const c = content()
      const projectId = get().projectId
      if (!c || !projectId) return
      const trimmed = q.trim()
      if (!trimmed) {
        set({ search: { query: '', workScoped: Boolean(workId), loading: false, items: [] } })
        return
      }
      set((state) => ({
        search: { ...state.search, query: trimmed, workScoped: Boolean(workId), loading: true, error: undefined }
      }))
      try {
        const result = await c.searchArticles(projectId, { q: trimmed, workId, limit: 30 })
        set({
          search: {
            query: trimmed,
            workScoped: Boolean(workId),
            loading: false,
            items: result.items,
            ...(result.nextCursor ? { nextCursor: result.nextCursor } : {})
          }
        })
      } catch (error) {
        handleContentError(error)
        set({
          search: {
            query: trimmed,
            workScoped: Boolean(workId),
            loading: false,
            items: [],
            error: formatErrorToast(error)
          }
        })
      }
    },

    clearSearch() {
      set({ search: { query: '', workScoped: true, loading: false, items: [] } })
    },

    refreshWorkPages
  }
})

export type ContentStoreStateType = ContentStoreState
export type { ContentNodeSummary, ContentListResult, ChartTemplate, ChartEntry, Work, WorkNode, WorkTargetKind, Settings }

// 文章冲突的单一数据源：由 conflict/lastConflict 状态推导问题清单，不再在各业务点手工发布。
useContentStore.subscribe((state, prev) => {
  const prevId = prev.projectId
  const nextId = state.projectId
  if (prevId && prevId !== nextId) {
    publishArticleConflict(prevId, null)
  }
  if (!nextId) return
  if (
    prevId === nextId &&
    state.conflict === prev.conflict &&
    state.lastConflict === prev.lastConflict
  ) {
    return
  }
  publishArticleConflict(nextId, state.conflict ?? state.lastConflict)
})
