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
  cancelVariant?: ButtonProps['variant']
  isLoading?: boolean
  loadingText?: string
  error?: React.ReactNode
  errorTestId?: string
  size?: ModalSize
  icon?: React.ReactNode
  closeOnOverlayClick?: boolean
  cancelId?: string
  confirmId?: string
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
  cancelVariant = 'outline',
  isLoading = false,
  loadingText,
  error,
  errorTestId,
  size = 'sm',
  icon,
  closeOnOverlayClick = false,
  cancelId,
  confirmId,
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
            id={cancelId}
            variant={cancelVariant}
            onClick={onClose}
            disabled={isLoading}
            data-testid={cancelTestId}
          >
            {cancelLabel}
          </Button>
          <Button
            type="button"
            id={confirmId}
            variant={confirmVariant}
            onClick={() => void onConfirm()}
            isLoading={isLoading}
            loadingText={loadingText}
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
      {error && (
        <div
          role="alert"
          data-testid={errorTestId}
          className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700"
        >
          {error}
        </div>
      )}
    </Modal>
  )
}
