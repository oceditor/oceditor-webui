import { useEffect, useMemo, useState } from 'react'
import { useAppStore } from '../app/store'
import {
  RECORD_PATH,
  choiceKey,
  countUnresolved,
  resolveFieldSide,
  type ConflictField,
  type ConflictItem,
  type MergeSide
} from '../app/conflictMerge'
import { Button, Modal, cn } from './ui'

const STEP_TITLES: Record<1 | 2 | 3, string> = {
  1: '同步冲突',
  2: '逐字段选择保留哪一份',
  3: '确认合并结果'
}

const ACTION_TEXT: Record<ConflictItem['action'], string> = {
  added: '新增 / 缺失',
  removed: '删除相关',
  modified: '内容修改'
}

function SideValue({ value, changed, active }: { value?: string; changed: boolean; active: boolean }) {
  return (
    <div
      className={cn(
        'min-w-0 break-all rounded-md border px-2 py-1.5 text-[11px] leading-relaxed',
        active ? 'border-accent/50 bg-accent-soft/40 text-ink' : 'border-line bg-surface text-muted',
        !changed && 'opacity-70'
      )}
      title={value ?? ''}
    >
      {value ? value : <span className="italic text-muted">（空）</span>}
      {!changed ? <span className="ml-1 text-[10px] text-muted">· 未改动</span> : null}
    </div>
  )
}

function FieldChooser({
  item,
  field,
  side,
  onChoose
}: {
  item: ConflictItem
  field: ConflictField
  side: MergeSide | null
  onChoose: (side: MergeSide) => void
}) {
  const conflictField = field.localChanged && field.remoteChanged
  return (
    <div
      className={cn(
        'rounded-lg border px-2.5 py-2',
        conflictField && side === null ? 'border-warning/60 bg-warning-soft/20' : 'border-line'
      )}
    >
      <div className="mb-1.5 flex flex-wrap items-center gap-2 text-xs">
        <span className="font-medium text-ink">{field.label}</span>
        {field.path === RECORD_PATH ? <span className="text-[10px] text-muted">整条记录</span> : null}
        {conflictField ? (
          <span className="rounded bg-warning-soft px-1.5 py-0.5 text-[10px] text-warning">双方都改过，请选择</span>
        ) : (
          <span className="text-[10px] text-muted">
            已自动采用{field.localChanged ? '本地' : '远端'}
          </span>
        )}
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        <div className="space-y-1">
          <p className="text-[10px] font-medium text-muted">本地这项改了什么</p>
          <SideValue value={field.local} changed={field.localChanged} active={side === 'local'} />
          <Button
            size="sm"
            variant={side === 'local' ? 'primary' : 'outline'}
            onClick={() => onChoose('local')}
          >
            保留本地
          </Button>
        </div>
        <div className="space-y-1">
          <p className="text-[10px] font-medium text-muted">远端这项改了什么</p>
          <SideValue value={field.remote} changed={field.remoteChanged} active={side === 'remote'} />
          <Button
            size="sm"
            variant={side === 'remote' ? 'primary' : 'outline'}
            onClick={() => onChoose('remote')}
          >
            采用远端
          </Button>
        </div>
      </div>
      <p className="mt-1.5 text-[10px] text-muted">修改前（基线）：{field.base?.trim() ? field.base : '（无）'}</p>
      <span className="sr-only">{item.id}</span>
    </div>
  )
}

export function ConflictDialog() {
  const conflict = useAppStore((state) => state.conflict)
  const project = useAppStore((state) => state.project)
  const applyConflictResolution = useAppStore((state) => state.applyConflictResolution)
  const dismissConflict = useAppStore((state) => state.dismissConflict)
  const retryConflict = useAppStore((state) => state.retryConflict)
  const [step, setStep] = useState<1 | 2 | 3>(1)
  const [choices, setChoices] = useState<Record<string, MergeSide>>({})
  const [busy, setBusy] = useState(false)

  const plan = conflict?.plan
  const resetKey = conflict
    ? `${conflict.remoteRevision}:${plan?.items.length ?? 0}:${conflict.remoteLoadError ?? ''}`
    : ''

  useEffect(() => {
    setStep(1)
    setChoices({})
    setBusy(false)
  }, [resetKey])

  const unresolved = useMemo(() => (plan ? countUnresolved(plan, choices) : 0), [plan, choices])

  const summary = useMemo(() => {
    let local = 0
    let remote = 0
    if (plan) {
      for (const item of plan.items) {
        for (const field of item.fields) {
          if (resolveFieldSide(field, item.id, choices) === 'local') local += 1
          else remote += 1
        }
      }
    }
    return { local, remote }
  }, [plan, choices])

  const choose = (item: ConflictItem, field: ConflictField, side: MergeSide) => {
    setChoices((prev) => ({ ...prev, [choiceKey(item.id, field.path)]: side }))
  }

  const chooseAll = (side: MergeSide) => {
    if (!plan) return
    const next: Record<string, MergeSide> = {}
    for (const item of plan.items) {
      for (const field of item.fields) next[choiceKey(item.id, field.path)] = side
    }
    setChoices(next)
  }

  const handleSubmit = async () => {
    if (!plan || unresolved > 0) return
    setBusy(true)
    try {
      await applyConflictResolution(choices)
    } finally {
      setBusy(false)
    }
  }

  const loadingPlan = Boolean(conflict) && !plan && !conflict?.remoteLoadError

  let footer
  if (loadingPlan) {
    footer = (
      <Button size="sm" onClick={dismissConflict}>
        稍后处理
      </Button>
    )
  } else if (conflict?.remoteLoadError) {
    footer = (
      <>
        <Button size="sm" onClick={dismissConflict}>
          稍后处理
        </Button>
        <Button size="sm" variant="primary" onClick={() => void retryConflict()}>
          重试载入远端
        </Button>
      </>
    )
  } else if (step === 1) {
    footer = (
      <>
        <Button size="sm" onClick={dismissConflict}>
          稍后处理
        </Button>
        <Button size="sm" variant="primary" onClick={() => setStep(2)}>
          下一步：选择保留内容
        </Button>
      </>
    )
  } else if (step === 2) {
    footer = (
      <>
        <Button size="sm" onClick={() => setStep(1)}>
          上一步
        </Button>
        <Button
          size="sm"
          variant="primary"
          disabled={unresolved > 0}
          title={unresolved > 0 ? `还有 ${unresolved} 处需要选择` : undefined}
          onClick={() => setStep(3)}
        >
          {unresolved > 0 ? `还有 ${unresolved} 处待选择` : '下一步：确认'}
        </Button>
      </>
    )
  } else {
    footer = (
      <>
        <Button size="sm" disabled={busy} onClick={() => setStep(2)}>
          上一步
        </Button>
        <Button size="sm" variant="primary" disabled={busy || unresolved > 0} onClick={() => void handleSubmit()}>
          {busy ? '正在合并并推送…' : '合并并推送'}
        </Button>
      </>
    )
  }

  const itemCount = plan?.items.length ?? 0

  return (
    <Modal
      open={conflict !== null}
      onOpenChange={(open) => {
        if (!open && !busy) dismissConflict()
      }}
      title={loadingPlan || conflict?.remoteLoadError ? '同步冲突' : STEP_TITLES[step]}
      description={
        loadingPlan
          ? '正在读取远端最新内容并比对差异…'
          : conflict?.remoteLoadError
            ? `暂时无法读取远端最新内容：${conflict.remoteLoadError}。可以稍后处理，或重试。`
            : step === 1
              ? '另一处修改先提交到了服务器，同时本地还有未推送的改动。接下来可以逐字段选择保留哪一份。'
              : step === 2
                ? '每一处差异都列出「本地改了什么」与「远端改了什么」，双方都改过的字段必须选择一个。'
                : '确认后将把合并结果推送并覆盖服务器；服务器上的旧版本仍可在版本历史中找到。'
      }
      wide
      footer={footer}
    >
      {loadingPlan ? (
        <p className="py-6 text-center text-xs text-muted">正在比对本地与远端的改动…</p>
      ) : conflict?.remoteLoadError ? (
        <p className="py-4 text-xs leading-relaxed text-muted">
          远端快照没有取到，无法做逐字段对比。可以点「重试载入远端」重新拉取，或先「稍后处理」，稍后在「未解决的问题」里继续。
        </p>
      ) : plan ? (
        step === 1 ? (
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-3 gap-2">
              <div className="rounded-lg border border-line px-3 py-3 text-center">
                <p className="text-lg font-semibold text-ink">{plan.localOnlyCount}</p>
                <p className="mt-0.5 text-[11px] text-muted">仅本地改动</p>
              </div>
              <div className="rounded-lg border border-line px-3 py-3 text-center">
                <p className="text-lg font-semibold text-ink">{plan.remoteOnlyCount}</p>
                <p className="mt-0.5 text-[11px] text-muted">仅远端改动</p>
              </div>
              <div className="rounded-lg border border-warning/50 bg-warning-soft/20 px-3 py-3 text-center">
                <p className="text-lg font-semibold text-warning">{plan.conflictCount}</p>
                <p className="mt-0.5 text-[11px] text-muted">双方都改过</p>
              </div>
            </div>
            <p className="leading-relaxed text-muted">
              本地还有未推送的修改（当前工程{project?.name ? `「${project.name}」` : ''}）；远端在本地之后又有{' '}
              {plan.items.length} 项变化需要确认。仅一侧改动的字段会自动采用改动的那一侧，只有双方都改过的字段需要你逐个选择。
            </p>
            {plan.items.length === 0 ? (
              <p className="text-muted">两侧内容实际上一致，直接确认即可。</p>
            ) : (
              <ul className="max-h-48 space-y-1 overflow-auto rounded-lg border border-line p-2">
                {plan.items.slice(0, 20).map((item) => (
                  <li key={item.id} className="flex items-center justify-between gap-2 rounded bg-raised/60 px-2 py-1">
                    <span className="truncate text-ink">{item.label}</span>
                    <span className="shrink-0 text-[10px] text-muted">
                      {item.bothChanged ? '有冲突字段' : ACTION_TEXT[item.action]}
                    </span>
                  </li>
                ))}
                {itemCount > 20 ? <li className="px-2 py-1 text-muted">还有 {itemCount - 20} 项…</li> : null}
              </ul>
            )}
          </div>
        ) : step === 2 ? (
          <div className="space-y-2">
            <div className="sticky top-0 z-10 flex flex-wrap items-center gap-2 bg-surface pb-2 text-xs">
              <Button size="sm" onClick={() => chooseAll('local')}>
                全部保留本地
              </Button>
              <Button size="sm" onClick={() => chooseAll('remote')}>
                全部采用远端
              </Button>
              <span className="ml-auto text-[11px] text-muted">
                本地 {summary.local} 项 · 远端 {summary.remote} 项
              </span>
            </div>
            <div className="max-h-[52vh] space-y-2 overflow-auto pr-1">
              {plan.items.length === 0 ? (
                <p className="py-4 text-center text-xs text-muted">两侧内容一致，无需选择。</p>
              ) : (
                plan.items.map((item) => (
                  <div key={item.id} className="rounded-lg border border-line px-2.5 py-2">
                    <div className="mb-1.5 flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-medium text-ink">{item.label}</span>
                      <span className="rounded bg-raised px-1.5 py-0.5 text-[10px] text-muted">
                        {ACTION_TEXT[item.action]}
                      </span>
                    </div>
                    <div className="space-y-1.5">
                      {item.fields.map((field) => (
                        <FieldChooser
                          key={field.path}
                          item={item}
                          field={field}
                          side={resolveFieldSide(field, item.id, choices)}
                          onChoose={(side) => choose(item, field, side)}
                        />
                      ))}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        ) : (
          <div className="space-y-2 text-xs">
            <dl className="grid grid-cols-2 gap-2 rounded-lg border border-line px-3 py-2">
              <div className="flex justify-between gap-2">
                <dt className="text-muted">保留本地</dt>
                <dd className="font-mono text-ink">{summary.local} 项</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-muted">采用远端</dt>
                <dd className="font-mono text-ink">{summary.remote} 项</dd>
              </div>
            </dl>
            <p className="leading-relaxed text-muted">
              合并结果包含远端的其他改动，以及你选择保留的本地改动。推送成功后本地与服务器将重新保持一致；如果服务器在你确认期间又写入了新改动，会再次弹出本向导。
            </p>
          </div>
        )
      ) : null}
    </Modal>
  )
}
