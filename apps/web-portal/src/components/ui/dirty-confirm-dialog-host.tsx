import React from 'react'
import { AlertTriangle } from 'lucide-react'
import { useDirtyConfirmStore } from '@/store/dirtyConfirmStore'
import { Modal } from './modal'
import { Button } from './button'

/**
 * Host hộp thoại xác nhận rời biểu mẫu chưa lưu bằng Radix Modal (thay thế window.confirm).
 * Được gắn tại App.tsx để phục vụ toàn cục cho useDirtyFormGuard.
 */
export const DirtyConfirmDialogHost: React.FC = () => {
  const { isOpen, message, confirm, cancel } = useDirtyConfirmStore()

  return (
    <Modal
      isOpen={isOpen}
      onClose={cancel}
      title="Thay đổi chưa được lưu"
      icon={
        <div className="w-10 h-10 rounded-full bg-amber-50 flex items-center justify-center text-amber-600">
          <AlertTriangle className="w-5 h-5" aria-hidden="true" />
        </div>
      }
      size="sm"
      closeOnOverlayClick={false}
      footer={
        <>
          <Button
            type="button"
            variant="outline"
            onClick={cancel}
            data-testid="dirty-confirm-cancel-btn"
          >
            Hủy
          </Button>
          <Button
            type="button"
            variant="destructive"
            onClick={confirm}
            data-testid="dirty-confirm-discard-btn"
          >
            Bỏ thay đổi
          </Button>
        </>
      }
    >
      <p className="text-sm text-slate-600" data-testid="dirty-confirm-message">
        {message}
      </p>
    </Modal>
  )
}
