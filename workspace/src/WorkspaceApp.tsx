import { Suspense, lazy, useEffect, useState } from 'react'
import { HashRouter, Navigate, Route, Routes, useParams } from 'react-router-dom'
import { useAppStore } from './app/store'
import { useContentStore } from './app/contentStore'
import { AppShell } from './layout/AppShell'
import { VersionMismatchDialog } from './components/VersionMismatchDialog'
import { DialogHost } from './components/DialogHost'
import { LogErrorBoundary } from './log/LogErrorBoundary'
import { installGlobalErrorCapture } from './log/logger'
import { Spinner } from './components/ui'

const WelcomePage = lazy(() => import('./pages/Welcome').then((module) => ({ default: module.WelcomePage })))
const OverviewPage = lazy(() => import('./pages/Overview').then((module) => ({ default: module.OverviewPage })))
const WorksPage = lazy(() => import('./pages/Works').then((module) => ({ default: module.WorksPage })))
const WorkEditorPage = lazy(() => import('./pages/WorkEditor').then((module) => ({ default: module.WorkEditorPage })))
const ChartsPage = lazy(() => import('./pages/Charts').then((module) => ({ default: module.ChartsPage })))
const CharactersPage = lazy(() =>
  import('./pages/Characters').then((module) => ({ default: module.CharactersPage }))
)
const CharacterEditorPage = lazy(() =>
  import('./pages/Characters').then((module) => ({ default: module.CharacterEditorPage }))
)
const GraphPage = lazy(() => import('./pages/Graph').then((module) => ({ default: module.GraphPage })))
const TimelinePage = lazy(() => import('./pages/Timeline').then((module) => ({ default: module.TimelinePage })))
const MapsPage = lazy(() => import('./pages/Maps').then((module) => ({ default: module.MapsPage })))
const MapEditorPage = lazy(() => import('./pages/Maps').then((module) => ({ default: module.MapEditorPage })))
const AssetsPage = lazy(() => import('./pages/Assets').then((module) => ({ default: module.AssetsPage })))
const VersionsPage = lazy(() => import('./pages/Versions').then((module) => ({ default: module.VersionsPage })))
const TrashPage = lazy(() => import('./pages/Trash').then((module) => ({ default: module.TrashPage })))
const ProjectSettingsPage = lazy(() =>
  import('./pages/Settings').then((module) => ({ default: module.ProjectSettingsPage }))
)
const GlobalSettingsPage = lazy(() =>
  import('./pages/GlobalSettings').then((module) => ({ default: module.GlobalSettingsPage }))
)
const ProblemsPage = lazy(() => import('./pages/Problems').then((module) => ({ default: module.ProblemsPage })))
const LogsPage = lazy(() => import('./pages/Logs').then((module) => ({ default: module.LogsPage })))
const ModTabPage = lazy(() => import('./pages/ModTab').then((module) => ({ default: module.ModTabPage })))
const AdminPage = lazy(() => import('./pages/Admin').then((module) => ({ default: module.AdminPage })))

function LegacyRedirect({ kind, defaultWork }: { kind: 'worldEntry' | 'document'; defaultWork: string }) {
  const { pid, id } = useParams<{ pid: string; id: string }>()
  const [target, setTarget] = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    const repo = useAppStore.getState().repo
    const fallback = `/p/${pid}/works/${defaultWork}?unassigned=${kind}&focus=${id ?? ''}`
    if (!repo.content) {
      setTarget(fallback)
      return
    }
    void repo.content
      .locateArticle(pid!, kind, id!)
      .then((located) => {
        if (!alive) return
        setTarget(located ? `/p/${pid}/works/${located.workId}/${located.nodeId}` : fallback)
      })
      .catch(() => {
        if (alive) setTarget(fallback)
      })
    return () => {
      alive = false
    }
  }, [pid, id, kind, defaultWork])
  if (!target) return <Spinner label="正在定位文章…" />
  return <Navigate to={target} replace />
}

export function WorkspaceApp() {
  const ready = useAppStore((state) => state.ready)

  useEffect(() => {
    installGlobalErrorCapture()
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      const state = useAppStore.getState()
      const content = useContentStore.getState()
      const contentDirty =
        content.activeArticle?.saveState === 'dirty' ||
        content.activeArticle?.saveState === 'saving' ||
        Boolean(content.conflict)
      if (contentDirty || state.saveState === 'dirty' || state.saveState === 'error' || state.pendingCount > 0) {
        event.preventDefault()
        event.returnValue = ''
      }
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [])

  if (!ready) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-bg">
        <Spinner label="正在准备本地工作台…" />
      </div>
    )
  }

  return (
    <HashRouter>
      <Suspense fallback={<Spinner />}>
        <LogErrorBoundary>
        <Routes>
          <Route path="/" element={<WelcomePage />} />
          <Route path="/settings" element={<GlobalSettingsPage />} />
          <Route path="/logs" element={<LogsPage />} />
          <Route path="/admin" element={<AdminPage />} />
          <Route path="/p/:pid" element={<AppShell />}>
            <Route index element={<Navigate to="overview" replace />} />
            <Route path="overview" element={<OverviewPage />} />
            <Route path="works" element={<WorksPage />} />
            <Route path="works/:workId" element={<WorkEditorPage />} />
            <Route path="works/:workId/:nodeId" element={<WorkEditorPage />} />
            <Route path="charts" element={<ChartsPage />} />
            <Route path="characters" element={<CharactersPage />} />
            <Route path="characters/:id" element={<CharacterEditorPage />} />
            <Route path="world" element={<Navigate to="works/wrk_default_worldbook" replace />} />
            <Route
              path="world/:id"
              element={<LegacyRedirect kind="worldEntry" defaultWork="wrk_default_worldbook" />}
            />
            <Route path="graph" element={<GraphPage />} />
            <Route path="timeline" element={<TimelinePage />} />
            <Route path="maps" element={<MapsPage />} />
            <Route path="maps/:mid" element={<MapEditorPage />} />
            <Route path="write" element={<Navigate to="works/wrk_default_novel" replace />} />
            <Route path="write/:did" element={<LegacyRedirect kind="document" defaultWork="wrk_default_novel" />} />
            <Route path="assets" element={<AssetsPage />} />
            <Route path="versions" element={<VersionsPage />} />
            <Route path="trash" element={<TrashPage />} />
            <Route path="problems" element={<ProblemsPage />} />
            <Route path="settings" element={<ProjectSettingsPage />} />
            <Route path="mod/:modId/:tabId" element={<ModTabPage />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        </LogErrorBoundary>
        <VersionMismatchDialog />
        <DialogHost />
      </Suspense>
    </HashRouter>
  )
}
