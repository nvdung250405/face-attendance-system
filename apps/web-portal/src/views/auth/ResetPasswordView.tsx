/**
 * Trang Đặt lại Mật khẩu bằng Token Một Lần (UI-01, FR-23).
 */

import React from 'react'
import { AuthShellLayout, ResetPasswordForm } from '@/components/auth'
import { credentialService } from '@/services/credentialService'
import { normalizeApiError } from '@/services/errorNormalizer'

export const ResetPasswordView: React.FC = () => {
  const handleResetPassword = async (payload: { token: string; newPassword: string }) => {
    try {
      await credentialService.resetPassword(payload)
    } catch (err: unknown) {
      const apiError = normalizeApiError(err)
      throw new Error(
        apiError.message || 'Liên kết đặt lại mật khẩu đã hết hạn hoặc không hợp lệ.',
        { cause: err }
      )
    }
  }

  return (
    <AuthShellLayout>
      <ResetPasswordForm onSubmit={handleResetPassword} />
    </AuthShellLayout>
  )
}

export default ResetPasswordView
