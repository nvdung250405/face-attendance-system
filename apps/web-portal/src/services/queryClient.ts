/**
 * TanStack Query Client & Cache Factory
 * (stomp-websocket.yaml, DATA-WEB-004, DD-WEB-006, DD-WEB-007, BLD-WEB-003).
 */

import { QueryClient } from '@tanstack/react-query'
import type {
  AttendanceRecord,
  AttendanceQueryParams,
  AttendanceStats,
  DashboardSummary,
} from '@/types'
import { formatLocalDateISO } from '@/utils/date'

export const CACHE_POLICIES = {
  liveAttendance: {
    staleTime: 0,
    gcTime: 5 * 60 * 1000,
  },
  historyAttendance: {
    staleTime: 60 * 1000,
    gcTime: 10 * 60 * 1000,
  },
  personalAttendance: {
    staleTime: 120 * 1000,
    gcTime: 15 * 60 * 1000,
  },
  employees: {
    staleTime: 300 * 1000,
    gcTime: 30 * 60 * 1000,
  },
  notifications: {
    staleTime: 30 * 1000,
    gcTime: 10 * 60 * 1000,
  },
} as const

export const attendanceKeys = {
  all: ['attendance'] as const,
  live: () => [...attendanceKeys.all, 'live'] as const,
  history: (params?: AttendanceQueryParams) =>
    params
      ? ([...attendanceKeys.all, 'history', params] as const)
      : ([...attendanceKeys.all, 'history'] as const),
  personal: (month: number, year: number) =>
    [...attendanceKeys.all, 'personal', { month, year }] as const,
  stats: (date: string) => [...attendanceKeys.all, 'stats', date] as const,
}

export const employeeKeys = {
  all: ['employees'] as const,
  list: (params?: Record<string, unknown>) =>
    params
      ? ([...employeeKeys.all, 'list', params] as const)
      : ([...employeeKeys.all, 'list'] as const),
  detail: (id: number) => [...employeeKeys.all, 'detail', id] as const,
}

export const notificationKeys = {
  all: ['notifications'] as const,
  unreadCount: () => [...notificationKeys.all, 'unread-count'] as const,
  list: () => [...notificationKeys.all, 'list'] as const,
}

export const payrollKeys = {
  all: ['payroll'] as const,
  periods: () => [...payrollKeys.all, 'periods'] as const,
  current: () => [...payrollKeys.all, 'current'] as const,
}

export const kioskKeys = {
  all: ['kiosks'] as const,
  list: () => [...kioskKeys.all, 'list'] as const,
  detail: (id: string) => [...kioskKeys.all, 'detail', id] as const,
}

export const siteKeys = {
  all: ['sites'] as const,
  list: (activeOnly?: boolean) =>
    activeOnly !== undefined
      ? ([...siteKeys.all, 'list', { activeOnly }] as const)
      : ([...siteKeys.all, 'list'] as const),
}

export const departmentKeys = {
  all: ['departments'] as const,
  list: (params?: { siteId?: number; activeOnly?: boolean }) =>
    params
      ? ([...departmentKeys.all, 'list', params] as const)
      : ([...departmentKeys.all, 'list'] as const),
}

export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 60 * 1000,
        gcTime: 10 * 60 * 1000,
        retry: 1,
        refetchOnWindowFocus: false,
      },
    },
  })
}

export const queryClient = createQueryClient()

export const getLocalDateString = formatLocalDateISO

type AttendanceEventLike = AttendanceRecord & { id?: number; recordId?: number }

function resolveEventId(record: AttendanceEventLike): number | undefined {
  return record.id ?? record.recordId
}

export function handleLiveAttendanceEvent(
  newRecord: AttendanceRecord,
  qc: QueryClient = queryClient,
  customDate?: string
): void {
  const today = customDate ?? getLocalDateString()
  const newEventId = resolveEventId(newRecord as AttendanceEventLike)

  // 1. Chèn bản ghi mới lên đầu danh sách Live Table (tối đa 50 bản ghi, chống trùng theo id)
  qc.setQueryData<AttendanceRecord[]>(attendanceKeys.live(), (oldData = []) => {
    const filtered =
      newEventId != null
        ? oldData.filter((r) => resolveEventId(r as AttendanceEventLike) !== newEventId)
        : oldData
    return [newRecord, ...filtered].slice(0, 50)
  })

  // 2. Tăng bộ đếm KPI trên Dashboard (hỗ trợ cả DashboardSummary lẫn AttendanceStats)
  qc.setQueriesData<AttendanceStats | DashboardSummary>(
    { queryKey: attendanceKeys.stats(today) },
    (oldStats) => {
      if (!oldStats) return oldStats
      const currentPresent =
        ('presentCount' in oldStats && oldStats.presentCount !== undefined
          ? oldStats.presentCount
          : oldStats.checkedInCount) ?? 0
      const newPresent = currentPresent + 1
      const total =
        'totalEmployees' in oldStats && oldStats.totalEmployees !== undefined
          ? oldStats.totalEmployees
          : oldStats.totalActiveEmployees
      return {
        ...oldStats,
        checkedInCount: newPresent,
        ...('presentCount' in oldStats ? { presentCount: newPresent } : {}),
        onTimeCount:
          newRecord.status === 'ON_TIME' ? oldStats.onTimeCount + 1 : oldStats.onTimeCount,
        lateCount: newRecord.status === 'LATE' ? oldStats.lateCount + 1 : oldStats.lateCount,
        ...(total !== undefined
          ? { absentCount: Math.max(0, total - newPresent) }
          : oldStats.absentCount !== undefined
            ? { absentCount: Math.max(0, oldStats.absentCount - 1) }
            : {}),
      }
    }
  )

  // 3. Đánh dấu danh sách lịch sử đã cũ (Stale) để refetch khi cần
  qc.invalidateQueries({ queryKey: attendanceKeys.history() })
}
