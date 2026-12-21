/**
 * Hợp đồng dữ liệu Thông báo Trong ứng dụng (openapi.yaml, FR-14, DATA-WEB-005).
 */

export type NotificationEventType =
  | 'ACCOUNT_CREATED'
  | 'SESSION_REVOKED'
  | 'PIN_LOCKED'
  | 'EXCUSE_REQUEST_DECIDED'
  | 'CONSENT_WITHDRAWN'
  | 'PAYROLL_PERIOD_LOCKED'
  | 'DATA_REQUEST_UPDATED'
  | 'DSR_SLA_WARNING'
  | 'OFFLINE_SYNC_CONFLICT_RESOLVED'

export interface NotificationItem {
  readonly id: number
  readonly userId?: number
  readonly eventType: NotificationEventType | string
  readonly title: string
  readonly body?: string | null
  readonly referenceType?: string | null
  readonly referenceId?: string | null
  readonly createdAt: string
  readonly readAt?: string | null
  /** @deprecated Alias tương thích tạm thời tới Wave 2/3 */
  readonly message?: string
  /** @deprecated Alias tương thích tạm thời tới Wave 2/3 */
  readonly isRead?: boolean
}

export type NotificationResponse = NotificationItem

export interface UnreadNotificationCountResponse {
  readonly unreadCount: number
}
