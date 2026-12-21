/**
 * Hook quản lý dữ liệu Lịch Chấm công Cá nhân & Lượt quẹt phân trang (UI-14, CODE-REV-04).
 * Tách lời gọi attendanceService khỏi PersonalAttendanceCalendar để giữ 0 direct HTTP trong components/.
 */

import { useCallback } from 'react'
import { attendanceService } from '@/services/attendanceService'
import { excuseService } from '@/services/excuseService'
import { normalizeApiError } from '@/services/errorNormalizer'
import type { PersonalAttendanceDayRecord } from '@/types'

export function usePersonalAttendanceCalendar() {
  const fetchCalendarData = useCallback(async (month: number, year: number) => {
    try {
      return await attendanceService.getMyAttendanceCalendar({ month, year })
    } catch (err: unknown) {
      const normalized = normalizeApiError(err)
      throw new Error(normalized.message || 'Không thể tải lịch chấm công tháng này.', { cause: err })
    }
  }, [])

  const fetchMyLogsPage = useCallback(
    async (params: {
      fromDate: string
      toDate: string
      page: number
      size: number
      sort: string
    }) => {
      try {
        return await attendanceService.getMyAttendance(params)
      } catch (err: unknown) {
        const normalized = normalizeApiError(err)
        throw new Error(normalized.message || 'Không thể tải danh sách lượt chấm công.', {
          cause: err,
        })
      }
    },
    []
  )

  const exportPersonalCsv = useCallback(
    (
      month: number,
      year: number,
      records: PersonalAttendanceDayRecord[],
      employee: { fullName: string; employeeCode: string; department: string }
    ) => {
      attendanceService.exportPersonalAttendanceCsv(month, year, records, employee)
    },
    []
  )

  const submitExcuseRequest = useCallback(
    async (payload: Parameters<typeof excuseService.submitExcuseRequest>[0]) => {
      return await excuseService.submitExcuseRequest(payload)
    },
    []
  )

  return {
    fetchCalendarData,
    fetchMyLogsPage,
    exportPersonalCsv,
    submitExcuseRequest,
  }
}
