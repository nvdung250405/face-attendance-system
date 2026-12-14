/**
 * useLiveAttendanceBuffer: Custom hook đóng gói logic STOMP thời gian thực,
 * buffer bản ghi chờ khi tạm dừng live, và hiệu ứng Green Flash (stomp-websocket.yaml, BLD-WEB-015).
 */

import { useState, useRef, useCallback, useEffect } from 'react'
import { useLiveAttendance } from '@/services/hooks/useLiveAttendance'
import type { AttendanceLog } from '@/types'

export interface UseLiveAttendanceBufferOptions {
  filterPredicate?: (record: AttendanceLog) => boolean
  onStatsIncrement?: (record: AttendanceLog) => void
  onRecordAdded?: () => void
}

function getAttendanceLogKey(record: AttendanceLog): number {
  return record.id ?? record.recordId ?? 0
}

export function useLiveAttendanceBuffer(options: UseLiveAttendanceBufferOptions = {}) {
  const { filterPredicate, onStatsIncrement, onRecordAdded } = options

  const [records, setRecords] = useState<AttendanceLog[]>([])
  const [isLiveEnabled, setIsLiveEnabled] = useState<boolean>(true)
  const [pendingLiveCount, setPendingLiveCount] = useState<number>(0)
  const pendingRecordsRef = useRef<AttendanceLog[]>([])

  const [highlightedRecordId, setHighlightedRecordId] = useState<number | null>(null)
  const highlightTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const filterPredicateRef = useRef(filterPredicate)
  useEffect(() => {
    filterPredicateRef.current = filterPredicate
  }, [filterPredicate])

  const triggerHighlight = useCallback((recordId: number) => {
    setHighlightedRecordId(recordId)
    if (highlightTimerRef.current) {
      clearTimeout(highlightTimerRef.current)
    }
    highlightTimerRef.current = setTimeout(() => {
      setHighlightedRecordId((current) => (current === recordId ? null : current))
    }, 3000)
  }, [])

  const handleStompRecordReceived = useCallback(
    (newRecord: AttendanceLog) => {
      onStatsIncrement?.(newRecord)

      if (filterPredicateRef.current && !filterPredicateRef.current(newRecord)) {
        return
      }

      if (isLiveEnabled) {
        const key = getAttendanceLogKey(newRecord)
        setRecords((prev) => {
          const existingFiltered = prev.filter((r) => getAttendanceLogKey(r) !== key)
          return [newRecord, ...existingFiltered].slice(0, 100)
        })
        onRecordAdded?.()
        triggerHighlight(key)
      } else {
        pendingRecordsRef.current = [newRecord, ...pendingRecordsRef.current]
        setPendingLiveCount((c) => c + 1)
      }
    },
    [isLiveEnabled, onStatsIncrement, onRecordAdded, triggerHighlight]
  )

  const { isConnected } = useLiveAttendance({
    onRecordReceived: handleStompRecordReceived,
  })

  useEffect(() => {
    return () => {
      if (highlightTimerRef.current) {
        clearTimeout(highlightTimerRef.current)
      }
    }
  }, [])

  const flushPendingRecords = useCallback(() => {
    if (pendingRecordsRef.current.length === 0) return

    const pending = [...pendingRecordsRef.current]
    pendingRecordsRef.current = []
    setPendingLiveCount(0)

    setRecords((prev) => {
      const map = new Map<number, AttendanceLog>()
      for (const item of [...pending, ...prev]) {
        map.set(getAttendanceLogKey(item), item)
      }
      return Array.from(map.values()).slice(0, 100)
    })

    if (pending[0]) {
      triggerHighlight(getAttendanceLogKey(pending[0]))
    }
  }, [triggerHighlight])

  const handleToggleLiveMode = useCallback(() => {
    if (!isLiveEnabled) {
      flushPendingRecords()
      setIsLiveEnabled(true)
    } else {
      setIsLiveEnabled(false)
    }
  }, [isLiveEnabled, flushPendingRecords])

  return {
    records,
    setRecords,
    isLiveEnabled,
    setIsLiveEnabled,
    pendingLiveCount,
    flushPendingRecords,
    handleToggleLiveMode,
    highlightedRecordId,
    isConnected,
  }
}
