import { Component, type ErrorInfo, type ReactNode } from 'react'
import { logError } from './logger'

interface ErrorBoundaryState {
  hasError: boolean
  message?: string
}

/** 渲染异常兜底：记录一条本机错误日志并显示可刷新的提示。 */
export class LogErrorBoundary extends Component<{ children: ReactNode }, ErrorBoundaryState> {
  override state: ErrorBoundaryState = { hasError: false }

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    return { hasError: true, message: error instanceof Error ? error.message : String(error) }
  }

  override componentDidCatch(error: unknown, info: ErrorInfo): void {
    logError('ui', `界面渲染异常：${error instanceof Error ? error.message : String(error)}`, {
      ...(error instanceof Error && error.stack ? { stack: error.stack } : {}),
      ...(info.componentStack ? { componentStack: info.componentStack } : {})
    })
  }

  override render(): ReactNode {
    if (!this.state.hasError) return this.props.children
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-bg p-6 text-center text-ink">
        <h1 className="text-lg font-semibold">界面出了点问题</h1>
        <p className="max-w-md text-xs leading-relaxed text-muted">
          渲染时发生异常，错误已记录到本机日志。可以刷新页面重试；若反复出现，请到「日志」页导出记录。
        </p>
        {this.state.message ? (
          <p className="max-w-md break-all font-mono text-[11px] text-danger">{this.state.message}</p>
        ) : null}
        <button type="button" className="btn btn-primary" onClick={() => window.location.reload()}>
          刷新页面
        </button>
      </div>
    )
  }
}
