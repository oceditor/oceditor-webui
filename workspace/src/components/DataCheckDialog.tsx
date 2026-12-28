import { useEffect, useMemo, useRef, useState } from 'react'
import { useAppStore } from '../app/store'
import { publishDataCheckProblems } from '../app/problemPublishers'
import { useProblemsStore } from '../app/problemsStore'
import { ProblemsPanel } from './ProblemsPanel'
import { Badge, Button, Modal } from './ui'

/**
 * 打开工程数秒后执行一次数据检查；结果统一写入问题清单（不再只存在弹窗局部状态）。
 * 仅当存在可安全修复项或错误级问题时自动弹出提示，其余问题留在「未解决的问题」标签页。
 */
export function DataCheckGate() {
  const project = useAppStore((state) => state.project)
  const applyRepair = useAppStore((state) => state.applyRepair)
  const toast = useAppStore((state) => state.toast)
  const items = useProblemsStore((state) => state.items)
  const ignored = useProblemsStore((state) => state.ignored)
  const [open, setOpen] = useState(false)
  const checkedRef = useRef<string | null>(null)
  const projectId = project?.id ?? null

  useEffect(() => {
    if (!project || !projectId) return
    if (checkedRef.current === projectId) return
    checkedRef.current = projectId
    const timer = window.setTimeout(() => {
      const published = publishDataCheckProblems(project)
      if (published.length === 0) return
      const hasSafe = published.some((item) => item.safe)
      const hasBlocking = published.some((item) => item.severity === 'error')
      if (hasSafe || hasBlocking) setOpen(true)
    }, 4000)
    return () => window.clearTimeout(timer)
    // 仅在切换工程时检查一次
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId])

  const projectItems = useMemo(
    () =>
      items.filter(
        (item) =>
          item.source === 'data-check' &&
          (projectId === null || item.projectId === projectId) &&
          !ignored[item.id]
      ),
    [items, ignored, projectId]
  )
  const safeCount = projectItems.filter((item) => item.safe).length
  const riskyCount = projectItems.length - safeCount

  const handleRepair = () => {
    const result = applyRepair(true)
    const current = useAppStore.getState().project
    if (current) publishDataCheckProblems(current)
    if (!result) return
    if (result.fixed === 0) {
      toast('没有可自动修复的安全项', 'info')
      return
    }
    toast(`已修复 ${result.fixed} 项数据问题`, 'success')
    if (result.remaining === 0) setOpen(false)
  }

  if (projectId === null) return null

  return (
    <Modal
      open={open}
      onOpenChange={setOpen}
      title="数据检查"
      description="打开工程后发现以下需要处理的问题。安全项可自动修复，其余问题可点「定位」去修改；关闭后仍可在「未解决的问题」里继续处理。"
      wide
      footer={
        <>
          <Button onClick={() => setOpen(false)}>稍后处理</Button>
          {safeCount > 0 ? (
            <Button variant="primary" onClick={handleRepair}>
              自动修复安全项
            </Button>
          ) : null}
        </>
      }
    >
      <div className="mb-3 flex flex-wrap items-center gap-2 text-xs">
        <Badge tone="warning">共 {projectItems.length} 项</Badge>
        <Badge tone="danger">可安全修复 {safeCount}</Badge>
        {riskyCount > 0 ? <Badge tone="neutral">需人工确认 {riskyCount}</Badge> : null}
      </div>
      <ProblemsPanel sources={['data-check']} compact onLocate={() => setOpen(false)} />
    </Modal>
  )
}
