/**
 * AdjustAttendanceModal: Hộp thoại điều chỉnh giờ công, loại lượt & trạng thái điểm danh thủ công
 * (PATCH /api/v1/admin/attendance/{id}) [UI-03, FR-16, ADR-0007].
 */

import React, { useState, useMemo, useEffect } from 'react'
import {
  Edit3,
  CheckCircle2,
  AlertTriangle,
  Clock,
  User,
  Building2,
  Lock,
  ShieldAlert,
} from 'lucide-react'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog'
import { Button, Input, Label, NativeSelect, Textarea, toast } from '@/components/ui'
import { normalizeApiError } from '@/services/errorNormalizer'
import { useAuthStore } from '@/store/authStore'
import { useDirtyFormGuard } from '@/hooks'
import { isDateInLockedPeriod, usePayrollPeriodStore } from '@/store/payrollPeriodStore'
import { fromHanoiDateTimeLocalToISO, toHanoiDateTimeLocal } from '@/utils/date'
import { getPunchTypeLabel } from '@/constants/domainLabels'
import type {
  AttendanceLogStatus,
  AttendanceRecord,
  PunchType,
  UpdateAttendanceRequest,
} from '@/types'

export interface AdjustAttendanceModalProps {
  isOpen: boolean
  onClose: () => void
  record: AttendanceRecord | null
  onSubmitAdjust?: (recordId: number, payload: UpdateAttendanceRequest) => Promise<unknown>
  onSuccess: () => void
}

interface AdjustAttendanceFormProps {
  record: AttendanceRecord
  onClose: () => void
  onForceClose: () => void
  onSubmitAdjust?: (recordId: number, payload: UpdateAttendanceRequest) => Promise<unknown>
  onSuccess: () => void
  onDirtyChange: (dirty: boolean) => void
}

const LOG_STATUS_OPTIONS: Array<{ value: AttendanceLogStatus; label: string }> = [
  { value: 'ON_TIME', label: 'Đúng giờ' },
  { value: 'LATE', label: 'Đi muộn' },
  { value: 'EARLY_LEAVE', label: 'Về sớm' },
  { value: 'OVERTIME', label: 'Tăng ca' },
  { value: 'INCOMPLETE', label: 'Thiếu lượt ra' },
  { value: 'ANOMALOUS', label: 'Bất thường' },
]

function toInitialLogStatus(status?: string): AttendanceLogStatus {
  const valid: AttendanceLogStatus[] = [
    'ON_TIME',
    'LATE',
    'EARLY_LEAVE',
    'OVERTIME',
    'INCOMPLETE',
    'ANOMALOUS',
  ]
  return valid.includes(status as AttendanceLogStatus)
    ? (status as AttendanceLogStatus)
    : 'ON_TIME'
}

const AdjustAttendanceForm: React.FC<AdjustAttendanceFormProps> = ({
  record,
  onClose,
  onForceClose,
  onSubmitAdjust,
  onSuccess,
  onDirtyChange,
}) => {
  const currentUser = useAuthStore((s) => s.user)
  const periods = usePayrollPeriodStore((state) => state.periods)

  const recordId = record.id ?? record.recordId ?? 0
  const departmentLabel = record.departmentName ?? record.department

  const initialLocalIso = useMemo(
    () => toHanoiDateTimeLocal(record.punchTimestamp),
    [record.punchTimestamp]
  )

  const [punchDateTime, setPunchDateTime] = useState<string>(initialLocalIso)
  const [punchType, setPunchType] = useState<PunchType>(record.punchType || 'CHECK_IN')
  const [status, setStatus] = useState<AttendanceLogStatus>(toInitialLogStatus(record.status))
  const lateMinutes = record.lateMinutes || 0
  const [reason, setReason] = useState<string>('')
  const [isLoading, setIsLoading] = useState<boolean>(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [successMessage, setSuccessMessage] = useState<string | null>(null)

  const isDirty =
    punchDateTime !== initialLocalIso ||
    punchType !== (record.punchType || 'CHECK_IN') ||
    status !== toInitialLogStatus(record.status) ||
    reason.trim().length > 0

  useEffect(() => {
    onDirtyChange(isDirty)
  }, [isDirty, onDirtyChange])

  const isSelfApproval =
    currentUser?.id !== undefined && record.userId === currentUser.id

  const isOriginalDateLocked = useMemo(
    () => isDateInLockedPeriod(record.punchTimestamp, periods),
    [record.punchTimestamp, periods]
  )
  const isEditedDateLocked = useMemo(() => {
    if (!punchDateTime) return false
    const iso = fromHanoiDateTimeLocalToISO(punchDateTime)
    return iso ? isDateInLockedPeriod(iso, periods) : false
  }, [punchDateTime, periods])
  const isDateLocked = isOriginalDateLocked || isEditedDateLocked

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()

    if (isSelfApproval) {
      setErrorMessage(
        'Không thể tự điều chỉnh bản ghi chấm công của chính mình.'
      )
      return
    }

    if (isDateLocked) {
      setErrorMessage('Không thể điều chỉnh giờ công vào kỳ công đã bị chốt.')
      return
    }

    if (!reason.trim()) {
      setErrorMessage('Vui lòng nhập lý do điều chỉnh công (bắt buộc để lưu kiểm toán).')
      setFieldErrors({ reason: 'Lý do điều chỉnh không được để trống.' })
      return
    }

    if (reason.trim().length < 10) {
      setErrorMessage('Lý do điều chỉnh phải chứa ít nhất 10 ký tự để phục vụ kiểm toán.')
      setFieldErrors({ reason: 'Lý do điều chỉnh phải chứa ít nhất 10 ký tự.' })
      return
    }

    setIsLoading(true)
    setErrorMessage(null)
    setFieldErrors({})

    try {
      const isoTimestamp = punchDateTime
        ? fromHanoiDateTimeLocalToISO(punchDateTime) || undefined
        : undefined

      const payload: UpdateAttendanceRequest = {
        punchTimestamp: isoTimestamp,
        punchType,
        status,
        reason: reason.trim(),
      }

      if (!onSubmitAdjust) {
        throw new Error('Thiếu hàm xử lý điều chỉnh công.')
      }
      await onSubmitAdjust(recordId, payload)
      toast.success('Điều chỉnh giờ công thành công!')
      setSuccessMessage('Điều chỉnh giờ công thành công!')
      onSuccess()
      onForceClose()
    } catch (err: unknown) {
      const apiErr = normalizeApiError(err)
      setErrorMessage(
        apiErr.message || 'Không thể điều chỉnh bản ghi. Vui lòng kiểm tra lại.'
      )
      setFieldErrors(apiErr.fieldErrors || {})
    } finally {
      setIsLoading(false)
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      data-testid="adjust-attendance-form"
      className="max-h-[85vh] overflow-y-auto pr-1"
    >
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2 text-base font-bold text-text-primary">
          <Edit3 className="w-5 h-5 text-brand-primary" />
          <span>Điều Chỉnh Giờ Công #{recordId}</span>
        </DialogTitle>
        <DialogDescription className="text-xs text-text-secondary">
          Thay đổi mốc giờ chấm công, loại lượt, trạng thái và lưu vết kiểm toán
        </DialogDescription>
      </DialogHeader>

      <div className="space-y-4 py-3 text-xs">
        {successMessage && (
          <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-status-success flex items-center gap-2 font-medium">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{successMessage}</span>
          </div>
        )}

        {errorMessage && (
          <div
            role="alert"
            aria-live="assertive"
            className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-status-danger flex items-center gap-2"
          >
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{errorMessage}</span>
          </div>
        )}

        {isSelfApproval && (
          <div
            role="alert"
            data-testid="adjust-self-approval-guard"
            className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 flex items-start gap-2"
          >
            <ShieldAlert className="w-4 h-4 shrink-0 text-amber-600 mt-0.5" />
            <div>
              <div className="font-semibold">Không thể tự điều chỉnh bản ghi của chính mình</div>
              <div className="text-2xs text-amber-800 mt-0.5">
                Bạn không thể tự điều chỉnh bản ghi chấm công của chính tài khoản đang đăng nhập.
              </div>
            </div>
          </div>
        )}

        {isDateLocked && (
          <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 flex items-start gap-2">
            <Lock className="w-4 h-4 shrink-0 mt-0.5" />
            <div>
              <div className="font-semibold">Kỳ công của ngày này đã bị chốt</div>
              <div className="text-2xs text-amber-700 mt-0.5">
                Không thể điều chỉnh giờ công khi kỳ lương đã được khóa an toàn.
              </div>
            </div>
          </div>
        )}

        {/* Thông tin nhân viên */}
        <div className="p-3 bg-slate-50 border border-border-subtle rounded-xl grid grid-cols-2 gap-2">
          <div className="flex items-center gap-2">
            <User className="w-4 h-4 text-text-muted shrink-0" />
            <div>
              <div className="font-bold text-text-primary">{record.fullName || '—'}</div>
              <div className="text-2xs font-mono text-brand-primary">
                {record.employeeCode || '—'}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Building2 className="w-4 h-4 text-text-muted shrink-0" />
            <div>
              <div className="text-text-secondary">{departmentLabel || 'Chưa phân bổ'}</div>
              <div className="text-2xs text-text-muted">
                Loại gốc:{' '}
                <span className="font-semibold">
                  {getPunchTypeLabel(record.punchType)}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Mốc thời gian quẹt & Loại lượt */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Input
            id="punch-datetime"
            data-testid="punch-datetime-input"
            type="datetime-local"
            label={
              <span className="flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-text-muted" />
                <span>Mốc thời gian chấm công</span>
              </span>
            }
            error={fieldErrors.punchTimestamp}
            value={punchDateTime}
            onChange={(e) => {
              setPunchDateTime(e.target.value)
              if (fieldErrors.punchTimestamp) {
                setFieldErrors((prev) => ({ ...prev, punchTimestamp: '' }))
              }
            }}
            disabled={isSelfApproval || isOriginalDateLocked || isLoading}
          />

          <div className="space-y-1.5">
            <Label htmlFor="adjust-punch-type" className="font-semibold text-text-primary">
              Loại lượt <span className="text-status-danger">*</span>
            </Label>
            <NativeSelect
              id="adjust-punch-type"
              data-testid="adjust-punch-type-select"
              value={punchType}
              onChange={(e) => setPunchType(e.target.value as PunchType)}
              disabled={isSelfApproval || isDateLocked || isLoading}
              className="text-xs rounded-xl p-2.5"
            >
              <option value="CHECK_IN">{getPunchTypeLabel('CHECK_IN')}</option>
              <option value="CHECK_OUT">{getPunchTypeLabel('CHECK_OUT')}</option>
            </NativeSelect>
          </div>
        </div>

        {/* Trạng thái công & Số phút trễ */}
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="adjust-status" className="font-semibold text-text-primary">
              Trạng thái công <span className="text-status-danger">*</span>
            </Label>
            <NativeSelect
              id="adjust-status"
              data-testid="adjust-status-select"
              value={status}
              onChange={(e) => {
                setStatus(e.target.value as AttendanceLogStatus)
                if (fieldErrors.status) {
                  setFieldErrors((prev) => ({ ...prev, status: '' }))
                }
              }}
              hasError={Boolean(fieldErrors.status)}
              aria-describedby={fieldErrors.status ? 'adjust-status-error' : undefined}
              disabled={isSelfApproval || isDateLocked || isLoading}
              className="text-xs rounded-xl p-2.5"
            >
              {LOG_STATUS_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </NativeSelect>
            {fieldErrors.status && (
              <p id="adjust-status-error" role="alert" className="text-2xs text-status-danger mt-1">
                {fieldErrors.status}
              </p>
            )}
          </div>

          <Input
            id="late-minutes"
            data-testid="late-minutes-input"
            type="number"
            label="Số phút trễ (Hệ thống tự tính)"
            hint="Máy chủ tự tính từ ca làm việc và mốc giờ chấm công."
            min={0}
            max={1440}
            value={lateMinutes}
            readOnly
            disabled
            className="bg-slate-50 text-text-muted"
          />
        </div>

        {/* Lý do điều chỉnh */}
        <div className="space-y-1.5">
          <div className="flex justify-between items-center">
            <Label htmlFor="adjust-reason" className="font-semibold text-text-primary">
              Lý do điều chỉnh <span className="text-status-danger">*</span>
            </Label>
            <span className="text-2xs text-text-muted">{reason.length}/500</span>
          </div>
          <Textarea
            id="adjust-reason"
            data-testid="adjust-reason-input"
            rows={3}
            maxLength={500}
            required
            value={reason}
            onChange={(e) => {
              setReason(e.target.value)
              if (fieldErrors.reason) {
                setFieldErrors((prev) => ({ ...prev, reason: '' }))
              }
            }}
            hasError={Boolean(
              fieldErrors.reason || (reason.length > 0 && reason.trim().length < 10)
            )}
            aria-describedby={fieldErrors.reason ? 'adjust-reason-error' : undefined}
            disabled={isSelfApproval || isDateLocked || isLoading}
            placeholder="Nhập lý do điều chỉnh giờ công (tối thiểu 10 ký tự, bắt buộc để phục vụ kiểm toán)..."
            className="text-xs rounded-xl p-2.5"
          />
          {fieldErrors.reason && (
            <p id="adjust-reason-error" role="alert" className="text-2xs text-status-danger mt-1">
              {fieldErrors.reason}
            </p>
          )}
          {reason.length > 0 && reason.trim().length < 10 && !fieldErrors.reason && (
            <p role="alert" className="text-2xs text-amber-700 mt-1">
              Lý do cần tối thiểu 10 ký tự (còn thiếu {10 - reason.trim().length} ký tự).
            </p>
          )}
        </div>
      </div>

      <DialogFooter>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={onClose}
          disabled={isLoading}
        >
          Hủy
        </Button>
        <Button
          type="submit"
          variant="primary"
          size="sm"
          isLoading={isLoading}
          disabled={isSelfApproval || isDateLocked || reason.trim().length < 10}
          data-testid="submit-adjust-btn"
          className="gap-1.5"
        >
          <CheckCircle2 className="w-4 h-4" />
          <span>Xác nhận điều chỉnh</span>
        </Button>
      </DialogFooter>
    </form>
  )
}

export const AdjustAttendanceModal: React.FC<AdjustAttendanceModalProps> = ({
  isOpen,
  onClose,
  record,
  onSubmitAdjust,
  onSuccess,
}) => {
  const [isDirty, setIsDirty] = useState(false)
  const { confirmClose } = useDirtyFormGuard({ isDirty, isOpen })

  if (!record) return null

  const handleRequestClose = () => confirmClose(onClose)

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && handleRequestClose()}>
      <DialogContent className="sm:max-w-md">
        <AdjustAttendanceForm
          key={record.id ?? record.recordId}
          record={record}
          onClose={handleRequestClose}
          onForceClose={onClose}
          onSubmitAdjust={onSubmitAdjust}
          onSuccess={onSuccess}
          onDirtyChange={setIsDirty}
        />
      </DialogContent>
    </Dialog>
  )
}
