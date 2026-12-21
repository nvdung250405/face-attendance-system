/**
 * React Hook useStompClient — Dịch vụ Kết nối STOMP Client Infrastructure
 * (stomp-websocket.yaml, BLD-WEB-014, DD-WEB-010, DD-WEB-011).
 *
 * Hook tầng hạ tầng quản lý toàn bộ vòng đời kết nối STOMP singleton:
 * - Kích hoạt kết nối tới /ws-attendance khi mount.
 * - Đồng bộ trạng thái kết nối vào stompConnectionStore (Zustand) để TopHeader đọc.
 * - Xử lý sự kiện cưỡng bức thu hồi phiên SESSION_REVOKED / ROLE_CHANGED <= 1s.
 */

import { useEffect, useRef } from 'react'
import type { IMessage } from '@stomp/stompjs'
import {
  stompClientService,
  type ConnectionStatus,
  type ForcedDisconnectEvent,
  type StompWebSocketService,
  type SubscriptionHandle,
} from '../stompClientService'
import { useStompConnectionStore, type StompStatus } from '@/store/stompConnectionStore'
import { useAuthStore } from '@/store/authStore'

export interface UseStompClientOptions {
  /** Tự động kích hoạt khi hook mount (mặc định: true) */
  autoConnect?: boolean
  /** Instance service tùy biến — dùng cho testing */
  service?: StompWebSocketService
  /** Callback bổ sung khi bị ngắt kết nối cưỡng bức (SESSION_REVOKED / ROLE_CHANGED) */
  onForcedDisconnect?: (event: ForcedDisconnectEvent) => void
}

export interface UseStompClientResult {
  /** Trạng thái kết nối STOMP hiện tại */
  status: StompStatus
  /** Có đang kết nối thành công không */
  isConnected: boolean
  /** Kích hoạt kết nối thủ công */
  connect: () => void
  /** Ngắt kết nối thủ công */
  disconnect: () => Promise<void>
  /** Đăng ký lắng nghe STOMP topic */
  subscribe: (
    destination: string,
    callback: (message: IMessage) => void,
    headers?: Record<string, string>
  ) => SubscriptionHandle
  /** Instance service WebSocket STOMP */
  service: StompWebSocketService
}

function mapStatus(connectionStatus: ConnectionStatus): StompStatus {
  return connectionStatus as StompStatus
}

export function useStompClient(options: UseStompClientOptions = {}): UseStompClientResult {
  const { autoConnect = true, service = stompClientService, onForcedDisconnect } = options
  const status = useStompConnectionStore((s) => s.status)
  const setStatus = useStompConnectionStore((s) => s.setStatus)
  const accessToken = useAuthStore((s) => s.session?.accessToken ?? null)
  const prevAccessTokenRef = useRef<string | null>(accessToken)

  useEffect(() => {
    setStatus(mapStatus(service.getStatus()))

    const unbind = service.onStatusChange((newStatus) => {
      setStatus(mapStatus(newStatus))
    })

    const unbindForced = service.onForcedDisconnect((event) => {
      setStatus('DISCONNECTED')
      if (useAuthStore.getState().isAuthenticated) {
        useAuthStore.getState().forceLogout(event.reason, event.description)
      }
      onForcedDisconnect?.(event)
    })

    if (autoConnect) {
      service.activate()
    }

    return () => {
      unbind()
      unbindForced()
    }
  }, [service, autoConnect, setStatus, onForcedDisconnect])

  useEffect(() => {
    const hadToken = Boolean(prevAccessTokenRef.current)
    const hasToken = Boolean(accessToken)
    prevAccessTokenRef.current = accessToken

    if (autoConnect && !hadToken && hasToken) {
      service.activate()
    }
  }, [accessToken, autoConnect, service])

  return {
    status,
    isConnected: status === 'CONNECTED',
    connect: () => service.activate(),
    disconnect: () => service.deactivate(),
    subscribe: (destination, callback, headers) =>
      service.subscribe(destination, callback, headers),
    service,
  }
}
