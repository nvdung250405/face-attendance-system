/**
 * React Hook useEnrollmentStatus (stomp-websocket.yaml).
 *
 * Lắng nghe DUY NHẤT kênh STOMP '/user/queue/enrollment' (gắn theo Principal người dùng):
 * - Tuyệt đối không đưa mã OTP thô vào tên kênh STOMP.
 * - Bắt sự kiện EnrollmentSuccessEvent khi Kiosk hoàn tất đăng ký khuôn mặt 3 góc.
 */

import { useState, useEffect, useCallback, useRef } from 'react'
import type { IMessage } from '@stomp/stompjs'
import type { EnrollmentSuccessMessage } from '@/types'
import { stompClientService, type StompWebSocketService } from '../stompClientService'

export const ENROLLMENT_QUEUE_DESTINATION = '/user/queue/enrollment'

export interface EnrollmentSuccessEvent {
  readonly status: 'ENROLLMENT_SUCCESS'
  readonly enrollmentSessionId: number
  readonly sessionPurpose: 'INITIAL_ENROLL' | 'RE_ENROLL'
  readonly userId: number
  readonly employeeCode?: string
  readonly fullName?: string
  readonly templateCount: number
  readonly poses: Array<'FRONTAL' | 'LEFT_TILT' | 'RIGHT_TILT' | string>
  readonly message?: string
  readonly activatedAt: string
}

export interface UseEnrollmentStatusOptions {
  /** Bật/tắt đăng ký lắng nghe (mặc định kích hoạt khi có enrollmentSessionId hoặc otp hợp lệ) */
  enabled?: boolean
  /** ID phiên đăng ký hiện tại để khớp chính xác thông báo (tùy chọn) */
  enrollmentSessionId?: number | null
  /** @deprecated Chỉ dùng làm cờ kích hoạt tạm thời cho modal cũ; KHÔNG đưa vào đích STOMP */
  otp?: string | null
  /** Tự động kích hoạt kết nối STOMP nếu chưa bật (mặc định true) */
  autoConnect?: boolean
  /** Instance service tùy biến (phục vụ testing hoặc môi trường tách biệt) */
  service?: StompWebSocketService
  /** Hàm gọi lại khi nhận được tín hiệu kích hoạt thành công */
  onSuccess?: (message: EnrollmentSuccessEvent & Partial<EnrollmentSuccessMessage>) => void
}

export interface UseEnrollmentStatusResult {
  /** Đã kích hoạt khuôn mặt thành công tại Kiosk hay chưa */
  isEnrolled: boolean
  /** Dữ liệu chi tiết sự kiện kích hoạt thành công */
  enrollmentData: (EnrollmentSuccessEvent & Partial<EnrollmentSuccessMessage>) | null
  /** Trạng thái kết nối WebSocket STOMP */
  isConnected: boolean
  /** Đặt lại trạng thái về ban đầu */
  reset: () => void
}

export function useEnrollmentStatus(
  optionsOrOtp?: UseEnrollmentStatusOptions | string | null
): UseEnrollmentStatusResult {
  const options: UseEnrollmentStatusOptions =
    typeof optionsOrOtp === 'string' || optionsOrOtp === null || optionsOrOtp === undefined
      ? { otp: optionsOrOtp }
      : optionsOrOtp

  const {
    enabled,
    enrollmentSessionId,
    otp,
    autoConnect = true,
    service = stompClientService,
    onSuccess,
  } = options

  const shouldSubscribe =
    enabled !== undefined
      ? enabled
      : enrollmentSessionId != null || Boolean(otp?.trim())

  const [isEnrolled, setIsEnrolled] = useState(false)
  const [enrollmentData, setEnrollmentData] = useState<
    (EnrollmentSuccessEvent & Partial<EnrollmentSuccessMessage>) | null
  >(null)
  const [isConnected, setIsConnected] = useState<boolean>(service.isConnected())

  const onSuccessRef = useRef(onSuccess)
  useEffect(() => {
    onSuccessRef.current = onSuccess
  }, [onSuccess])

  const reset = useCallback(() => {
    setIsEnrolled(false)
    setEnrollmentData(null)
  }, [])

  useEffect(() => {
    const unbindStatus = service.onStatusChange((status) => {
      setIsConnected(status === 'CONNECTED')
    })

    if (!shouldSubscribe) {
      return () => {
        unbindStatus()
      }
    }

    if (autoConnect) {
      service.activate()
    }

    const subscription = service.subscribe(ENROLLMENT_QUEUE_DESTINATION, (message: IMessage) => {
      try {
        const payload = JSON.parse(message.body) as EnrollmentSuccessEvent &
          Partial<EnrollmentSuccessMessage>
        if (!payload || payload.status !== 'ENROLLMENT_SUCCESS') {
          return
        }
        if (
          enrollmentSessionId != null &&
          payload.enrollmentSessionId != null &&
          payload.enrollmentSessionId !== enrollmentSessionId
        ) {
          return
        }
        setIsEnrolled(true)
        setEnrollmentData(payload)
        onSuccessRef.current?.(payload)
      } catch (err) {
        if (import.meta.env.DEV) {
          console.error(
            `[useEnrollmentStatus] Failed to parse message on ${ENROLLMENT_QUEUE_DESTINATION}:`,
            err
          )
        }
      }
    })

    return () => {
      subscription.unsubscribe()
      unbindStatus()
    }
  }, [shouldSubscribe, enrollmentSessionId, autoConnect, service])

  return {
    isEnrolled,
    enrollmentData,
    isConnected,
    reset,
  }
}
