import { useCallback, useEffect } from 'react'
import { useDirtyConfirmStore } from '@/store/dirtyConfirmStore'

export const DEFAULT_DIRTY_CONFIRM_MESSAGE =
  'Bạn có thay đổi chưa lưu. Bạn có chắc chắn muốn đóng không?'

export interface UseDirtyFormGuardOptions {
  isDirty: boolean
  isOpen?: boolean
  confirmMessage?: string
}

/**
 * Bảo vệ biểu mẫu đang chỉnh sửa khỏi việc đóng nhầm (Esc / click nền / nút Hủy / đóng tab) (WEB-EVAL-10, UXE-21).
 * Sử dụng Radix DirtyConfirmDialogHost qua dirtyConfirmStore thay cho window.confirm().
 */
export function useDirtyFormGuard({
  isDirty,
  isOpen = true,
  confirmMessage = DEFAULT_DIRTY_CONFIRM_MESSAGE,
}: UseDirtyFormGuardOptions) {
  useEffect(() => {
    if (!isOpen || !isDirty || typeof window === 'undefined') return

    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = ''
    }

    window.addEventListener('beforeunload', handleBeforeUnload)
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload)
    }
  }, [isOpen, isDirty])

  const confirmClose = useCallback(
    (onClose: () => void) => {
      if (!isDirty) {
        onClose()
        return
      }
      useDirtyConfirmStore.getState().requestConfirm(confirmMessage, onClose)
    },
    [isDirty, confirmMessage]
  )

  return { confirmClose }
}
