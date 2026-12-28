import { rawErrorDetail } from '../lib/errorText'

/** 原始错误 JSON 折叠区：默认收起，需要排查时再展开。 */
export function ErrorDetails({ error, label = '详情' }: { error: unknown; label?: string }) {
  if (error === null || error === undefined) return null
  return (
    <details className="mt-2 rounded-md border border-line bg-raised/60 px-2 py-1.5 text-[11px] text-muted">
      <summary className="cursor-pointer select-none">{label}</summary>
      <pre className="mt-1.5 max-h-56 overflow-auto whitespace-pre-wrap break-all font-mono text-[11px] text-ink">
        {rawErrorDetail(error)}
      </pre>
    </details>
  )
}
