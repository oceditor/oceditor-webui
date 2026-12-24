// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest'
import {
  ContentRevisionConflictError,
  MemoryStore,
  createProject,
  type ContentStore,
  type ProjectStore
} from '@oceditor/core'
import { useContentStore } from './contentStore'
import { useAppStore } from './store'
import type { Repository } from '../data/repository'

function fakeRepo(store: MemoryStore): Repository {
  return {
    mode: 'local',
    label: 'memory',
    content: store as unknown as ContentStore,
    loadMetadataProject: (id) => store.loadProject(id),
    listProjects: () => store.listProjects(),
    createProject: (input) => store.createProject(input),
    renameProject: (id, name, description) => store.renameProject(id, name, description),
    deleteProject: (id) => store.deleteProject(id),
    listTrashedProjects: () => store.listTrashedProjects(),
    restoreProject: (id) => store.restoreProject(id),
    purgeProject: (id) => store.purgeProject(id),
    loadProject: (id) => store.loadProject(id),
    commit: (pid, batch) => store.commit(pid, batch),
    updateSettings: (pid, settings, rev) => store.updateSettings(pid, settings, rev),
    listCommits: (pid, options) => store.listCommits(pid, options),
    readCommit: (pid, cid) => store.readCommit(pid, cid),
    listBranches: (pid) => store.listBranches(pid),
    createBranch: (pid, input) => store.createBranch(pid, input),
    updateBranch: (pid, bid, patch) => store.updateBranch(pid, bid, patch),
    deleteBranch: (pid, bid) => store.deleteBranch(pid, bid),
    switchBranch: (pid, bid) => store.switchBranch(pid, bid),
    readSearchCache: (pid) => store.readSearchCache(pid),
    writeSearchCache: (record) => store.writeSearchCache(record),
    listBackups: async () => ({ enabled: false, intervalHours: 0, retain: 0, backups: [] }),
    createBackup: async () => {
      throw new Error('no')
    },
    deleteBackup: async () => undefined,
    restoreBackup: async () => undefined,
    listSnapshots: (pid) => store.listSnapshots(pid),
    createSnapshot: (pid, label) => store.createSnapshot(pid, label),
    readSnapshot: (pid, sid) => store.readSnapshot(pid, sid),
    restoreSnapshot: (pid, sid) => store.restoreSnapshot(pid, sid),
    putAsset: async () => {
      throw new Error('no')
    },
    assetUrl: () => Promise.resolve(''),
    deleteAsset: async () => undefined,
    getUsage: () => store.getUsage(),
    exportProject: async () => {
      throw new Error('no')
    },
    importProject: async () => {
      throw new Error('no')
    },
    testConnection: async () => ({
      url: 'memory',
      status: 'local',
      version: 'test',
      dataDir: '',
      uptime: 0
    }),
    dispose: () => undefined
  } as Repository
}

describe('contentStore 按需内容逻辑', () => {
  let store: MemoryStore
  let pid: string

  beforeEach(async () => {
    store = new MemoryStore()
    const meta = await store.createProject({ name: '内容测试' })
    pid = meta.id
    useAppStore.setState({ repo: fakeRepo(store) })
    await useContentStore.getState().openProject(pid)
  })

  it('打开工程只加载 shell 与默认作品根节点，按需创建并增量保存文章', async () => {
    const state = useContentStore.getState()
    expect(state.status).toBe('ready')
    expect(state.shell?.works.length).toBe(2)
    const novel = state.shell!.works.find((w) => w.id === 'wrk_default_novel')!
    await state.selectWork(novel.id)
    expect(useContentStore.getState().activeWorkId).toBe(novel.id)

    await useContentStore.getState().createArticle(novel.id, 'document', null, '第一章')
    const active = useContentStore.getState().activeArticle
    expect(active?.kind).toBe('document')
    expect(active?.nodeId).toBeTruthy()
    const docId = active!.id

    useContentStore.getState().updateArticle({ title: '第一章 改名', contentText: '正文内容' })
    await useContentStore.getState().saveDraftNow()
    const draft = await store.readArticleDraft?.(pid, 'document', docId)
    expect(draft?.setFields.title).toBe('第一章 改名')

    await useContentStore.getState().commitActive()
    const latest = useContentStore.getState().activeArticle
    expect(latest?.saveState).toBe('saved')
    expect(latest?.baseRevision).toBeGreaterThan(1)
    expect(await store.readArticleDraft?.(pid, 'document', docId)).toBeUndefined()
    const saved = await store.readArticle(pid, 'document', docId)
    expect((saved as { title: string }).title).toBe('第一章 改名')

    // 树页摘要已就地刷新
    const rootPage = useContentStore.getState().pages[`${novel.id}|`]
    expect(rootPage?.items.some((item) => item.title === '第一章 改名')).toBe(true)
  })

  it('同一文章并发冲突进入冲突态并保留本地草稿，不静默覆盖', async () => {
    const novel = useContentStore.getState().shell!.works.find((w) => w.id === 'wrk_default_novel')!
    await useContentStore.getState().createArticle(novel.id, 'document', null, '冲突文章')
    const created = useContentStore.getState().activeArticle!
    // 另一客户端先改标题
    await store.commitContent(pid, {
      patches: [
        { kind: 'document', id: created.id, baseRevision: created.baseRevision, set: { title: '远端标题' } }
      ],
      puts: [],
      deletes: []
    })
    useContentStore.getState().updateArticle({ title: '本地标题' })
    await useContentStore.getState().commitActive()
    const conflict = useContentStore.getState().conflict
    expect(conflict?.id).toBe(created.id)
    expect(conflict?.message).toContain('已在别处更新')
    expect(useContentStore.getState().activeArticle?.saveState).toBe('error')
    const draft = await store.readArticleDraft?.(pid, 'document', created.id)
    expect(draft?.setFields.title).toBe('本地标题')
    expect((await store.readArticle(pid, 'document', created.id)).title).toBe('远端标题')
    void ContentRevisionConflictError
    void (store as unknown as ProjectStore)
    void createProject
  })

  it('创建目录、移动节点与货币读数缓存', async () => {
    const world = useContentStore.getState().shell!.works.find((w) => w.id === 'wrk_default_worldbook')!
    await useContentStore.getState().selectWork(world.id)
    await useContentStore.getState().createFolder(world.id, null, '地理')
    const folder = useContentStore.getState().pages[`${world.id}|`]?.items.find((item) => item.nodeType === 'folder')
    expect(folder?.title).toBe('地理')
    await useContentStore.getState().createArticle(world.id, 'currency', folder!.nodeId, '金币')
    const currency = useContentStore.getState().activeArticle
    expect(currency?.kind).toBe('currency')
    const list = await useContentStore.getState().loadCurrencies()
    expect(list.some((item) => item.title === '金币')).toBe(true)
    await useContentStore.getState().createArticle(world.id, 'document', null, '文章B')
    const articleB = useContentStore.getState().activeArticle!
    const beforeMove = useContentStore.getState().pages[`${world.id}|`]?.items.find(
      (item) => item.nodeId === articleB.nodeId
    )
    await useContentStore.getState().moveNode(articleB.nodeId!, world.id, folder!.nodeId)
    const childPage = useContentStore.getState().pages[`${world.id}|${folder!.nodeId}`]
    expect(childPage?.items.some((item) => item.nodeId === articleB.nodeId)).toBe(true)
    expect(beforeMove).toBeTruthy()
  })
})
