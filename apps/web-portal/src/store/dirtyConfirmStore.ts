import { create } from 'zustand'

interface DirtyConfirmState {
  isOpen: boolean
  message: string
  onConfirmCallback: (() => void) | null
  requestConfirm: (message: string, onConfirm: () => void) => void
  confirm: () => void
  cancel: () => void
}

export const useDirtyConfirmStore = create<DirtyConfirmState>((set, get) => ({
  isOpen: false,
  message: '',
  onConfirmCallback: null,

  requestConfirm: (message, onConfirm) =>
    set({
      isOpen: true,
      message,
      onConfirmCallback: onConfirm,
    }),

  confirm: () => {
    const cb = get().onConfirmCallback
    set({ isOpen: false, message: '', onConfirmCallback: null })
    cb?.()
  },

  cancel: () => set({ isOpen: false, message: '', onConfirmCallback: null }),
}))
