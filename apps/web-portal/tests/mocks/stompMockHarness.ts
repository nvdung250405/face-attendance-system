/**
 * Bộ Khung Giả Lập Kênh STOMP WebSocket Broker
 * (stomp-websocket.yaml: /topic/live-attendance, /user/queue/enrollment, /topic/kiosk-status, ERROR frames).
 */

import type { IFrame, IMessage } from '@stomp/stompjs'
import type {
  EnrollmentSuccessMessage,
  ForcedLogoutReason,
  KioskStatusEvent,
  LiveAttendanceMessage,
} from '@/types'
import type { StompErrorCode } from '@/services/stompClientService'
import { mockEnrollmentCompletedEvent, mockLiveAttendancePunchedEvent } from './fixtures'

export type StompMessageCallback = (message: IMessage) => void
export type StompErrorCallback = (frame: IFrame) => void
export type { KioskStatusEvent }

const DEFAULT_ERROR_DESCRIPTIONS: Record<string, string> = {
  SESSION_REVOKED:
    'Phiên làm việc đã bị thu hồi từ máy chủ (đổi mật khẩu, khóa tài khoản hoặc đăng xuất).',
  ROLE_CHANGED:
    'Vai trò phân quyền của tài khoản đã được quản trị viên cập nhật. Vui lòng đăng nhập lại.',
  UNAUTHORIZED_TOPIC: 'Client không có quyền đăng ký kênh STOMP được yêu cầu.',
  FORBIDDEN_SITE_SCOPE: 'Client không thuộc phạm vi cơ sở (Site) của kênh STOMP này.',
  KIOSK_DEACTIVATED: 'Trạm Kiosk đã bị vô hiệu hóa.',
  KIOSK_SECRET_ROTATED: 'Khóa bí mật X-Kiosk-Secret đã được xoay vòng.',
}

export class StompMockHarness {
  private subscriptions: Map<string, Set<StompMessageCallback>> = new Map()
  private errorListeners: Set<StompErrorCallback> = new Set()
  public isConnected: boolean = false

  /**
   * Thiết lập trạng thái kết nối
   */
  connect(): void {
    this.isConnected = true
  }

  /**
   * Ngắt kết nối giả lập
   */
  disconnect(): void {
    this.isConnected = false
  }

  /**
   * Đăng ký nhận bản tin từ destination
   */
  subscribe(destination: string, callback: StompMessageCallback): { unsubscribe: () => void } {
    if (!this.subscriptions.has(destination)) {
      this.subscriptions.set(destination, new Set())
    }
    this.subscriptions.get(destination)!.add(callback)

    return {
      unsubscribe: () => {
        this.subscriptions.get(destination)?.delete(callback)
      },
    }
  }

  /**
   * Đăng ký lắng nghe STOMP ERROR frame (SESSION_REVOKED, ROLE_CHANGED, ...)
   */
  onError(callback: StompErrorCallback): { unsubscribe: () => void } {
    this.errorListeners.add(callback)
    return {
      unsubscribe: () => {
        this.errorListeners.delete(callback)
      },
    }
  }

  /**
   * Đếm số lượng listener đang đăng ký cho destination (hoặc toàn bộ nếu bỏ trống)
   */
  getSubscriberCount(destination?: string): number {
    if (destination) {
      return this.subscriptions.get(destination)?.size ?? 0
    }
    let total = 0
    this.subscriptions.forEach((set) => {
      total += set.size
    })
    return total
  }

  /**
   * Bắn bản tin giả lập tới destination
   */
  emit(destination: string, payload: unknown): void {
    const rawBody = typeof payload === 'string' ? payload : JSON.stringify(payload)
    const mockMessage: IMessage = {
      body: rawBody,
      command: 'MESSAGE',
      headers: {
        destination,
        'message-id': `mock-msg-${Date.now()}`,
        subscription: `sub-${destination}`,
      },
      ack: () => {},
      nack: () => {},
      isBinaryBody: false,
      binaryBody: new Uint8Array(),
    }

    const listeners = this.subscriptions.get(destination)
    if (listeners) {
      listeners.forEach((callback) => callback(mockMessage))
    }
  }

  /**
   * Bắn sự kiện điểm danh trực tiếp tới topic /topic/live-attendance (chuẩn id + alias recordId)
   */
  emitLiveAttendance(customEvent?: Partial<LiveAttendanceMessage>): void {
    const resolvedId = customEvent?.id ?? customEvent?.recordId ?? mockLiveAttendancePunchedEvent.id
    const resolvedUserId =
      customEvent?.userId ?? customEvent?.employeeId ?? mockLiveAttendancePunchedEvent.userId
    const event: LiveAttendanceMessage = {
      ...mockLiveAttendancePunchedEvent,
      ...customEvent,
      id: resolvedId,
      recordId: customEvent?.recordId ?? resolvedId,
      userId: resolvedUserId,
      employeeId: customEvent?.employeeId ?? resolvedUserId,
      punchTimestamp: customEvent?.punchTimestamp || new Date().toISOString(),
    }
    this.emit('/topic/live-attendance', event)
  }

  /**
   * Bắn sự kiện kích hoạt khuôn mặt thành công tới kênh chuẩn /user/queue/enrollment
   */
  emitEnrollmentQueueSuccess(customPayload?: Partial<EnrollmentSuccessMessage>): void {
    const payload: EnrollmentSuccessMessage = {
      ...mockEnrollmentCompletedEvent,
      ...customPayload,
      activatedAt: customPayload?.activatedAt || new Date().toISOString(),
    }
    this.emit('/user/queue/enrollment', payload)
  }

  /**
   * Bắn sự kiện kích hoạt khuôn mặt thành công tới kênh chuẩn /user/queue/enrollment
   * (stomp-websocket.yaml — không sử dụng kênh OTP dạng chuỗi cũ).
   */
  emitEnrollmentSuccess(customPayload?: Partial<EnrollmentSuccessMessage>): void {
    this.emitEnrollmentQueueSuccess(customPayload)
  }

  /**
   * Bắn sự kiện trạng thái thiết bị Kiosk tới topic /topic/kiosk-status
   */
  emitKioskStatus(customEvent?: Partial<KioskStatusEvent>): void {
    const event: KioskStatusEvent = {
      kioskId: customEvent?.kioskId ?? 'KIOSK-HN-01',
      siteId: customEvent?.siteId ?? 1,
      status: customEvent?.status ?? 'ACTIVE_ONLINE',
      lastPingAt:
        customEvent?.lastPingAt !== undefined ? customEvent.lastPingAt : new Date().toISOString(),
      dlqCount: customEvent?.dlqCount !== undefined ? customEvent.dlqCount : 0,
    }
    this.emit('/topic/kiosk-status', event)
  }

  /**
   * Bắn khung ERROR STOMP giả lập (SESSION_REVOKED, ROLE_CHANGED, ...)
   */
  emitErrorFrame(code: ForcedLogoutReason | StompErrorCode | string, description?: string): IFrame {
    const resolvedDescription = description ?? DEFAULT_ERROR_DESCRIPTIONS[code] ?? code
    const frame: IFrame = {
      command: 'ERROR',
      headers: {
        message: code,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        code,
        description: resolvedDescription,
      }),
      isBinaryBody: false,
      binaryBody: new Uint8Array(),
    }

    if (code === 'SESSION_REVOKED' || code === 'ROLE_CHANGED') {
      this.isConnected = false
    }

    this.errorListeners.forEach((callback) => callback(frame))
    return frame
  }

  /**
   * Bắn khung ERROR SESSION_REVOKED để kiểm thử cưỡng bức thu hồi phiên
   */
  emitSessionRevoked(description?: string): IFrame {
    return this.emitErrorFrame('SESSION_REVOKED', description)
  }

  /**
   * Bắn khung ERROR ROLE_CHANGED để kiểm thử cưỡng bức ngắt phiên khi đổi vai trò RBAC
   */
  emitRoleChanged(description?: string): IFrame {
    return this.emitErrorFrame('ROLE_CHANGED', description)
  }

  /**
   * Dọn sạch toàn bộ subscriptions và error listeners
   */
  reset(): void {
    this.subscriptions.clear()
    this.errorListeners.clear()
    this.isConnected = false
  }
}

export const stompMockHarness = new StompMockHarness()
