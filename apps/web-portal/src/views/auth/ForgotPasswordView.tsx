/**
 * Trang Quên mật khẩu / Yêu cầu kích hoạt tài khoản (UI-01, FR-23).
 */

import React from 'react'
import { AuthShellLayout, ForgotPasswordForm } from '@/components/auth'
import { credentialService } from '@/services/credentialService'
import { normalizeApiError } from '@/services/errorNormalizer'

export const ForgotPasswordView: React.FC = () => {
  const handleForgotPassword = async (email: string) => {
    try {
      return await credentialService.forgotPassword({ email })
    } catch (err: unknown) {
      const apiError = normalizeApiError(err)
      if (apiError.statusCode === 429 || apiError.code === 'RATE_LIMITED') {
        const retryNote =
          apiError.retryAfterSeconds !== undefined
            ? ` Vui lòng thử lại sau ${apiError.retryAfterSeconds} giây.`
            : ''
        throw new Error(`${apiError.message}${retryNote}`, { cause: err })
      }
      throw new Error(
        apiError.message || 'Không thể gửi yêu cầu đặt lại mật khẩu. Vui lòng thử lại sau.',
        { cause: err }
      )
    }
  }

  return (
    <AuthShellLayout>
      <ForgotPasswordForm onSubmit={handleForgotPassword} />
    </AuthShellLayout>
  )
}

export default ForgotPasswordView
