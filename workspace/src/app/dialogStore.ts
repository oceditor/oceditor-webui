import { create } from 'zustand'

export interface ConfirmOptions {
  title?: string
  confirmText?: string
  cancelText?: string
  /** 危险操作（删除/清空/还原等）用 danger 按钮。 */
  danger?: boolean
}

export interface PromptOptions {
  description?: string
  defaultValue?: string
  placeholder?: string
  confirmText?: string
  cancelText?: string
  /** 是否允许提交空内容；默认不允许（必填）。 */
  allowEmpty?: boolean
  /** 返回字符串表示校验失败的错误文案；返回 null 表示通过。 */
  validate?: (value: string) => string | null
}

interface ConfirmRequest {
  id: number
  kind: 'confirm'
  message: string
  options: ConfirmOptions
  resolve: (value: boolean) => void
}

interface PromptRequest {
  id: number
  kind: 'prompt'
  title: string
  options: PromptOptions
  resolve: (value: string | null) => void
}

export type DialogRequest = ConfirmRequest | PromptRequest

interface DialogState {
  queue: DialogRequest[]
  push(request: DialogRequest): void
  resolveConfirm(ok: boolean): void
  resolvePrompt(value: string | null): void
}

let seq = 0

export const useDialogStore = create<DialogState>((set, get) => ({
  queue: [],
  push: (request) => set((state) => ({ queue: [...state.queue, request] })),
  resolveConfirm: (ok) => {
    const head = get().queue[0]
    if (!head || head.kind !== 'confirm') return
    set({ queue: get().queue.slice(1) })
    head.resolve(ok)
  },
  resolvePrompt: (value) => {
    const head = get().queue[0]
    if (!head || head.kind !== 'prompt') return
    set({ queue: get().queue.slice(1) })
    head.resolve(value)
  }
}))

/** 全局确认对话框（替代 window.confirm）。 */
export function confirmDialog(message: string, options: ConfirmOptions = {}): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    useDialogStore.getState().push({ id: ++seq, kind: 'confirm', message, options, resolve })
  })
}

/** 全局输入对话框（替代 window.prompt）；取消返回 null，确认返回去除首尾空格后的文本。 */
export function promptDialog(title: string, options: PromptOptions = {}): Promise<string | null> {
  return new Promise<string | null>((resolve) => {
    useDialogStore.getState().push({ id: ++seq, kind: 'prompt', title, options, resolve })
  })
}
