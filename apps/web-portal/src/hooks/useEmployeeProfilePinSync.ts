import { useCallback, useState } from 'react'
import { authService } from '@/services/authService'
import { credentialService, type EmployeePinStatus } from '@/services/credentialService'
import { normalizeApiError } from '@/services/errorNormalizer'
import { useAuthStore } from '@/store/authStore'

export interface UseEmployeeProfilePinSyncResult {
  pinStatus: EmployeePinStatus | null
  isSyncing: boolean
  syncError: string | null
  syncProfileAndPin: () => Promise<{
    profileOk: boolean
    pinOk: boolean
  }>
}

/**
 * Đồng bộ hồ sơ người dùng (/api/v1/auth/me) và trạng thái mã PIN (/api/v1/employee/pin/status)
 * vào AuthStore cho các màn hình nhân viên (WEB-EVAL-06).
 */
export function useEmployeeProfilePinSync(): UseEmployeeProfilePinSyncResult {
  const updateUser = useAuthStore((s) => s.updateUser)
  const [pinStatus, setPinStatus] = useState<EmployeePinStatus | null>(null)
  const [isSyncing, setIsSyncing] = useState(false)
  const [syncError, setSyncError] = useState<string | null>(null)

  const syncProfileAndPin = useCallback(async () => {
    setIsSyncing(true)
    setSyncError(null)
    try {
      const [meRes, pinRes] = await Promise.allSettled([
        authService.getMe(),
        credentialService.getPinStatus(),
      ])

      let firstError: unknown = null

      if (meRes.status === 'fulfilled') {
        updateUser(meRes.value)
      } else {
        firstError = meRes.reason
      }

      if (pinRes.status === 'fulfilled') {
        setPinStatus(pinRes.value)
        updateUser({
          hasPin: pinRes.value.pinConfigured ?? pinRes.value.hasPin,
          pinLockedUntil: pinRes.value.pinLockedUntil ?? null,
        })
      } else if (!firstError) {
        firstError = pinRes.reason
      }

      if (firstError) {
        setSyncError(normalizeApiError(firstError).message)
      }

      return {
        profileOk: meRes.status === 'fulfilled',
        pinOk: pinRes.status === 'fulfilled',
      }
    } finally {
      setIsSyncing(false)
    }
  }, [updateUser])

  return {
    pinStatus,
    isSyncing,
    syncError,
    syncProfileAndPin,
  }
}
