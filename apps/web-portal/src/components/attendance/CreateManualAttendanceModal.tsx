/**
 * CreateManualAttendanceModal: Hộp thoại bổ sung bản ghi chấm công thủ công bởi HR/Admin
 * (POST /api/v1/admin/attendance) [UI-03, FR-16, ADR-0007].
 */

import React, { useState, useEffect, useMemo } from 'react'
import { PlusCircle, AlertTriangle, Lock, ShieldAlert, Clock, User } from 'lucide-react'
import {
  Button,
  Input,
  Label,
  Modal,
  SearchableCombobox,
  Textarea,
  toast,
} from '@/components/ui'
import { normalizeApiError } from '@/services/errorNormalizer'
import { getPunchTypeLabel } from '@/constants/domainLabels'
import { useAuthStore } from '@/store/authStore'
import { isDateInLockedPeriod, usePayrollPeriodStore } from '@/store/payrollPeriodStore'
import { fromHanoiDateTimeLocalToISO, toHanoiDateTimeLocal } from '@/utils/date'
import type { CreateManualAttendanceRequest, EmployeeItem, PunchType } from '@/types'

export interface CreateManualAttendanceModalProps {
  isOpen: boolean
  onClose: () => void
  onLoadEmployees?: () => Promise<EmployeeItem[]>
  onSubmitCreate?: (payload: CreateManualAttendanceRequest) => Promise<unknown>
  onSuccess: () => void
}

const CreateManualAttendanceInner: React.FC<CreateManualAttendanceModalProps> = ({
  isOpen,
  onClose,
  onLoadEmployees,
  onSubmitCreate,
  onSuccess,
}) => {
  const currentUser = useAuthStore((s) => s.user)
  const periods = usePayrollPeriodStore((s) => s.periods)
  const ensurePeriodsLoaded = usePayrollPeriodStore((s) => s.ensurePeriodsLoaded)

  const [employees, setEmployees] = useState<EmployeeItem[]>([])
  const [isLoadingEmployees, setIsLoadingEmployees] = useState(() => Boolean(onLoadEmployees))

  const [selectedUserId, setSelectedUserId] = useState<string>('')
  const [punchType, setPunchType] = useState<PunchType>('CHECK_IN')
  const [punchDateTime, setPunchDateTime] = useState<string>(() =>
    toHanoiDateTimeLocal(new Date().toISOString())
  )
  const [reason, setReason] = useState<string>('')

  const [isSubmitting, setIsSubmitting] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})

  useEffect(() => {
    if (!onLoadEmployees) return
    let active = true
    void onLoadEmployees()
      .then((list) => {
        if (active) setEmployees(list)
      })
      .catch((err) => {
        if (active) {
          setErrorMessage(normalizeApiError(err).message)
        }
      })
      .finally(() => {
        if (active) setIsLoadingEmployees(false)
      })

    return () => {
      active = false
    }
  }, [onLoadEmployees])

  useEffect(() => {
    if (!punchDateTime) return
    const year = Number(punchDateTime.slice(0, 4))
    if (!Number.isNaN(year) && year > 2000) {
      void ensurePeriodsLoaded(year)
    }
  }, [punchDateTime, ensurePeriodsLoaded])

  const numericUserId = selectedUserId ? Number(selectedUserId) : null
  const isSelfApproval =
    numericUserId !== null && currentUser?.id !== undefined && numericUserId === currentUser.id

  const isDateLocked = useMemo(() => {
    if (!punchDateTime) return false
    const iso = fromHanoiDateTimeLocalToISO(punchDateTime)
    return iso ? isDateInLockedPeriod(iso, periods) : false
  }, [punchDateTime, periods])

  const isDirty = Boolean(selectedUserId) || reason.trim().length > 0

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setErrorMessage(null)
    setFieldErrors({})

    if (!numericUserId || Number.isNaN(numericUserId)) {
      setFieldErrors({ userId: 'Vui lòng chọn nhân sự cần bổ sung công.' })
      setErrorMessage('Vui lòng chọn nhân sự cần bổ sung công.')
      return
    }

    if (isSelfApproval) {
      setErrorMessage(
        'Không thể tự bổ sung chấm công cho chính mình.'
      )
      return
    }

    if (isDateLocked) {
      setErrorMessage('Kỳ công của ngày đã chọn đang ở trạng thái đã chốt.')
      return
    }

    const isoTimestamp = fromHanoiDateTimeLocalToISO(punchDateTime)
    if (!isoTimestamp) {
      setFieldErrors({ punchTimestamp: 'Mốc thời gian chấm công không hợp lệ.' })
      setErrorMessage('Mốc thời gian chấm công không hợp lệ.')
      return
    }

    const trimmedReason = reason.trim()
    if (trimmedReason.length < 10) {
      setFieldErrors({ reason: 'Lý do bổ sung phải chứa ít nhất 10 ký tự.' })
      setErrorMessage('Lý do bổ sung phải chứa ít nhất 10 ký tự để phục vụ kiểm toán.')
      return
    }

    setIsSubmitting(true)
    try {
      if (!onSubmitCreate) {
        throw new Error('Thiếu hàm xử lý bổ sung công.')
      }
      await onSubmitCreate({
        userId: numericUserId,
        punchType,
        punchTimestamp: isoTimestamp,
        reason: trimmedReason,
      })
      toast.success('Đã bổ sung bản ghi chấm công thủ công thành công!')
      onSuccess()
      onClose()
    } catch (err) {
      const apiErr = normalizeApiError(err)
      setErrorMessage(apiErr.message)
      setFieldErrors(apiErr.fieldErrors || {})
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      size="md"
      isDirty={isDirty}
      dataTestId="create-manual-attendance-modal"
      icon={<PlusCircle className="w-5 h-5 text-brand-primary" />}
      title="Bổ sung chấm công thủ công"
      description="Ghi nhận lượt chấm công bổ sung có lưu vết kiểm toán."
      footer={
        <div className="flex items-center justify-end gap-2 w-full">
          <Button type="button" variant="secondary" size="sm" onClick={onClose} disabled={isSubmitting}>
            Hủy
          </Button>
          <Button
            type="submit"
            form="create-manual-attendance-form"
            variant="primary"
            size="sm"
            isLoading={isSubmitting}
            disabled={isSelfApproval || isDateLocked || reason.trim().length < 10 || !selectedUserId}
            data-testid="submit-manual-attendance-btn"
          >
            Ghi nhận chấm công
          </Button>
        </div>
      }
    >
      <form id="create-manual-attendance-form" onSubmit={handleSubmit} className="space-y-4">

      {errorMessage && (
        <div
          role="alert"
          aria-live="assertive"
          data-testid="manual-attendance-error"
          className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center gap-2"
        >
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{errorMessage}</span>
        </div>
      )}

      {isSelfApproval && (
        <div
          role="alert"
          data-testid="manual-attendance-self-approval-guard"
          className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-start gap-2"
        >
          <ShieldAlert className="w-4 h-4 shrink-0 text-amber-600 mt-0.5" />
          <span>
            Bạn không thể tự bổ sung lượt chấm công cho chính tài khoản của mình.
          </span>
        </div>
      )}

      {isDateLocked && (
        <div
          role="alert"
          className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs flex items-start gap-2"
        >
          <Lock className="w-4 h-4 shrink-0 mt-0.5" />
          <span>Kỳ công của ngày đã chọn đã bị chốt.</span>
        </div>
      )}

      <div className="space-y-3 text-xs">
        <div className="space-y-1.5">
          <Label
            htmlFor="manual-user-select"
            className="font-semibold text-text-primary flex items-center gap-1.5"
          >
            <User className="w-3.5 h-3.5 text-text-muted" />
            <span>
              Nhân sự <span className="text-status-danger">*</span>
            </span>
          </Label>
          <SearchableCombobox
            id="manual-user-select"
            data-testid="manual-user-select"
            value={selectedUserId}
            onChange={(val) => {
              setSelectedUserId(val)
              if (fieldErrors.userId) setFieldErrors((prev) => ({ ...prev, userId: '' }))
            }}
            hasError={Boolean(fieldErrors.userId)}
            aria-describedby={fieldErrors.userId ? 'manual-user-error' : undefined}
            disabled={isLoadingEmployees || isSubmitting}
            placeholder={isLoadingEmployees ? 'Đang tải danh sách nhân sự...' : '-- Chọn nhân sự --'}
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
            <p id="manual-user-error" role="alert" className="text-2xs text-status-danger">
              {fieldErrors.userId}
            </p>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="manual-punch-type" className="font-semibold text-text-primary">
              Loại lượt <span className="text-status-danger">*</span>
            </Label>
            <SearchableCombobox
              id="manual-punch-type"
              data-testid="manual-punch-type-select"
              value={punchType}
              onChange={(val) => setPunchType(val as PunchType)}
              searchable={false}
              clearable={false}
              disabled={isSubmitting}
              options={[
                { value: 'CHECK_IN', label: getPunchTypeLabel('CHECK_IN') },
                { value: 'CHECK_OUT', label: getPunchTypeLabel('CHECK_OUT') },
              ]}
            />
          </div>

          <Input
            id="manual-punch-timestamp"
            data-testid="manual-punch-timestamp-input"
            type="datetime-local"
            label={
              <span className="flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-text-muted" />
                <span>Thời gian chấm công *</span>
              </span>
            }
            value={punchDateTime}
            onChange={(e) => {
              setPunchDateTime(e.target.value)
              if (fieldErrors.punchTimestamp) {
                setFieldErrors((prev) => ({ ...prev, punchTimestamp: '' }))
              }
            }}
            error={fieldErrors.punchTimestamp}
            disabled={isSubmitting}
          />
        </div>

        <div className="space-y-1.5">
          <div className="flex justify-between items-center">
            <Label htmlFor="manual-reason" className="font-semibold text-text-primary">
              Lý do bổ sung <span className="text-status-danger">*</span>
            </Label>
            <span className="text-2xs text-text-muted">{reason.length}/500</span>
          </div>
          <Textarea
            id="manual-reason"
            data-testid="manual-reason-input"
            rows={3}
            maxLength={500}
            required
            value={reason}
            onChange={(e) => {
              setReason(e.target.value)
              if (fieldErrors.reason) setFieldErrors((prev) => ({ ...prev, reason: '' }))
            }}
            hasError={Boolean(fieldErrors.reason)}
            aria-describedby={fieldErrors.reason ? 'manual-reason-error' : undefined}
            disabled={isSubmitting}
            placeholder="Nhập lý do bổ sung chấm công thủ công (tối thiểu 10 ký tự)..."
            className="text-xs rounded-xl p-2.5"
          />
          {fieldErrors.reason && (
            <p id="manual-reason-error" role="alert" className="text-2xs text-status-danger">
              {fieldErrors.reason}
            </p>
          )}
        </div>
      </div>
    </form>
  </Modal>
  )
}

export const CreateManualAttendanceModal: React.FC<CreateManualAttendanceModalProps> = ({
  isOpen,
  onClose,
  onLoadEmployees,
  onSubmitCreate,
  onSuccess,
}) => {
  if (!isOpen) return null

  return (
    <CreateManualAttendanceInner
      isOpen={isOpen}
      onClose={onClose}
      onLoadEmployees={onLoadEmployees}
      onSubmitCreate={onSubmitCreate}
      onSuccess={onSuccess}
    />
  )
}
