/**
 * Hook cung cấp các callback bảo mật tài khoản (đổi mật khẩu, quản lý PIN, đăng xuất)
 * cho TopHeader và các view nhân viên (CODE-REV-04, giữ 0 direct HTTP trong components/).
 */

import { useCallback } from 'react'
import { credentialService } from '@/services/credentialService'
import { normalizeApiError } from '@/services/errorNormalizer'
import { logoutService } from '@/services/logoutService'

function rethrowNormalized(err: unknown): never {
  const normalized = normalizeApiError(err)
  throw Object.assign(new Error(normalized.message, { cause: err }), normalized)
}

export function useAccountSecurityActions() {
  const submitChangePassword = useCallback(
    async (payload: { currentPassword: string; newPassword: string }) => {
      try {
        return await credentialService.changePassword(payload)
      } catch (err: unknown) {
        rethrowNormalized(err)
      }
    },
    []
  )

  const loadPinStatus = useCallback(async () => {
    return await credentialService.getPinStatus()
  }, [])

  const submitPin = useCallback(async (payload: { currentPin?: string; newPin: string }) => {
    try {
      return await credentialService.setOrChangePin(payload)
    } catch (err: unknown) {
      rethrowNormalized(err)
    }
  }, [])

  const resetPin = useCallback(
    async (payload: { accountPassword: string; newPin: string }) => {
      try {
        return await credentialService.resetPin(payload)
      } catch (err: unknown) {
        rethrowNormalized(err)
      }
    },
    []
  )

  const confirmLogout = useCallback(async () => {
    await logoutService.logout()
  }, [])

  return {
    submitChangePassword,
    loadPinStatus,
    submitPin,
    resetPin,
    confirmLogout,
  }
}
