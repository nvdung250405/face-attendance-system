/**
 * SubmitExcuseModal: Modal Nộp Đơn Giải Trình Công Dành Cho Nhân Viên (UI-16, FR-15).
 * Hỗ trợ đầy đủ cả 2 loại đơn chuẩn OpenAPI:
 * - ADJUST_PUNCH: Điều chỉnh lượt chấm công đã có (yêu cầu attendanceLogId).
 * - MISSING_PUNCH: Bổ sung lượt chấm công bị thiếu (attendanceLogId = null, bắt buộc requestedPunchTimestamp).
 */

import React, { useState, useRef, useEffect, useMemo } from 'react'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog'
import { Button, Input, Label, NativeSelect, Textarea } from '@/components/ui'
import { normalizeApiError } from '@/services/errorNormalizer'
import { getExcuseTypeLabel, getPunchTypeLabel } from '@/constants/domainLabels'
import {
  formatLocalDateISO,
  fromHanoiDateTimeLocalToISO,
  toHanoiDateISO,
} from '@/utils/date'
import { useDirtyFormGuard } from '@/hooks'
import { AlertTriangle, Clock, Send, CheckCircle2 } from 'lucide-react'
import type { ExcuseType, PunchType } from '@/types'

export interface SubmitExcusePayload {
  excuseType: ExcuseType
  attendanceLogId?: number | null
  targetDate: string
  punchType: PunchType
  requestedPunchTimestamp?: string | null
  reason: string
}

export interface ExcusePunchOption {
  logId: number
  label: string
  punchTime?: string
  date?: string
  punchType?: PunchType
}

export interface SubmitExcuseModalProps {
  isOpen: boolean
  onClose: () => void
  attendanceLogId?: number
  punchOptions?: ExcusePunchOption[]
  attendanceDate?: string
  currentPunchTime?: string
  defaultExcuseType?: ExcuseType
  defaultPunchType?: PunchType
  onSubmitExcuse?: (payload: SubmitExcusePayload) => Promise<unknown>
  onSuccess?: () => void
}

const SubmitExcuseModalInner: React.FC<
  Omit<SubmitExcuseModalProps, 'isOpen'> & {
    onForceClose: () => void
    onDirtyChange: (dirty: boolean) => void
  }
> = ({
  onClose,
  onForceClose,
  onDirtyChange,
  attendanceLogId,
  punchOptions,
  attendanceDate,
  currentPunchTime,
  defaultExcuseType,
  defaultPunchType,
  onSubmitExcuse,
  onSuccess,
}) => {
  const initialHasLog = Boolean(attendanceLogId || (punchOptions && punchOptions.length > 0))
  const [excuseType, setExcuseType] = useState<ExcuseType>(
    defaultExcuseType ?? (initialHasLog ? 'ADJUST_PUNCH' : 'MISSING_PUNCH')
  )
  const [selectedLogId, setSelectedLogId] = useState<number | undefined>(attendanceLogId)
  const [targetDate, setTargetDate] = useState<string>(
    () => (attendanceDate ? toHanoiDateISO(attendanceDate) : '') || formatLocalDateISO(new Date())
  )
  const [punchType, setPunchType] = useState<PunchType>(defaultPunchType ?? 'CHECK_IN')
  const [reason, setReason] = useState('')
  const [requestedPunchTimestamp, setRequestedPunchTimestamp] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [isSuccess, setIsSuccess] = useState(false)
  const successTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const isDirty = reason.trim().length > 0 || requestedPunchTimestamp.trim().length > 0
  useEffect(() => {
    onDirtyChange(isDirty && !isSuccess)
  }, [isDirty, isSuccess, onDirtyChange])

  const effectiveLogId = useMemo(() => {
    if (excuseType === 'MISSING_PUNCH') return undefined
    if (punchOptions && punchOptions.length > 0) {
      if (selectedLogId && punchOptions.some((opt) => opt.logId === selectedLogId)) {
        return selectedLogId
      }
      if (attendanceLogId && punchOptions.some((opt) => opt.logId === attendanceLogId)) {
        return attendanceLogId
      }
      return punchOptions[0].logId
    }
    return attendanceLogId
  }, [excuseType, punchOptions, selectedLogId, attendanceLogId])

  const selectedOption = useMemo(
    () => punchOptions?.find((opt) => opt.logId === effectiveLogId),
    [punchOptions, effectiveLogId]
  )

  const effectiveDate =
    excuseType === 'ADJUST_PUNCH'
      ? selectedOption?.date || attendanceDate || targetDate
      : targetDate
  const effectivePunchTime = selectedOption?.punchTime || currentPunchTime
  const effectivePunchType: PunchType =
    excuseType === 'ADJUST_PUNCH' && selectedOption?.punchType
      ? selectedOption.punchType
      : punchType

  const ageDays = useMemo(() => {
    if (!effectiveDate) return null
    const todayIso = formatLocalDateISO(new Date())
    const targetIso = toHanoiDateISO(effectiveDate)
    if (!todayIso || !targetIso) return null
    const diffMs = Date.parse(`${todayIso}T00:00:00Z`) - Date.parse(`${targetIso}T00:00:00Z`)
    return Math.floor(diffMs / 86_400_000)
  }, [effectiveDate])

  const isExpiredWindow = ageDays !== null && ageDays > 30

  useEffect(() => {
    return () => {
      if (successTimerRef.current) clearTimeout(successTimerRef.current)
    }
  }, [])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (isSubmitting) return

    if (excuseType === 'ADJUST_PUNCH' && !effectiveLogId) {
      setErrorMessage('Không xác định được lượt chấm công cần điều chỉnh.')
      return
    }

    const normalizedDate = toHanoiDateISO(effectiveDate)
    if (!normalizedDate) {
      setErrorMessage('Vui lòng chọn ngày công cần giải trình hợp lệ.')
      return
    }

    if (isExpiredWindow) {
      setErrorMessage(
        `Ngày chấm công đã quá 30 ngày (${ageDays} ngày), không thể nộp đơn giải trình.`
      )
      return
    }

    const formattedTimestamp = requestedPunchTimestamp
      ? fromHanoiDateTimeLocalToISO(requestedPunchTimestamp) || undefined
      : undefined

    if (excuseType === 'MISSING_PUNCH' && !formattedTimestamp) {
      setErrorMessage(
        `Đơn ${getExcuseTypeLabel('MISSING_PUNCH').toLowerCase()} bắt buộc nhập thời gian đề xuất.`
      )
      return
    }

    const trimmedReason = reason.trim()
    if (trimmedReason.length < 5) {
      setErrorMessage('Vui lòng nhập lý do giải trình (tối thiểu 5 ký tự).')
      return
    }

    if (trimmedReason.length > 1000) {
      setErrorMessage('Lý do giải trình không được vượt quá 1000 ký tự.')
      return
    }

    setErrorMessage(null)
    setIsSubmitting(true)

    try {
      if (!onSubmitExcuse) {
        throw new Error('Thiếu hàm gửi đơn giải trình.')
      }
      await onSubmitExcuse({
        excuseType,
        attendanceLogId: excuseType === 'ADJUST_PUNCH' ? (effectiveLogId ?? null) : null,
        targetDate: normalizedDate,
        punchType: effectivePunchType,
        requestedPunchTimestamp: formattedTimestamp ?? null,
        reason: trimmedReason,
      })

      setIsSuccess(true)
      if (successTimerRef.current) clearTimeout(successTimerRef.current)
      successTimerRef.current = setTimeout(() => {
        setIsSuccess(false)
        setReason('')
        setRequestedPunchTimestamp('')
        onSuccess?.()
        onForceClose()
      }, 1500)
    } catch (err: unknown) {
      const normalized = normalizeApiError(err)
      setErrorMessage(normalized.message || 'Không thể gửi đơn giải trình. Vui lòng thử lại.')
    } finally {
      setIsSubmitting(false)
    }
  }

  const isSubmitDisabled =
    (excuseType === 'ADJUST_PUNCH' && !effectiveLogId) || isExpiredWindow || isSubmitting

  return (
    <>
      <DialogHeader className="pb-1 text-left">
        <DialogTitle className="flex items-center gap-2 text-base font-bold text-slate-900">
          <Clock className="w-5 h-5 text-indigo-600 shrink-0" />
          <span>Nộp Đơn Giải Trình Công</span>
        </DialogTitle>
        <DialogDescription className="text-xs text-slate-500">
          Gửi yêu cầu điều chỉnh lượt công hoặc bổ sung lượt thiếu
          cho ngày <span className="font-semibold text-slate-700">{effectiveDate || 'đã chọn'}</span>.
        </DialogDescription>
      </DialogHeader>

      {isSuccess ? (
        <div className="py-8 flex flex-col items-center justify-center text-center space-y-3">
          <div className="w-12 h-12 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center">
            <CheckCircle2 className="w-6 h-6" />
          </div>
          <h3 className="text-sm font-bold text-slate-900">Nộp đơn thành công!</h3>
          <p className="text-xs text-slate-500 max-w-xs">
            Đơn giải trình của bạn đã được gửi đến bộ phận HR để xem xét phê duyệt.
          </p>
        </div>
      ) : (
        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3.5 py-1">
          {/* Chọn loại giải trình: ADJUST_PUNCH vs MISSING_PUNCH */}
          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-slate-100 text-xs">
            <Button
              type="button"
              variant="ghost"
              disabled={isSubmitting}
              onClick={() => {
                setErrorMessage(null)
                setExcuseType('ADJUST_PUNCH')
              }}
              data-testid="excuse-type-adjust-btn"
              className={`h-auto min-h-0 py-2 px-2.5 rounded-lg text-xs font-semibold transition-colors ${
                excuseType === 'ADJUST_PUNCH'
                  ? 'bg-white text-slate-900 shadow-2xs hover:bg-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Điều chỉnh lượt công
            </Button>
            <Button
              type="button"
              variant="ghost"
              disabled={isSubmitting}
              onClick={() => {
                setErrorMessage(null)
                setExcuseType('MISSING_PUNCH')
              }}
              data-testid="excuse-type-missing-btn"
              className={`h-auto min-h-0 py-2 px-2.5 rounded-lg text-xs font-semibold transition-colors ${
                excuseType === 'MISSING_PUNCH'
                  ? 'bg-white text-slate-900 shadow-2xs hover:bg-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Bổ sung lượt thiếu
            </Button>
          </div>

          {excuseType === 'ADJUST_PUNCH' && !effectiveLogId && (
            <div
              data-testid="excuse-missing-log-id-notice"
              className="p-2.5 rounded-xl bg-amber-50/80 border border-amber-200 text-amber-800 text-xs flex items-start gap-2 leading-relaxed"
            >
              <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600 mt-0.5" />
              <div className="space-y-1">
                <span>
                  Chưa chọn lượt chấm công cần điều chỉnh. Hãy chọn từ chi tiết ngày hoặc chuyển sang
                  chế độ <strong>Bổ sung lượt thiếu</strong>.
                </span>
              </div>
            </div>
          )}

          {isExpiredWindow && (
            <div
              role="alert"
              data-testid="excuse-expired-notice"
              className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-start gap-2 leading-relaxed"
            >
              <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600 mt-0.5" />
              <span>
                Ngày chấm công đã quá 30 ngày ({ageDays} ngày), không thể nộp đơn giải trình.
              </span>
            </div>
          )}

          {/* Bộ chọn lượt chấm công khi ADJUST_PUNCH */}
          {excuseType === 'ADJUST_PUNCH' && punchOptions && punchOptions.length > 0 && (
            <div className="space-y-1.5">
              <Label htmlFor="excuse-punch-select" className="text-xs font-semibold text-slate-800">
                Lượt chấm công cần điều chỉnh <span className="text-status-danger">*</span>
              </Label>
              <NativeSelect
                id="excuse-punch-select"
                data-testid="excuse-punch-select"
                value={effectiveLogId ?? ''}
                onChange={(e) => setSelectedLogId(Number(e.target.value))}
                className="text-xs rounded-xl border-slate-200 p-2.5 text-slate-900"
              >
                {punchOptions.map((opt) => (
                  <option key={opt.logId} value={opt.logId}>
                    {opt.label}
                  </option>
                ))}
              </NativeSelect>
            </div>
          )}

          {/* Ngày công & Loại lượt (bắt buộc cho MISSING_PUNCH hoặc hiển thị rõ cho ADJUST_PUNCH) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {excuseType === 'MISSING_PUNCH' && (
              <Input
                id="excuse-target-date"
                data-testid="excuse-target-date-input"
                type="date"
                label="Ngày công bị thiếu *"
                value={targetDate}
                onChange={(e) => setTargetDate(e.target.value)}
                required
              />
            )}

            <div className={excuseType === 'ADJUST_PUNCH' ? 'sm:col-span-2 space-y-1.5' : 'space-y-1.5'}>
              <Label htmlFor="excuse-punch-type" className="text-xs font-semibold text-slate-800">
                Loại lượt chấm công <span className="text-status-danger">*</span>
              </Label>
              <NativeSelect
                id="excuse-punch-type"
                data-testid="excuse-punch-type-select"
                value={effectivePunchType}
                disabled={excuseType === 'ADJUST_PUNCH' && Boolean(selectedOption?.punchType)}
                onChange={(e) => setPunchType(e.target.value as PunchType)}
                className="h-10 text-xs rounded-xl border-slate-200 px-3 text-slate-900"
              >
                <option value="CHECK_IN">{getPunchTypeLabel('CHECK_IN')}</option>
                <option value="CHECK_OUT">{getPunchTypeLabel('CHECK_OUT')}</option>
              </NativeSelect>
            </div>
          </div>

          <div className="p-2.5 bg-slate-50 border border-slate-200/80 rounded-xl text-xs space-y-1">
            <div className="flex items-center justify-between text-slate-700">
              <span className="text-slate-500">Ngày chấm công:</span>
              <span className="font-medium text-slate-900">{effectiveDate || 'Hôm nay'}</span>
            </div>
            {excuseType === 'ADJUST_PUNCH' && effectivePunchTime && (
              <div className="flex items-center justify-between text-slate-700">
                <span className="text-slate-500">Giờ ghi nhận:</span>
                <span className="font-mono font-semibold text-amber-700">{effectivePunchTime}</span>
              </div>
            )}
            <div className="text-2xs text-slate-600 pt-1 border-t border-slate-200/60 flex items-center gap-1">
              <span>* Chỉ tiếp nhận đơn giải trình trong vòng 30 ngày kể từ ngày chấm công.</span>
            </div>
          </div>

          {errorMessage && (
            <div
              id="excuse-error-message"
              role="alert"
              aria-live="assertive"
              className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs"
            >
              {errorMessage}
            </div>
          )}

          {/* Giờ đề xuất */}
          <Input
            id="excuse-punch-time"
            data-testid="excuse-punch-time-input"
            type="datetime-local"
            required={excuseType === 'MISSING_PUNCH'}
            label={
              excuseType === 'MISSING_PUNCH' ? (
                <>
                  Thời gian đề xuất ghi nhận <span className="text-status-danger">*</span>
                </>
              ) : (
                <>
                  Thời gian đề xuất điều chỉnh{' '}
                  <span className="text-slate-600 font-normal">(tùy chọn)</span>
                </>
              )
            }
            hint={
              excuseType === 'MISSING_PUNCH'
                ? 'Bắt buộc nhập giờ vào/ra thực tế cần bổ sung.'
                : 'Nếu để trống, HR sẽ xem xét theo ca làm việc đã đăng ký.'
            }
            value={requestedPunchTimestamp}
            onChange={(e) => setRequestedPunchTimestamp(e.target.value)}
          />

          {/* Lý do giải trình */}
          <div className="space-y-1.5">
            <div className="flex justify-between items-center">
              <Label htmlFor="excuse-reason" className="text-xs font-semibold text-slate-800">
                Lý do giải trình <span className="text-status-danger">*</span>
              </Label>
              <span className="text-2xs font-mono text-slate-600">{reason.length}/1000</span>
            </div>
            <Textarea
              id="excuse-reason"
              data-testid="excuse-reason-input"
              rows={3}
              maxLength={1000}
              required
              aria-invalid={Boolean(errorMessage)}
              aria-describedby={errorMessage ? 'excuse-error-message' : undefined}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Ví dụ: Kẹt xe, quên quét khuôn mặt khi ra ca, đi công tác đột xuất..."
              className="text-xs rounded-xl border-slate-200 p-2.5 text-slate-900 placeholder:text-slate-500 resize-none leading-relaxed"
            />
          </div>

          <DialogFooter className="pt-2">
            <Button
              type="button"
              variant="secondary"
              size="md"
              onClick={onClose}
              disabled={isSubmitting}
            >
              Hủy
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="md"
              isLoading={isSubmitting}
              disabled={isSubmitDisabled}
              data-testid="submit-excuse-btn"
              className="gap-1.5"
            >
              <Send className="w-3.5 h-3.5" />
              <span>Gửi đơn</span>
            </Button>
          </DialogFooter>
        </form>
      )}
    </>
  )
}

export const SubmitExcuseModal: React.FC<SubmitExcuseModalProps> = ({
  isOpen,
  onClose,
  ...rest
}) => {
  const [isDirty, setIsDirty] = useState(false)
  const { confirmClose } = useDirtyFormGuard({ isDirty, isOpen })
  const handleRequestClose = () => confirmClose(onClose)

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && handleRequestClose()}>
      <DialogContent className="sm:max-w-lg">
        <SubmitExcuseModalInner
          key={isOpen ? 'open' : 'closed'}
          onClose={handleRequestClose}
          onForceClose={onClose}
          onDirtyChange={setIsDirty}
          {...rest}
        />
      </DialogContent>
    </Dialog>
  )
}
