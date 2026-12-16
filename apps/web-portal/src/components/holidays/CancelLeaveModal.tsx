/**
 * CancelLeaveModal: Hộp thoại hủy bản ghi nghỉ phép kèm tóm tắt tác động [UI-08, UX-02, ADR-0007].
 */

import React, { useMemo, useState } from 'react'
import { AlertTriangle, Lock, ShieldAlert } from 'lucide-react'
import { DestructiveConfirmDialog, Label, Textarea, toast } from '@/components/ui'
import { useAuthStore } from '@/store/authStore'
import { isDateInLockedPeriod, usePayrollPeriodStore } from '@/store/payrollPeriodStore'
import { getLeaveTypeLabel, type EmployeeItem, type LeaveRecord } from '@/types'

export interface CancelLeaveModalProps {
  isOpen: boolean
  onClose: () => void
  record: LeaveRecord | null
  employee?: EmployeeItem
  onSuccess: () => void
  onCancelLeave?: (id: number, payload: { reason?: string }) => Promise<void>
}

const CancelLeaveModalInner: React.FC<
  Omit<CancelLeaveModalProps, 'isOpen' | 'record'> & { record: LeaveRecord }
> = ({ onClose, record, employee, onSuccess, onCancelLeave }) => {
  const currentUser = useAuthStore((s) => s.user)
  const periods = usePayrollPeriodStore((s) => s.periods)
  const [reason, setReason] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  const isSelfApproval =
    currentUser?.id !== undefined && record.userId === currentUser.id

  const isDateLocked = useMemo(
    () =>
      isDateInLockedPeriod(record.startDate, periods) ||
      isDateInLockedPeriod(record.endDate, periods),
    [record.startDate, record.endDate, periods]
  )

  const employeeLabel = employee
    ? `${employee.fullName} (${employee.employeeCode})`
    : `Nhân sự #${record.userId}`

  const handleConfirm = async () => {
    if (isSelfApproval) {
      setErrorMessage('Không thể tự hủy bản ghi nghỉ phép của chính mình.')
      return
    }
    if (isDateLocked) {
      setErrorMessage('Bản ghi nghỉ phép thuộc kỳ công đã chốt, không thể hủy.')
      return
    }

    setIsSubmitting(true)
    setErrorMessage(null)
    try {
      if (!onCancelLeave) {
        throw new Error('Không tìm thấy hàm xử lý hủy nghỉ phép.')
      }
      await onCancelLeave(record.id, {
        reason: reason.trim() || undefined,
      })
      toast.success('Đã hủy bản ghi nghỉ phép thành công.')
      onSuccess()
      onClose()
    } catch (err) {
      const apiErr = err as { message?: string }
      setErrorMessage(apiErr.message || 'Không thể hủy bản ghi nghỉ phép.')
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <DestructiveConfirmDialog
      isOpen={true}
      onClose={onClose}
      onConfirm={handleConfirm}
      title="Xác nhận hủy bản ghi nghỉ phép"
      description={`Hủy lịch nghỉ phép (${getLeaveTypeLabel(record.leaveType)}) của ${employeeLabel} từ ${record.startDate} đến ${record.endDate}.`}
      severity="warning"
      impactItems={[
        `Các ngày từ ${record.startDate} đến ${record.endDate} sẽ không còn trạng thái nghỉ phép trên lịch công.`,
        'Hệ thống sẽ tính lại trạng thái chuyên cần dựa trên dữ liệu chấm công thực tế của nhân viên.',
        'Hành động này được ghi nhận vào nhật ký kiểm toán bất biến.',
      ]}
      confirmLabel="Xác nhận hủy phép"
      cancelLabel="Đóng"
      isLoading={isSubmitting}
      isConfirmDisabled={isSelfApproval || isDateLocked}
      error={errorMessage}
      dataTestId="cancel-leave-modal"
    >
      {isSelfApproval && (
        <div
          role="alert"
          data-testid="cancel-leave-self-approval-guard"
          className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-start gap-2"
        >
          <ShieldAlert className="w-4 h-4 shrink-0 text-amber-600 mt-0.5" />
          <span>Không thể tự hủy bản ghi nghỉ phép của chính mình.</span>
        </div>
      )}

      {isDateLocked && (
        <div
          role="alert"
          data-testid="cancel-leave-locked-banner"
          className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-start gap-2"
        >
          <Lock className="w-4 h-4 shrink-0 text-amber-700 mt-0.5" />
          <span>Kỳ công chứa ngày nghỉ phép này đã bị chốt.</span>
        </div>
      )}

      {!isSelfApproval && !isDateLocked && (
        <div className="space-y-1.5 text-xs">
          <Label htmlFor="cancel-leave-reason" className="font-semibold text-slate-700">
            Lý do hủy nghỉ phép (tùy chọn)
          </Label>
          <Textarea
            id="cancel-leave-reason"
            data-testid="cancel-leave-reason-input"
            rows={2}
            maxLength={300}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            disabled={isSubmitting}
            placeholder="Ví dụ: Nhân viên đi làm trở lại sớm hơn dự kiến..."
            className="text-xs rounded-xl p-2.5"
          />
          <p className="text-2xs text-slate-500 flex items-center gap-1">
            <AlertTriangle className="w-3 h-3 text-amber-500 shrink-0" />
            <span>Kiểm tra kỹ khoảng ngày hiệu lực trước khi xác nhận.</span>
          </p>
        </div>
      )}
    </DestructiveConfirmDialog>
  )
}

export const CancelLeaveModal: React.FC<CancelLeaveModalProps> = ({
  isOpen,
  onClose,
  record,
  employee,
  onSuccess,
  onCancelLeave,
}) => {
  if (!isOpen || !record) return null
  return (
    <CancelLeaveModalInner
      key={record.id}
      onClose={onClose}
      record={record}
      employee={employee}
      onSuccess={onSuccess}
      onCancelLeave={onCancelLeave}
    />
  )
}
