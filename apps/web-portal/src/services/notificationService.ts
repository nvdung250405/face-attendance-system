/**
 * Dịch vụ Thông báo Trong Ứng dụng (NotificationService - openapi.yaml, FR-14, DATA-WEB-005).
 */

import { apiClient } from './apiClient'
import { normalizeApiError } from './errorNormalizer'
import {
  unwrapApiResponse,
  type ApiResponse,
  type NotificationItem,
  type NotificationResponse,
  type PagedResponse,
  type PaginatedResult,
  type UnreadNotificationCountResponse,
} from '@/types'

export interface NotificationListParams {
  unreadOnly?: boolean
  page?: number
  size?: number
  sort?: string
}

function normalizeNotification(item: NotificationItem): NotificationResponse {
  const isRead = Boolean(item.readAt ?? item.isRead)
  return {
    ...item,
    body: item.body ?? item.message ?? null,
    message: item.message ?? item.body ?? undefined,
    isRead,
  }
}

export class NotificationService {
  /**
   * Lấy danh sách thông báo của người dùng đang đăng nhập (GET /api/v1/notifications)
   */
  async getNotifications(params?: NotificationListParams): Promise<NotificationResponse[]> {
    try {
      const response = await apiClient.get<
        | PagedResponse<NotificationResponse>
        | ApiResponse<PaginatedResult<NotificationResponse> | NotificationResponse[]>
        | NotificationResponse[]
      >('/api/v1/notifications', { params })
      const data = unwrapApiResponse(response.data)
      if (Array.isArray(data)) return data.map(normalizeNotification)
      if (data && typeof data === 'object' && 'content' in data && Array.isArray(data.content)) {
        return data.content.map(normalizeNotification)
      }
      return []
    } catch (error) {
      throw normalizeApiError(error)
    }
  }

  /**
   * Lấy trang thông báo kèm metadata phân trang (GET /api/v1/notifications)
   */
  async getNotificationsPage(
    params?: NotificationListParams
  ): Promise<PagedResponse<NotificationResponse>> {
    try {
      const response = await apiClient.get<
        PagedResponse<NotificationResponse> | ApiResponse<PagedResponse<NotificationResponse>>
      >('/api/v1/notifications', { params })
      const data = unwrapApiResponse(response.data)
      return {
        ...data,
        content: Array.isArray(data?.content) ? data.content.map(normalizeNotification) : [],
      }
    } catch (error) {
      throw normalizeApiError(error)
    }
  }

  /**
   * Đếm số thông báo chưa đọc của tài khoản hiện tại (GET /api/v1/notifications/unread-count)
   */
  async getUnreadCount(): Promise<number> {
    try {
      const response = await apiClient.get<
        UnreadNotificationCountResponse | ApiResponse<UnreadNotificationCountResponse>
      >('/api/v1/notifications/unread-count')
      const data = unwrapApiResponse(response.data)
      return typeof data?.unreadCount === 'number' ? data.unreadCount : 0
    } catch (error) {
      throw normalizeApiError(error)
    }
  }

  /**
   * Đánh dấu một thông báo cụ thể là đã đọc (PATCH /api/v1/notifications/{id}/read)
   */
  async markAsRead(id: number): Promise<NotificationResponse> {
    try {
      const response = await apiClient.patch<
        NotificationResponse | ApiResponse<NotificationResponse>
      >(`/api/v1/notifications/${id}/read`)
      return normalizeNotification(unwrapApiResponse(response.data))
    } catch (error) {
      throw normalizeApiError(error)
    }
  }

  /**
   * Đánh dấu toàn bộ thông báo là đã đọc (POST /api/v1/notifications/read-all)
   */
  async markAllAsRead(): Promise<void> {
    try {
      await apiClient.post('/api/v1/notifications/read-all')
    } catch (error) {
      throw normalizeApiError(error)
    }
  }
}

export const notificationService = new NotificationService()
