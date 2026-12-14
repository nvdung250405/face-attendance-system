/**
 * Biểu mẫu Quên Mật khẩu / Kích hoạt Tài khoản qua Email Nội bộ (UI-01, FR-23).
 * Luôn hiển thị phản hồi trung tính (202 Accepted) để chống dò tài khoản.
 */

import React, { useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, CheckCircle2, Mail } from 'lucide-react'
import { Button, Input } from '@/components/ui'

export interface ForgotPasswordFormProps {
  onSubmit: (email: string) => Promise<{ message?: string }>
}

export const ForgotPasswordForm: React.FC<ForgotPasswordFormProps> = ({ onSubmit }) => {
  const [email, setEmail] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [submittedMessage, setSubmittedMessage] = useState<string | null>(null)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (isSubmitting) return

    const trimmedEmail = email.trim()
    if (!trimmedEmail) {
      setErrorMessage('Vui lòng nhập địa chỉ email công vụ.')
      return
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setErrorMessage('Địa chỉ email không đúng định dạng.')
      return
    }

    setIsSubmitting(true)
    setErrorMessage(null)
    try {
      const response = await onSubmit(trimmedEmail)
      setSubmittedMessage(
        response.message ||
          'Nếu email hợp lệ và tài khoản đang hoạt động, liên kết đặt lại mật khẩu đã được gửi.'
      )
    } catch (err: unknown) {
      setErrorMessage(
        err instanceof Error && err.message
          ? err.message
          : 'Không thể gửi yêu cầu đặt lại mật khẩu. Vui lòng thử lại sau.'
      )
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <div className="space-y-5" data-testid="forgot-password-form-container">
      <div className="space-y-1">
        <h2 className="text-xl sm:text-2xl font-bold text-text-primary tracking-tight">
          Quên mật khẩu
        </h2>
        <p className="text-xs sm:text-sm text-text-secondary">
          Nhập email doanh nghiệp để nhận liên kết đặt lại mật khẩu hoặc kích hoạt tài khoản lần đầu (hiệu lực 15 phút).
        </p>
      </div>

      {errorMessage && (
        <div
          id="forgot-password-error"
          data-testid="forgot-password-error"
          role="alert"
          aria-live="assertive"
          className="p-3 bg-rose-50 border border-rose-200 text-rose-700 text-xs sm:text-sm rounded-xl"
        >
          {errorMessage}
        </div>
      )}

      {submittedMessage ? (
        <div
          data-testid="forgot-password-success"
          role="status"
          aria-live="polite"
          className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 space-y-2.5"
        >
          <div className="flex items-start gap-2.5">
            <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
            <div className="text-xs sm:text-sm leading-relaxed">
              <p className="font-semibold">Đã tiếp nhận yêu cầu</p>
              <p className="mt-1">{submittedMessage}</p>
            </div>
          </div>
        </div>
      ) : (
        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <Input
            id="forgot-email-input"
            data-testid="forgot-email-input"
            type="email"
            label="Email doanh nghiệp"
            required
            maxLength={128}
            autoComplete="email"
            disabled={isSubmitting}
            hasError={Boolean(errorMessage)}
            aria-invalid={errorMessage ? 'true' : undefined}
            aria-describedby={errorMessage ? 'forgot-password-error' : undefined}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="ten.nv@company.com"
            leftIcon={<Mail className="w-4 h-4" />}
          />

          <Button
            type="submit"
            id="forgot-password-submit"
            data-testid="forgot-password-submit"
            isLoading={isSubmitting}
            loadingText="Đang gửi liên kết..."
            className="w-full min-h-[44px]"
          >
            Gửi liên kết đặt lại mật khẩu
          </Button>
        </form>
      )}

      <div className="pt-2 border-t border-border-subtle flex items-center justify-between text-xs">
        <Link
          to="/login"
          data-testid="back-to-login-link"
          className="inline-flex items-center gap-1.5 font-semibold text-brand-primary hover:text-brand-hover focus-visible:outline-hidden focus-visible:underline"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Quay lại đăng nhập</span>
        </Link>
      </div>
    </div>
  )
}
