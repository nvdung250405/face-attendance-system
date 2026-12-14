/**
 * React Hook useLiveAttendance
 * (stomp-websocket.yaml, DD-WEB-007, DD-WEB-010, APD-WEB-003, BLD-WEB-011).
 *
 * Lắng nghe kênh STOMP '/topic/live-attendance':
 * - Khử trùng lặp bản ghi theo `id` (LiveAttendanceEvent.id).
 * - Duy trì danh sách hiển thị cục bộ (Optimistic Prepend tối đa 50 bản ghi mới nhất).
 * - Cập nhật đồng bộ vào bộ nhớ đệm TanStack Query Cache qua handleLiveAttendanceEvent.
 */

import { useState, useEffect, useCallback, useRef } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { IMessage } from '@stomp/stompjs'
import type { AttendanceRecord } from '@/types'
import { stompClientService, type StompWebSocketService } from '../stompClientService'
import { attendanceKeys, handleLiveAttendanceEvent } from '../queryClient'

export interface UseLiveAttendanceOptions {
  /** Số lượng bản ghi tối đa duy trì trong danh sách cục bộ (mặc định 50) */
  maxRecords?: number
  /** Tự động kích hoạt kết nối STOMP nếu chưa bật (mặc định true) */
  autoConnect?: boolean
  /** Instance service tùy biến (phục vụ testing hoặc môi trường tách biệt) */
  service?: StompWebSocketService
  /** Callback tùy chọn kích hoạt mỗi khi có bản ghi mới */
  onRecordReceived?: (record: AttendanceRecord) => void
}

export interface UseLiveAttendanceResult {
  /** Danh sách các bản ghi điểm danh mới nhất theo thời gian thực */
  latestEvents: AttendanceRecord[]
  /** Trạng thái kết nối WebSocket STOMP */
  isConnected: boolean
  /** Hàm xóa sạch danh sách sự kiện cục bộ */
  clearEvents: () => void
}

export const LIVE_ATTENDANCE_TOPIC = '/topic/live-attendance'
export const DEFAULT_MAX_RECORDS = 50

type AttendanceWithEventId = AttendanceRecord & { id?: number; recordId?: number }

function resolveEventId(record: AttendanceWithEventId): number | undefined {
  return record.id ?? record.recordId
}

export function useLiveAttendance(options: UseLiveAttendanceOptions = {}): UseLiveAttendanceResult {
  const {
    maxRecords = DEFAULT_MAX_RECORDS,
    autoConnect = true,
    service = stompClientService,
    onRecordReceived,
  } = options

  const queryClient = useQueryClient()
  const [latestEvents, setLatestEvents] = useState<AttendanceRecord[]>([])
  const [isConnected, setIsConnected] = useState<boolean>(service.isConnected())
  const seenRecordIdsRef = useRef<Set<number>>(new Set())

  const onRecordReceivedRef = useRef(onRecordReceived)
  useEffect(() => {
    onRecordReceivedRef.current = onRecordReceived
  }, [onRecordReceived])

  const clearEvents = useCallback(() => {
    seenRecordIdsRef.current.clear()
    setLatestEvents([])
    queryClient.setQueryData(attendanceKeys.live(), [])
  }, [queryClient])

  useEffect(() => {
    const unbindStatus = service.onStatusChange((status) => {
      setIsConnected(status === 'CONNECTED')
    })

    if (autoConnect) {
      service.activate()
    }

    const subscription = service.subscribe(LIVE_ATTENDANCE_TOPIC, (message: IMessage) => {
      try {
        const record = JSON.parse(message.body) as AttendanceWithEventId
        if (!record || typeof record !== 'object') return

        const eventId = resolveEventId(record)

        // Chống trùng lặp theo id (LiveAttendanceEvent.id) khi STOMP gửi lại bản tin
        if (eventId != null && seenRecordIdsRef.current.has(eventId)) {
          return
        }
        if (eventId != null) {
          seenRecordIdsRef.current.add(eventId)
        }

        setLatestEvents((prev) => {
          const filtered =
            eventId != null
              ? prev.filter((r) => resolveEventId(r as AttendanceWithEventId) !== eventId)
              : prev
          return [record, ...filtered].slice(0, maxRecords)
        })

        handleLiveAttendanceEvent(record, queryClient)
        onRecordReceivedRef.current?.(record)
      } catch (err) {
        if (import.meta.env.DEV) {
          console.error('[useLiveAttendance] Failed to parse message body:', err)
        }
      }
    })

    return () => {
      subscription.unsubscribe()
      unbindStatus()
    }
  }, [service, autoConnect, maxRecords, queryClient])

  return {
    latestEvents,
    isConnected,
    clearEvents,
  }
}
