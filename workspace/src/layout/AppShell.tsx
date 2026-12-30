import { useEffect, useMemo, useState } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate, useParams } from 'react-router-dom'
import { cycleTheme, THEME_LABELS, useAppStore } from '../app/store'
import { useContentStore } from '../app/contentStore'
import { getWorkspaceHost } from '../host'
import { CommandPalette } from '../components/CommandPalette'
import { DataCheckGate } from '../components/DataCheckDialog'
import { ConflictDialog } from '../components/ConflictDialog'
import { ArticleConflictDialog } from '../components/ArticleConflictDialog'
import { Badge, Icon, IconButton, cn } from '../components/ui'
import { useProblemsStore, visibleProblems } from '../app/problemsStore'
import { CLIENT_VERSION } from '../lib/appVersion'
import { useNavItems, type NavGroup, type NavItem } from '../ui/registry'
import { hasAnyAdminPermission } from '../data/admin'
import { ProjectMembersDialog } from '../components/ProjectMembersDialog'

function SaveIndicator() {
  const saveState = useAppStore((state) => state.saveState)
  const saveError = useAppStore((state) => state.saveError)
  const flush = useAppStore((state) => state.flush)
  const lastSavedAt = useAppStore((state) => state.lastSavedAt)
  const contentArticle = useContentStore((state) => state.activeArticle)
  const commitActive = useContentStore((state) => state.commitActive)

  const contentState = contentArticle?.saveState
  const effective = contentState && contentState !== 'saved' ? contentState : saveState
  const label =
    effective === 'saving'
      ? '保存中…'
      : effective === 'dirty'
        ? contentArticle ? '文章有未保存修改' : '有未保存修改'
        : effective === 'error'
          ? '保存失败'
          : lastSavedAt
            ? `已存本机 ${new Date(lastSavedAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}`
            : '已存本机'

  const tone =
    effective === 'error' ? 'danger' : effective === 'dirty' || effective === 'saving' ? 'warning' : 'success'

  return (
    <button
      type="button"
      onClick={() => {
        if (contentArticle && (contentState === 'dirty' || contentState === 'error')) void commitActive()
        else if (saveState === 'dirty' || saveState === 'error') void flush()
      }}
      title={contentArticle?.error ?? saveError ?? '点击立即保存到本机（Ctrl/⌘ + S）'}
      className="hidden items-center gap-1 sm:flex"
    >
      <Badge tone={tone}>
        <span
          className={cn(
            'mr-1 inline-block h-1.5 w-1.5 rounded-full',
            effective === 'error'
              ? 'bg-danger'
              : effective === 'saved' || effective === 'idle'
                ? 'bg-success'
                : 'bg-warning'
          )}
        />
        {label}
      </Badge>
    </button>
  )
}

function PushIndicator() {
  const connection = useAppStore((state) => state.connection)
  const syncState = useAppStore((state) => state.syncState)
  const pendingCount = useAppStore((state) => state.pendingCount)
  const lastPushedAt = useAppStore((state) => state.lastPushedAt)
  const autoPush = useAppStore((state) => state.syncSettings.autoPush)
  const push = useAppStore((state) => state.push)

  if (connection.mode === 'local') return null

  const label =
    syncState === 'pushing'
      ? '推送中…'
      : syncState === 'conflict'
        ? '推送冲突'
        : syncState === 'offline'
          ? `离线 · 待推送 ${pendingCount}`
          : syncState === 'error'
            ? '推送失败'
            : syncState === 'pending'
              ? `待推送 ${pendingCount}`
              : lastPushedAt
                ? `已推送 ${new Date(lastPushedAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}`
                : '已推送'

  const tone =
    syncState === 'conflict' || syncState === 'error' || syncState === 'offline'
      ? 'danger'
      : syncState === 'pending' || syncState === 'pushing'
        ? 'warning'
        : 'success'

  const dot =
    syncState === 'conflict' || syncState === 'error' || syncState === 'offline'
      ? 'bg-danger'
      : syncState === 'pending' || syncState === 'pushing'
        ? 'bg-warning'
        : 'bg-success'

  return (
    <button
      type="button"
      onClick={() => {
        if (syncState === 'pending' || syncState === 'offline' || syncState === 'error') {
          void push('manual-push')
        }
      }}
      title={
        syncState === 'conflict'
          ? '存在同步冲突，请先处理'
          : autoPush
            ? '已开启自动推送，点击可立即推送（Ctrl/⌘ + Shift + S）'
            : '点击推送到服务器（Ctrl/⌘ + Shift + S）'
      }
      className="hidden items-center gap-1 sm:flex"
    >
      <Badge tone={tone}>
        <span className={cn('mr-1 inline-block h-1.5 w-1.5 rounded-full', dot)} />
        {label}
      </Badge>
    </button>
  )
}

function ConnectionIndicator() {
  const connection = useAppStore((state) => state.connection)
  const status = useAppStore((state) => state.connectionStatus)
  const issue = useAppStore((state) => state.connectionIssue)
  const reconnectNow = useAppStore((state) => state.reconnectNow)
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    if (status?.state !== 'reconnecting') return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [status?.state, status?.attempt])

  if (connection.mode === 'local') return null
  if (!status || status.state === 'connected') return null

  if (status.state === 'reconnecting') {
    const seconds = status.nextRetryAt
      ? Math.max(0, Math.ceil((status.nextRetryAt - now) / 1000))
      : 0
    return (
      <button
        type="button"
        onClick={() => void reconnectNow().catch(() => undefined)}
        title="点击立即重试，不必等退避"
        className="flex items-center gap-1"
      >
        <Badge tone="warning">
          <span className="mr-1 inline-block h-1.5 w-1.5 rounded-full bg-warning" />
          重连 {status.attempt}/{status.maxAttempts} · {seconds}s
        </Badge>
      </button>
    )
  }

  return (
    <button
      type="button"
      onClick={() => void reconnectNow().catch(() => undefined)}
      title={issue ? `${issue.title}：${issue.detail} ${issue.hint}` : '连接已断开，点击重试'}
      className="flex items-center gap-1"
    >
      <Badge tone="danger">
        <span className="mr-1 inline-block h-1.5 w-1.5 rounded-full bg-danger" />
        连接已断开
      </Badge>
    </button>
  )
}

const NAV_GROUPS: ReadonlyArray<{ key: NavGroup; label: string }> = [
  { key: 'create', label: '创作' },
  { key: 'data', label: '资料' },
  { key: 'manage', label: '维护' },
  { key: 'mod', label: '模组' }
]

const NAV_COLLAPSE_KEY = 'oceditor.nav.collapsed.v1'
const DEFAULT_COLLAPSED_NAV: NavGroup[] = ['data', 'manage', 'mod']

function loadCollapsedNav(): NavGroup[] {
  try {
    const raw = localStorage.getItem(NAV_COLLAPSE_KEY)
    if (!raw) return [...DEFAULT_COLLAPSED_NAV]
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return [...DEFAULT_COLLAPSED_NAV]
    return parsed.filter((item): item is NavGroup => NAV_GROUPS.some((group) => group.key === item))
  } catch {
    return [...DEFAULT_COLLAPSED_NAV]
  }
}

function saveCollapsedNav(list: NavGroup[]): void {
  try {
    localStorage.setItem(NAV_COLLAPSE_KEY, JSON.stringify(list))
  } catch {
    // localStorage 不可用时仅保留内存态
  }
}

export function AppShell() {
  const { pid } = useParams<{ pid: string }>()
  const navigate = useNavigate()
  const location = useLocation()
  const project = useAppStore((state) => state.project)
  const projectLoading = useAppStore((state) => state.projectLoading)
  const openProject = useAppStore((state) => state.openProject)
  const connection = useAppStore((state) => state.connection)
  const serverInfo = useAppStore((state) => state.serverInfo)
  const toasts = useAppStore((state) => state.toasts)
  const dismissToast = useAppStore((state) => state.dismissToast)
  const theme = useAppStore((state) => state.theme)
  const setTheme = useAppStore((state) => state.setTheme)
  const flush = useAppStore((state) => state.flush)
  const navItems = useNavItems()
  const sidebarOpen = useAppStore((state) => state.sidebarOpen)
  const setSidebarOpen = useAppStore((state) => state.setSidebarOpen)
  const repo = useAppStore((state) => state.repo)
  const projectAccess = useAppStore((state) => state.projectAccess)

  const [paletteOpen, setPaletteOpen] = useState(false)
  const [membersOpen, setMembersOpen] = useState(false)
  const [collapsedNav, setCollapsedNav] = useState<NavGroup[]>(() => loadCollapsedNav())
  const toggleNavGroup = (group: NavGroup) => {
    setCollapsedNav((prev) => {
      const next = prev.includes(group) ? prev.filter((item) => item !== group) : [...prev, group]
      saveCollapsedNav(next)
      return next
    })
  }

  useEffect(() => {
    if (pid && project?.id !== pid && !projectLoading) {
      void openProject(pid).catch(() => navigate('/'))
    }
  }, [pid, project?.id, projectLoading, openProject, navigate])

  useEffect(() => {
    if (!pid) return
    const content = useContentStore.getState()
    if (content.projectId !== pid || !content.shell) {
      void content.openProject(pid)
    }
  }, [pid])

  useEffect(() => {
    setSidebarOpen(false)
  }, [location.pathname, setSidebarOpen])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const meta = event.metaKey || event.ctrlKey
      if (meta && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        setPaletteOpen((open) => !open)
      }
      if (meta && event.key.toLowerCase() === 's') {
        event.preventDefault()
        if (event.shiftKey) void useAppStore.getState().push('manual-push')
        else {
          const contentState = useContentStore.getState()
          if (contentState.activeArticle) void contentState.commitActive()
          else void flush()
        }
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [flush])

  const currentProjectId = project?.id ?? pid
  const isNavActive = (item: NavItem): boolean => {
    if (!currentProjectId) return false
    const base = `/p/${currentProjectId}/${item.path}`
    return item.path === 'works'
      ? location.pathname === base || location.pathname === `${base}/`
      : location.pathname === base || location.pathname.startsWith(`${base}/`)
  }
  const problemItems = useProblemsStore((state) => state.items)
  const ignoredProblems = useProblemsStore((state) => state.ignored)
  const problemCount = useMemo(
    () => visibleProblems(problemItems, currentProjectId).filter((item) => !ignoredProblems[item.id]).length,
    [problemItems, ignoredProblems, currentProjectId]
  )

  return (
    <div className="flex min-h-screen bg-bg text-ink">
      {sidebarOpen ? (
        <button
          type="button"
          aria-label="关闭导航"
          className="fixed inset-0 z-20 bg-overlay/40 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      ) : null}

      <aside
        className={cn(
          'fixed inset-y-0 left-0 z-30 flex w-60 flex-col border-r border-line bg-surface transition-transform lg:static lg:translate-x-0',
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        )}
      >
        <div className="flex h-14 items-center gap-2 border-b border-line px-4">
          <Link to="/" className="flex min-w-0 items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-md bg-accent text-sm font-semibold text-on-accent">
              O
            </span>
            <span className="min-w-0">
              <span className="block text-sm font-semibold leading-tight">OCEditor</span>
              <span className="block truncate text-[11px] leading-tight text-muted">
                {project?.name ?? '原创角色工作台'}
              </span>
            </span>
          </Link>
        </div>

        <nav className="flex-1 space-y-1 overflow-auto p-2">
          {currentProjectId ? (
            NAV_GROUPS.map((group) => {
              const items = navItems.filter((item) => item.group === group.key)
              if (items.length === 0) return null
              const expanded = !collapsedNav.includes(group.key) || items.some((item) => isNavActive(item))
              return (
                <div key={group.key}>
                  <button
                    type="button"
                    onClick={() => toggleNavGroup(group.key)}
                    aria-expanded={expanded}
                    className="flex w-full items-center gap-1.5 rounded-md px-3 py-1.5 text-[11px] font-medium text-muted transition hover:bg-raised hover:text-ink"
                  >
                    <span className={cn('transition-transform', expanded && 'rotate-90')}>
                      <Icon name="chevronRight" size={12} />
                    </span>
                    {group.label}
                    <span className="ml-auto text-[10px] text-muted">{items.length}</span>
                  </button>
                  {expanded ? (
                    <div className="space-y-0.5">
                      {items.map((item) => {
                        const base = `/p/${currentProjectId}/${item.path}`
                        const isActive = isNavActive(item)
                        return (
                          <NavLink
                            key={item.path}
                            to={base}
                            className={cn('nav-item', isActive && 'nav-item-active')}
                          >
                            <Icon name={item.icon} />
                            {item.label}
                            {item.path === 'problems' && problemCount > 0 ? (
                              <Badge tone="warning">{problemCount}</Badge>
                            ) : null}
                          </NavLink>
                        )
                      })}
                    </div>
                  ) : null}
                </div>
              )
            })
          ) : (
            <p className="px-3 py-6 text-xs leading-relaxed text-muted">打开一个工程后，这里会显示工作区导航。</p>
          )}
        </nav>

        <div className="space-y-2 border-t border-line p-3">
          <div className="flex items-center justify-between">
            <span className="truncate text-[11px] text-muted" title={connection.mode === 'remote' ? connection.url : 'IndexedDB'}>
              {connection.mode === 'remote'
                ? `${getWorkspaceHost().connectionLabel} · ${connection.url}`
                : '本地 · IndexedDB'}
            </span>
            <IconButton
              label={`主题：${THEME_LABELS[theme]}（点击切换）`}
              onClick={() => setTheme(cycleTheme(theme))}
            >
              <Icon name={theme === 'light' ? 'sun' : theme === 'dark' ? 'moon' : 'settings'} />
            </IconButton>
          </div>
          <p className="font-mono text-[11px] text-muted" title={`客户端版本 v${CLIENT_VERSION}`}>
            v{CLIENT_VERSION}
          </p>
          {hasAnyAdminPermission(serverInfo?.identity) ? (
            <Link to="/admin" className="nav-item">
              <Icon name="globe" />
              服务器管理
            </Link>
          ) : null}
          <Link to="/settings" className="nav-item">
            <Icon name="settings" />
            全局设置
          </Link>
          <Link to="/logs" className="nav-item">
            <Icon name="list" />
            日志
          </Link>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-10 flex h-14 items-center gap-2 border-b border-line bg-surface/90 px-3 backdrop-blur lg:px-6">
          <IconButton label="打开导航" onClick={() => setSidebarOpen(true)}>
            <span className="lg:hidden">
              <Icon name="menu" />
            </span>
          </IconButton>
          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            className="flex h-8 min-w-0 flex-1 items-center gap-2 rounded-md border border-line bg-bg px-2.5 text-xs text-muted transition hover:border-accent/40 sm:max-w-sm"
          >
            <Icon name="search" size={14} />
            <span className="truncate">搜索角色、条目、章节…</span>
            <span className="ml-auto hidden rounded border border-line px-1 text-[10px] sm:inline">Ctrl K</span>
          </button>
          <div className="ml-auto flex items-center gap-2">
            {projectAccess === 'read' ? <Badge tone="warning">只读</Badge> : null}
            <SaveIndicator />
            <ConnectionIndicator />
            <PushIndicator />
            {project && repo.mode === 'remote' && repo.members &&
            (projectAccess === 'owner' || hasAnyAdminPermission(serverInfo?.identity)) ? (
              <IconButton label="工程成员" onClick={() => setMembersOpen(true)}>
                <Icon name="users" />
              </IconButton>
            ) : null}
            {project ? (
              <IconButton label="导出工程" onClick={() => void useAppStore.getState().exportProject('oce')}>
                <Icon name="download" />
              </IconButton>
            ) : null}
          </div>
        </header>

        <main className="min-w-0 flex-1 px-4 py-5 lg:px-8 lg:py-7">
          <Outlet />
        </main>
      </div>

      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} />
      {project ? (
        <ProjectMembersDialog
          open={membersOpen}
          onOpenChange={setMembersOpen}
          projectId={project.id}
        />
      ) : null}
      <DataCheckGate />
      <ConflictDialog />
      <ArticleConflictDialog />

      <div className="pointer-events-none fixed bottom-4 right-4 z-50 flex w-80 flex-col gap-2">
        {toasts.map((toast) => (
          <button
            key={toast.id}
            type="button"
            onClick={() => dismissToast(toast.id)}
            className={cn(
              'pointer-events-auto rounded-lg border px-3 py-2 text-left text-xs shadow-lg transition',
              toast.tone === 'error'
                ? 'border-danger/30 bg-danger-soft text-danger'
                : toast.tone === 'success'
                  ? 'border-success/30 bg-success-soft text-success'
                  : 'border-line bg-surface text-ink'
            )}
          >
            {toast.text}
          </button>
        ))}
      </div>
    </div>
  )
}
