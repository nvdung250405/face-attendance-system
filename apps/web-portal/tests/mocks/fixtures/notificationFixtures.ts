/**
 * Fixtures cho Thông báo Trong Ứng dụng (openapi.yaml, FR-14, DATA-WEB-005).
 */

import type {
  ApiResponse,
  NotificationResponse,
  PaginatedResult,
  UnreadNotificationCountResponse,
} from '@/types'

export const mockNotificationResponses: NotificationResponse[] = [
  {
    id: 101,
    userId: 1042,
    eventType: 'EXCUSE_REQUEST_DECIDED',
    title: 'Đơn giải trình công đã được phê duyệt',
    body: 'Đơn giải trình công ngày 13/10/2026 của bạn đã được phê duyệt.',
    referenceType: 'EXCUSE_REQUEST',
    referenceId: '1',
    readAt: null,
    createdAt: '2026-10-14T08:30:15.000+07:00',
    message: 'Đơn giải trình công ngày 13/10/2026 của bạn đã được phê duyệt.',
    isRead: false,
  },
  {
    id: 102,
    userId: 1042,
    eventType: 'ACCOUNT_CREATED',
    title: 'Kích hoạt hồ sơ nhân sự mới',
    body: 'Tài khoản nhân sự của bạn đã được kích hoạt trên hệ thống FAS.',
    referenceType: 'USER',
    referenceId: '1042',
    readAt: null,
    createdAt: '2026-10-13T16:00:00.000+07:00',
    message: 'Tài khoản nhân sự của bạn đã được kích hoạt trên hệ thống FAS.',
    isRead: false,
  },
  {
    id: 103,
    userId: 1042,
    eventType: 'DATA_REQUEST_UPDATED',
    title: 'Cập nhật yêu cầu quyền dữ liệu cá nhân',
    body: 'Yêu cầu trích xuất dữ liệu cá nhân của bạn đã được hoàn tất bởi DPO.',
    referenceType: 'DATA_SUBJECT_REQUEST',
    referenceId: '1',
    readAt: '2026-10-12T09:15:00.000+07:00',
    createdAt: '2026-10-12T09:10:00.000+07:00',
    message: 'Yêu cầu trích xuất dữ liệu cá nhân của bạn đã được hoàn tất bởi DPO.',
    isRead: true,
  },
]

export const mockNotificationsPageResponse: ApiResponse<PaginatedResult<NotificationResponse>> = {
  success: true,
  code: 'OK',
  message: 'Lấy danh sách thông báo thành công',
  data: {
    content: mockNotificationResponses,
    page: 0,
    size: 20,
    totalElements: mockNotificationResponses.length,
    totalPages: 1,
    first: true,
    last: true,
  },
  timestamp: '2026-10-14T10:00:00.000+07:00',
}

export const mockNotificationsResponse: ApiResponse<NotificationResponse[]> = {
  success: true,
  code: 'OK',
  message: 'Lấy danh sách thông báo thành công',
  data: mockNotificationResponses,
  timestamp: '2026-10-14T10:00:00.000+07:00',
}

export const mockUnreadNotificationCount: ApiResponse<UnreadNotificationCountResponse> = {
  success: true,
  code: 'OK',
  message: 'Thành công',
  data: {
    unreadCount: 2,
  },
  timestamp: '2026-10-14T10:00:00.000+07:00',
}

export const mockMarkAsReadResponse: ApiResponse<NotificationResponse> = {
  success: true,
  code: 'OK',
  message: 'Đã đánh dấu thông báo là đã đọc',
  data: {
    ...mockNotificationResponses[0],
    readAt: '2026-10-14T15:30:00.000+07:00',
    isRead: true,
  },
  timestamp: '2026-10-14T15:30:00.000+07:00',
}
