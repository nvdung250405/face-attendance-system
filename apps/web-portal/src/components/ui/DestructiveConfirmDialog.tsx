import React, { useState } from 'react'
import { AlertTriangle, ShieldAlert } from 'lucide-react'
import { Modal, type ModalSize } from './modal'
import { Button } from './button'
import { Checkbox } from './checkbox'
import { Input } from './input'
import { cn } from '@/utils/cn'

export type DestructiveSeverity = 'warning' | 'danger'

export interface DestructiveConfirmDialogProps {
  isOpen: boolean
  onClose: () => void
  onConfirm: () => void | Promise<void>
  title: React.ReactNode
  description?: React.ReactNode
  impactItems?: React.ReactNode[]
  severity?: DestructiveSeverity
  requireAcknowledgeCheckbox?: boolean
  acknowledgeLabel?: React.ReactNode
  confirmationPhrase?: string
  confirmationPhraseLabel?: React.ReactNode
  confirmLabel?: string
  cancelLabel?: string
  isLoading?: boolean
  isConfirmDisabled?: boolean
  error?: string | null
  size?: ModalSize
  dataTestId?: string
  children?: React.ReactNode
}

/**
 * Hộp thoại xác nhận hành động trọng yếu/phá hủy theo chuẩn SPRUCE 2 bước (UI-11, UI-13, UI-15, UI-24).
 * Tái sử dụng Modal (Radix Dialog: focus trap, phím Esc, khôi phục tiêu điểm khi đóng) và Button/Checkbox/Input.
 */
export const DestructiveConfirmDialog: React.FC<DestructiveConfirmDialogProps> = ({
  isOpen,
  onClose,
  onConfirm,
  title,
  description,
  impactItems = [],
  severity = 'danger',
  requireAcknowledgeCheckbox = false,
  acknowledgeLabel = 'Tôi đã đọc kỹ tóm tắt tác động và hiểu thao tác này có hiệu lực ngay lập tức.',
  confirmationPhrase,
  confirmationPhraseLabel,
  confirmLabel = 'Xác nhận thực hiện',
  cancelLabel = 'Hủy bỏ',
  isLoading = false,
  isConfirmDisabled = false,
  error = null,
  size = 'md',
  dataTestId = 'destructive-confirm-dialog',
  children,
}) => {
  const [prevIsOpen, setPrevIsOpen] = useState(isOpen)
  const [acknowledged, setAcknowledged] = useState(false)
  const [typedPhrase, setTypedPhrase] = useState('')

  if (isOpen !== prevIsOpen) {
    setPrevIsOpen(isOpen)
    setAcknowledged(false)
    setTypedPhrase('')
  }

  const normalizedPhrase = confirmationPhrase?.trim() ?? ''
  const requiresPhrase = normalizedPhrase.length > 0
  const isPhraseMatched = !requiresPhrase || typedPhrase.trim() === normalizedPhrase
  const isStepReady =
    (!requireAcknowledgeCheckbox || acknowledged) && isPhraseMatched && !isConfirmDisabled

  const isDanger = severity === 'danger'
  const Icon = isDanger ? ShieldAlert : AlertTriangle

  const handleClose = () => {
    if (isLoading) return
    onClose()
  }

  return (
    <Modal
      isOpen={isOpen}
      onClose={handleClose}
      size={size}
      closeOnOverlayClick={!isLoading}
      showCloseButton={!isLoading}
      dataTestId={dataTestId}
      icon={
        <div
          className={cn(
            'flex size-10 items-center justify-center rounded-full border',
            isDanger
              ? 'bg-rose-50 border-rose-200 text-rose-600'
              : 'bg-amber-50 border-amber-200 text-amber-600'
          )}
          aria-hidden="true"
        >
          <Icon className="size-5" />
        </div>
      }
      title={title}
      description={description}
      footer={
        <div className="flex w-full items-center justify-end gap-2.5">
          <Button
            type="button"
            variant="outline"
            onClick={handleClose}
            disabled={isLoading}
            data-testid={`${dataTestId}-cancel`}
          >
            {cancelLabel}
          </Button>
          <Button
            type="button"
            variant={isDanger ? 'danger' : 'primary'}
            onClick={() => void onConfirm()}
            disabled={!isStepReady || isLoading}
            isLoading={isLoading}
            loadingText="Đang xử lý..."
            data-testid={`${dataTestId}-confirm`}
          >
            {confirmLabel}
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        {impactItems.length > 0 && (
          <div
            className={cn(
              'rounded-xl border p-3.5 text-xs leading-relaxed',
              isDanger
                ? 'border-rose-200 bg-rose-50/70 text-rose-900'
                : 'border-amber-200 bg-amber-50/70 text-amber-900'
            )}
          >
            <p className="font-semibold mb-1.5">Tóm tắt tác động hệ thống:</p>
            <ul className="list-disc list-inside space-y-1">
              {impactItems.map((item, idx) => (
                <li key={idx}>{item}</li>
              ))}
            </ul>
          </div>
        )}

        {children}

        {requireAcknowledgeCheckbox && (
          <div className="rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2">
            <Checkbox
              checked={acknowledged}
              onChange={(e) => setAcknowledged(e.target.checked)}
              disabled={isLoading}
              label={<span className="text-xs font-medium text-slate-800">{acknowledgeLabel}</span>}
              data-testid={`${dataTestId}-ack-checkbox`}
            />
          </div>
        )}

        {requiresPhrase && (
          <Input
            label={
              confirmationPhraseLabel ?? (
                <span>
                  Nhập chính xác cụm từ{' '}
                  <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs font-bold text-rose-700">
                    {normalizedPhrase}
                  </code>{' '}
                  để xác nhận
                </span>
              )
            }
            value={typedPhrase}
            onChange={(e) => setTypedPhrase(e.target.value)}
            placeholder={normalizedPhrase}
            disabled={isLoading}
            autoComplete="off"
            error={
              requiresPhrase && typedPhrase.length > 0 && !isPhraseMatched
                ? `Cụm từ chưa khớp. Vui lòng nhập chính xác: ${normalizedPhrase}`
                : undefined
            }
            data-testid={`${dataTestId}-phrase-input`}
          />
        )}

        {error && (
          <div
            role="alert"
            className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700"
          >
            {error}
          </div>
        )}
      </div>
    </Modal>
  )
}
