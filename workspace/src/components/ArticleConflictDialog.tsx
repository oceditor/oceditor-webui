import { useEffect, useMemo, useState } from 'react'
import { ARTICLE_FIELD_LABELS, useContentStore, type ContentArticleKind } from '../app/contentStore'
import type { MergeSide } from '../app/conflictMerge'
import { Button, Modal, cn } from './ui'

const KIND_LABELS: Record<ContentArticleKind, string> = {
  document: '文章',
  worldEntry: '条目',
  currency: '货币',
  chart: '五维图'
}

interface ArticleField {
  key: string
  label: string
  base: string
  local: string
  remote: string
  localChanged: boolean
  remoteChanged: boolean
}

function sameJson(a: unknown, b: unknown): boolean {
  if (a === b) return true
  try {
    return JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
  } catch {
    return false
  }
}

function display(value: unknown): string {
  if (value === undefined || value === null) return ''
  if (typeof value === 'string') return value.length > 200 ? `${value.slice(0, 200)}…` : value
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  try {
    const text = JSON.stringify(value)
    return text.length > 200 ? `${text.slice(0, 200)}…` : text
  } catch {
    return String(value)
  }
}

/** 实体级冲突弹窗：按字段对比本地与远端各自的改动，逐字段选择后合并提交。 */
export function ArticleConflictDialog() {
  const conflict = useContentStore((state) => state.conflict)
  const active = useContentStore((state) => state.activeArticle)
  const fieldDefs = useContentStore((state) => state.shell?.settings.fieldDefs)
  const resolveArticleConflict = useContentStore((state) => state.resolveArticleConflict)
  const loadRemoteForConflict = useContentStore((state) => state.loadRemoteForConflict)
  const saveLocalAsNewArticle = useContentStore((state) => state.saveLocalAsNewArticle)
  const dismissConflict = useContentStore((state) => state.dismissConflict)

  const [step, setStep] = useState<1 | 2 | 3>(1)
  const [choices, setChoices] = useState<Record<string, MergeSide>>({})
  const [busy, setBusy] = useState(false)

  const resetKey = conflict
    ? `${conflict.kind}:${conflict.id}:${conflict.baseRevision}:${conflict.remoteEntity?.revision ?? 0}`
    : ''
  useEffect(() => {
    setStep(1)
    setChoices({})
    setBusy(false)
  }, [resetKey])

  const fields = useMemo<ArticleField[]>(() => {
    if (!conflict) return []
    if (!conflict.remoteEntity || !active) return []
    const baseRecord = active.entity as unknown as Record<string, unknown>
    const remoteRecord = conflict.remoteEntity as unknown as Record<string, unknown>
    const list: ArticleField[] = []
    for (const [key, localValue] of Object.entries(conflict.localFields)) {
      const baseValue = baseRecord[key]
      const remoteValue = remoteRecord[key]
      const localChanged = !sameJson(localValue, baseValue)
      const remoteChanged = !sameJson(remoteValue, baseValue)
      if (sameJson(localValue, remoteValue)) continue
      const label =
        ARTICLE_FIELD_LABELS[key] ?? fieldDefs?.find((def) => def.id === key)?.label ?? key
      list.push({
        key,
        label,
        base: display(baseValue),
        local: display(localValue),
        remote: display(remoteValue),
        localChanged,
        remoteChanged
      })
    }
    return list
  }, [conflict, active, fieldDefs])

  const conflictFields = fields.filter((field) => field.localChanged && field.remoteChanged)
  const unresolved = conflictFields.filter((field) => !choices[`article|${field.key}`]).length

  const summary = useMemo(() => {
    let local = 0
    let remote = 0
    for (const field of fields) {
      const side = choices[`article|${field.key}`] ?? (field.localChanged && !field.remoteChanged ? 'local' : field.localChanged && field.remoteChanged ? null : 'remote')
      if (side === 'local') local += 1
      else if (side === 'remote') remote += 1
    }
    return { local, remote }
  }, [fields, choices])

  if (!conflict) return null

  const title = `${KIND_LABELS[conflict.kind] ?? '内容'}版本冲突`
  const missingRemote = !conflict.remoteEntity || !active

  const handleSubmit = async () => {
    if (unresolved > 0) return
    setBusy(true)
    try {
      await resolveArticleConflict(choices)
    } finally {
      setBusy(false)
    }
  }

  const footer = missingRemote ? (
    <>
      <Button variant="ghost" onClick={() => dismissConflict()}>
        稍后处理
      </Button>
      <Button onClick={() => void loadRemoteForConflict(conflict.kind, conflict.id)}>载入远端</Button>
      <Button variant="primary" onClick={() => void saveLocalAsNewArticle()}>
        以本地另存为新条目
      </Button>
    </>
  ) : step === 1 ? (
    <>
      <Button size="sm" onClick={() => dismissConflict()}>
        稍后处理
      </Button>
      <Button size="sm" variant="primary" onClick={() => setStep(2)}>
        下一步：选择保留内容
      </Button>
    </>
  ) : step === 2 ? (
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
  ) : (
    <>
      <Button size="sm" disabled={busy} onClick={() => setStep(2)}>
        上一步
      </Button>
      <Button size="sm" variant="primary" disabled={busy || unresolved > 0} onClick={() => void handleSubmit()}>
        {busy ? '正在合并并提交…' : '合并并提交'}
      </Button>
    </>
  )

  return (
    <Modal
      open={Boolean(conflict)}
      onOpenChange={(open) => {
        if (!open && !busy) dismissConflict()
      }}
      title={missingRemote ? title : step === 1 ? title : step === 2 ? '逐字段选择保留哪一份' : '确认合并结果'}
      description={
        missingRemote
          ? `${conflict.message}。本地修改已保存在本机草稿，请选择处理方式，系统不会覆盖任一侧内容。`
          : step === 1
            ? '这份内容在你编辑期间被另一处更新了。本地修改仍保存在本机草稿里，可以逐字段决定保留哪一份。'
            : step === 2
              ? '双方都改过的字段必须选择一个；只有一侧改过的字段会自动采用改动的那一侧。'
              : '确认后将把合并结果写回数据源，不会丢失你选择保留的任一侧内容。'
      }
      wide
      footer={footer}
    >
      {missingRemote ? (
        <div className="space-y-2 text-xs text-muted">
          <p>
            目标：{KIND_LABELS[conflict.kind] ?? conflict.kind} / {conflict.id}
          </p>
          {conflict.remoteSummary ? <p>远端：{conflict.remoteSummary.summary}</p> : null}
          <p>未能读取远端完整内容，无法做逐字段对比；可尝试「载入远端」或「以本地另存为新条目」。</p>
          <details className="rounded-md border border-line bg-raised/60 px-2 py-1.5 text-[11px]">
            <summary className="cursor-pointer select-none">详情</summary>
            <pre className="mt-1.5 max-h-48 overflow-auto whitespace-pre-wrap break-all font-mono text-[11px] text-ink">
              {JSON.stringify(conflict.localFields, null, 2).slice(0, 4000)}
            </pre>
          </details>
        </div>
      ) : step === 1 ? (
        <div className="space-y-3 text-xs">
          <dl className="grid grid-cols-3 gap-2">
            <div className="rounded-lg border border-line px-3 py-3 text-center">
              <p className="text-lg font-semibold text-ink">{fields.filter((f) => f.localChanged && !f.remoteChanged).length}</p>
              <p className="mt-0.5 text-[11px] text-muted">仅本地改动</p>
            </div>
            <div className="rounded-lg border border-line px-3 py-3 text-center">
              <p className="text-lg font-semibold text-ink">{fields.filter((f) => !f.localChanged && f.remoteChanged).length}</p>
              <p className="mt-0.5 text-[11px] text-muted">仅远端改动</p>
            </div>
            <div className="rounded-lg border border-warning/50 bg-warning-soft/20 px-3 py-3 text-center">
              <p className="text-lg font-semibold text-warning">{conflictFields.length}</p>
              <p className="mt-0.5 text-[11px] text-muted">双方都改过</p>
            </div>
          </dl>
          <ul className="max-h-40 space-y-1 overflow-auto rounded-lg border border-line p-2">
            {fields.map((field) => (
              <li key={field.key} className="flex items-center justify-between gap-2 rounded bg-raised/60 px-2 py-1">
                <span className="truncate text-ink">{field.label}</span>
                <span className="shrink-0 text-[10px] text-muted">
                  {field.localChanged && field.remoteChanged ? '双方都改过' : field.localChanged ? '仅本地改动' : '仅远端改动'}
                </span>
              </li>
            ))}
            {fields.length === 0 ? <li className="px-2 py-1 text-muted">两侧内容一致，直接确认即可。</li> : null}
          </ul>
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-line bg-raised/40 px-2.5 py-2">
            <span className="text-[11px] text-muted">其他处理方式：</span>
            <Button size="sm" variant="ghost" onClick={() => void loadRemoteForConflict(conflict.kind, conflict.id)}>
              放弃本地修改，仅看远端
            </Button>
            <Button size="sm" variant="ghost" onClick={() => void saveLocalAsNewArticle()}>
              以本地另存为新条目
            </Button>
          </div>
          <details className="rounded-md border border-line bg-raised/60 px-2 py-1.5 text-[11px] text-muted">
            <summary className="cursor-pointer select-none">详情（本地未提交内容的原始数据）</summary>
            <pre className="mt-1.5 max-h-48 overflow-auto whitespace-pre-wrap break-all font-mono text-[11px] text-ink">
              {JSON.stringify(conflict.localFields, null, 2).slice(0, 4000)}
            </pre>
          </details>
        </div>
      ) : step === 2 ? (
        <div className="space-y-2">
          <div className="max-h-[52vh] space-y-2 overflow-auto pr-1">
            {fields.length === 0 ? (
              <p className="py-4 text-center text-xs text-muted">两侧内容一致，无需选择。</p>
            ) : (
              fields.map((field) => {
                const both = field.localChanged && field.remoteChanged
                const side: MergeSide | null =
                  choices[`article|${field.key}`] ?? (both ? null : field.localChanged ? 'local' : 'remote')
                return (
                  <div
                    key={field.key}
                    className={cn(
                      'rounded-lg border px-2.5 py-2',
                      both && side === null ? 'border-warning/60 bg-warning-soft/20' : 'border-line'
                    )}
                  >
                    <div className="mb-1.5 flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-medium text-ink">{field.label}</span>
                      {both ? (
                        <span className="rounded bg-warning-soft px-1.5 py-0.5 text-[10px] text-warning">双方都改过，请选择</span>
                      ) : (
                        <span className="text-[10px] text-muted">已自动采用{field.localChanged ? '本地' : '远端'}</span>
                      )}
                    </div>
                    <div className="grid gap-2 sm:grid-cols-2">
                      <div className="space-y-1">
                        <p className="text-[10px] font-medium text-muted">本地这项改了什么</p>
                        <div
                          className={cn(
                            'min-w-0 break-all rounded-md border px-2 py-1.5 text-[11px] leading-relaxed',
                            side === 'local' ? 'border-accent/50 bg-accent-soft/40 text-ink' : 'border-line bg-surface text-muted',
                            !field.localChanged && 'opacity-70'
                          )}
                        >
                          {field.local || '（空）'}
                          {!field.localChanged ? <span className="ml-1 text-[10px]">· 未改动</span> : null}
                        </div>
                        <Button
                          size="sm"
                          variant={side === 'local' ? 'primary' : 'outline'}
                          onClick={() => setChoices((prev) => ({ ...prev, [`article|${field.key}`]: 'local' }))}
                        >
                          保留本地
                        </Button>
                      </div>
                      <div className="space-y-1">
                        <p className="text-[10px] font-medium text-muted">远端这项改了什么</p>
                        <div
                          className={cn(
                            'min-w-0 break-all rounded-md border px-2 py-1.5 text-[11px] leading-relaxed',
                            side === 'remote' ? 'border-accent/50 bg-accent-soft/40 text-ink' : 'border-line bg-surface text-muted',
                            !field.remoteChanged && 'opacity-70'
                          )}
                        >
                          {field.remote || '（空）'}
                          {!field.remoteChanged ? <span className="ml-1 text-[10px]">· 未改动</span> : null}
                        </div>
                        <Button
                          size="sm"
                          variant={side === 'remote' ? 'primary' : 'outline'}
                          onClick={() => setChoices((prev) => ({ ...prev, [`article|${field.key}`]: 'remote' }))}
                        >
                          采用远端
                        </Button>
                      </div>
                    </div>
                    <p className="mt-1.5 text-[10px] text-muted">
                      修改前（基线）：{field.base.trim() ? field.base : '（无）'}
                    </p>
                  </div>
                )
              })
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
            合并结果会以远端最新版本为基础写入你选择保留的本地字段，其他远端改动保留不动。提交后本机草稿会被清空。
          </p>
        </div>
      )}
    </Modal>
  )
}
