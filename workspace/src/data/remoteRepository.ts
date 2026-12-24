import {
  buildMetadataProject,
  ContentRevisionConflictError,
  fromOce,
  migrateProject,
  RevisionConflictError,
  validateProject,
  type AssetMeta,
  type BranchInput,
  type BranchPatch,
  type ChartEntry,
  type ChartTemplate,
  type CommitBatch,
  type CommitRecord,
  type CommitResult,
  type ContentArticleKind,
  type ContentCommitBatch,
  type ContentCommitResult,
  type ContentDraft,
  type ContentListResult,
  type ContentNodeSummary,
  type ContentQuery,
  type ContentSearchQuery,
  type ContentSearchResult,
  type ContentStore,
  type Currency,
  type DocumentDoc,
  type HistoryBranch,
  type Project,
  type ProjectMeta,
  type SearchCacheRecord,
  type Settings,
  type SnapshotMeta,
  type WorldEntry
} from '@oceditor/core'
import {
  RepositoryError,
  type AuditApi,
  type BackupEntry,
  type BackupList,
  type CommitListItem,
  type ExportFormat,
  type ExportResult,
  type ImportResult,
  type ProjectMember,
  type ProjectMembersApi,
  type Repository,
  type ServerInfo
} from './repository'
import {
  parseAuditPage,
  parseProjectMemberCandidates,
  parseProjectMembers
} from './members'
import { createRpcClient, type WireProtocol } from './wsClient'
import { formatEndpoint, parseEndpoint } from './endpoint'
import type { ConnectionAuth } from './connectionAuth'
import {
  parseAdminRole,
  parseAdminStatus,
  parseAdminUser,
  parseDeviceInfo,
  parseInviteInfo,
  parsePermissionDef,
  parseSessionInfo,
  type AdminApi
} from './admin'
import type { MaintenanceRepairResult, MaintenanceReportResult } from '@oceditor/core'

function compact(input: Record<string, unknown>): Record<string, unknown> {
  const result: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(input)) {
    if (value !== undefined) result[key] = value
  }
  return result
}

export interface RemoteOptions {
  baseUrl: string
  /** 登录凭据：账号密码 / API 密钥 / 旧共享令牌。 */
  auth: ConnectionAuth
  /** 默认 auto：v2 优先，失败回退 v1。 */
  protocol?: WireProtocol
}

export function createRemoteRepository(options: RemoteOptions): Repository {
  const target = parseEndpoint(options.baseUrl)
  const baseUrl = formatEndpoint(target)
  const client = createRpcClient({ baseUrl, auth: options.auth, protocol: options.protocol })
  const objectUrls = new Map<string, string>()

  const admin: AdminApi = {
    status: async () => parseAdminStatus(await client.call('admin.status', {})),

    listUsers: async () => {
      const result = await client.call<{ users?: unknown[] }>('admin.users.list', {})
      return (result?.users ?? []).map(parseAdminUser)
    },

    createUser: async (input) =>
      parseAdminUser(await client.call('admin.users.create', compact({ ...input }))),

    updateUser: async (input) =>
      parseAdminUser(await client.call('admin.users.update', compact({ ...input }))),

    async deleteUser(id) {
      await client.call('admin.users.delete', { id })
    },

    async setPassword(id, newPassword) {
      await client.call('admin.users.setPassword', { id, newPassword })
    },

    listRoles: async () => {
      const result = await client.call<{ roles?: unknown[] }>('admin.roles.list', {})
      return (result?.roles ?? []).map(parseAdminRole)
    },

    createRole: async (input) =>
      parseAdminRole(
        await client.call('admin.roles.create', compact({ ...input }))
      ),

    updateRole: async (input) =>
      parseAdminRole(
        await client.call('admin.roles.update', compact({ ...input }))
      ),

    async deleteRole(key) {
      await client.call('admin.roles.delete', { key })
    },

    listPermissions: async () => {
      const result = await client.call<{ catalog?: unknown[] }>('admin.permissions.list', {})
      return (result?.catalog ?? []).map(parsePermissionDef)
    },

    createPermission: async (input) =>
      parsePermissionDef(await client.call('admin.permissions.create', compact({ ...input }))),

    updatePermission: async (input) =>
      parsePermissionDef(await client.call('admin.permissions.update', compact({ ...input }))),

    async deletePermission(code) {
      await client.call('admin.permissions.delete', { code })
    },

    listSessions: async () => {
      const result = await client.call<{ sessions?: unknown[] }>('admin.sessions.list', {})
      return (result?.sessions ?? []).map(parseSessionInfo)
    },

    async revokeSession(id) {
      await client.call('admin.sessions.revoke', { id })
    },

    listDevices: async () => {
      const result = await client.call<{ devices?: unknown[] }>('admin.devices.list', {})
      return (result?.devices ?? []).map(parseDeviceInfo)
    },

    async revokeDevice(id) {
      await client.call('admin.devices.revoke', { id })
    },

    listInvites: async () => {
      const result = await client.call<{ invites?: unknown[] }>('admin.invites.list', {})
      return (result?.invites ?? []).map(parseInviteInfo)
    },

    createInvite: async (input) => {
      const result = await client.call<{ invite?: unknown; token?: string }>(
        'admin.invites.create',
        compact({ ...input })
      )
      return {
        invite: parseInviteInfo(result?.invite),
        token: typeof result?.token === 'string' ? result.token : ''
      }
    },

    async revokeInvite(id) {
      await client.call('admin.invites.revoke', { id })
    },

    maintenanceReport: async (projectId) =>
      client.call<MaintenanceReportResult>('maintenance.report', projectId ? { projectId } : {}),

    maintenanceRepair: async (projectId, safeOnly) =>
      client.call<MaintenanceRepairResult>('maintenance.repair', { projectId, safeOnly })
  }

  const members: ProjectMembersApi = {
    list: async (projectId) =>
      parseProjectMembers(await client.call('projects.members.list', { id: projectId })),

    candidates: async (projectId) =>
      parseProjectMemberCandidates(
        await client.call('projects.members.candidates', { id: projectId })
      ),

    set: async (projectId, userId, access) =>
      parseProjectMembers(
        await client.call('projects.members.set', { id: projectId, userId, access })
      ),

    remove: async (projectId, userId) =>
      parseProjectMembers(
        await client.call('projects.members.remove', { id: projectId, userId })
      )
  }

  const audit: AuditApi = {
    list: async (filters) =>
      parseAuditPage(await client.call('admin.audit.list', compact({ ...(filters ?? {}) }))),

    listForProject: async (projectId, filters) =>
      parseAuditPage(
        await client.call('projects.audit.list', { ...compact({ ...(filters ?? {}) }), id: projectId })
      )
  }

  const wrapContentError = (error: unknown): never => {
    if (error instanceof RepositoryError) {
      const message = error.message || ''
      if (
        error.code === 'unknown_op' ||
        error.code === 'unknownOp' ||
        message.includes('未实现的操作') ||
        message.includes('unknown_op')
      ) {
        throw new RepositoryError('该服务器不支持按需内容接口', 'content_unsupported')
      }
    }
    throw error
  }

  const content: ContentStore = {
    async loadShell(projectId) {
      try {
        return await client.call('content.shell', { id: projectId })
      } catch (error) {
        return wrapContentError(error)
      }
    },
    async listArticles(projectId, query: ContentQuery) {
      try {
        return await client.call<ContentListResult>('content.list', { id: projectId, query })
      } catch (error) {
        return wrapContentError(error)
      }
    },
    async readArticle(projectId, kind: ContentArticleKind, id: string) {
      try {
        return await client.call<DocumentDoc | WorldEntry | Currency | ChartEntry>('content.get', {
          id: projectId,
          kind,
          targetId: id
        })
      } catch (error) {
        return wrapContentError(error)
      }
    },
    async locateArticle(projectId, kind, id) {
      try {
        const result = await client.call<{ workId: string; nodeId: string } | null>('content.locate', {
          id: projectId,
          kind,
          targetId: id
        })
        return result ?? null
      } catch (error) {
        return wrapContentError(error)
      }
    },
    async commitContent(projectId, batch: ContentCommitBatch) {
      try {
        return await client.call<ContentCommitResult>('content.commit', { id: projectId, batch })
      } catch (error) {
        if (error instanceof RepositoryError && error.code === 'revision_conflict') {
          const details = (error.details ?? {}) as {
            kind?: string
            id?: string
            expected?: number
            actual?: number
          }
          if (details.kind && details.id) {
            throw new ContentRevisionConflictError(
              details.kind,
              details.id,
              details.expected ?? -1,
              details.actual ?? -1
            )
          }
        }
        return wrapContentError(error)
      }
    },
    async searchArticles(projectId, query: ContentSearchQuery) {
      try {
        return await client.call<ContentSearchResult>('content.search', { id: projectId, query })
      } catch (error) {
        return wrapContentError(error)
      }
    },
    async backlinks(projectId, target) {
      try {
        return await client.call<ContentNodeSummary[]>('content.backlinks', { id: projectId, target })
      } catch (error) {
        return wrapContentError(error)
      }
    },
    async listChartTemplates(projectId) {
      try {
        return await client.call<ChartTemplate[]>('content.chartTemplates', { id: projectId })
      } catch (error) {
        return wrapContentError(error)
      }
    },
    async listCharts(projectId, query) {
      try {
        return await client.call<ChartEntry[]>('content.charts', {
          id: projectId,
          query: query ?? {}
        })
      } catch (error) {
        return wrapContentError(error)
      }
    },
    async saveArticleDraft(projectId, draft: ContentDraft) {
      const { ContentDraftStore } = await import('@oceditor/core/browser')
      await new ContentDraftStore().put(draft)
    },
    async readArticleDraft(projectId, kind, id) {
      const { ContentDraftStore } = await import('@oceditor/core/browser')
      return new ContentDraftStore().get(projectId, kind, id)
    },
    async deleteArticleDraft(projectId, kind, id) {
      const { ContentDraftStore } = await import('@oceditor/core/browser')
      await new ContentDraftStore().delete(projectId, kind, id)
    },
    async deleteProjectDrafts(projectId) {
      const { ContentDraftStore } = await import('@oceditor/core/browser')
      await new ContentDraftStore().deleteProject(projectId)
    }
  }

  const repository: Repository = {
    mode: 'remote',
    label: `${target.host}:${target.port}`,
    admin,
    members,
    audit,
    content,

    async listProjects() {
      return client.call<ProjectMeta[]>('projects.list', {})
    },

    async listTrashedProjects() {
      return client.call<ProjectMeta[]>('projects.list', { trash: true })
    },

    async createProject(input) {
      return client.call<ProjectMeta>('projects.create', {
        name: input.name,
        ...(input.description !== undefined ? { description: input.description } : {})
      })
    },

    async renameProject(id, name, description) {
      const project = await client.call<Project>('projects.get', { id })
      await client.call('projects.rename', {
        id,
        name,
        ...(typeof description === 'string' ? { description } : {}),
        baseRevision: project.revision
      })
    },

    async deleteProject(id) {
      const project = await client.call<Project>('projects.get', { id })
      await client.call('projects.delete', { id, confirm: project.name })
    },

    async restoreProject(id) {
      await client.call('projects.restore', { id })
    },

    async purgeProject(id) {
      const project = await client.call<Project>('projects.get', { id })
      await client.call('projects.delete', { id, confirm: project.name, purge: true })
    },

    loadProject: (id) => client.call<Project>('projects.get', { id }),

    async loadMetadataProject(id) {
      try {
        return await client.call<Project>('projects.get', { id, contentMode: 'metadata' })
      } catch (error) {
        // 旧服务端不支持 contentMode 参数时回退全量后本地裁剪
        const full = await client.call<Project>('projects.get', { id })
        return buildMetadataProject(migrateProject(full) as Project)
      }
    },

    async commit(projectId: string, batch: CommitBatch): Promise<CommitResult> {
      try {
        return await client.call<CommitResult>('commit.create', { id: projectId, batch })
      } catch (error) {
        if (error instanceof RepositoryError && error.code === 'revision_conflict') {
          const current = (error.details as { currentRevision?: number } | undefined)
            ?.currentRevision
          throw new RevisionConflictError(batch.baseRevision, current ?? -1)
        }
        throw error
      }
    },

    async updateSettings(projectId: string, settings: Partial<Settings>, baseRevision?: number) {
      return client.call<CommitResult>('settings.update', {
        id: projectId,
        settings,
        ...(baseRevision !== undefined ? { baseRevision } : {})
      })
    },

    async listCommits(projectId, options) {
      return client.call<CommitListItem[]>('history.list', {
        id: projectId,
        ...(options ?? {})
      })
    },

    readCommit(projectId, commitId) {
      return client.call<CommitRecord>('history.get', { id: projectId, commitId })
    },

    listBranches: (projectId) => client.call<HistoryBranch[]>('branches.list', { id: projectId }),

    createBranch: (projectId, input: BranchInput) =>
      client.call<HistoryBranch>('branches.create', { id: projectId, input }),

    updateBranch: (projectId, branchId, patch: BranchPatch) =>
      client.call<HistoryBranch>('branches.update', { id: projectId, branchId, patch }),

    async deleteBranch(projectId, branchId) {
      await client.call('branches.delete', { id: projectId, branchId })
    },

    switchBranch: (projectId, branchId) =>
      client.call<CommitResult>('branches.switch', { id: projectId, branchId }),

    async readSearchCache(projectId) {
      const record = await client.call<SearchCacheRecord | null>('searchCache.read', {
        id: projectId
      })
      return record ?? undefined
    },

    async writeSearchCache(record) {
      await client.call('searchCache.write', { record })
    },

    listBackups: () => client.call<BackupList>('backups.list', {}),

    createBackup: (label) => client.call<BackupEntry>('backups.create', label ? { label } : {}),

    async deleteBackup(id) {
      await client.call('backups.delete', { id })
    },

    async restoreBackup(id) {
      await client.call('backups.restore', { id })
    },

    listSnapshots: (projectId) => client.call<SnapshotMeta[]>('snapshots.list', { id: projectId }),

    createSnapshot: (projectId, label) =>
      client.call<SnapshotMeta>('snapshots.create', {
        id: projectId,
        ...(label ? { label } : {})
      }),

    readSnapshot: (projectId, snapshotId) =>
      client.call<Project>('snapshots.get', { id: projectId, snapshotId }),

    restoreSnapshot: (projectId, snapshotId) =>
      client.call<CommitResult>('snapshots.restore', { id: projectId, snapshotId }),

    async putAsset(projectId, file) {
      const bytes = new Uint8Array(await file.arrayBuffer())
      return client.upload<AssetMeta>(
        'assets.upload',
        {
          projectId,
          name: file.name,
          mime: file.type || 'application/octet-stream'
        },
        bytes
      )
    },

    async assetUrl(projectId, assetId) {
      const key = `${projectId}:${assetId}`
      const cached = objectUrls.get(key)
      if (cached) return cached
      const downloaded = await client.download('assets.download', { projectId, assetId })
      const url = URL.createObjectURL(downloaded.blob)
      objectUrls.set(key, url)
      return url
    },

    async deleteAsset(projectId, assetId) {
      await client.call('assets.delete', { projectId, assetId })
      const key = `${projectId}:${assetId}`
      const cached = objectUrls.get(key)
      if (cached) {
        URL.revokeObjectURL(cached)
        objectUrls.delete(key)
      }
    },

    async getUsage() {
      return { bytes: 0 }
    },

    async exportProject(projectId: string, format: ExportFormat): Promise<ExportResult> {
      const downloaded = await client.download('export.download', { projectId, format })
      return { blob: downloaded.blob, filename: downloaded.filename }
    },

    async importProject(file: File, overwrite: boolean): Promise<ImportResult> {
      const isJson = file.name.toLowerCase().endsWith('.json')
      let projectId: string | undefined
      let project: Project | undefined

      if (isJson) {
        const raw = JSON.parse(await file.text()) as unknown
        const result = validateProject(migrateProject(raw))
        if (!result.ok || !result.project) {
          throw new RepositoryError('工程数据校验失败', 'invalid_import')
        }
        project = result.project
        projectId = project.id
      } else {
        const bytes = new Uint8Array(await file.arrayBuffer())
        try {
          projectId = fromOce(bytes).project.id
        } catch {
          throw new RepositoryError('无法解析 .oce 工程包', 'invalid_import')
        }
      }

      const existing = (await repository.listProjects()).find((meta) => meta.id === projectId)
      if (existing && !overwrite) {
        throw new RepositoryError(
          `工程「${existing.name}」已存在，请选择覆盖导入`,
          'project_exists'
        )
      }

      if (isJson && project) {
        if (existing) {
          throw new RepositoryError(
            '覆盖已有工程需要使用 .oce 工程包（JSON 不包含资产）',
            'unsupported_overwrite'
          )
        }
        const meta = await client.call<ProjectMeta>('projects.create', { project })
        return { meta, overwritten: false }
      }

      const bytes = new Uint8Array(await file.arrayBuffer())
      const meta = await client.upload<ProjectMeta>(
        'import.upload',
        { projectId: projectId as string, overwrite },
        bytes
      )
      return { meta, overwritten: overwrite && Boolean(existing) }
    },

    async testConnection(): Promise<ServerInfo> {
      return client.connect()
    },

    async reconnect(): Promise<ServerInfo> {
      return client.reconnect ? client.reconnect() : client.connect()
    },

    onConnectionStateChange(listener) {
      return client.onStateChange(listener)
    },

    dispose() {
      for (const url of objectUrls.values()) URL.revokeObjectURL(url)
      objectUrls.clear()
      client.close()
    }
  }

  return repository
}
