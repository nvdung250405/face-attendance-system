/**
 * PinManagementModal: Thiết lập, Đổi & Tự Đặt lại Mã PIN Dự phòng 6 Chữ Số (UI-15, FR-05).
 *
 * - Tải trạng thái PIN thực tế từ GET /api/v1/employee/pin khi mở modal.
 * - Hỗ trợ 2 luồng OpenAPI:
 *   1. POST /api/v1/employee/pin { currentPin?, newPin } (thiết lập mới hoặc đổi PIN bằng PIN cũ).
 *   2. POST /api/v1/employee/pin/reset { accountPassword, newPin } (tự đặt lại PIN bằng mật khẩu tài khoản).
 * - Hiển thị bộ đếm ngược PIN_LOCKED từ `pinLockedUntil` hoặc `retryAfterSeconds`.
 */

import React, { useState, useRef, useEffect, useCallback } from 'react'
import {
  Shield,
  Delete,
  RotateCcw,
  CheckCircle2,
  AlertTriangle,
  X,
  ArrowRight,
  Clock,
} from 'lucide-react'
import { useAuthStore } from '@/store/authStore'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { toast } from '@/components/ui'

export interface PinStatusPayload {
  pinConfigured?: boolean
  hasPin?: boolean
  isLocked?: boolean
  pinLockedUntil?: string | null
  failedAttempts?: number
  maxAttempts?: number
}

export interface PinManagementModalProps {
  isOpen: boolean
  onClose: () => void
  onSuccess?: () => void
  initialMode?: 'auto' | 'reset'
  onLoadPinStatus?: () => Promise<PinStatusPayload>
  onSubmitPin?: (payload: { currentPin?: string; newPin: string }) => Promise<PinStatusPayload>
  onResetPin?: (payload: { accountPassword: string; newPin: string }) => Promise<PinStatusPayload>
}

type PinFlowMode = 'set_new' | 'change_with_pin' | 'reset_with_password'
type PinStep = 'password' | 'current_pin' | 'enter_pin' | 'confirm_pin'

function getSecondsUntil(isoStr?: string | null): number {
  if (!isoStr) return 0
  const ms = Date.parse(isoStr)
  if (Number.isNaN(ms)) return 0
  return Math.max(0, Math.ceil((ms - Date.now()) / 1000))
}

function formatLockTimer(totalSeconds: number): string {
  const m = Math.floor(totalSeconds / 60)
  const s = totalSeconds % 60
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

const PinManagementDialog: React.FC<{
  onClose: () => void
  onSuccess?: () => void
  initialMode: 'auto' | 'reset'
  onLoadPinStatus?: () => Promise<PinStatusPayload>
  onSubmitPin?: (payload: { currentPin?: string; newPin: string }) => Promise<PinStatusPayload>
  onResetPin?: (payload: { accountPassword: string; newPin: string }) => Promise<PinStatusPayload>
}> = ({ onClose, onSuccess, initialMode, onLoadPinStatus, onSubmitPin, onResetPin }) => {
  const { user, updateUser } = useAuthStore()
  const fallbackConfigured = Boolean(user?.hasPin)

  const [pinStatus, setPinStatus] = useState<PinStatusPayload | null>(null)
  const [isLoadingStatus, setIsLoadingStatus] = useState(true)

  const isConfigured = Boolean(pinStatus?.pinConfigured ?? pinStatus?.hasPin ?? fallbackConfigured)

  const [mode, setMode] = useState<PinFlowMode>(() =>
    initialMode === 'reset'
      ? 'reset_with_password'
      : fallbackConfigured
        ? 'change_with_pin'
        : 'set_new'
  )

  const [step, setStep] = useState<PinStep>(() => {
    if (initialMode === 'reset') return 'password'
    return fallbackConfigured ? 'current_pin' : 'enter_pin'
  })

  const [accountPassword, setAccountPassword] = useState('')
  const [currentPin, setCurrentPin] = useState('')
  const [pin, setPin] = useState('')
  const [confirmPin, setConfirmPin] = useState('')

  const [lockCountdownSeconds, setLockCountdownSeconds] = useState<number>(0)
  const [isLoading, setIsLoading] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [successMessage, setSuccessMessage] = useState<string | null>(null)

  const stepTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const hasLoadedStatusRef = useRef(false)

  useEffect(() => {
    if (hasLoadedStatusRef.current) return
    hasLoadedStatusRef.current = true
    let ignore = false
    const loadStatus = async () => {
      setIsLoadingStatus(true)
      try {
        if (!onLoadPinStatus) return
        const status = await onLoadPinStatus()
        if (ignore) return
        setPinStatus(status)
        updateUser({
          hasPin: status.pinConfigured ?? status.hasPin,
          pinLockedUntil: status.pinLockedUntil ?? null,
        })

        const lockSecs = getSecondsUntil(status.pinLockedUntil)
        if (status.isLocked && lockSecs > 0) {
          setLockCountdownSeconds(lockSecs)
        } else if (status.isLocked) {
          setLockCountdownSeconds(1)
        }

        if (initialMode === 'reset') {
          setMode('reset_with_password')
          setStep('password')
        } else if (status.pinConfigured ?? status.hasPin) {
          setMode('change_with_pin')
          setStep('current_pin')
        } else {
          setMode('set_new')
          setStep('enter_pin')
        }
      } catch {
        // Fallback giữ nguyên trạng thái từ AuthStore nếu GET /employee/pin tạm lỗi
      } finally {
        if (!ignore) setIsLoadingStatus(false)
      }
    }
    void loadStatus()
    return () => {
      ignore = true
    }
  }, [initialMode, updateUser, onLoadPinStatus])

  useEffect(() => {
    if (lockCountdownSeconds <= 0) return
    const timer = setInterval(() => {
      setLockCountdownSeconds((prev) => (prev <= 1 ? 0 : prev - 1))
    }, 1000)
    return () => clearInterval(timer)
  }, [lockCountdownSeconds])

  useEffect(() => {
    return () => {
      if (stepTimerRef.current) clearTimeout(stepTimerRef.current)
    }
  }, [])

  const handleClose = () => {
    if (isLoading) return
    if (stepTimerRef.current) clearTimeout(stepTimerRef.current)
    onClose()
  }

  const switchMode = useCallback((nextMode: PinFlowMode) => {
    setErrorMessage(null)
    setCurrentPin('')
    setPin('')
    setConfirmPin('')
    setMode(nextMode)
    if (nextMode === 'reset_with_password') {
      setStep('password')
    } else if (nextMode === 'change_with_pin') {
      setStep('current_pin')
    } else {
      setStep('enter_pin')
    }
  }, [])

  const currentPinValue =
    step === 'current_pin' ? currentPin : step === 'enter_pin' ? pin : confirmPin

  const handleKeypadClick = (digit: string) => {
    if (isLoading) return
    setErrorMessage(null)
    if (step === 'current_pin') {
      if (currentPin.length < 6) {
        const nextVal = currentPin + digit
        setCurrentPin(nextVal)
        if (nextVal.length === 6) {
          if (stepTimerRef.current) clearTimeout(stepTimerRef.current)
          stepTimerRef.current = setTimeout(() => setStep('enter_pin'), 200)
        }
      }
    } else if (step === 'enter_pin') {
      if (pin.length < 6) {
        const nextPin = pin + digit
        setPin(nextPin)
        if (nextPin.length === 6) {
          if (stepTimerRef.current) clearTimeout(stepTimerRef.current)
          stepTimerRef.current = setTimeout(() => setStep('confirm_pin'), 250)
        }
      }
    } else if (step === 'confirm_pin') {
      if (confirmPin.length < 6) {
        setConfirmPin((prev) => prev + digit)
      }
    }
  }

  const handleBackspace = () => {
    if (isLoading) return
    setErrorMessage(null)
    if (step === 'current_pin') setCurrentPin((prev) => prev.slice(0, -1))
    else if (step === 'enter_pin') setPin((prev) => prev.slice(0, -1))
    else if (step === 'confirm_pin') setConfirmPin((prev) => prev.slice(0, -1))
  }

  const handleClear = () => {
    if (isLoading) return
    setErrorMessage(null)
    if (step === 'current_pin') setCurrentPin('')
    else if (step === 'enter_pin') setPin('')
    else if (step === 'confirm_pin') setConfirmPin('')
  }

  const handlePasswordVerified = (e: React.FormEvent) => {
    e.preventDefault()
    if (!accountPassword.trim()) {
      setErrorMessage('Vui lòng nhập mật khẩu tài khoản hiện tại.')
      return
    }
    setErrorMessage(null)
    setStep('enter_pin')
  }

  const handleFinalSubmit = async () => {
    setErrorMessage(null)

    if (pin.length !== 6) {
      setErrorMessage('Mã PIN phải bao gồm đúng 6 chữ số.')
      return
    }

    if (confirmPin !== pin) {
      setErrorMessage('Mã PIN xác nhận không khớp. Vui lòng nhập lại.')
      setConfirmPin('')
      return
    }

    try {
      setIsLoading(true)
      let result: PinStatusPayload
      if (mode === 'reset_with_password') {
        if (!onResetPin) {
          throw new Error('Không tìm thấy hàm xử lý đặt lại mã PIN.')
        }
        result = await onResetPin({
          accountPassword,
          newPin: pin,
        })
      } else if (mode === 'change_with_pin') {
        if (!onSubmitPin) {
          throw new Error('Không tìm thấy hàm xử lý cập nhật mã PIN.')
        }
        result = await onSubmitPin({
          currentPin,
          newPin: pin,
        })
      } else {
        if (!onSubmitPin) {
          throw new Error('Không tìm thấy hàm xử lý thiết lập mã PIN.')
        }
        result = await onSubmitPin({
          newPin: pin,
        })
      }

      const msg =
        mode === 'reset_with_password'
          ? 'Đặt lại mã PIN dự phòng thành công!'
          : mode === 'change_with_pin'
            ? 'Đổi mã PIN dự phòng thành công!'
            : 'Thiết lập mã PIN dự phòng thành công! Mã PIN đã có hiệu lực tại mọi trạm chấm công.'
      toast.success(msg)
      setSuccessMessage(msg)
      setLockCountdownSeconds(0)

      updateUser({
        hasPin: result.pinConfigured ?? result.hasPin ?? true,
        pinLockedUntil: null,
      })

      onSuccess?.()
      handleClose()
    } catch (err) {
      const error = err as { statusCode?: number; code?: string; retryAfterSeconds?: number; message?: string }
      if (error.statusCode === 423 || error.code === 'PIN_LOCKED') {
        const secs = error.retryAfterSeconds ?? getSecondsUntil(pinStatus?.pinLockedUntil) ?? 300
        setLockCountdownSeconds(secs > 0 ? secs : 300)
      }
      setErrorMessage(error.message || 'Không thể cập nhật mã PIN. Vui lòng thử lại.')
    } finally {
      setIsLoading(false)
    }
  }

  const isLocked =
    mode !== 'reset_with_password' &&
    (lockCountdownSeconds > 0 || Boolean(pinStatus?.isLocked))

  const stepLabel =
    step === 'current_pin'
      ? 'Bước 1: Nhập 6 số PIN hiện tại'
      : step === 'enter_pin'
        ? mode === 'set_new'
          ? 'Bước 1: Nhập 6 số PIN mới'
          : 'Bước 2: Nhập 6 số PIN mới'
        : 'Xác nhận lại 6 số PIN mới'

  return (
    <div className="space-y-4">
      <DialogHeader className="flex flex-row items-center justify-between pb-3 border-b border-border-subtle">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-brand-50 text-brand-primary flex items-center justify-center shrink-0">
            <Shield className="w-5 h-5 shrink-0" />
          </div>
          <div>
            <DialogTitle className="text-sm font-bold text-slate-900">
              {mode === 'reset_with_password'
                ? 'Đặt Lại Mã PIN Bằng Mật Khẩu'
                : isConfigured
                  ? 'Đổi Mã PIN Dự Phòng'
                  : 'Thiết Lập Mã PIN Dự Phòng'}
            </DialogTitle>
            <DialogDescription id="pin-modal-desc" className="text-xs text-slate-500 mt-0.5">
              {mode === 'reset_with_password'
                ? 'Xác thực mật khẩu tài khoản để đặt lại mã PIN 6 số mới'
                : isConfigured
                  ? 'Nhập mã PIN hiện tại hoặc chuyển sang đặt lại bằng mật khẩu'
                  : 'Mã PIN 6 chữ số dùng để điểm danh tại trạm chấm công'}
            </DialogDescription>
          </div>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={handleClose}
          disabled={isLoading}
          aria-label="Đóng"
          className="w-11 h-11 min-w-[44px] min-h-[44px] rounded-xl text-slate-600 hover:text-slate-700 hover:bg-slate-100"
        >
          <X className="w-5 h-5 shrink-0" />
        </Button>
      </DialogHeader>

      {/* Chọn chế độ nhanh khi đã có PIN */}
      {isConfigured && (
        <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-slate-100 text-xs">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={isLoading || isLoadingStatus}
            onClick={() => switchMode('change_with_pin')}
            data-testid="pin-mode-change-btn"
            className={`h-auto min-h-0 max-sm:min-h-[44px] max-sm:min-w-[44px] py-1.5 px-2 rounded-lg font-semibold ${
              mode === 'change_with_pin'
                ? 'bg-white text-text-primary shadow-2xs hover:bg-white'
                : 'text-text-secondary hover:text-text-primary hover:bg-transparent'
            }`}
          >
            Đổi bằng PIN cũ
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={isLoading || isLoadingStatus}
            onClick={() => switchMode('reset_with_password')}
            data-testid="pin-mode-reset-btn"
            className={`h-auto min-h-0 max-sm:min-h-[44px] max-sm:min-w-[44px] py-1.5 px-2 rounded-lg font-semibold ${
              mode === 'reset_with_password'
                ? 'bg-white text-text-primary shadow-2xs hover:bg-white'
                : 'text-text-secondary hover:text-text-primary hover:bg-transparent'
            }`}
          >
            Đặt lại bằng mật khẩu
          </Button>
        </div>
      )}

      {/* Cảnh báo PIN_LOCKED kèm bộ đếm ngược */}
      {(lockCountdownSeconds > 0 || pinStatus?.isLocked) && (
        <div
          role="alert"
          data-testid="pin-locked-countdown-alert"
          className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 text-xs space-y-1.5"
        >
          <div className="flex items-center justify-between gap-2 font-bold">
            <span className="flex items-center gap-1.5">
              <Clock className="w-4 h-4 text-rose-600 shrink-0" />
              <span>Mã PIN đang tạm khóa</span>
            </span>
            {lockCountdownSeconds > 0 && (
              <span data-testid="pin-modal-countdown-timer" className="font-mono text-rose-700">
                {formatLockTimer(lockCountdownSeconds)}
              </span>
            )}
          </div>
          <p className="text-rose-800">
            Bạn có thể chuyển sang tab <strong>&ldquo;Đặt lại bằng mật khẩu&rdquo;</strong> để mở
            khóa và tạo mã PIN mới ngay lập tức.
          </p>
        </div>
      )}

      {errorMessage && (
        <div
          data-testid="pin-modal-error"
          role="alert"
          aria-live="assertive"
          className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-status-danger text-xs flex items-center gap-2 animate-in fade-in"
        >
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{errorMessage}</span>
        </div>
      )}

      {successMessage && (
        <div
          data-testid="pin-modal-success"
          className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-status-success text-xs flex items-center gap-2 animate-in fade-in"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{successMessage}</span>
        </div>
      )}

      {/* Bước nhập mật khẩu tài khoản (self-reset) */}
      {step === 'password' && (
        <form onSubmit={handlePasswordVerified} className="space-y-4">
          <Input
            id="pin-verify-password-input"
            data-testid="pin-verify-password-input"
            type="password"
            label="Mật khẩu tài khoản"
            hint="Xác thực danh tính trước khi đặt lại mã PIN dự phòng."
            value={accountPassword}
            disabled={isLoading}
            onChange={(e) => setAccountPassword(e.target.value)}
            placeholder="Nhập mật khẩu tài khoản..."
          />

          <Button
            type="submit"
            data-testid="submit-verify-password-btn"
            isLoading={isLoading}
            disabled={isLoading}
            className="w-full py-2.5 min-h-[44px] rounded-xl bg-brand-primary text-white text-sm font-bold hover:bg-brand-hover shadow-xs flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
          >
            <span>Tiếp tục</span>
            <ArrowRight className="w-4 h-4 shrink-0" />
          </Button>
        </form>
      )}

      {/* Bước nhập PIN hiện tại / PIN mới / Xác nhận qua Lưới số ảo Keypad */}
      {(step === 'current_pin' || step === 'enter_pin' || step === 'confirm_pin') && (
        <div className="space-y-4">
          <div className="text-center">
            <span className="text-xs font-bold text-text-primary">{stepLabel}</span>
          </div>

          <div
            data-testid="pin-dots-display"
            role="status"
            aria-live="polite"
            aria-label={`${stepLabel}: đã nhập ${currentPinValue.length} trên 6 số`}
            className="flex items-center justify-center gap-3 py-2"
          >
            {[0, 1, 2, 3, 4, 5].map((idx) => {
              const isFilled = idx < currentPinValue.length
              return (
                <div
                  key={idx}
                  aria-hidden="true"
                  className={`w-3.5 h-3.5 rounded-full transition-all duration-150 ${
                    isFilled
                      ? 'bg-brand-primary scale-110 shadow-xs'
                      : 'bg-slate-200 border border-slate-300'
                  }`}
                />
              )
            })}
          </div>

          <div
            data-testid="virtual-numeric-keypad"
            className="grid grid-cols-3 gap-2 pt-2 max-w-60 mx-auto"
          >
            {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
              <Button
                key={digit}
                type="button"
                variant="outline"
                onClick={() => handleKeypadClick(digit)}
                disabled={isLoading || isLocked}
                data-testid={`keypad-btn-${digit}`}
                aria-label={`Số ${digit}`}
                className="h-12 rounded-2xl bg-slate-50 hover:bg-slate-100 active:bg-brand-50 active:text-brand-primary border-slate-200/80 font-mono font-bold text-base text-text-primary shadow-2xs"
              >
                {digit}
              </Button>
            ))}

            <Button
              type="button"
              variant="outline"
              onClick={handleClear}
              disabled={isLoading || isLocked}
              data-testid="keypad-btn-clear"
              title="Xóa hết"
              aria-label="Xóa toàn bộ mã PIN"
              className="h-12 rounded-2xl bg-slate-50 hover:bg-slate-100 border-slate-200/80 text-text-secondary"
            >
              <RotateCcw className="w-4 h-4 shrink-0" aria-hidden="true" />
            </Button>

            <Button
              type="button"
              variant="outline"
              onClick={() => handleKeypadClick('0')}
              disabled={isLoading || isLocked}
              data-testid={`keypad-btn-0`}
              aria-label="Số 0"
              className="h-12 rounded-2xl bg-slate-50 hover:bg-slate-100 active:bg-brand-50 active:text-brand-primary border-slate-200/80 font-mono font-bold text-base text-text-primary shadow-2xs"
            >
              0
            </Button>

            <Button
              type="button"
              variant="outline"
              onClick={handleBackspace}
              disabled={isLoading || isLocked}
              data-testid="keypad-btn-backspace"
              title="Xóa lùi"
              aria-label="Xóa lùi một số"
              className="h-12 rounded-2xl bg-slate-50 hover:bg-slate-100 border-slate-200/80 text-text-secondary"
            >
              <Delete className="w-4 h-4 shrink-0" aria-hidden="true" />
            </Button>
          </div>

          {step === 'confirm_pin' && (
            <div className="pt-2 flex items-center gap-2">
              <Button
                type="button"
                variant="secondary"
                disabled={isLoading}
                onClick={() => {
                  setStep('enter_pin')
                  setConfirmPin('')
                }}
                className="flex-1 py-2 text-xs min-h-[44px] shrink-0"
              >
                Nhập lại từ đầu
              </Button>
              <Button
                type="button"
                onClick={() => void handleFinalSubmit()}
                disabled={isLoading || isLocked || confirmPin.length !== 6}
                data-testid="submit-pin-confirm-btn"
                isLoading={isLoading}
                className="flex-1 py-2 text-xs min-h-[44px] shrink-0"
              >
                Xác Nhận PIN
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

export const PinManagementModal: React.FC<PinManagementModalProps> = ({
  isOpen,
  onClose,
  onSuccess,
  initialMode = 'auto',
  onLoadPinStatus,
  onSubmitPin,
  onResetPin,
}) => {
  return (
    <Dialog
      open={isOpen}
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      <DialogContent
        data-testid="pin-management-modal"
        hideCloseButton
        aria-describedby="pin-modal-desc"
        className="sm:max-w-sm sm:p-6"
      >
        <PinManagementDialog
          key={isOpen ? `open-${initialMode}` : 'closed'}
          onClose={onClose}
          onSuccess={onSuccess}
          initialMode={initialMode}
          onLoadPinStatus={onLoadPinStatus}
          onSubmitPin={onSubmitPin}
          onResetPin={onResetPin}
        />
      </DialogContent>
    </Dialog>
  )
}
