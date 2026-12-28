import { create } from 'zustand'

interface VersionMismatchState {
  open: boolean
  capability: string
  show: (capability: string) => void
  hide: () => void
}

/** 全局「版本不匹配」对话框状态：任何页面（含 /admin）都能唤起。 */
export const useVersionMismatchStore = create<VersionMismatchState>((set) => ({
  open: false,
  capability: '',
  show: (capability) => set((state) => (state.open && state.capability === capability ? state : { open: true, capability })),
  hide: () => set({ open: false })
}))

export function showVersionMismatch(capability: string): void {
  useVersionMismatchStore.getState().show(capability)
}
