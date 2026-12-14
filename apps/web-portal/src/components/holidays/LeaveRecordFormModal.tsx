/**
 * LeaveRecordFormModal: Ghi nhận nghỉ phép cho nhân viên khác [UI-08, FR-12, ADR-0007].
 */

import React, { useEffect, useMemo, useState } from 'react'
import { CalendarPlus, AlertTriangle, Lock, ShieldAlert } from 'lucide-react'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog'
import {
  Button,
  Input,
  Label,
  NativeSelect,
  SearchableCombobox,
  Textarea,
  toast,
} from '@/components/ui'
import { useDirtyFormGuard } from '@/hooks'
import { useAuthStore } from '@/store/authStore'
import { isDateInLockedPeriod, usePayrollPeriodStore } from '@/store/payrollPeriodStore'
import { formatLocalDateISO } from '@/utils/date'
import { LEAVE_TYPE_LABELS, type EmployeeItem, type LeaveType } from '@/types'

const LEAVE_TYPES: Array<{ value: LeaveType; label: string }> = (
  Object.entries(LEAVE_TYPE_LABELS) as Array<[LeaveType, string]>
).map(([value, label]) => ({ value, label }))

export interface LeaveRecordFormPayload {
  userId: number
  leaveType: LeaveType
  startDate: string
  endDate: string
  note?: string
}

export interface LeaveRecordFormModalProps {
  isOpen: boolean
  onClose: () => void
  employees: EmployeeItem[]
  onSuccess: () => void
  onCreateLeaveRecord?: (payload: LeaveRecordFormPayload) => Promise<void>
}

const LeaveRecordFormInner: React.FC<
  Omit<LeaveRecordFormModalProps, 'isOpen'> & { onDirtyChange: (dirty: boolean) => void }
> = ({
  onClose,
  employees,
  onSuccess,
  onCreateLeaveRecord,
  onDirtyChange,
}) => {
  const currentUser = useAuthStore((s) => s.user)
  const periods = usePayrollPeriodStore((s) => s.periods)
  const ensurePeriodsLoaded = usePayrollPeriodStore((s) => s.ensurePeriodsLoaded)

  const [initialDate] = useState(() => formatLocalDateISO(new Date()))
  const [userId, setUserId] = useState('')
  const [leaveType, setLeaveType] = useState<LeaveType>('ANNUAL_LEAVE')
  const [startDate, setStartDate] = useState(initialDate)
  const [endDate, setEndDate] = useState(initialDate)
  const [note, setNote] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})

  const isDirty =
    userId !== '' ||
    leaveType !== 'ANNUAL_LEAVE' ||
    startDate !== initialDate ||
    endDate !== initialDate ||
    note.trim() !== ''

  useEffect(() => {
    onDirtyChange(isDirty)
  }, [isDirty, onDirtyChange])

  useEffect(() => {
    const years = new Set<number>()
    if (startDate) years.add(Number(startDate.slice(0, 4)))
    if (endDate) years.add(Number(endDate.slice(0, 4)))
    years.forEach((y) => {
      if (!Number.isNaN(y) && y > 2000) void ensurePeriodsLoaded(y)
    })
  }, [startDate, endDate, ensurePeriodsLoaded])

  const numericUserId = userId ? Number(userId) : null
  const isSelfApproval =
    numericUserId !== null && currentUser?.id !== undefined && numericUserId === currentUser.id

  const isDateLocked = useMemo(() => {
    return (
      (Boolean(startDate) && isDateInLockedPeriod(startDate, periods)) ||
      (Boolean(endDate) && isDateInLockedPeriod(endDate, periods))
    )
  }, [startDate, endDate, periods])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setErrorMessage(null)
    setFieldErrors({})

    if (!numericUserId) {
      setFieldErrors({ userId: 'Vui lòng chọn nhân sự nghỉ phép.' })
      setErrorMessage('Vui lòng chọn nhân sự nghỉ phép.')
      return
    }
    if (isSelfApproval) {
      setErrorMessage('Không thể tự ghi nhận nghỉ phép cho chính mình.')
      return
    }
    if (!startDate || !endDate) {
      setErrorMessage('Vui lòng nhập đầy đủ ngày bắt đầu và ngày kết thúc.')
      return
    }
    if (startDate > endDate) {
      setFieldErrors({ startDate: 'Ngày bắt đầu không được lớn hơn ngày kết thúc.' })
      setErrorMessage('Ngày bắt đầu không được lớn hơn ngày kết thúc.')
      return
    }
    if (isDateLocked) {
      setErrorMessage('Khoảng ngày nghỉ phép thuộc kỳ công đã chốt.')
      return
    }

    setIsSubmitting(true)
    try {
      if (!onCreateLeaveRecord) {
        throw new Error('Không tìm thấy hàm xử lý ghi nhận nghỉ phép.')
      }
      await onCreateLeaveRecord({
        userId: numericUserId,
        leaveType,
        startDate,
        endDate,
        note: note.trim() || undefined,
      })
      toast.success('Đã ghi nhận bản ghi nghỉ phép thành công!')
      onSuccess()
      onClose()
    } catch (err) {
      const apiErr = err as { message?: string; fieldErrors?: Record<string, string> }
      setErrorMessage(apiErr.message || 'Không thể ghi nhận bản ghi nghỉ phép.')
      setFieldErrors(apiErr.fieldErrors || {})
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2 text-base font-bold text-text-primary">
          <CalendarPlus className="w-5 h-5 text-brand-primary" />
          <span>Ghi Nhận Nghỉ Phép</span>
        </DialogTitle>
        <DialogDescription className="text-xs text-text-secondary">
          Tạo bản ghi nghỉ phép cho nhân viên khác (không thể tự ghi nhận cho chính mình).
        </DialogDescription>
      </DialogHeader>

      {errorMessage && (
        <div
          role="alert"
          data-testid="leave-form-error"
          className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center gap-2"
        >
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{errorMessage}</span>
        </div>
      )}

      {isSelfApproval && (
        <div
          role="alert"
          data-testid="leave-self-approval-guard"
          className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-start gap-2"
        >
          <ShieldAlert className="w-4 h-4 shrink-0 text-amber-600 mt-0.5" />
          <span>
            Bạn không thể tự ghi nhận nghỉ phép cho chính mình.
          </span>
        </div>
      )}

      {isDateLocked && (
        <div
          role="alert"
          data-testid="leave-period-locked-banner"
          className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-start gap-2"
        >
          <Lock className="w-4 h-4 shrink-0 text-amber-700 mt-0.5" />
          <span>Khoảng ngày nghỉ phép rơi vào kỳ công đã CHỐT (LOCKED).</span>
        </div>
      )}

      <div className="space-y-3 text-xs">
        <div className="space-y-1.5">
          <Label htmlFor="leave-employee-select" className="font-semibold text-text-primary">
            Nhân sự <span className="text-status-danger">*</span>
          </Label>
          <SearchableCombobox
            id="leave-employee-select"
            data-testid="leave-employee-select"
            value={userId}
            onChange={(val) => {
              setUserId(val)
              if (fieldErrors.userId) setFieldErrors((p) => ({ ...p, userId: '' }))
            }}
            disabled={isSubmitting}
            hasError={Boolean(fieldErrors.userId)}
            aria-describedby={fieldErrors.userId ? 'leave-employee-error' : undefined}
            placeholder="-- Chọn nhân sự --"
            options={employees.map((emp) => {
              const isSelf = currentUser?.id !== undefined && emp.id === currentUser.id
              return {
                value: String(emp.id),
                label: `${emp.employeeCode} — ${emp.fullName}${
                  isSelf ? ' (Tài khoản của bạn - không được tự duyệt)' : ''
                }`,
                description: emp.departmentName ?? undefined,
              }
            })}
          />
          {fieldErrors.userId && (
            <p id="leave-employee-error" role="alert" className="text-2xs text-status-danger">
              {fieldErrors.userId}
            </p>
          )}
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="leave-type-select" className="font-semibold text-text-primary">
            Loại nghỉ phép <span className="text-status-danger">*</span>
          </Label>
          <NativeSelect
            id="leave-type-select"
            data-testid="leave-type-select"
            value={leaveType}
            onChange={(e) => setLeaveType(e.target.value as LeaveType)}
            disabled={isSubmitting}
            className="text-xs rounded-xl"
          >
            {LEAVE_TYPES.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </NativeSelect>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <Input
            id="leave-start-date"
            type="date"
            data-testid="leave-start-date-input"
            label="Từ ngày *"
            value={startDate}
            onChange={(e) => {
              setStartDate(e.target.value)
              if (fieldErrors.startDate || fieldErrors.endDate) {
                setFieldErrors((p) => ({ ...p, startDate: '', endDate: '' }))
              }
              if (errorMessage) setErrorMessage(null)
            }}
            error={fieldErrors.startDate}
            disabled={isSubmitting}
            className="font-mono"
          />
          <Input
            id="leave-end-date"
            type="date"
            data-testid="leave-end-date-input"
            label="Đến ngày *"
            value={endDate}
            onChange={(e) => {
              setEndDate(e.target.value)
              if (fieldErrors.startDate || fieldErrors.endDate) {
                setFieldErrors((p) => ({ ...p, startDate: '', endDate: '' }))
              }
              if (errorMessage) setErrorMessage(null)
            }}
            error={fieldErrors.endDate}
            disabled={isSubmitting}
            className="font-mono"
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="leave-note" className="font-semibold text-text-primary">
            Ghi chú (tùy chọn)
          </Label>
          <Textarea
            id="leave-note"
            data-testid="leave-note-input"
            rows={2}
            maxLength={500}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            disabled={isSubmitting}
            placeholder="Nhập ghi chú bổ sung..."
            className="text-xs rounded-xl p-2.5"
          />
        </div>
      </div>

      <DialogFooter>
        <Button type="button" variant="secondary" size="sm" onClick={onClose} disabled={isSubmitting}>
          Hủy
        </Button>
        <Button
          type="submit"
          variant="primary"
          size="sm"
          isLoading={isSubmitting}
          disabled={isSubmitting || isSelfApproval || isDateLocked || !userId}
          data-testid="submit-leave-btn"
        >
          Ghi nhận nghỉ phép
        </Button>
      </DialogFooter>
    </form>
  )
}

export const LeaveRecordFormModal: React.FC<LeaveRecordFormModalProps> = ({
  isOpen,
  onClose,
  employees,
  onSuccess,
  onCreateLeaveRecord,
}) => {
  const [isDirty, setIsDirty] = useState(false)
  const { confirmClose } = useDirtyFormGuard({ isDirty, isOpen })

  const handleGuardedClose = () => {
    confirmClose(() => {
      setIsDirty(false)
      onClose()
    })
  }

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && handleGuardedClose()}>
      <DialogContent className="sm:max-w-md" data-testid="leave-record-form-modal">
        {isOpen && (
          <LeaveRecordFormInner
            onClose={handleGuardedClose}
            employees={employees}
            onCreateLeaveRecord={onCreateLeaveRecord}
            onSuccess={() => {
              setIsDirty(false)
              onSuccess()
            }}
            onDirtyChange={setIsDirty}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}
