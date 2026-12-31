// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  MemoryStore,
  RevisionConflictError,
  createCharacter,
  type AssetMeta,
  type CommitBatch,
  type CommitResult,
  type Project
} from '@oceditor/core'
import { useAppStore } from './store'
import { useProblemsStore } from './problemsStore'
import { EMPTY_AUTH } from '../data/connectionAuth'
import { RepositoryError, type Repository } from '../data/repository'

type StoredDraft = { key: string; projectId?: string; [key: string]: unknown }

const draftStorage = vi.hoisted(() => new Map<string, StoredDraft>())

vi.mock('@oceditor/core/browser', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@oceditor/core/browser')>()
  class MemoryDraftStore {
    async get(key: string) {
      return draftStorage.get(key)
    }
    async list() {
      return Array.from(draftStorage.values())
    }
    async put(record: { key: string; projectId?: string; [key: string]: unknown }) {
      draftStorage.set(record.key, record)
    }
    async delete(key: string) {
      draftStorage.delete(key)
    }
    async deleteProject(projectId: string) {
      for (const [key, record] of draftStorage) {
        if (record.projectId === projectId) draftStorage.delete(key)
      }
    }
    async close() {
      return
    }
  }
  return { ...actual, DraftStore: MemoryDraftStore }
})

type RepoOverrides = Partial<
  Pick<Repository, 'commit' | 'loadMetadataProject' | 'putAsset' | 'deleteAsset' | 'loadProject'>
>

function fakeRepo(store: MemoryStore, mode: 'local' | 'remote', overrides: RepoOverrides = {}): Repository {
  return {
    mode,
    label: 'memory',
    content: store as unknown as Repository['content'],
    loadMetadataProject: (id: string) => store.loadProject(id),
    listProjects: () => store.listProjects(),
    createProject: (input: { name: string; description?: string }) => store.createProject(input),
    renameProject: (id: string, name: string, description?: string) =>
      store.renameProject(id, name, description),
    deleteProject: (id: string) => store.deleteProject(id),
    listTrashedProjects: () => store.listTrashedProjects(),
    restoreProject: (id: string) => store.restoreProject(id),
    purgeProject: (id: string) => store.purgeProject(id),
    loadProject: (id: string) => store.loadProject(id),
    commit: (pid: string, batch: CommitBatch) => store.commit(pid, batch),
    updateSettings: (pid: string, settings, rev) => store.updateSettings(pid, settings, rev),
    listCommits: (pid: string, options) => store.listCommits(pid, options),
    readCommit: (pid: string, cid: string) => store.readCommit(pid, cid),
    listBranches: (pid: string) => store.listBranches(pid),
    createBranch: (pid: string, input) => store.createBranch(pid, input),
    updateBranch: (pid: string, bid: string, patch) => store.updateBranch(pid, bid, patch),
    deleteBranch: (pid: string, bid: string) => store.deleteBranch(pid, bid),
    switchBranch: (pid: string, bid: string) => store.switchBranch(pid, bid),
    readSearchCache: (pid: string) => store.readSearchCache(pid),
    writeSearchCache: (record) => store.writeSearchCache(record),
    listBackups: async () => ({ enabled: false, intervalHours: 0, retain: 0, backups: [] }),
    createBackup: async () => {
      throw new Error('no')
    },
    deleteBackup: async () => undefined,
    restoreBackup: async () => undefined,
    listSnapshots: (pid: string) => store.listSnapshots(pid),
    createSnapshot: (pid: string, label?: string) => store.createSnapshot(pid, label),
    readSnapshot: (pid: string, sid: string) => store.readSnapshot(pid, sid),
    restoreSnapshot: (pid: string, sid: string) => store.restoreSnapshot(pid, sid),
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
    dispose: () => undefined,
    ...overrides
  } as Repository
}

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

let memory: MemoryStore
let projectId: string

async function openTestProject(
  mode: 'local' | 'remote',
  overrides: RepoOverrides = {}
): Promise<{ repo: Repository; initial: Project }> {
  memory = new MemoryStore()
  const meta = await memory.createProject({ name: '测试工程' })
  projectId = meta.id
  const repo = fakeRepo(memory, mode, overrides)
  useAppStore.setState({
    repo,
    connection: {
      mode,
      url: mode === 'remote' ? 'ws://memory:4318' : '',
      auth: EMPTY_AUTH
    },
    projectAccess: null,
    conflict: null,
    lastConflict: null,
    toasts: []
  })
  await useAppStore.getState().openProject(projectId)
  return { repo, initial: useAppStore.getState().project! }
}

const flushMicrotasks = async (): Promise<void> => {
  await Promise.resolve()
  await Promise.resolve()
  await Promise.resolve()
}

beforeEach(() => {
  draftStorage.clear()
  memory = new MemoryStore()
  useProblemsStore.setState({ items: [], ignored: {} })
})

afterEach(() => {
  useAppStore.getState().closeProject()
  useProblemsStore.setState({ items: [], ignored: {} })
  vi.restoreAllMocks()
})

describe('performCommit 提交期间的新编辑', () => {
  it('失败路径：提交前编辑与期间新编辑都保留，不丢失', async () => {
    const gate = deferred<CommitResult>()
    const started = deferred<void>()
    let calls = 0
    const commit = vi.fn(async (pid: string, batch: CommitBatch): Promise<CommitResult> => {
      calls += 1
      if (calls === 1) {
        started.resolve()
        return gate.promise
      }
      return memory.commit(pid, batch)
    })
    await openTestProject('remote', { commit })

    const entity = createCharacter({ name: '角色甲' })
    useAppStore.getState().updateEntity('character', entity)
    const pushPromise = useAppStore.getState().push('manual-push')
    await started.promise

    // 提交进行中继续编辑同一实体，并新增另一个实体
    useAppStore.getState().updateEntity('character', { ...entity, name: '角色甲-提交期间改名' })
    const second = createCharacter({ name: '角色乙' })
    useAppStore.getState().updateEntity('character', second)

    gate.reject(new RepositoryError('服务器不可达', 'network_error'))
    await pushPromise

    let state = useAppStore.getState()
    expect(state.syncState).toBe('offline')
    expect(state.pendingCount).toBe(2)
    expect(state.project!.entities.characters.find((item) => item.id === entity.id)?.name).toBe(
      '角色甲-提交期间改名'
    )
    expect(state.project!.entities.characters.some((item) => item.id === second.id)).toBe(true)

    // 重试推送：两条都是最新值，且成功清空 pending
    const retry = useAppStore.getState().push('manual-push')
    await retry
    state = useAppStore.getState()
    expect(state.syncState).toBe('synced')
    expect(state.pendingCount).toBe(0)
    expect(state.project!.revision).toBe(2)
    const saved = await memory.loadProject(projectId)
    expect(saved.entities.characters.find((item) => item.id === entity.id)?.name).toBe(
      '角色甲-提交期间改名'
    )
    expect(saved.entities.characters.some((item) => item.id === second.id)).toBe(true)
    const secondBatch = commit.mock.calls[1]?.[1] as CommitBatch
    expect(secondBatch.puts).toHaveLength(2)
    expect(secondBatch.baseRevision).toBe(1)
  })

  it('成功路径：提交期间的新编辑保留为下一次待提交，草稿同步重写', async () => {
    const gate = deferred<CommitResult>()
    const started = deferred<void>()
    const batches: CommitBatch[] = []
    let revision = 1
    const commit = vi.fn(async (_pid: string, batch: CommitBatch): Promise<CommitResult> => {
      batches.push(batch)
      if (batches.length === 1) {
        started.resolve()
        const result = await gate.promise
        revision = result.revision
        return result
      }
      revision += 1
      return { revision, committedAt: new Date().toISOString() }
    })
    await openTestProject('remote', { commit })

    const entity = createCharacter({ name: '角色甲' })
    useAppStore.getState().updateEntity('character', entity)
    const pushPromise = useAppStore.getState().push('manual-push')
    await started.promise

    useAppStore.getState().updateEntity('character', { ...entity, name: '角色甲-提交期间改名' })
    gate.resolve({ revision: 2, committedAt: new Date().toISOString() })
    await pushPromise
    await flushMicrotasks()

    let state = useAppStore.getState()
    expect(state.project!.revision).toBe(2)
    expect(state.pendingCount).toBe(1)
    expect(state.saveState).toBe('dirty')
    expect(state.syncState).toBe('pending')
    expect(state.lastPushedAt).not.toBeNull()
    expect(draftStorage.size).toBe(1)
    const draft = Array.from(draftStorage.values()).find((item) => item.projectId === projectId) as unknown as {
      baseRevision: number
      pending: { puts: Array<{ entity: { id: string; name?: string } }> }
    }
    expect(draft.baseRevision).toBe(2)
    expect(draft.pending.puts).toHaveLength(1)
    expect(draft.pending.puts[0]?.entity.name).toBe('角色甲-提交期间改名')

    // 第二次推送只应发送期间的新编辑（最新值）
    await useAppStore.getState().push('manual-push')
    state = useAppStore.getState()
    expect(state.pendingCount).toBe(0)
    expect(state.project!.revision).toBe(3)
    expect(batches[1]?.baseRevision).toBe(2)
    expect(batches[1]?.puts).toHaveLength(1)
    expect((batches[1]?.puts[0]?.entity as { name?: string }).name).toBe('角色甲-提交期间改名')
  })

  it('冲突路径：期间新编辑进入冲突计划与 pending', async () => {
    const gate = deferred<CommitResult>()
    const started = deferred<void>()
    let remoteForConflict: Project | null = null
    const commit = vi.fn(async (): Promise<CommitResult> => {
      started.resolve()
      return gate.promise
    })
    await openTestProject('remote', {
      commit,
      loadMetadataProject: async (id: string) =>
        remoteForConflict ?? memory.loadProject(id)
    })

    const entity = createCharacter({ name: '角色甲' })
    useAppStore.getState().updateEntity('character', entity)
    const pushPromise = useAppStore.getState().push('manual-push')
    await started.promise

    const overlayEntity = createCharacter({ name: '角色丙' })
    useAppStore.getState().updateEntity('character', overlayEntity)

    // 远端在本地之后又修改了一次（revision 5）
    const base = await memory.loadProject(projectId)
    remoteForConflict = {
      ...base,
      revision: 5,
      entities: {
        ...base.entities,
        characters: [...base.entities.characters, createCharacter({ name: '远端新增角色' })]
      }
    }
    gate.reject(new RevisionConflictError(1, 5))
    await pushPromise
    await flushMicrotasks()

    const state = useAppStore.getState()
    expect(state.syncState).toBe('conflict')
    expect(state.conflict?.localRevision).toBe(1)
    expect(state.conflict?.remoteRevision).toBe(5)
    expect(state.conflict?.remoteProject).toBeTruthy()
    const plan = state.conflict?.plan
    expect(plan).toBeTruthy()
    const labels = plan!.items.map((item) => item.label).join('|')
    expect(labels).toContain('角色甲')
    expect(labels).toContain('角色丙')
    expect(labels).toContain('远端新增角色')
    expect(state.pendingCount).toBe(2)
    expect(state.project!.entities.characters.some((item) => item.id === overlayEntity.id)).toBe(true)
  })
})

describe('performCommit 成功 / 冲突 / 失败三条路径', () => {
  it('成功：revision 更新、pending 清空、searchIndex 更新、草稿清理', async () => {
    await openTestProject('remote')
    const entity = createCharacter({ name: '搜索测试角色' })
    useAppStore.getState().updateEntity('character', entity)
    const beforeSearch = useAppStore.getState().searchIndex!.documentCount

    await useAppStore.getState().push('manual-push')

    const state = useAppStore.getState()
    expect(state.project!.revision).toBe(2)
    expect(state.project!.updatedAt).toBe(state.lastSavedAt)
    expect(state.pendingCount).toBe(0)
    expect(state.saveState).toBe('saved')
    expect(state.syncState).toBe('synced')
    expect(state.conflict).toBeNull()
    expect(state.lastSavedAt).toBe(state.lastPushedAt)
    expect(state.searchIndex!.documentCount).toBe(beforeSearch + 1)
    expect(state.searchIndex!.search('搜索测试角色').some((hit) => hit.id === `character:${entity.id}`)).toBe(
      true
    )
    expect(draftStorage.size).toBe(0)
    const persisted = await memory.loadProject(projectId)
    expect(persisted.entities.characters.some((item) => item.id === entity.id)).toBe(true)
  })

  it('冲突：RevisionConflictError 进入冲突态并加载对比计划与问题项', async () => {
    let remoteProject: Project | null = null
    const commit = vi.fn(async (): Promise<CommitResult> => {
      throw new RevisionConflictError(1, 5)
    })
    const { initial } = await openTestProject('remote', {
      commit,
      loadMetadataProject: async (id: string) => remoteProject ?? memory.loadProject(id)
    })
    const local = createCharacter({ name: '本地角色' })
    useAppStore.getState().updateEntity('character', local)
    remoteProject = {
      ...initial,
      revision: 5,
      entities: {
        ...initial.entities,
        characters: [...initial.entities.characters, createCharacter({ name: '远端角色' })]
      }
    }

    await useAppStore.getState().push('manual-push')
    await flushMicrotasks()

    const state = useAppStore.getState()
    expect(commit).toHaveBeenCalledTimes(1)
    expect(state.syncState).toBe('conflict')
    expect(state.conflict?.remoteRevision).toBe(5)
    expect(state.conflict?.localRevision).toBe(1)
    expect(state.conflict?.remoteProject?.revision).toBe(5)
    expect(state.conflict?.plan).toBeTruthy()
    expect(state.lastConflict).toEqual(state.conflict)
    expect(state.pendingCount).toBe(1)
    expect(state.toasts.some((toast) => toast.tone === 'error')).toBe(true)
    expect(useProblemsStore.getState().items.some((item) => item.id === `save-conflict:${projectId}`)).toBe(
      true
    )
  })

  it('失败（远端离线）：network_error 进入 offline，pending 保留并写入草稿', async () => {
    const commit = vi.fn(async (): Promise<CommitResult> => {
      throw new RepositoryError('服务器不可达', 'network_error')
    })
    await openTestProject('remote', { commit })
    const entity = createCharacter({ name: '离线角色' })
    useAppStore.getState().updateEntity('character', entity)

    await useAppStore.getState().push('manual-push')

    const state = useAppStore.getState()
    expect(state.syncState).toBe('offline')
    expect(state.pendingCount).toBe(1)
    expect(state.project!.entities.characters.some((item) => item.id === entity.id)).toBe(true)
    const draft = Array.from(draftStorage.values()).find((item) => item.projectId === projectId) as unknown as {
      pending: { puts: Array<{ entity: { id: string } }> }
    }
    expect(draft).toBeTruthy()
    expect(draft.pending.puts.some((put) => put.entity.id === entity.id)).toBe(true)
  })

  it('失败（本地模式）：保存错误进入 error 并发布保存失败问题', async () => {
    const commit = vi.fn(async (): Promise<CommitResult> => {
      throw new Error('磁盘已满')
    })
    await openTestProject('local', { commit })
    const entity = createCharacter({ name: '本地角色' })
    useAppStore.getState().updateEntity('character', entity)

    await useAppStore.getState().flush()

    const state = useAppStore.getState()
    expect(commit).toHaveBeenCalledTimes(1)
    expect(state.saveState).toBe('error')
    expect(state.saveError).toBeTruthy()
    expect(state.pendingCount).toBe(1)
    expect(state.toasts.some((toast) => toast.tone === 'error')).toBe(true)
    expect(useProblemsStore.getState().items.some((item) => item.id === `save-failure:${projectId}`)).toBe(
      true
    )
  })

  it('只读工程：拒绝提交且保留待提交内容', async () => {
    const commit = vi.fn(async (): Promise<CommitResult> => ({
      revision: 2,
      committedAt: new Date().toISOString()
    }))
    await openTestProject('remote', { commit })
    const entity = createCharacter({ name: '只读角色' })
    useAppStore.getState().updateEntity('character', entity)
    useAppStore.setState({ projectAccess: 'read' })

    await useAppStore.getState().push('manual-push')

    const state = useAppStore.getState()
    expect(commit).not.toHaveBeenCalled()
    expect(state.pendingCount).toBe(1)
    expect(state.toasts.some((toast) => toast.tone === 'error' && toast.text.includes('只读'))).toBe(true)
  })
})

describe('冲突问题清单单一数据源', () => {
  it('关窗保留问题项、重开可用、重新载入后清除；切换工程清理旧工程项', async () => {
    let remoteProject: Project | null = null
    const commit = vi.fn(async (): Promise<CommitResult> => {
      throw new RevisionConflictError(1, 5)
    })
    const { initial } = await openTestProject('remote', {
      commit,
      loadMetadataProject: async (id: string) => remoteProject ?? memory.loadProject(id)
    })
    const local = createCharacter({ name: '本地角色' })
    useAppStore.getState().updateEntity('character', local)
    remoteProject = {
      ...initial,
      revision: 5,
      entities: {
        ...initial.entities,
        characters: [...initial.entities.characters, createCharacter({ name: '远端角色' })]
      }
    }
    await useAppStore.getState().push('manual-push')
    await flushMicrotasks()

    const itemId = `save-conflict:${projectId}`
    expect(useProblemsStore.getState().items.some((item) => item.id === itemId)).toBe(true)

    useAppStore.getState().dismissConflict()
    expect(useAppStore.getState().conflict).toBeNull()
    expect(useAppStore.getState().lastConflict).toBeTruthy()
    expect(useProblemsStore.getState().items.some((item) => item.id === itemId)).toBe(true)

    useAppStore.getState().showConflict()
    expect(useAppStore.getState().conflict).toEqual(useAppStore.getState().lastConflict)

    // 重新载入：冲突与问题项均清除
    await useAppStore.getState().reloadProject()
    expect(useAppStore.getState().conflict).toBeNull()
    expect(useAppStore.getState().lastConflict).toBeNull()
    expect(useProblemsStore.getState().items.some((item) => item.id === itemId)).toBe(false)

    // 再次触发冲突后切换工程：旧工程冲突项被清理
    useAppStore.getState().updateEntity('character', createCharacter({ name: '再次冲突' }))
    await useAppStore.getState().push('manual-push')
    await flushMicrotasks()
    expect(useProblemsStore.getState().items.some((item) => item.id === itemId)).toBe(true)
    const other = await memory.createProject({ name: '另一个工程' })
    remoteProject = null
    await useAppStore.getState().openProject(other.id)
    expect(useProblemsStore.getState().items.some((item) => item.id === itemId)).toBe(false)
  })
})

describe('草稿、编辑与差异对比优化', () => {
  it('updateEntity 浅拷贝：未改动实体保持引用、旧工程不被修改', async () => {
    await openTestProject('local')
    const first = createCharacter({ name: '甲' })
    const second = createCharacter({ name: '乙' })
    useAppStore.getState().updateEntity('character', first)
    useAppStore.getState().updateEntity('character', second)
    const before = useAppStore.getState().project!
    const beforeProjects = { ...before, entities: { ...before.entities } }

    const renamed = { ...first, name: '甲改名' }
    useAppStore.getState().updateEntity('character', renamed)
    const after = useAppStore.getState().project!

    expect(after).not.toBe(before)
    expect(before.entities.characters.find((item) => item.id === first.id)?.name).toBe('甲')
    expect(beforeProjects.entities.characters).toBe(before.entities.characters)
    expect(after.entities.characters).not.toBe(before.entities.characters)
    expect(after.entities.characters.find((item) => item.id === second.id)).toBe(second)
    expect(after.entities.documents).toBe(before.entities.documents)
    expect(after.entities.characters.find((item) => item.id === first.id)).toBe(renamed)
  })

  it('deleteEntity / emptyTrash 只产生实际变化实体的待提交项并保留未改动引用', async () => {
    await openTestProject('local')
    const first = createCharacter({ name: '待删' })
    const second = createCharacter({ name: '保留' })
    useAppStore.getState().updateEntity('character', first)
    useAppStore.getState().updateEntity('character', second)
    await useAppStore.getState().flush()
    expect(useAppStore.getState().pendingCount).toBe(0)

    useAppStore.getState().deleteEntity('character', first.id)
    const afterDelete = useAppStore.getState().project!
    expect(afterDelete.entities.characters.find((item) => item.id === second.id)).toBe(second)
    expect(afterDelete.entities.characters.find((item) => item.id === first.id)?.deletedAt).toBeTruthy()
    expect(useAppStore.getState().pendingCount).toBe(1)

    useAppStore.getState().emptyTrash()
    const afterEmpty = useAppStore.getState().project!
    expect(afterEmpty.entities.characters.map((item) => item.id)).toEqual([second.id])
    expect(afterEmpty.entities.characters[0]).toBe(second)
    expect(useAppStore.getState().pendingCount).toBe(1)
  })

  it('buildDraftRecord 不再写入整份工程 baseSnapshot', async () => {
    const commit = vi.fn(async (): Promise<CommitResult> => {
      throw new RepositoryError('服务器不可达', 'network_error')
    })
    await openTestProject('remote', { commit })
    const entity = createCharacter({ name: '草稿角色' })
    useAppStore.getState().updateEntity('character', entity)

    await useAppStore.getState().push('manual-push')

    const draft = Array.from(draftStorage.values()).find((item) => item.projectId === projectId) as unknown as {
      pending: { puts: Array<{ entity: { id: string } }> }
      baseSnapshot?: unknown
      changes: unknown[]
    }
    expect(draft).toBeTruthy()
    expect('baseSnapshot' in draft).toBe(false)
    expect(draft.baseSnapshot).toBeUndefined()
    expect(draft.pending.puts).toHaveLength(1)
    expect(draft.pending.puts[0]?.entity.id).toBe(entity.id)
    expect(Array.isArray(draft.changes)).toBe(true)
  })
})

describe('资产上传与索引一致性', () => {
  function fakeAssetMeta(pid: string, name: string, id = 'ast_test'): AssetMeta {
    return {
      id,
      projectId: pid,
      name,
      mime: 'text/plain',
      size: 5,
      sha256: '0'.repeat(64),
      createdAt: new Date().toISOString()
    }
  }

  it('瞬态错误自动重试并成功；重复资产不重复写入索引；重新载入由数据源补齐', async () => {
    let attempts = 0
    const putAsset = vi.fn(async (pid: string, file: File) => {
      attempts += 1
      if (attempts === 1) throw new RepositoryError('网络抖动', 'network_error')
      return memory.putAsset(pid, {
        name: file.name,
        mime: file.type || 'application/octet-stream',
        bytes: new TextEncoder().encode('hello')
      })
    })
    await openTestProject('remote', { putAsset })
    const file = new File(['hello'], 'a.txt', { type: 'text/plain' })

    const meta = await useAppStore.getState().uploadAsset(file)
    expect(attempts).toBe(2)
    expect(meta.name).toBe('a.txt')
    let state = useAppStore.getState()
    expect(state.project!.assetIndex.filter((item) => item.id === meta.id)).toHaveLength(1)

    // 相同内容再次上传：服务端按 sha256 复用，同一 id 不会重复进入索引
    const duplicate = await useAppStore.getState().uploadAsset(file)
    expect(duplicate.id).toBe(meta.id)
    state = useAppStore.getState()
    expect(state.project!.assetIndex.filter((item) => item.id === meta.id)).toHaveLength(1)

    // assetIndex 权威来源是数据源：重新载入后仍包含该资产
    await useAppStore.getState().reloadProject()
    expect(useAppStore.getState().project!.assetIndex.some((item) => item.id === meta.id)).toBe(true)
  })

  it('取消（AbortError）不重试也不写入索引', async () => {
    const abortError = new Error('上传已取消')
    abortError.name = 'AbortError'
    const putAsset = vi.fn(async (): Promise<AssetMeta> => {
      throw abortError
    })
    await openTestProject('remote', { putAsset })
    const file = new File(['hello'], 'b.txt', { type: 'text/plain' })
    await expect(useAppStore.getState().uploadAsset(file)).rejects.toMatchObject({ name: 'AbortError' })
    expect(putAsset).toHaveBeenCalledTimes(1)
    expect(useAppStore.getState().project!.assetIndex).toHaveLength(0)
  })

  it('上传期间切换工程：不修改新工程的 assetIndex', async () => {
    const started = deferred<void>()
    const gate = deferred<AssetMeta>()
    let uploadedProjectId = ''
    const putAsset = vi.fn(async (pid: string): Promise<AssetMeta> => {
      uploadedProjectId = pid
      started.resolve()
      return gate.promise
    })
    await openTestProject('remote', { putAsset })
    const originalId = projectId
    const uploading = useAppStore.getState().uploadAsset(new File(['hello'], 'c.txt'))
    await started.promise

    const other = await memory.createProject({ name: '另一个工程' })
    await useAppStore.getState().openProject(other.id)
    gate.resolve(fakeAssetMeta(uploadedProjectId, 'c.txt', 'ast_switched'))
    const meta = await uploading

    expect(meta.id).toBe('ast_switched')
    expect(uploadedProjectId).toBe(originalId)
    const state = useAppStore.getState()
    expect(state.project!.id).toBe(other.id)
    expect(state.project!.assetIndex.some((item) => item.id === 'ast_switched')).toBe(false)
  })

  it('删除资产期间切换工程：不修改新工程的 assetIndex', async () => {
    const started = deferred<void>()
    const gate = deferred<void>()
    const deleteAsset = vi.fn(async () => {
      started.resolve()
      await gate.promise
    })
    const { initial } = await openTestProject('remote', { deleteAsset })
    const asset = fakeAssetMeta(projectId, 'd.txt', 'ast_delete')
    useAppStore.setState({ project: { ...initial, assetIndex: [asset] } })

    const deleting = useAppStore.getState().deleteAsset(asset.id)
    await started.promise
    const other = await memory.createProject({ name: '另一个工程' })
    await useAppStore.getState().openProject(other.id)
    gate.resolve()
    await deleting

    const state = useAppStore.getState()
    expect(state.project!.id).toBe(other.id)
    expect(state.project!.assetIndex.some((item) => item.id === asset.id)).toBe(false)
  })
})
