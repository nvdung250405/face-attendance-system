import React, { useState, useMemo } from 'react'
import { ShieldAlert, X, Lock } from 'lucide-react'
import { Button, Modal, Textarea } from '@/components/ui'
import { useAuthStore } from '@/store/authStore'
import { normalizeApiError } from '@/services/errorNormalizer'
import { isDateInLockedPeriod, usePayrollPeriodStore } from '@/store/payrollPeriodStore'
import { formatDateTime } from '@/utils/date'
import type { ExcuseRequestItem } from '@/types'

export interface RejectExcuseModalProps {
  target: ExcuseRequestItem | null
  isProcessing: boolean
  error?: string | null
  isLocked?: boolean
  onConfirm: (rejectionReason: string) => Promise<void> | void
  onCancel: () => void
}

interface RejectExcuseModalContentProps {
  target: ExcuseRequestItem
  isProcessing: boolean
  error?: string | null
  isLocked?: boolean
  onConfirm: (rejectionReason: string) => Promise<void> | void
  onCancel: () => void
  onDirtyChange: (dirty: boolean) => void
}

const RejectExcuseModalContent: React.FC<RejectExcuseModalContentProps> = ({
  target,
  isProcessing,
  error,
  isLocked: isLockedProp,
  onConfirm,
  onCancel,
  onDirtyChange,
}) => {
  const currentUser = useAuthStore((s) => s.user)
  const [rejectionReason, setRejectionReason] = useState('')
  React.useEffect(() => {
    onDirtyChange(rejectionReason.trim().length > 0)
  }, [rejectionReason, onDirtyChange])
  const [localError, setLocalError] = useState<string | null>(null)
  const periods = usePayrollPeriodStore((state) => state.periods)
  const isSelfApproval =
    currentUser?.id !== undefined && target.userId === currentUser.id
  const isPeriodLocked = useMemo(
    () =>
      Boolean(
        isLockedProp ||
          isDateInLockedPeriod(
            target.targetDate || target.originalPunchTimestamp || target.createdAt,
            periods
          )
      ),
    [isLockedProp, target.targetDate, target.originalPunchTimestamp, target.createdAt, periods]
  )

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (isPeriodLocked || isSelfApproval) return
    const trimmed = rejectionReason.trim()
    if (!trimmed) {
      setLocalError('Vui lòng nhập lý do từ chối.')
      return
    }
    try {
      await onConfirm(trimmed)
    } catch (err: unknown) {
      setLocalError(normalizeApiError(err).message || 'Từ chối thất bại. Vui lòng kiểm tra lại.')
    }
  }

  const displayError = error || localError

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="space-y-3 text-xs">
          {displayError && (
            <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-status-danger">
              {displayError}
            </div>
          )}

          {isSelfApproval && (
            <div
              role="alert"
              data-testid="reject-excuse-self-approval-banner"
              className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 flex items-start gap-2"
            >
              <ShieldAlert className="w-4 h-4 shrink-0 text-amber-600 mt-0.5" />
              <span>Không thể tự từ chối đơn giải trình của chính mình.</span>
            </div>
          )}

          {isPeriodLocked && (
            <div
              role="alert"
              data-testid="reject-excuse-locked-banner"
              className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 flex items-start gap-2"
            >
              <Lock className="w-4 h-4 shrink-0 mt-0.5" />
              <span>Kỳ công của ngày này đã bị chốt. Không thể từ chối đơn giải trình.</span>
            </div>
          )}

          <div className="p-3 bg-slate-50 border border-border-subtle rounded-xl space-y-1">
            <div className="font-semibold text-text-secondary">Lý do giải trình:</div>
            <p className="text-text-primary italic">{target.reason}</p>
            {(target.originalPunchTimestamp || target.requestedPunchTimestamp) && (
              <div className="pt-1 space-y-0.5 text-2xs font-mono">
                {target.originalPunchTimestamp && (
                  <div className="text-text-secondary" data-testid="reject-original-timestamp">
                    Mốc giờ gốc: {formatDateTime(target.originalPunchTimestamp)}
                  </div>
                )}
                {target.requestedPunchTimestamp && (
                  <div className="text-emerald-700" data-testid="reject-requested-timestamp">
                    Mốc giờ đề xuất: {formatDateTime(target.requestedPunchTimestamp)}
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="space-y-1">
            <div className="flex justify-between items-center">
              <label htmlFor="reject-reason" className="font-semibold text-text-primary">
                Lý do từ chối <span className="text-status-danger">*</span>
              </label>
              <span className="text-2xs text-text-muted">{rejectionReason.length}/500</span>
            </div>
            <Textarea
              id="reject-reason"
              data-testid="reject-reason-input"
              rows={3}
              maxLength={500}
              required
              value={rejectionReason}
              onChange={(e) => setRejectionReason(e.target.value)}
              placeholder="Nhập lý do từ chối (bắt buộc, ví dụ: Không có xác nhận quản lý, đã quá hạn...)"
              className="text-xs rounded-xl p-2.5"
            />
          </div>
        </div>

      <div className="flex items-center justify-end gap-2 pt-4 border-t border-border-subtle">
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={onCancel}
          disabled={isProcessing}
        >
          Hủy
        </Button>
        <Button
          type="submit"
          variant="destructive"
          size="sm"
          isLoading={isProcessing}
          disabled={isSelfApproval || isPeriodLocked || isProcessing}
          data-testid="confirm-reject-btn"
          className="gap-1"
        >
          <X className="w-4 h-4" />
          <span>Xác nhận từ chối</span>
        </Button>
      </div>
    </form>
  )
}

export const RejectExcuseModal: React.FC<RejectExcuseModalProps> = ({
  target,
  isProcessing,
  error,
  isLocked,
  onConfirm,
  onCancel,
}) => {
  const [isDirty, setIsDirty] = useState(false)

  const handleClose = () => {
    setIsDirty(false)
    onCancel()
  }

  return (
    <Modal
      isOpen={Boolean(target)}
      onClose={handleClose}
      size="md"
      isDirty={isDirty}
      icon={<ShieldAlert className="w-5 h-5 text-status-danger" />}
      title={target ? `Từ chối đơn giải trình #${target.id}` : 'Từ chối đơn giải trình'}
      description={
        target ? (
          <>
            Nhân viên:{' '}
            <span className="font-semibold text-text-primary">
              {target.fullName} ({target.employeeCode})
            </span>
          </>
        ) : undefined
      }
    >
      {target && (
        <RejectExcuseModalContent
          key={target.id}
          target={target}
          isProcessing={isProcessing}
          error={error}
          isLocked={isLocked}
          onConfirm={onConfirm}
          onCancel={handleClose}
          onDirtyChange={setIsDirty}
        />
      )}
    </Modal>
  )
}
