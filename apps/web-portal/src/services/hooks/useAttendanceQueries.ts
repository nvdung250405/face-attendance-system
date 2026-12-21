/**
 * React Query hooks chuẩn hóa cho dữ liệu chấm công, lịch sử chỉnh sửa, lịch cá nhân & KPI Dashboard
 * (openapi.yaml, DD-WEB-006, DD-WEB-007).
 */

import { useQuery, type UseQueryOptions } from '@tanstack/react-query'
import { attendanceService } from '@/services/attendanceService'
import { attendanceKeys, CACHE_POLICIES } from '@/services/queryClient'
import { formatLocalDateISO } from '@/utils/date'
import type {
  AttendanceCalendarResponse,
  AttendanceLog,
  AttendanceModificationHistory,
  AttendanceQueryParams,
  AttendanceStats,
  DashboardSummary,
  DashboardSummaryQueryParams,
  EmployeeAttendanceQueryParams,
  PageResponse,
} from '@/types'

/**
 * Hook truy vấn chỉ số KPI tổng hợp bảng điều khiển (GET /api/v1/admin/dashboard/summary)
 */
export function useDashboardSummaryQuery(
  params?: DashboardSummaryQueryParams,
  options?: Omit<
    UseQueryOptions<DashboardSummary, Error, DashboardSummary, readonly unknown[]>,
    'queryKey' | 'queryFn'
  >
) {
  const queryDate = params?.date || formatLocalDateISO(new Date())
  const normalizedParams: DashboardSummaryQueryParams = { ...params, date: queryDate }

  return useQuery({
    queryKey: [...attendanceKeys.stats(queryDate), normalizedParams] as const,
    queryFn: () => attendanceService.getDashboardSummary(normalizedParams),
    staleTime: CACHE_POLICIES.liveAttendance.staleTime,
    gcTime: CACHE_POLICIES.liveAttendance.gcTime,
    ...options,
  })
}

/**
 * Adapter tương thích tạm thời tới Wave 2: đọc từ GET /api/v1/admin/dashboard/summary (không gọi shadow /stats)
 */
export function useAttendanceStatsQuery(
  date?: string,
  options?: Omit<
    UseQueryOptions<AttendanceStats, Error, AttendanceStats, ReturnType<typeof attendanceKeys.stats>>,
    'queryKey' | 'queryFn'
  >
) {
  const queryDate = date || formatLocalDateISO(new Date())
  return useQuery({
    queryKey: attendanceKeys.stats(queryDate),
    queryFn: async (): Promise<AttendanceStats> => {
      const summary = await attendanceService.getDashboardSummary({ date: queryDate })
      return {
        ...summary,
        presentCount: summary.checkedInCount,
        totalEmployees: summary.totalActiveEmployees,
      }
    },
    staleTime: CACHE_POLICIES.liveAttendance.staleTime,
    gcTime: CACHE_POLICIES.liveAttendance.gcTime,
    ...options,
  })
}

/**
 * Hook truy vấn danh sách điểm danh quản trị có phân trang và bộ lọc (GET /api/v1/admin/attendance)
 */
export function useAdminAttendanceQuery(
  params?: AttendanceQueryParams,
  options?: Omit<
    UseQueryOptions<
      PageResponse<AttendanceLog>,
      Error,
      PageResponse<AttendanceLog>,
      ReturnType<typeof attendanceKeys.history>
    >,
    'queryKey' | 'queryFn'
  >
) {
  return useQuery({
    queryKey: attendanceKeys.history(params),
    queryFn: () => attendanceService.getAdminAttendance(params),
    staleTime: CACHE_POLICIES.historyAttendance.staleTime,
    gcTime: CACHE_POLICIES.historyAttendance.gcTime,
    ...options,
  })
}

/**
 * Hook truy vấn lịch sử chỉnh sửa bất biến của một bản ghi công (GET /api/v1/admin/attendance/{id}/history)
 */
export function useAttendanceHistoryQuery(
  id: number | null,
  options?: Omit<
    UseQueryOptions<
      AttendanceModificationHistory[],
      Error,
      AttendanceModificationHistory[],
      readonly unknown[]
    >,
    'queryKey' | 'queryFn'
  >
) {
  return useQuery({
    queryKey: [...attendanceKeys.all, 'modification-history', id] as const,
    queryFn: () => attendanceService.getAttendanceHistory(id as number),
    enabled: id !== null && id > 0,
    staleTime: CACHE_POLICIES.historyAttendance.staleTime,
    gcTime: CACHE_POLICIES.historyAttendance.gcTime,
    ...options,
  })
}

/**
 * Hook truy vấn danh sách lượt chấm công cá nhân phân trang (GET /api/v1/employee/attendance)
 */
export function useMyAttendanceQuery(
  params?: EmployeeAttendanceQueryParams,
  options?: Omit<
    UseQueryOptions<PageResponse<AttendanceLog>, Error, PageResponse<AttendanceLog>, readonly unknown[]>,
    'queryKey' | 'queryFn'
  >
) {
  return useQuery({
    queryKey: [...attendanceKeys.all, 'my-attendance', params ?? {}] as const,
    queryFn: () => attendanceService.getMyAttendance(params),
    staleTime: CACHE_POLICIES.personalAttendance.staleTime,
    gcTime: CACHE_POLICIES.personalAttendance.gcTime,
    ...options,
  })
}

/**
 * Hook truy vấn lịch công cá nhân theo tháng (GET /api/v1/employee/attendance/calendar)
 */
export function useMyAttendanceCalendarQuery(
  year: number,
  month: number,
  options?: Omit<
    UseQueryOptions<
      AttendanceCalendarResponse,
      Error,
      AttendanceCalendarResponse,
      ReturnType<typeof attendanceKeys.personal>
    >,
    'queryKey' | 'queryFn'
  >
) {
  return useQuery({
    queryKey: attendanceKeys.personal(month, year),
    queryFn: () => attendanceService.getMyAttendanceCalendar({ year, month }),
    staleTime: CACHE_POLICIES.personalAttendance.staleTime,
    gcTime: CACHE_POLICIES.personalAttendance.gcTime,
    ...options,
  })
}
