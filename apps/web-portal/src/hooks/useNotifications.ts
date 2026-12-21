/**
 * Hooks đồng bộ và thao tác Thông báo trong ứng dụng (UI-14, UI-24, CODE-REV-04).
 * Tách lời gọi notificationService khỏi TopHeader và NotificationDrawer để giữ 0 direct HTTP trong components/.
 */

import { useState, useEffect, useCallback } from 'react'
import { toast } from '@/components/ui'
import { notificationService } from '@/services/notificationService'
import { normalizeApiError } from '@/services/errorNormalizer'
import { useNotificationStore } from '@/store/notificationStore'
import type { NotificationItem } from '@/types'

const UNREAD_POLL_INTERVAL_MS = 30000

function isItemRead(item: NotificationItem): boolean {
  return Boolean(item.readAt ?? item.isRead)
}

export function useNotificationSync(userId?: number): void {
  const initUser = useNotificationStore((s) => s.initUser)
  const setNotifications = useNotificationStore((s) => s.setNotifications)
  const setUnreadCount = useNotificationStore((s) => s.setUnreadCount)

  useEffect(() => {
    if (!userId) return

    let active = true
    initUser(userId)

    const syncUnreadCount = () => {
      notificationService
        .getUnreadCount()
        .then((count) => {
          if (active) setUnreadCount(count)
        })
        .catch(() => {
          // Bỏ qua lỗi mạng tạm thời khi đồng bộ huy hiệu chưa đọc
        })
    }

    notificationService
      .getNotifications()
      .then((items) => {
        if (!active) return
        const mapped = items.map((res) => ({
          id: res.id,
          userId: res.userId,
          eventType: res.eventType,
          title: res.title,
          message:
            res.body ||
            (res as unknown as { message?: string }).message ||
            '',
          readAt: res.readAt,
          isRead: Boolean(res.readAt ?? res.isRead),
          createdAt: res.createdAt,
        }))
        setNotifications(mapped)
      })
      .catch(() => {
        // Bỏ qua lỗi nạp thông báo nếu chưa có kết nối
      })

    syncUnreadCount()
    const pollTimer = setInterval(syncUnreadCount, UNREAD_POLL_INTERVAL_MS)

    return () => {
      active = false
      clearInterval(pollTimer)
    }
  }, [userId, initUser, setNotifications, setUnreadCount])
}

export function useNotificationDrawerActions(isOpen: boolean) {
  const notifications = useNotificationStore((s) => s.notifications)
  const setNotifications = useNotificationStore((s) => s.setNotifications)
  const setUnreadCount = useNotificationStore((s) => s.setUnreadCount)
  const markAsRead = useNotificationStore((s) => s.markAsRead)
  const markAllAsRead = useNotificationStore((s) => s.markAllAsRead)
  const rollbackMarkAsRead = useNotificationStore((s) => s.rollbackMarkAsRead)

  const [isLoading, setIsLoading] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  const syncNotifications = useCallback(async () => {
    setIsLoading(true)
    setErrorMessage(null)
    try {
      const [listRes, countRes] = await Promise.all([
        notificationService.getNotifications({ page: 0, size: 30, sort: 'createdAt,desc' }),
        notificationService.getUnreadCount().catch(() => undefined),
      ])
      setNotifications(listRes, countRes)
    } catch (err: unknown) {
      const normalized = normalizeApiError(err)
      setErrorMessage(normalized.message || 'Không thể tải danh sách thông báo.')
    } finally {
      setIsLoading(false)
    }
  }, [setNotifications])

  useEffect(() => {
    if (!isOpen) return
    const timer = setTimeout(() => {
      void syncNotifications()
    }, 0)
    return () => clearTimeout(timer)
  }, [isOpen, syncNotifications])

  const handleMarkAllRead = useCallback(async () => {
    const unreadIds = notifications.filter((n) => !isItemRead(n)).map((n) => n.id)
    markAllAsRead()
    try {
      await notificationService.markAllAsRead()
      const freshCount = await notificationService.getUnreadCount().catch(() => 0)
      setUnreadCount(freshCount)
    } catch {
      rollbackMarkAsRead(unreadIds)
      toast.error('Không thể đánh dấu đã đọc tất cả thông báo. Vui lòng thử lại.')
    }
  }, [notifications, markAllAsRead, setUnreadCount, rollbackMarkAsRead])

  const handleItemClick = useCallback(
    async (item: NotificationItem) => {
      if (!isItemRead(item)) {
        markAsRead(item.id)
        try {
          await notificationService.markAsRead(item.id)
          const freshCount = await notificationService.getUnreadCount().catch(() => undefined)
          if (freshCount !== undefined) {
            setUnreadCount(freshCount)
          }
        } catch {
          rollbackMarkAsRead(item.id)
          toast.error('Không thể cập nhật trạng thái thông báo. Vui lòng thử lại.')
        }
      }
    },
    [markAsRead, setUnreadCount, rollbackMarkAsRead]
  )

  return {
    isLoading,
    errorMessage,
    syncNotifications,
    handleMarkAllRead,
    handleItemClick,
  }
}
