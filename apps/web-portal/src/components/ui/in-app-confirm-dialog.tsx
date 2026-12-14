import React from 'react'
import { AlertTriangle } from 'lucide-react'
import { Modal, type ModalSize } from './modal'
import { Button, type ButtonProps } from './button'

export interface InAppConfirmDialogProps {
  isOpen: boolean
  onClose: () => void
  onConfirm: () => void | Promise<void>
  title: React.ReactNode
  message: React.ReactNode
  confirmLabel?: string
  cancelLabel?: string
  confirmVariant?: ButtonProps['variant']
  isLoading?: boolean
  size?: ModalSize
  icon?: React.ReactNode
  closeOnOverlayClick?: boolean
  dataTestId?: string
  messageTestId?: string
  cancelTestId?: string
  confirmTestId?: string
}

/**
 * Hộp thoại xác nhận trong ứng dụng chuẩn hóa: luôn đặt [Hủy] bên trái và [Hành động chính] bên phải.
 */
export const InAppConfirmDialog: React.FC<InAppConfirmDialogProps> = ({
  isOpen,
  onClose,
  onConfirm,
  title,
  message,
  confirmLabel = 'Xác nhận',
  cancelLabel = 'Hủy',
  confirmVariant = 'destructive',
  isLoading = false,
  size = 'sm',
  icon,
  closeOnOverlayClick = false,
  dataTestId = 'in-app-confirm-dialog',
  messageTestId = 'in-app-confirm-message',
  cancelTestId = 'in-app-confirm-cancel-btn',
  confirmTestId = 'in-app-confirm-primary-btn',
}) => {
  return (
    <Modal
      isOpen={isOpen}
      onClose={() => {
        if (!isLoading) onClose()
      }}
      title={title}
      icon={
        icon ?? (
          <div className="w-10 h-10 rounded-full bg-amber-50 flex items-center justify-center text-amber-600">
            <AlertTriangle className="w-5 h-5" aria-hidden="true" />
          </div>
        )
      }
      size={size}
      closeOnOverlayClick={closeOnOverlayClick}
      dataTestId={dataTestId}
      footer={
        <>
          <Button
            type="button"
            variant="outline"
            onClick={onClose}
            disabled={isLoading}
            data-testid={cancelTestId}
          >
            {cancelLabel}
          </Button>
          <Button
            type="button"
            variant={confirmVariant}
            onClick={() => void onConfirm()}
            isLoading={isLoading}
            disabled={isLoading}
            data-testid={confirmTestId}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      <p className="text-sm text-slate-600" data-testid={messageTestId}>
        {message}
      </p>
    </Modal>
  )
}
