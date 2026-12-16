import React from 'react'
import { useDirtyConfirmStore } from '@/store/dirtyConfirmStore'
import { InAppConfirmDialog } from './in-app-confirm-dialog'

/**
 * Host hộp thoại xác nhận rời biểu mẫu chưa lưu bằng InAppConfirmDialog (thay thế window.confirm).
 * Được gắn tại App.tsx để phục vụ toàn cục cho useDirtyFormGuard.
 */
export const DirtyConfirmDialogHost: React.FC = () => {
  const { isOpen, message, confirm, cancel } = useDirtyConfirmStore()

  return (
    <InAppConfirmDialog
      isOpen={isOpen}
      onClose={cancel}
      onConfirm={confirm}
      title="Thay đổi chưa được lưu"
      message={message}
      cancelLabel="Hủy"
      confirmLabel="Bỏ thay đổi"
      confirmVariant="destructive"
      messageTestId="dirty-confirm-message"
      cancelTestId="dirty-confirm-cancel-btn"
      confirmTestId="dirty-confirm-discard-btn"
    />
  )
}
