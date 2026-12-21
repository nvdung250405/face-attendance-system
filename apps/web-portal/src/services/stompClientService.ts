/**
 * StompWebSocketService & Connection Manager
 * (stomp-websocket.yaml, DD-WEB-010, DD-WEB-011, APD-WEB-003, BLD-WEB-011).
 *
 * Cung cấp dịch vụ kết nối WebSocket STOMP 1.2 chuẩn hóa:
 * - Đóng gói @stomp/stompjs với SockJS Fallback (/ws-attendance) và Exponential Backoff Reconnect.
 * - Tự động trích xuất và gắn Bearer Token qua STOMP CONNECT Headers.
 * - Xử lý khung ERROR bảo mật (SESSION_REVOKED, ROLE_CHANGED): ngắt reconnect ngay lập tức,
 *   cưỡng bức đăng xuất và hiển thị banner trong <= 1s.
 * - Quản lý hàng đợi Subscription an toàn (Deferred/Pending Subscriptions).
 */

import { Client, type IFrame, type IMessage, type StompSubscription } from '@stomp/stompjs'
import SockJS from 'sockjs-client'
import type { ForcedLogoutReason } from '@/types'
import { useAuthStore } from '@/store/authStore'
import { registerSessionCleanupHook } from './sessionCleanup'

function getStoredAccessTokenFromStore(): string | null {
  try {
    return useAuthStore.getState().session?.accessToken || null
  } catch {
    return null
  }
}

function devLog(method: 'log' | 'warn' | 'error', ...args: unknown[]): void {
  if (import.meta.env?.DEV) {
    console[method](...args)
  }
}

export type ConnectionStatus = 'DISCONNECTED' | 'CONNECTING' | 'CONNECTED' | 'ERROR'

export type StompErrorCode =
  | 'UNAUTHORIZED_TOPIC'
  | 'FORBIDDEN_SITE_SCOPE'
  | 'SESSION_REVOKED'
  | 'ROLE_CHANGED'
  | 'KIOSK_DEACTIVATED'
  | 'KIOSK_SECRET_ROTATED'

export interface StompErrorPayload {
  code: StompErrorCode | string
  description?: string
  message?: string
}

export interface ForcedDisconnectEvent {
  reason: ForcedLogoutReason
  description?: string
}

export interface StompServiceOptions {
  /** Đường dẫn endpoint STOMP WebSocket (mặc định lấy từ VITE_WS_BASE_URL hoặc '/ws-attendance') */
  endpoint?: string
  /** Hàm trích xuất access token (mặc định dùng getStoredAccessToken từ apiClient) */
  tokenProvider?: () => string | null
  /** Độ trễ kết nối lại cơ sở (milliseconds, mặc định 1000ms) */
  baseReconnectDelay?: number
  /** Độ trễ kết nối lại tối đa (milliseconds, mặc định 30000ms) */
  maxReconnectDelay?: number
  /** Chu kỳ nhịp tim chiều nhận (heartbeat incoming ms, mặc định 10000) */
  heartbeatIncoming?: number
  /** Chu kỳ nhịp tim chiều gửi (heartbeat outgoing ms, mặc định 10000) */
  heartbeatOutgoing?: number
  /** Bật/tắt log debug */
  debug?: boolean | ((msg: string) => void)
  /** Factory tạo WebSocket tùy biến (dùng khi kiểm thử hoặc môi trường đặc thù) */
  webSocketFactory?: () => WebSocket
  /** Callback tùy biến khi nhận lỗi cưỡng bức ngắt phiên SESSION_REVOKED / ROLE_CHANGED */
  onForcedDisconnect?: (event: ForcedDisconnectEvent) => void
}

export interface SubscriptionHandle {
  readonly id: string
  readonly destination: string
  unsubscribe: () => void
}

interface InternalSubscriptionItem {
  id: string
  destination: string
  callback: (message: IMessage) => void
  headers?: Record<string, string>
  stompSub?: StompSubscription
}

const STOMP_ERROR_CODES: readonly StompErrorCode[] = [
  'SESSION_REVOKED',
  'ROLE_CHANGED',
  'UNAUTHORIZED_TOPIC',
  'FORBIDDEN_SITE_SCOPE',
  'KIOSK_DEACTIVATED',
  'KIOSK_SECRET_ROTATED',
]

export function parseStompErrorPayload(frame: IFrame): StompErrorPayload | null {
  const headerMsg = frame.headers?.['message'] ?? ''
  if (frame.body) {
    try {
      const parsed = JSON.parse(frame.body) as Partial<StompErrorPayload>
      if (parsed && typeof parsed.code === 'string') {
        return {
          code: parsed.code,
          description: parsed.description || parsed.message || headerMsg || undefined,
        }
      }
    } catch {
      // Fallback sang header message nếu body không phải JSON
    }
  }
  for (const code of STOMP_ERROR_CODES) {
    if (headerMsg.includes(code)) {
      return { code, description: headerMsg }
    }
  }
  return null
}

function isForcedLogoutCode(code?: string): code is ForcedLogoutReason {
  return code === 'SESSION_REVOKED' || code === 'ROLE_CHANGED'
}

export class StompWebSocketService {
  private client: Client
  private status: ConnectionStatus = 'DISCONNECTED'
  private statusListeners: Set<(status: ConnectionStatus) => void> = new Set()
  private forcedDisconnectListeners: Set<(event: ForcedDisconnectEvent) => void> = new Set()
  private subscriptions: Map<string, InternalSubscriptionItem> = new Map()
  private subCounter = 0

  private readonly tokenProvider: () => string | null
  private readonly baseReconnectDelay: number
  private readonly maxReconnectDelay: number
  private readonly onForcedDisconnectOption?: (event: ForcedDisconnectEvent) => void
  private reconnectAttempts = 0
  private forcedDisconnected = false

  constructor(options: StompServiceOptions = {}) {
    const rawEndpoint = options.endpoint ?? import.meta.env?.VITE_WS_BASE_URL ?? '/ws-attendance'
    let endpoint = rawEndpoint.trim() || '/ws-attendance'
    if (
      !endpoint.startsWith('http://') &&
      !endpoint.startsWith('https://') &&
      !endpoint.startsWith('ws://') &&
      !endpoint.startsWith('wss://')
    ) {
      const origin =
        typeof window !== 'undefined' && window.location?.origin && window.location.origin !== 'null'
          ? window.location.origin
          : 'http://localhost:3000'
      endpoint = `${origin}${endpoint.startsWith('/') ? '' : '/'}${endpoint}`
    }

    this.tokenProvider = options.tokenProvider ?? getStoredAccessTokenFromStore
    this.baseReconnectDelay = options.baseReconnectDelay ?? 1000
    this.maxReconnectDelay = options.maxReconnectDelay ?? 30000
    this.onForcedDisconnectOption = options.onForcedDisconnect

    const debugLogger =
      typeof options.debug === 'function'
        ? options.debug
        : options.debug === true
          ? (str: string) => devLog('log', `[STOMP] ${str}`)
          : () => {}

    const customWebSocketFactory = options.webSocketFactory

    this.client = new Client({
      webSocketFactory: customWebSocketFactory
        ? customWebSocketFactory
        : () => new SockJS(endpoint) as unknown as WebSocket,
      reconnectDelay: this.baseReconnectDelay,
      heartbeatIncoming: options.heartbeatIncoming ?? 10000,
      heartbeatOutgoing: options.heartbeatOutgoing ?? 10000,
      debug: debugLogger,
    })

    this.setupClientCallbacks()
  }

  private setupClientCallbacks(): void {
    this.client.beforeConnect = () => {
      if (this.forcedDisconnected) {
        return
      }
      this.updateStatus('CONNECTING')
      const token = this.tokenProvider()
      if (token) {
        this.client.connectHeaders = {
          Authorization: `Bearer ${token}`,
        }
      } else {
        this.client.connectHeaders = {}
      }
    }

    this.client.onConnect = () => {
      this.forcedDisconnected = false
      this.reconnectAttempts = 0
      this.client.reconnectDelay = this.baseReconnectDelay
      this.updateStatus('CONNECTED')
      this.resubscribeAll()
    }

    this.client.onDisconnect = () => {
      this.updateStatus('DISCONNECTED')
      this.clearActiveStompSubscriptions()
    }

    this.client.onWebSocketClose = () => {
      this.updateStatus('DISCONNECTED')
      this.clearActiveStompSubscriptions()
      if (!this.forcedDisconnected) {
        this.applyExponentialBackoff()
      }
    }

    this.client.onStompError = (frame) => {
      const errorPayload = parseStompErrorPayload(frame)
      if (errorPayload && isForcedLogoutCode(errorPayload.code)) {
        this.handleForcedDisconnect({
          reason: errorPayload.code,
          description: errorPayload.description,
        })
        return
      }

      devLog('error', '[STOMP Error Frame]:', frame.headers?.['message'], frame.body)
      this.updateStatus('ERROR')
      this.clearActiveStompSubscriptions()
      if (!this.tokenProvider()) {
        void this.client.deactivate().catch(() => {})
        return
      }
      this.applyExponentialBackoff()
    }

    this.client.onWebSocketError = (event) => {
      devLog('error', '[STOMP WebSocket Error]:', event)
      this.updateStatus('ERROR')
    }
  }

  private handleForcedDisconnect(event: ForcedDisconnectEvent): void {
    this.forcedDisconnected = true
    this.client.reconnectDelay = 0
    this.clearActiveStompSubscriptions()
    this.updateStatus('DISCONNECTED')

    void this.client.deactivate().catch(() => {})

    // Cập nhật AuthStore ngay lập tức (<= 1s) để buộc về /login và hiển thị banner thu hồi phiên
    if (this.onForcedDisconnectOption) {
      this.onForcedDisconnectOption(event)
    } else {
      useAuthStore.getState().forceLogout(event.reason, event.description)
    }

    this.forcedDisconnectListeners.forEach((listener) => {
      try {
        listener(event)
      } catch (err) {
        devLog('error', '[STOMP] Error in forced disconnect listener:', err)
      }
    })
  }

  private applyExponentialBackoff(): void {
    this.reconnectAttempts += 1
    const factor = Math.pow(1.5, Math.max(0, this.reconnectAttempts - 1))
    const nextDelay = Math.min(this.maxReconnectDelay, Math.round(this.baseReconnectDelay * factor))
    this.client.reconnectDelay = nextDelay
  }

  private updateStatus(newStatus: ConnectionStatus): void {
    if (this.status === newStatus) return
    this.status = newStatus
    this.statusListeners.forEach((listener) => {
      try {
        listener(newStatus)
      } catch (err) {
        devLog('error', '[STOMP] Error in status change listener:', err)
      }
    })
  }

  private resubscribeAll(): void {
    if (!this.client.connected) return

    this.subscriptions.forEach((item) => {
      try {
        item.stompSub = this.client.subscribe(
          item.destination,
          (message: IMessage) => item.callback(message),
          item.headers
        )
      } catch (err) {
        devLog('error', `[STOMP] Failed to subscribe to ${item.destination}:`, err)
      }
    })
  }

  private clearActiveStompSubscriptions(): void {
    this.subscriptions.forEach((item) => {
      item.stompSub = undefined
    })
  }

  getStatus(): ConnectionStatus {
    return this.status
  }

  isConnected(): boolean {
    return this.client.connected
  }

  onStatusChange(listener: (status: ConnectionStatus) => void): () => void {
    this.statusListeners.add(listener)
    listener(this.status)
    return () => {
      this.statusListeners.delete(listener)
    }
  }

  onForcedDisconnect(listener: (event: ForcedDisconnectEvent) => void): () => void {
    this.forcedDisconnectListeners.add(listener)
    return () => {
      this.forcedDisconnectListeners.delete(listener)
    }
  }

  activate(): void {
    if (this.client.active) return
    const token = this.tokenProvider()
    if (!token) {
      return
    }
    this.forcedDisconnected = false
    this.client.reconnectDelay = this.baseReconnectDelay
    this.updateStatus('CONNECTING')
    this.client.activate()
  }

  async deactivate(): Promise<void> {
    if (!this.client.active) {
      this.updateStatus('DISCONNECTED')
      return
    }

    this.subscriptions.forEach((item) => {
      if (item.stompSub) {
        try {
          item.stompSub.unsubscribe()
        } catch {
          // Bỏ qua lỗi khi socket đang đóng
        }
        item.stompSub = undefined
      }
    })

    await this.client.deactivate()
    this.updateStatus('DISCONNECTED')
  }

  subscribe(
    destination: string,
    callback: (message: IMessage) => void,
    headers?: Record<string, string>
  ): SubscriptionHandle {
    this.subCounter += 1
    const subId = `sub-${Date.now()}-${this.subCounter}`

    const item: InternalSubscriptionItem = {
      id: subId,
      destination,
      callback,
      headers,
    }

    if (this.client.connected) {
      try {
        item.stompSub = this.client.subscribe(
          destination,
          (message: IMessage) => item.callback(message),
          headers
        )
      } catch (err) {
        devLog('error', `[STOMP] Subscribe error on destination ${destination}:`, err)
      }
    }

    this.subscriptions.set(subId, item)

    return {
      id: subId,
      destination,
      unsubscribe: () => {
        const existing = this.subscriptions.get(subId)
        if (existing) {
          if (existing.stompSub) {
            try {
              existing.stompSub.unsubscribe()
            } catch {
              // Bỏ qua lỗi nếu socket đã ngắt
            }
          }
          this.subscriptions.delete(subId)
        }
      },
    }
  }

  publish(destination: string, body: unknown, headers?: Record<string, string>): void {
    if (!this.client.connected) {
      devLog('warn', `[STOMP] Publish ignored: client is not connected to ${destination}`)
      return
    }

    const payload = typeof body === 'string' ? body : JSON.stringify(body)
    this.client.publish({
      destination,
      body: payload,
      headers,
    })
  }

  getClient(): Client {
    return this.client
  }

  getSubscriptionCount(): number {
    return this.subscriptions.size
  }
}

export function createStompWebSocketService(options?: StompServiceOptions): StompWebSocketService {
  return new StompWebSocketService(options)
}

export const stompClientService = createStompWebSocketService()

registerSessionCleanupHook(() => {
  void stompClientService.deactivate().catch(() => {})
})
