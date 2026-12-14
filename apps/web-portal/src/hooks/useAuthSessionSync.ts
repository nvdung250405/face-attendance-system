/**
 * Hook đồng bộ phiên làm việc với máy chủ khi đã xác thực (UI-24, CODE-REV-04).
 * Gọi GET /api/v1/auth/me để làm mới hồ sơ người dùng trong authStore và kích hoạt
 * cơ chế làm mới cookie/STOMP sau khi tải lại trang (F5), giữ 0 direct HTTP trong components/.
 */

import { useEffect } from 'react'
import { authService } from '@/services/authService'
import { useAuthStore } from '@/store/authStore'

export function useAuthSessionSync(enabled = true): void {
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated)
  const updateUser = useAuthStore((state) => state.updateUser)

  useEffect(() => {
    if (!enabled || !isAuthenticated) {
      return
    }

    let cancelled = false

    void authService
      .getMe()
      .then((profile) => {
        if (!cancelled) {
          updateUser(profile)
        }
      })
      .catch((error) => {
        if (import.meta.env.DEV) {
          console.warn('[useAuthSessionSync] Không thể đồng bộ phiên người dùng:', error)
        }
      })

    return () => {
      cancelled = true
    }
  }, [enabled, isAuthenticated, updateUser])
}
