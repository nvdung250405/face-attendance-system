/**
 * ResolveDlqConflictModal: Xử lý xung đột đồng bộ ngoại tuyến (RESOLVED_MANUAL / DISMISSED)
 * (POST /api/v1/admin/offline-sync-conflicts/{id}/resolve) [UI-10, UX-02, ADR-0007].
 */

import React, { useEffect, useMemo, useState } from 'react'
import { Lock, ShieldAlert, ShieldCheck } from 'lucide-react'
import { DestructiveConfirmDialog, Input, Label, Textarea, toast } from '@/components/ui'
import { getConflictResolutionLabel, getDlqFailureCodeLabel } from '@/constants/domainLabels'
import { normalizeApiError } from '@/services/errorNormalizer'
import { useAuthStore } from '@/store/authStore'
import { useDirtyFormGuard } from '@/hooks'
import { isDateInLockedPeriod, usePayrollPeriodStore } from '@/store/payrollPeriodStore'
import { fromHanoiDateTimeLocalToISO, toHanoiDateTimeLocal } from '@/utils/date'
import type { ConflictResolution, OfflineSyncConflict, ResolveConflictRequest } from '@/types'

export interface ResolveDlqConflictModalProps {
  isOpen: boolean
  onClose: () => void
  conflict: OfflineSyncConflict | null
  onSubmitResolve: (conflictId: number, data: ResolveConflictRequest) => Promise<unknown>
  onSuccess: () => void
}

const ResolveDlqConflictInner: React.FC<
  Omit<ResolveDlqConflictModalProps, 'isOpen' | 'conflict'> & { conflict: OfflineSyncConflict }
> = ({ onClose, conflict, onSubmitResolve, onSuccess }) => {
  const currentUser = useAuthStore((s) => s.user)
  const periods = usePayrollPeriodStore((s) => s.periods)
  const ensurePeriodsLoaded = usePayrollPeriodStore((s) => s.ensurePeriodsLoaded)

  const [resolution, setResolution] = useState<ConflictResolution>('RESOLVED_MANUAL')
  const [resolutionNote, setResolutionNote] = useState('')
  const [overrideTimestamp, setOverrideTimestamp] = useState(() =>
    toHanoiDateTimeLocal(conflict.punchTimestamp)
  )
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  useEffect(() => {
    const year = Number(conflict.punchTimestamp.slice(0, 4))
    if (!Number.isNaN(year) && year > 2000) {
      void ensurePeriodsLoaded(year)
    }
  }, [conflict.punchTimestamp, ensurePeriodsLoaded])

  const isSelfApproval =
    currentUser?.id !== undefined && conflict.userId === currentUser.id

  const isPeriodLocked = useMemo(
    () => isDateInLockedPeriod(conflict.punchTimestamp, periods),
    [conflict.punchTimestamp, periods]
  )

  const trimmedNote = resolutionNote.trim()
  const isNoteValid = trimmedNote.length >= 10
  const isAdminFallback = currentUser?.role === 'ADMIN'
  const isDirty = resolutionNote.trim().length > 0 || resolution !== 'RESOLVED_MANUAL'
  const { confirmClose } = useDirtyFormGuard({ isDirty, isOpen: true })
  const handleRequestClose = () => confirmClose(onClose)

  const impactItems =
    resolution === 'RESOLVED_MANUAL'
      ? [
          `Tạo/khôi phục bản ghi chấm công cho ${conflict.fullName || `Nhân sự #${conflict.userId}`} từ lượt chấm tại trạm ${conflict.kioskId}.`,
          'Trạng thái xung đột chuyển thành Đã ghi nhận thủ công và đồng bộ cập nhật về trạm chấm công.',
          isAdminFallback
            ? 'Vai trò quản trị hệ thống thực hiện sẽ được gắn cờ kiểm toán ghi đè thủ công.'
            : 'Hành động được ghi nhận bất biến vào nhật ký kiểm toán.',
        ]
      : [
          `Loại bỏ vĩnh viễn bản ghi ngoại tuyến #${conflict.id} (không ghi nhận vào bảng công).`,
          'Trạng thái xung đột chuyển thành Đã bỏ qua và đồng bộ cập nhật về trạm chấm công.',
          isAdminFallback
            ? 'Vai trò quản trị hệ thống thực hiện sẽ được gắn cờ kiểm toán ghi đè thủ công.'
            : 'Hành động được ghi nhận bất biến vào nhật ký kiểm toán.',
        ]

  const handleConfirm = async () => {
    if (isSelfApproval) {
      setErrorMessage(
        'Không thể tự giải tỏa xung đột của chính mình.'
      )
      return
    }
    if (isPeriodLocked) {
      setErrorMessage('Ngày chấm công thuộc kỳ công đã chốt, không thể xử lý xung đột.')
      return
    }
    if (!isNoteValid) {
      setErrorMessage('Vui lòng nhập lý do giải tỏa (tối thiểu 10 ký tự).')
      return
    }

    setIsSubmitting(true)
    setErrorMessage(null)
    try {
      const overrideIso =
        resolution === 'RESOLVED_MANUAL' && overrideTimestamp
          ? fromHanoiDateTimeLocalToISO(overrideTimestamp) || null
          : null

      await onSubmitResolve(conflict.id, {
        resolution,
        resolutionNote: trimmedNote,
        overridePunchTimestamp: overrideIso,
      })
      toast.success(`Đã xử lý xung đột ngoại tuyến #${conflict.id}.`)
      onSuccess()
      onClose()
    } catch (err) {
      setErrorMessage(normalizeApiError(err).message)
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <DestructiveConfirmDialog
      isOpen={true}
      onClose={handleRequestClose}
      onConfirm={handleConfirm}
      title={`Giải tỏa xung đột ngoại tuyến #${conflict.id}`}
      description={`Lý do: ${getDlqFailureCodeLabel(conflict.failureCode)} • Nhân sự: ${
        conflict.fullName || `#${conflict.userId}`
      } (${conflict.employeeCode || conflict.kioskId})`}
      severity={resolution === 'DISMISSED' ? 'danger' : 'warning'}
      impactItems={impactItems}
      requireAcknowledgeCheckbox={true}
      acknowledgeLabel="Tôi đã đối chiếu chứng từ thực tế và xác nhận quyết định giải tỏa xung đột này."
      confirmLabel={
        resolution === 'RESOLVED_MANUAL' ? 'Công nhận bản ghi công' : 'Xác nhận hủy bỏ xung đột'
      }
      cancelLabel="Hủy"
      isLoading={isSubmitting}
      isConfirmDisabled={isSelfApproval || isPeriodLocked || !isNoteValid}
      error={errorMessage}
      dataTestId="resolve-dlq-modal"
    >
      {isAdminFallback && (
        <div
          role="status"
          data-testid="dlq-admin-fallback-notice"
          className="p-3 rounded-xl bg-indigo-50/80 border border-indigo-200 text-indigo-900 text-xs flex items-start gap-2"
        >
          <ShieldCheck className="w-4 h-4 shrink-0 text-indigo-600 mt-0.5" />
          <span>
            Bạn đang thao tác ở chế độ dự phòng quản trị hệ thống. Mọi quyết định xử lý sẽ được ghi nhận vào nhật ký kiểm toán với cờ ghi đè thủ công.
          </span>
        </div>
      )}

      {isSelfApproval && (
        <div
          role="alert"
          data-testid="dlq-self-approval-guard"
          className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-start gap-2"
        >
          <ShieldAlert className="w-4 h-4 shrink-0 text-amber-600 mt-0.5" />
          <span>Không thể tự giải tỏa xung đột của chính mình.</span>
        </div>
      )}

      {isPeriodLocked && (
        <div
          role="alert"
          data-testid="dlq-period-locked-banner"
          className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-start gap-2"
        >
          <Lock className="w-4 h-4 shrink-0 text-amber-700 mt-0.5" />
          <span>Kỳ công của ngày chấm công này đã bị chốt.</span>
        </div>
      )}

      <div className="space-y-3 text-xs">
        <fieldset className="space-y-1.5">
          <legend className="font-semibold text-slate-800 mb-1.5">
            Phương án giải tỏa <span className="text-status-danger">*</span>
          </legend>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <label
              htmlFor="dlq-resolution-manual"
              className={`p-2.5 rounded-xl border cursor-pointer flex items-start gap-2 ${
                resolution === 'RESOLVED_MANUAL'
                  ? 'border-indigo-500 bg-indigo-50/70'
                  : 'border-slate-200 hover:bg-slate-50'
              }`}
            >
              <span className="shrink-0 mt-0.5 block">
                <Input
                  id="dlq-resolution-manual"
                  type="radio"
                  name="dlqResolution"
                  value="RESOLVED_MANUAL"
                  data-testid="dlq-resolution-manual"
                  checked={resolution === 'RESOLVED_MANUAL'}
                  onChange={() => setResolution('RESOLVED_MANUAL')}
                  disabled={isSubmitting}
                  inputSize="sm"
                  className="w-4 h-4 min-h-0 h-4 p-0 border-0 shadow-none"
                />
              </span>
              <span className="block">
                <span className="font-bold text-slate-900 block">
                  {getConflictResolutionLabel('RESOLVED_MANUAL')}
                </span>
                Ghi nhận lượt công hợp lệ
              </span>
            </label>

            <label
              htmlFor="dlq-resolution-dismissed"
              className={`p-2.5 rounded-xl border cursor-pointer flex items-start gap-2 ${
                resolution === 'DISMISSED'
                  ? 'border-rose-500 bg-rose-50/70'
                  : 'border-slate-200 hover:bg-slate-50'
              }`}
            >
              <span className="shrink-0 mt-0.5 block">
                <Input
                  id="dlq-resolution-dismissed"
                  type="radio"
                  name="dlqResolution"
                  value="DISMISSED"
                  data-testid="dlq-resolution-dismissed"
                  checked={resolution === 'DISMISSED'}
                  onChange={() => setResolution('DISMISSED')}
                  disabled={isSubmitting}
                  inputSize="sm"
                  className="w-4 h-4 min-h-0 h-4 p-0 border-0 shadow-none"
                />
              </span>
              <span className="block">
                <span className="font-bold text-slate-900 block">
                  {getConflictResolutionLabel('DISMISSED')}
                </span>
                Loại bỏ bản ghi xung đột
              </span>
            </label>
          </div>
        </fieldset>

        {resolution === 'RESOLVED_MANUAL' && (
          <Input
            id="dlq-override-timestamp"
            type="datetime-local"
            data-testid="dlq-override-timestamp-input"
            label="Mốc giờ chấm công công nhận (tùy chọn ghi đè)"
            value={overrideTimestamp}
            onChange={(e) => setOverrideTimestamp(e.target.value)}
            disabled={isSubmitting}
          />
        )}

        <div className="space-y-1.5">
          <div className="flex justify-between items-center">
            <Label htmlFor="dlq-resolution-note" className="font-semibold text-slate-800">
              Lý do xử lý <span className="text-status-danger">*</span>
            </Label>
            <span className="text-2xs text-slate-600">{resolutionNote.length}/500</span>
          </div>
          <Textarea
            id="dlq-resolution-note"
            data-testid="dlq-resolution-note-input"
            rows={3}
            maxLength={500}
            required
            value={resolutionNote}
            onChange={(e) => setResolutionNote(e.target.value)}
            disabled={isSubmitting || isSelfApproval || isPeriodLocked}
            placeholder="Nhập lý do giải tỏa xung đột ngoại tuyến (tối thiểu 10 ký tự)..."
            className="text-xs rounded-xl border-slate-200 p-2.5"
          />
          {resolutionNote.length > 0 && !isNoteValid && (
            <p className="text-2xs text-amber-700">
              Lý do cần tối thiểu 10 ký tự (còn thiếu {10 - trimmedNote.length} ký tự).
            </p>
          )}
        </div>
      </div>
    </DestructiveConfirmDialog>
  )
}

export const ResolveDlqConflictModal: React.FC<ResolveDlqConflictModalProps> = ({
  isOpen,
  onClose,
  conflict,
  onSubmitResolve,
  onSuccess,
}) => {
  if (!isOpen || !conflict) return null
  return (
    <ResolveDlqConflictInner
      key={conflict.id}
      onClose={onClose}
      conflict={conflict}
      onSubmitResolve={onSubmitResolve}
      onSuccess={onSuccess}
    />
  )
}
