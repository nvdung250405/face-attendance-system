/**
 * NotificationStateStore (openapi.yaml, DTD-WEB-004, DATA-WEB-005, DD-WEB-020).
 *
 * Quản lý trạng thái thông báo trong ứng dụng phía Client:
 * - Lưu trữ in-memory, phân tách hoàn toàn theo `userId`.
 * - Hỗ trợ đồng bộ readAt (OpenAPI) lẫn isRead (tương thích tạm thời).
 */

import { create } from 'zustand'
import type { NotificationItem } from '@/types'

function isNotificationRead(item: NotificationItem): boolean {
  return Boolean(item.readAt ?? item.isRead)
}

export interface NotificationState {
  userId: number | string | null
  notifications: NotificationItem[]
  unreadCount: number
  isOpen: boolean

  // Actions
  initUser: (userId: number | string | null) => void
  setNotifications: (items: NotificationItem[], unreadCount?: number) => void
  setUnreadCount: (unreadCount: number) => void
  addNotification: (item: NotificationItem) => void
  markAsRead: (id: number) => void
  markAllAsRead: () => void
  rollbackMarkAsRead: (ids: number | number[]) => void
  restoreState: (snapshot: { notifications: NotificationItem[]; unreadCount: number }) => void
  setIsOpen: (isOpen: boolean) => void
  clearStore: () => void
  reset: () => void
}

export const useNotificationStore = create<NotificationState>((set, get) => ({
  userId: null,
  notifications: [],
  unreadCount: 0,
  isOpen: false,

  initUser: (userId: number | string | null) => {
    const currentUserId = get().userId
    if (currentUserId !== userId) {
      set({
        userId,
        notifications: [],
        unreadCount: 0,
        isOpen: false,
      })
    }
  },

  setNotifications: (items: NotificationItem[], explicitUnreadCount?: number) => {
    const calculatedUnread =
      explicitUnreadCount !== undefined
        ? explicitUnreadCount
        : items.filter((n) => !isNotificationRead(n)).length

    set({
      notifications: items,
      unreadCount: Math.max(0, calculatedUnread),
    })
  },

  setUnreadCount: (unreadCount: number) => {
    set({ unreadCount: Math.max(0, unreadCount) })
  },

  addNotification: (item: NotificationItem) => {
    set((state) => {
      const exists = state.notifications.some((n) => n.id === item.id)
      if (exists) {
        return state
      }

      const updated = [item, ...state.notifications]
      const increment = isNotificationRead(item) ? 0 : 1

      return {
        notifications: updated,
        unreadCount: state.unreadCount + increment,
      }
    })
  },

  markAsRead: (id: number) => {
    set((state) => {
      const target = state.notifications.find((n) => n.id === id)
      if (!target || isNotificationRead(target)) {
        return state
      }

      const nowIso = new Date().toISOString()
      const updated = state.notifications.map((n) =>
        n.id === id ? { ...n, readAt: n.readAt ?? nowIso, isRead: true } : n
      )

      return {
        notifications: updated,
        unreadCount: Math.max(0, state.unreadCount - 1),
      }
    })
  },

  markAllAsRead: () => {
    const nowIso = new Date().toISOString()
    set((state) => ({
      notifications: state.notifications.map((n) => ({
        ...n,
        readAt: n.readAt ?? nowIso,
        isRead: true,
      })),
      unreadCount: 0,
    }))
  },

  rollbackMarkAsRead: (ids: number | number[]) => {
    const targetIds = new Set(Array.isArray(ids) ? ids : [ids])
    if (targetIds.size === 0) return

    set((state) => {
      let revertedCount = 0
      const updated = state.notifications.map((n) => {
        if (targetIds.has(n.id) && isNotificationRead(n)) {
          revertedCount += 1
          return { ...n, readAt: null, isRead: false }
        }
        return n
      })

      if (revertedCount === 0) {
        return state
      }

      return {
        notifications: updated,
        unreadCount: state.unreadCount + revertedCount,
      }
    })
  },

  restoreState: (snapshot: { notifications: NotificationItem[]; unreadCount: number }) => {
    set((state) => {
      const snapshotIds = new Set(snapshot.notifications.map((n) => n.id))
      const concurrentAdded = state.notifications.filter((n) => !snapshotIds.has(n.id))
      const concurrentUnread = concurrentAdded.filter((n) => !isNotificationRead(n)).length
      return {
        notifications: [...concurrentAdded, ...snapshot.notifications],
        unreadCount: snapshot.unreadCount + concurrentUnread,
      }
    })
  },

  setIsOpen: (isOpen: boolean) => {
    set({ isOpen })
  },

  clearStore: () => {
    set({
      userId: null,
      notifications: [],
      unreadCount: 0,
      isOpen: false,
    })
  },

  reset: () => {
    get().clearStore()
  },
}))
