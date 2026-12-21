/**
 * Dịch vụ Đăng xuất & Thu hồi Phiên Làm việc (LogoutService - APD-WEB-009, API-WEB-015, DD-WEB-004).
 *
 * Gửi yêu cầu thu hồi Refresh Token lên Backend (POST /api/v1/auth/logout),
 * dọn dẹp sạch sẽ Storage phía trình duyệt và phát sự kiện đồng bộ đa tab.
 */

import { apiClient } from './apiClient'
import { safeLocalStorage, AUTH_STORAGE_KEY } from './storage'
import { clearLocalSession } from './sessionCleanup'
import { consentService } from './consentService'
import { useAuthStore } from '@/store/authStore'
import { usePayrollPeriodStore } from '@/store/payrollPeriodStore'
import type { AuthSession } from '@/types'
import { stompClientService } from './stompClientService'

export class LogoutService {
  /**
   * Đăng xuất khỏi hệ thống:
   * 1. Gọi POST /api/v1/auth/logout (qua HttpOnly cookie hoặc refreshToken fallback).
   * 2. Xóa sạch LocalStorage/SessionStorage và cập nhật AuthStore.
   * 3. Luôn đảm bảo xóa session cục bộ kể cả khi request Backend gặp lỗi mạng.
   */
  async logout(): Promise<void> {
    try {
      const { session, isAuthenticated } = useAuthStore.getState()
      const stored = safeLocalStorage.getItem<Partial<AuthSession>>(AUTH_STORAGE_KEY)
      const refreshToken = session?.refreshToken || stored?.refreshToken

      if (refreshToken) {
        await apiClient.post('/api/v1/auth/logout', { refreshToken })
      } else if (isAuthenticated) {
        await apiClient.post('/api/v1/auth/logout')
      }
    } catch (error) {
      if (import.meta.env.DEV) {
        console.warn('Đăng xuất backend có cảnh báo, tiếp tục dọn dẹp local storage:', error)
      }
    } finally {
      this.clearLocalSession()
    }
  }

  /**
   * Dọn sạch toàn bộ phiên lưu trữ cục bộ phía Client và cập nhật Zustand store
   */
  clearLocalSession(): void {
    clearLocalSession()
    consentService.clearConsentSession()
    usePayrollPeriodStore.getState().clearStore()
    void stompClientService.deactivate().catch(() => {})
  }
}

export const logoutService = new LogoutService()
