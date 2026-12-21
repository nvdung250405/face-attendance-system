/**
 * EditShiftAssignmentModal: Chỉnh sửa ngày kết thúc hiệu lực (effectiveTo) cho bản ghi phân ca [UI-07, FR-11].
 * Presentation-only (0 direct HTTP): nhận callback onSubmit từ View/Hook.
 */

import React, { useState } from 'react'
import { AlertTriangle, CalendarRange, Lock } from 'lucide-react'
import { Button, Input, Modal } from '@/components/ui'
import { useDirtyFormGuard } from '@/hooks'
import type { EmployeeShiftAssignment } from '@/types'

export interface EditShiftAssignmentModalProps {
  isOpen: boolean
  assignment: EmployeeShiftAssignment | null
  isAdjustmentLocked?: boolean
  isSubmitting: boolean
  errorMessage: string | null
  onClose: () => void
  onSubmit: (assignmentId: number, effectiveTo: string | null) => Promise<boolean | void> | boolean | void
}

interface EditShiftAssignmentFormInnerProps {
  assignment: EmployeeShiftAssignment
  isAdjustmentLocked: boolean
  isSubmitting: boolean
  errorMessage: string | null
  onRequestClose: () => void
  onSubmit: (assignmentId: number, effectiveTo: string | null) => Promise<boolean | void> | boolean | void
  onDirtyChange: (dirty: boolean) => void
}

const EditShiftAssignmentFormInner: React.FC<EditShiftAssignmentFormInnerProps> = ({
  assignment,
  isAdjustmentLocked,
  isSubmitting,
  errorMessage,
  onRequestClose,
  onSubmit,
  onDirtyChange,
}) => {
  const effectiveFrom = assignment.effectiveFrom || assignment.effectiveStartDate || ''
  const initialEffectiveTo = assignment.effectiveTo ?? assignment.effectiveEndDate ?? ''

  const [effectiveToInput, setEffectiveToInput] = useState<string>(initialEffectiveTo)
  const [validationError, setValidationError] = useState<string | null>(null)

  const handleEffectiveToChange = (nextValue: string) => {
    setEffectiveToInput(nextValue)
    onDirtyChange(nextValue !== initialEffectiveTo)
    if (nextValue && effectiveFrom && nextValue < effectiveFrom) {
      setValidationError('Ngày kết thúc hiệu lực phải lớn hơn hoặc bằng ngày bắt đầu hiệu lực.')
    } else {
      setValidationError(null)
    }
  }

  const handleClearEffectiveTo = () => {
    handleEffectiveToChange('')
  }

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (isAdjustmentLocked || isSubmitting) return

    const normalized = effectiveToInput.trim()
    if (normalized !== '' && effectiveFrom && normalized < effectiveFrom) {
      setValidationError('Ngày kết thúc hiệu lực phải lớn hơn hoặc bằng ngày bắt đầu hiệu lực.')
      return
    }

    setValidationError(null)
    await onSubmit(assignment.id, normalized === '' ? null : normalized)
  }

  return (
    <form
      id="edit-shift-assignment-form"
      onSubmit={handleFormSubmit}
      className="space-y-4"
      data-testid="edit-shift-assignment-form"
    >
      <div className="p-3 rounded-xl bg-slate-50 border border-border-subtle space-y-1 text-xs">
        <div className="flex items-center justify-between gap-2">
          <span className="text-text-secondary">Nhân sự:</span>
          <span className="font-semibold text-text-primary">
            {assignment.fullName || `Nhân sự #${assignment.userId}`}
            {assignment.employeeCode ? ` (${assignment.employeeCode})` : ''}
          </span>
        </div>
        <div className="flex items-center justify-between gap-2">
          <span className="text-text-secondary">Ca áp dụng:</span>
          <span className="font-semibold text-text-primary">
            {assignment.shiftName || `Ca #${assignment.shiftId}`}
          </span>
        </div>
        <div className="flex items-center justify-between gap-2">
          <span className="text-text-secondary">Ngày bắt đầu hiệu lực:</span>
          <span className="font-mono font-semibold text-text-primary" data-testid="edit-assignment-effective-from">
            {effectiveFrom || '—'}
          </span>
        </div>
      </div>

      {isAdjustmentLocked && (
        <div
          role="alert"
          data-testid="edit-assignment-locked-banner"
          className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-start gap-2"
        >
          <Lock className="w-4 h-4 shrink-0 text-amber-700 mt-0.5" />
          <span>Kỳ công hiện tại đang bị khóa. Không thể chỉnh sửa ngày kết thúc phân ca.</span>
        </div>
      )}

      {errorMessage && (
        <div
          role="alert"
          data-testid="edit-assignment-error-alert"
          className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-start gap-2"
        >
          <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600 mt-0.5" />
          <span>{errorMessage}</span>
        </div>
      )}

      <div className="space-y-2">
        <Input
          id="edit-assignment-effective-to"
          type="date"
          label="Ngày kết thúc hiệu lực"
          hint="Để trống nếu áp dụng vô thời hạn (không giới hạn ngày kết thúc)."
          value={effectiveToInput}
          min={effectiveFrom || undefined}
          onChange={(e) => handleEffectiveToChange(e.target.value)}
          error={validationError ?? undefined}
          disabled={isSubmitting || isAdjustmentLocked}
          data-testid="edit-assignment-effective-to-input"
          className="font-mono"
        />

        {effectiveToInput !== '' && (
          <div className="flex justify-end">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={handleClearEffectiveTo}
              disabled={isSubmitting || isAdjustmentLocked}
              data-testid="clear-effective-to-btn"
              className="text-xs text-slate-600 hover:text-slate-900 h-7 px-2"
            >
              Đặt vô thời hạn
            </Button>
          </div>
        )}
      </div>

      <div className="flex items-center justify-end gap-2 pt-2 border-t border-border-subtle">
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={onRequestClose}
          disabled={isSubmitting}
          data-testid="cancel-edit-assignment-btn"
        >
          Hủy
        </Button>
        <Button
          type="submit"
          variant="primary"
          size="sm"
          isLoading={isSubmitting}
          disabled={isSubmitting || isAdjustmentLocked || Boolean(validationError)}
          data-testid="save-edit-assignment-btn"
        >
          Lưu
        </Button>
      </div>
    </form>
  )
}

export const EditShiftAssignmentModal: React.FC<EditShiftAssignmentModalProps> = ({
  isOpen,
  assignment,
  isAdjustmentLocked = false,
  isSubmitting,
  errorMessage,
  onClose,
  onSubmit,
}) => {
  const [isDirty, setIsDirty] = useState(false)
  const { confirmClose } = useDirtyFormGuard({ isDirty, isOpen })

  const handleGuardedClose = () => {
    if (isSubmitting) return
    confirmClose(() => {
      setIsDirty(false)
      onClose()
    })
  }

  return (
    <Modal
      isOpen={isOpen && Boolean(assignment)}
      onClose={handleGuardedClose}
      title="Chỉnh sửa ngày kết thúc phân ca"
      description="Cập nhật ngày kết thúc hiệu lực (hoặc để trống để áp dụng vô thời hạn)."
      icon={
        <span className="p-2 rounded-xl bg-indigo-50 text-indigo-600 inline-flex items-center justify-center">
          <CalendarRange className="w-5 h-5" />
        </span>
      }
      size="md"
      isDirty={false}
      dataTestId="edit-shift-assignment-modal"
    >
      {isOpen && assignment && (
        <EditShiftAssignmentFormInner
          key={`${assignment.id}-${assignment.effectiveTo ?? assignment.effectiveEndDate ?? 'null'}`}
          assignment={assignment}
          isAdjustmentLocked={isAdjustmentLocked}
          isSubmitting={isSubmitting}
          errorMessage={errorMessage}
          onRequestClose={handleGuardedClose}
          onSubmit={async (id, effectiveTo) => {
            const result = await onSubmit(id, effectiveTo)
            if (result !== false) {
              setIsDirty(false)
            }
          }}
          onDirtyChange={setIsDirty}
        />
      )}
    </Modal>
  )
}
