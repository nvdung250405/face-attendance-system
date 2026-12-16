/**
 * Zustand Auth Store & Multi-Tab Synchronization (SOL-WEB-001, BLD-WEB-012, DATA-WEB-001).
 * Quản lý thông tin xác thực, vai trò người dùng, banner thu hồi phiên cưỡng bức và đồng bộ đa tab.
 */

import { create } from 'zustand'
import type {
  AuthSession,
  ForcedLogoutBanner,
  ForcedLogoutReason,
  UserProfile,
  UserRole,
} from '@/types'
import { safeLocalStorage, onStorageKeyChange, AUTH_STORAGE_KEY } from '@/services/storage'

export { AUTH_STORAGE_KEY }
export const AUTH_LOGOUT_EVENT_KEY = 'fas_auth_logout_event'

interface CrossTabLogoutMarker {
  type: 'LOGOUT'
  occurredAt: number
}

const FORCED_LOGOUT_MESSAGES: Record<ForcedLogoutReason, string> = {
  SESSION_REVOKED:
    'Phiên đăng nhập của bạn đã bị thu hồi từ máy chủ (đổi mật khẩu, khóa tài khoản hoặc đăng xuất). Vui lòng đăng nhập lại.',
  ROLE_CHANGED:
    'Vai trò phân quyền của tài khoản đã được quản trị viên cập nhật. Vui lòng đăng nhập lại để áp dụng quyền mới.',
}

export function getDefaultPathForRole(role?: UserRole): string {
  switch (role) {
    case 'EMPLOYEE':
      return '/employee/dashboard'
    case 'DPO':
      return '/admin/compliance'
    case 'HR_MANAGER':
    case 'ADMIN':
      return '/admin/dashboard'
    default:
      return '/login'
  }
}

/**
 * Đọc phiên an toàn qua SafeLocalStorage (DTD-WEB-001, DD-WEB-003, SEC-002).
 * Vì accessToken và refreshToken được giữ trong RAM / HttpOnly cookie, khi rehydrate chỉ kiểm tra
 * hồ sơ user hợp lệ; nếu thiếu accessToken sẽ tự làm mới qua HttpOnly cookie ở request đầu tiên.
 */
export function readSessionFromStorage(): AuthSession | null {
  const session = safeLocalStorage.getItem<AuthSession>(AUTH_STORAGE_KEY)
  if (!session || !session.user || typeof session.user !== 'object' || !session.user.role) {
    return null
  }
  return {
    ...session,
    accessToken: session.accessToken ?? '',
  }
}

/**
 * Lưu phiên an toàn qua SafeLocalStorage (DTD-WEB-001, DD-WEB-003, SEC-002, F-TECH-08).
 * Lưu trữ thông tin người dùng; accessToken và refreshToken không ghi ra LocalStorage.
 */
export function writeSessionToStorage(session: AuthSession | null): void {
  if (session) {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { accessToken: _a, refreshToken: _r, ...persistentSession } = session
    safeLocalStorage.setItem(AUTH_STORAGE_KEY, persistentSession)
  } else {
    safeLocalStorage.removeItem(AUTH_STORAGE_KEY)
  }
}

function emitCrossTabLogoutMarker(): void {
  const marker: CrossTabLogoutMarker = {
    type: 'LOGOUT',
    occurredAt: Date.now(),
  }
  safeLocalStorage.setItem(AUTH_LOGOUT_EVENT_KEY, marker)
}

interface AuthState {
  session: AuthSession | null
  user: UserProfile | null
  isAuthenticated: boolean
  isInitialized: boolean
  forcedLogoutBanner: ForcedLogoutBanner | null

  // Actions
  initialize: () => void
  setSession: (session: AuthSession) => void
  clearSession: () => void
  forceLogout: (reason: ForcedLogoutReason, customMessage?: string) => void
  setForcedLogoutBanner: (banner: ForcedLogoutBanner | null) => void
  clearForcedLogoutBanner: () => void
  updateUser: (partialUser: Partial<UserProfile>) => void
}

export const useAuthStore = create<AuthState>((set, get) => {
  const initialSession = readSessionFromStorage()

  return {
    session: initialSession,
    user: initialSession?.user ?? null,
    isAuthenticated: Boolean(initialSession?.user),
    isInitialized: true,
    forcedLogoutBanner: null,

    initialize: () => {
      const existing = readSessionFromStorage()
      if (existing) {
        set({
          session: existing,
          user: existing.user,
          isAuthenticated: true,
          isInitialized: true,
        })
      } else {
        set({
          session: null,
          user: null,
          isAuthenticated: false,
          isInitialized: true,
        })
      }
    },

    setSession: (session: AuthSession) => {
      writeSessionToStorage(session)
      set({
        session,
        user: session.user,
        isAuthenticated: true,
        forcedLogoutBanner: null,
      })
    },

    clearSession: () => {
      writeSessionToStorage(null)
      emitCrossTabLogoutMarker()
      set({
        session: null,
        user: null,
        isAuthenticated: false,
      })
    },

    forceLogout: (reason: ForcedLogoutReason, customMessage?: string) => {
      writeSessionToStorage(null)
      emitCrossTabLogoutMarker()
      set({
        session: null,
        user: null,
        isAuthenticated: false,
        forcedLogoutBanner: {
          reason,
          message: customMessage?.trim() || FORCED_LOGOUT_MESSAGES[reason],
          occurredAt: new Date().toISOString(),
        },
      })
    },

    setForcedLogoutBanner: (banner: ForcedLogoutBanner | null) => {
      set({ forcedLogoutBanner: banner })
    },

    clearForcedLogoutBanner: () => {
      set({ forcedLogoutBanner: null })
    },

    updateUser: (partialUser: Partial<UserProfile>) => {
      const current = get().session
      if (!current) return
      const updatedUser = { ...current.user, ...partialUser }
      const updatedSession = { ...current, user: updatedUser }
      writeSessionToStorage(updatedSession)
      set({
        session: updatedSession,
        user: updatedUser,
      })
    },
  }
})

/**
 * Lắng nghe sự kiện storage trên window để đồng bộ đa tab (DTD-WEB-002, DD-WEB-004).
 * Chỉ đăng xuất khi tab khác xóa session (newValue === null) hoặc phát tín hiệu LOGOUT tường minh;
 * không tự xóa phiên khi payload storage thiếu accessToken/refreshToken (vì token chỉ nằm trong RAM).
 */
export function setupMultiTabAuthSync(): () => void {
  const unbindSessionSync = onStorageKeyChange<AuthSession>(AUTH_STORAGE_KEY, (newSession) => {
    if (!newSession) {
      useAuthStore.setState({
        session: null,
        user: null,
        isAuthenticated: false,
      })
      return
    }
    if (!newSession.user) {
      return
    }

    const currentSession = useAuthStore.getState().session
    const mergedSession: AuthSession = {
      ...newSession,
      accessToken: newSession.accessToken || currentSession?.accessToken || '',
      refreshToken: newSession.refreshToken || currentSession?.refreshToken,
    }
    useAuthStore.setState({
      session: mergedSession,
      user: mergedSession.user,
      isAuthenticated: true,
    })
  })

  const unbindLogoutMarker = onStorageKeyChange<CrossTabLogoutMarker>(
    AUTH_LOGOUT_EVENT_KEY,
    (marker) => {
      if (marker?.type === 'LOGOUT') {
        writeSessionToStorage(null)
        useAuthStore.setState({
          session: null,
          user: null,
          isAuthenticated: false,
        })
      }
    }
  )

  return () => {
    unbindSessionSync()
    unbindLogoutMarker()
  }
}
