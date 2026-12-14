/**
 * Biểu mẫu Đặt lại Mật khẩu bằng Token Một Lần TTL 15 phút (UI-01, FR-23).
 * Hỗ trợ cả luồng quên mật khẩu lẫn kích hoạt tài khoản nhập hàng loạt.
 */

import React, { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { AlertCircle, ArrowLeft, CheckCircle2, Eye, EyeOff } from 'lucide-react'
import {
  calculatePasswordStrength,
  meetsFr23PasswordPolicy,
} from '@/components/account/passwordStrength'
import { Button, Input } from '@/components/ui'

const STRENGTH_WIDTH_CLASS: Record<number, string> = {
  0: 'w-0',
  1: 'w-1/5',
  2: 'w-2/5',
  3: 'w-3/5',
  4: 'w-4/5',
  5: 'w-full',
}

export interface ResetPasswordFormProps {
  onSubmit: (payload: { token: string; newPassword: string }) => Promise<void>
}

export const ResetPasswordForm: React.FC<ResetPasswordFormProps> = ({ onSubmit }) => {
  const [searchParams] = useSearchParams()
  const tokenFromUrl = (searchParams.get('token') ?? '').trim()

  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showNew, setShowNew] = useState(false)
  const [showConfirm, setShowConfirm] = useState(false)

  const [isSubmitting, setIsSubmitting] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [isSuccess, setIsSuccess] = useState(false)

  const strength = calculatePasswordStrength(newPassword)
  const isTokenMissing = !tokenFromUrl

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (isSubmitting) return

    if (isTokenMissing) {
      setErrorMessage('Liên kết đặt lại mật khẩu thiếu mã xác thực hoặc không hợp lệ.')
      return
    }
    if (newPassword.length < 8) {
      setErrorMessage('Mật khẩu mới phải có tối thiểu 8 ký tự.')
      return
    }
    if (!meetsFr23PasswordPolicy(newPassword)) {
      setErrorMessage(
        'Mật khẩu mới phải gồm ít nhất 1 chữ hoa, 1 chữ thường, 1 chữ số và 1 ký tự đặc biệt.'
      )
      return
    }
    if (newPassword !== confirmPassword) {
      setErrorMessage('Xác nhận mật khẩu mới không khớp.')
      return
    }

    setIsSubmitting(true)
    setErrorMessage(null)
    try {
      await onSubmit({
        token: tokenFromUrl,
        newPassword,
      })
      setIsSuccess(true)
    } catch (err: unknown) {
      setErrorMessage(
        err instanceof Error && err.message
          ? err.message
          : 'Liên kết đặt lại mật khẩu không hợp lệ, đã được sử dụng hoặc đã hết hạn.'
      )
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <div className="space-y-5" data-testid="reset-password-form-container">
      <div className="space-y-1">
        <h2 className="text-xl sm:text-2xl font-bold text-text-primary tracking-tight">
          Đặt lại mật khẩu mới
        </h2>
        <p className="text-xs sm:text-sm text-text-secondary">
          Thiết lập mật khẩu mới (tối thiểu 8 ký tự, gồm chữ hoa, chữ thường, chữ số và ký tự đặc biệt). Toàn bộ phiên đăng nhập cũ sẽ tự động bị thu hồi.
        </p>
      </div>

      {isTokenMissing && !isSuccess && (
        <div
          data-testid="reset-token-missing-alert"
          role="alert"
          className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs leading-relaxed flex items-start gap-2.5"
        >
          <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-semibold">Không tìm thấy mã xác thực hợp lệ trong đường dẫn.</p>
            <p>
              Vui lòng yêu cầu gửi lại liên kết đặt lại mật khẩu từ trang{' '}
              <Link to="/forgot-password" className="font-semibold underline text-amber-950">
                Quên mật khẩu
              </Link>
              .
            </p>
          </div>
        </div>
      )}

      {errorMessage && (
        <div
          id="reset-password-error"
          data-testid="reset-password-error"
          role="alert"
          aria-live="assertive"
          className="p-3 bg-rose-50 border border-rose-200 text-rose-700 text-xs sm:text-sm rounded-xl"
        >
          {errorMessage}
        </div>
      )}

      {isSuccess ? (
        <div
          data-testid="reset-password-success"
          role="status"
          aria-live="polite"
          className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 space-y-3"
        >
          <div className="flex items-start gap-2.5">
            <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
            <div className="text-xs sm:text-sm leading-relaxed">
              <p className="font-semibold">Đặt lại mật khẩu thành công</p>
              <p className="mt-1">
                Mật khẩu mới đã được áp dụng và các phiên đăng nhập trước đó đã được thu hồi an toàn.
              </p>
            </div>
          </div>
          <Link
            to="/login"
            data-testid="reset-success-login-link"
            className="inline-flex w-full min-h-[44px] items-center justify-center rounded-xl bg-brand-primary hover:bg-brand-hover text-white text-xs sm:text-sm font-semibold transition-colors"
          >
            Đăng nhập ngay
          </Link>
        </div>
      ) : (
        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <div>
            <Input
              id="reset-new-password"
              data-testid="reset-new-password"
              type={showNew ? 'text' : 'password'}
              label={
                <>
                  Mật khẩu mới <span className="text-status-danger">*</span>
                </>
              }
              required
              minLength={8}
              maxLength={128}
              autoComplete="new-password"
              disabled={isSubmitting || isTokenMissing}
              hasError={Boolean(errorMessage)}
              aria-invalid={errorMessage ? 'true' : undefined}
              aria-describedby={errorMessage ? 'reset-password-error' : undefined}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Tối thiểu 8 ký tự, gồm chữ hoa, chữ thường, số, ký tự đặc biệt"
              rightIcon={
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={() => setShowNew((prev) => !prev)}
                  className="min-w-[44px] min-h-[44px] w-8 h-8 flex items-center justify-center rounded-lg text-text-muted hover:text-text-primary focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-indigo-600 cursor-pointer"
                  aria-label={showNew ? 'Ẩn mật khẩu mới' : 'Hiện mật khẩu mới'}
                >
                  {showNew ? <EyeOff size={18} /> : <Eye size={18} />}
                </Button>
              }
            />

            {newPassword && (
              <div
                data-testid="reset-password-strength-meter"
                className="mt-2"
                role="region"
                aria-label="Độ mạnh mật khẩu"
              >
                <div className="flex items-center justify-between text-[11px] mb-1 font-medium text-text-secondary">
                  <span>Độ mạnh:</span>
                  <span
                    className={`font-semibold ${
                      strength.score <= 2
                        ? 'text-rose-600'
                        : strength.score === 3
                          ? 'text-amber-600'
                          : 'text-emerald-600'
                    }`}
                  >
                    {strength.label}
                  </span>
                </div>
                <div
                  role="progressbar"
                  aria-valuenow={strength.score}
                  aria-valuemin={0}
                  aria-valuemax={5}
                  aria-valuetext={strength.label}
                  className="h-1.5 w-full bg-slate-200 rounded-full overflow-hidden"
                >
                  <div
                    className={`h-full transition-all duration-300 ${strength.colorClass} ${
                      STRENGTH_WIDTH_CLASS[strength.score] ?? 'w-0'
                    }`}
                  />
                </div>
              </div>
            )}
          </div>

          <Input
            id="reset-confirm-password"
            data-testid="reset-confirm-password"
            type={showConfirm ? 'text' : 'password'}
            label={
              <>
                Xác nhận mật khẩu mới <span className="text-status-danger">*</span>
              </>
            }
            required
            minLength={8}
            maxLength={128}
            autoComplete="new-password"
            disabled={isSubmitting || isTokenMissing}
            hasError={Boolean(errorMessage)}
            aria-invalid={errorMessage ? 'true' : undefined}
            aria-describedby={errorMessage ? 'reset-password-error' : undefined}
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            placeholder="Nhập lại mật khẩu mới"
            rightIcon={
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => setShowConfirm((prev) => !prev)}
                className="min-w-[44px] min-h-[44px] w-8 h-8 flex items-center justify-center rounded-lg text-text-muted hover:text-text-primary focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-indigo-600 cursor-pointer"
                aria-label={showConfirm ? 'Ẩn xác nhận mật khẩu' : 'Hiện xác nhận mật khẩu'}
              >
                {showConfirm ? <EyeOff size={18} /> : <Eye size={18} />}
              </Button>
            }
          />

          <Button
            type="submit"
            id="reset-password-submit"
            data-testid="reset-password-submit"
            disabled={isTokenMissing}
            isLoading={isSubmitting}
            loadingText="Đang cập nhật..."
            className="w-full min-h-[44px]"
          >
            Xác nhận đặt lại mật khẩu
          </Button>
        </form>
      )}

      <div className="pt-2 border-t border-border-subtle flex items-center justify-between text-xs">
        <Link
          to="/login"
          className="inline-flex items-center gap-1.5 font-semibold text-brand-primary hover:text-brand-hover focus-visible:outline-hidden focus-visible:underline"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Quay lại đăng nhập</span>
        </Link>
        <Link
          to="/forgot-password"
          className="font-medium text-text-secondary hover:text-text-primary focus-visible:outline-hidden focus-visible:underline"
        >
          Gửi lại liên kết mới
        </Link>
      </div>
    </div>
  )
}
