/**
 * UnlockPayrollModal: Xác nhận Mở lại Kỳ Công theo chuẩn SPRUCE 2 bước (DestructiveConfirmDialog)
 * bắt buộc nhập unlockReason phục vụ kiểm toán (ADMIN only) [UI-11, FR-17].
 */

import React, { useState } from 'react'
import { ShieldCheck } from 'lucide-react'
import { DestructiveConfirmDialog, Label, Textarea } from '@/components/ui'
import type { PayrollPeriodResponse } from '@/types'

export interface UnlockPayrollModalProps {
  period: PayrollPeriodResponse | null
  isUnlocking: boolean
  onConfirm: (unlockReason: string) => Promise<void> | void
  onCancel: () => void
}

const UnlockPayrollModalInner: React.FC<
  Omit<UnlockPayrollModalProps, 'period'> & { period: PayrollPeriodResponse }
> = ({ period, isUnlocking, onConfirm, onCancel }) => {
  const [unlockReason, setUnlockReason] = useState('')
  const [unlockError, setUnlockError] = useState<string | null>(null)

  const periodLabel = `Tháng ${String(period.periodMonth).padStart(2, '0')}/${period.periodYear}`
  const trimmedReason = unlockReason.trim()
  const isReasonValid = trimmedReason.length >= 5

  const handleConfirm = async () => {
    if (!isReasonValid) {
      setUnlockError('Lý do mở lại kỳ công phải có độ dài tối thiểu 5 ký tự.')
      return
    }
    try {
      setUnlockError(null)
      await onConfirm(trimmedReason)
    } catch (err: unknown) {
      const error = err as { message?: string }
      setUnlockError(error.message || 'Không thể mở lại kỳ công. Vui lòng thử lại.')
    }
  }

  return (
    <DestructiveConfirmDialog
      isOpen={true}
      onClose={onCancel}
      onConfirm={handleConfirm}
      title="Mở lại kỳ công đã chốt"
      description={`Mở khóa kỳ công ${periodLabel} để cho phép điều chỉnh bổ sung dữ liệu.`}
      severity="danger"
      impactItems={[
        'Kỳ công sẽ chuyển về trạng thái Đang mở, cho phép chỉnh sửa công, duyệt giải trình và phân ca lại.',
        'Hành động mở khóa được ghi nhận bất biến kèm danh tính Quản trị viên và lý do giải trình.',
      ]}
      requireAcknowledgeCheckbox={true}
      acknowledgeLabel="Tôi chịu trách nhiệm kiểm toán đối với việc mở lại kỳ công đã chốt này."
      confirmLabel="Xác Nhận Mở Lại"
      cancelLabel="Hủy"
      isLoading={isUnlocking}
      isConfirmDisabled={!isReasonValid}
      error={unlockError}
      dataTestId="unlock-payroll-modal"
    >
      <div className="space-y-1.5 text-xs">
        <Label
          htmlFor="unlock-reason"
          className="font-semibold text-slate-700 flex items-center justify-between"
        >
          <span>
            Lý do mở lại kỳ công <span className="text-rose-600">*</span>
          </span>
          <span className="text-2xs text-slate-600">Tối thiểu 5 ký tự</span>
        </Label>
        <Textarea
          id="unlock-reason"
          rows={3}
          maxLength={500}
          value={unlockReason}
          onChange={(e) => {
            setUnlockReason(e.target.value)
            if (unlockError) setUnlockError(null)
          }}
          disabled={isUnlocking}
          hasError={Boolean(unlockError)}
          data-testid="input-unlock-reason"
          placeholder="Ví dụ: Điều chỉnh bổ sung giờ công cho nhân viên phòng Kỹ thuật theo biên bản phê duyệt số 12/BB-NS..."
          className="p-3 text-xs rounded-xl shadow-2xs"
        />
      </div>

      <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-slate-600 text-2xs flex items-start gap-2">
        <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
        <span>
          Quy định kiểm toán tuân thủ: Toàn bộ nhật ký mở khóa kỳ công không thể xóa hay sửa đổi.
        </span>
      </div>
    </DestructiveConfirmDialog>
  )
}

export const UnlockPayrollModal: React.FC<UnlockPayrollModalProps> = ({
  period,
  isUnlocking,
  onConfirm,
  onCancel,
}) => {
  if (!period) return null
  return (
    <UnlockPayrollModalInner
      key={period.id}
      period={period}
      isUnlocking={isUnlocking}
      onConfirm={onConfirm}
      onCancel={onCancel}
    />
  )
}
