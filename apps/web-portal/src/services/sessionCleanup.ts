/**
 * Leaf module quản lý dọn dẹp phiên cục bộ phía Client (WEB-EVAL-07).
 * Tách khỏi apiClient / tokenRefreshInterceptor / logoutService để triệt tiêu circular imports.
 */

import { safeLocalStorage, safeSessionStorage, STORAGE_KEYS, AUTH_STORAGE_KEY } from './storage'
import { queryClient } from './queryClient'
import { useAuthStore } from '@/store/authStore'
import { useNotificationStore } from '@/store/notificationStore'
import { useKioskRegistryStore } from '@/store/kioskRegistryStore'

const extraCleanupHooks = new Set<() => void>()

export function registerSessionCleanupHook(hook: () => void): () => void {
  extraCleanupHooks.add(hook)
  return () => {
    extraCleanupHooks.delete(hook)
  }
}

export function clearLocalSession(): void {
  safeLocalStorage.removeItem(AUTH_STORAGE_KEY)
  safeSessionStorage.removeItem(STORAGE_KEYS.CONSENT_SESSION)
  useAuthStore.getState().clearSession()
  useNotificationStore.getState().clearStore()
  useKioskRegistryStore.getState().clearStore()
  queryClient.clear()
  extraCleanupHooks.forEach((hook) => {
    try {
      hook()
    } catch {
      // Bỏ qua lỗi từ hook dọn dẹp phụ
    }
  })
}
