import { afterEach } from 'vitest'
import { cleanup } from '@testing-library/react'
import { safeLocalStorage, safeSessionStorage } from '@/services/storage'
import {
  useAuthStore,
  useKioskRegistryStore,
  useNotificationStore,
  usePayrollPeriodStore,
  useStompConnectionStore,
  useToastStore,
} from '@/store'
import { useDirtyConfirmStore } from '@/store/dirtyConfirmStore'

afterEach(() => {
  cleanup()

  // Reset all 7 Zustand stores cleanly between tests
  useAuthStore.getState().clearSession()
  useAuthStore.getState().clearForcedLogoutBanner()
  usePayrollPeriodStore.getState().clearStore()
  useKioskRegistryStore.getState().clearStore()
  useNotificationStore.getState().clearStore()
  useToastStore.getState().clearToasts()
  useStompConnectionStore.setState({ status: 'DISCONNECTED' })
  useDirtyConfirmStore.getState().cancel()

  // Clear persisted storage after store resets (clearSession writes logout marker)
  safeLocalStorage.clear()
  safeSessionStorage.clear()
})
