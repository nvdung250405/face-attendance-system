import React, { useState, useMemo } from 'react'
import { CheckCircle2, Check, AlertTriangle, Lock, ShieldAlert } from 'lucide-react'
import { Button, Textarea } from '@/components/ui'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog'
import { useAuthStore } from '@/store/authStore'
import { useDirtyFormGuard } from '@/hooks'
import { formatDateTime } from '@/utils/date'
import { isDateInLockedPeriod, usePayrollPeriodStore } from '@/store/payrollPeriodStore'
import type { ExcuseRequestItem } from '@/types'

export interface ApproveExcuseModalProps {
  target: ExcuseRequestItem | null
  isProcessing: boolean
  error?: string | null
  isLocked?: boolean
  onConfirm: (reviewNote?: string) => Promise<void> | void
  onCancel: () => void
}

interface ApproveExcuseModalContentProps {
  target: ExcuseRequestItem
  isProcessing: boolean
  error?: string | null
  isLocked?: boolean
  onConfirm: (reviewNote?: string) => Promise<void> | void
  onCancel: () => void
  onDirtyChange: (dirty: boolean) => void
}

const ApproveExcuseModalContent: React.FC<ApproveExcuseModalContentProps> = ({
  target,
  isProcessing,
  error,
  isLocked: isLockedProp,
  onConfirm,
  onCancel,
  onDirtyChange,
}) => {
  const currentUser = useAuthStore((s) => s.user)
  const [reviewNote, setReviewNote] = useState('')
  React.useEffect(() => {
    onDirtyChange(reviewNote.trim().length > 0)
  }, [reviewNote, onDirtyChange])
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

  const handleConfirm = () => {
    if (isPeriodLocked || isSelfApproval) return
    onConfirm(reviewNote.trim() || undefined)
  }

  return (
    <DialogContent className="sm:max-w-md">
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2 text-base font-bold text-text-primary">
          <CheckCircle2 className="w-5 h-5 text-status-success" />
          <span>Phê Duyệt Đơn Giải Trình #{target.id}</span>
        </DialogTitle>
        <DialogDescription className="text-xs text-text-secondary">
          Nhân viên:{' '}
          <span className="font-semibold text-text-primary">
            {target.fullName} ({target.employeeCode})
          </span>
        </DialogDescription>
      </DialogHeader>

      <div className="space-y-3 py-2 text-xs">
        {error && (
          <div
            role="alert"
            aria-live="assertive"
            data-testid="approve-excuse-error"
            className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-status-danger flex items-start gap-2"
          >
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {isSelfApproval && (
          <div
            role="alert"
            data-testid="approve-excuse-self-approval-banner"
            className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 flex items-start gap-2"
          >
            <ShieldAlert className="w-4 h-4 shrink-0 text-amber-600 mt-0.5" />
            <div>
              <div className="font-semibold">Không thể tự phê duyệt đơn của chính mình</div>
              <div className="text-2xs text-amber-800 mt-0.5">
                Bạn không thể tự phê duyệt đơn giải trình của chính mình.
              </div>
            </div>
          </div>
        )}

        {isPeriodLocked && (
          <div
            role="alert"
            data-testid="approve-excuse-locked-banner"
            className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 flex items-start gap-2"
          >
            <Lock className="w-4 h-4 shrink-0 mt-0.5" />
            <div>
              <div className="font-semibold">Kỳ công của ngày này đã bị chốt</div>
              <div className="text-2xs text-amber-700 mt-0.5">
                Không thể phê duyệt đơn giải trình khi kỳ lương đã được khóa.
              </div>
            </div>
          </div>
        )}

        <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl space-y-1 text-emerald-950">
          <div className="font-semibold">Lý do giải trình của nhân viên:</div>
          <p className="text-slate-700 italic">{target.reason}</p>
          <div className="pt-1 space-y-0.5 text-2xs font-mono">
            {target.originalPunchTimestamp && (
              <div className="text-slate-700" data-testid="approve-original-timestamp">
                Mốc giờ gốc: {formatDateTime(target.originalPunchTimestamp)}
              </div>
            )}
            {target.requestedPunchTimestamp && (
              <div className="text-emerald-800" data-testid="approve-requested-timestamp">
                Mốc giờ đề xuất: {formatDateTime(target.requestedPunchTimestamp)}
              </div>
            )}
          </div>
        </div>

        <div className="space-y-1">
          <label htmlFor="approve-note" className="font-semibold text-text-primary">
            Ghi chú phê duyệt <span className="text-text-secondary font-normal">(tùy chọn)</span>
          </label>
          <Textarea
            id="approve-note"
            data-testid="approve-note-input"
            rows={3}
            maxLength={500}
            value={reviewNote}
            onChange={(e) => setReviewNote(e.target.value)}
            placeholder="Nhập ghi chú cho nhân viên hoặc kiểm toán..."
            className="text-xs rounded-xl p-2.5"
          />
        </div>
      </div>

      <DialogFooter>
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
          type="button"
          variant="primary"
          size="sm"
          onClick={handleConfirm}
          isLoading={isProcessing}
          disabled={isSelfApproval || isPeriodLocked || isProcessing}
          data-testid="confirm-approve-btn"
          className="bg-emerald-600 hover:bg-emerald-700 text-white gap-1"
        >
          <Check className="w-4 h-4" />
          <span>Xác nhận duyệt</span>
        </Button>
      </DialogFooter>
    </DialogContent>
  )
}

export const ApproveExcuseModal: React.FC<ApproveExcuseModalProps> = ({
  target,
  isProcessing,
  error,
  isLocked,
  onConfirm,
  onCancel,
}) => {
  const [isDirty, setIsDirty] = useState(false)
  const { confirmClose } = useDirtyFormGuard({ isDirty, isOpen: Boolean(target) })
  const handleRequestClose = () => confirmClose(onCancel)

  return (
    <Dialog open={Boolean(target)} onOpenChange={(open) => !open && handleRequestClose()}>
      {target && (
        <ApproveExcuseModalContent
          key={target.id}
          target={target}
          isProcessing={isProcessing}
          error={error}
          isLocked={isLocked}
          onConfirm={onConfirm}
          onCancel={handleRequestClose}
          onDirtyChange={setIsDirty}
        />
      )}
    </Dialog>
  )
}
