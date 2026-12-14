/**
 * AdminDashboardView: Bảng Điều Khiển Chấm Công Trực Tiếp & Thẻ KPI [UI-02, FR-14].
 * - Kết nối GET /api/v1/admin/dashboard/summary qua useDashboardSummaryQuery (tương thích useAttendanceStatsQuery).
 * - Cập nhật tức thời qua STOMP /topic/live-attendance theo LiveAttendanceEvent.id.
 * - Nhấp vào dòng bảng mở AttendanceDetailDrawer để xem chi tiết & lịch sử chỉnh sửa.
 */

import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { RefreshCw } from 'lucide-react'
import { Button, NativeSelect } from '@/components/ui'
import { normalizeApiError } from '@/services/errorNormalizer'
import { attendanceService } from '@/services/attendanceService'
import { siteDepartmentService } from '@/services/siteDepartmentService'
import { useAuthStore } from '@/store/authStore'
import { attendanceKeys, departmentKeys, siteKeys } from '@/services/queryClient'
import {
  useDashboardSummaryQuery,
  useAdminAttendanceQuery,
} from '@/services/hooks/useAttendanceQueries'
import { useLiveAttendance } from '@/services/hooks/useLiveAttendance'
import { formatLocalDateISO } from '@/utils/date'
import { KpiCardsGrid } from '@/components/dashboard/KpiCardsGrid'
import { LiveAttendanceTable } from '@/components/dashboard/LiveAttendanceTable'
import { AttendanceDetailDrawer } from '@/components/attendance'
import type { AttendanceRecord, AttendanceStats, DashboardSummary } from '@/types'

const DEFAULT_SUMMARY: DashboardSummary = {
  date: formatLocalDateISO(new Date()),
  totalActiveEmployees: 0,
  checkedInCount: 0,
  onTimeCount: 0,
  lateCount: 0,
  absentCount: 0,
  onLeaveCount: 0,
  incompleteCount: 0,
  openDlqCount: 0,
}

const resolveRecordId = (rec: AttendanceRecord): number | undefined => rec.id ?? rec.recordId

export const AdminDashboardView: React.FC = () => {
  const user = useAuthStore((s) => s.user)
  const queryClient = useQueryClient()

  const [siteId, setSiteId] = useState<string>('')
  const [departmentId, setDepartmentId] = useState<string>('')
  const numericSiteId = siteId ? Number(siteId) : undefined
  const numericDepartmentId = departmentId ? Number(departmentId) : undefined

  const sitesQuery = useQuery({
    queryKey: siteKeys.list(),
    queryFn: () => siteDepartmentService.listSites(),
  })
  const departmentsQuery = useQuery({
    queryKey: departmentKeys.list(numericSiteId !== undefined ? { siteId: numericSiteId } : undefined),
    queryFn: () =>
      siteDepartmentService.listDepartments(
        numericSiteId !== undefined ? { siteId: numericSiteId } : undefined
      ),
  })
  const sites = useMemo(() => sitesQuery.data ?? [], [sitesQuery.data])
  const departments = useMemo(() => departmentsQuery.data ?? [], [departmentsQuery.data])
  const activeDepartmentName = useMemo(() => {
    if (numericDepartmentId === undefined) return undefined
    return departments.find((d) => d.id === numericDepartmentId)?.departmentName
  }, [departments, numericDepartmentId])

  const summaryQuery = useDashboardSummaryQuery({
    siteId: numericSiteId,
    departmentId: numericDepartmentId,
  })
  const attendanceQuery = useAdminAttendanceQuery({
    page: 0,
    size: 50,
    siteId: numericSiteId,
    departmentId: numericDepartmentId,
  })

  const initialRecords = useMemo(
    () => attendanceQuery.data?.content ?? [],
    [attendanceQuery.data]
  )
  const summary = summaryQuery.data ?? DEFAULT_SUMMARY
  const isLoading = summaryQuery.isFetching || attendanceQuery.isFetching
  const isRefreshing = summaryQuery.isRefetching || attendanceQuery.isRefetching
  const errorMessage =
    summaryQuery.isError || attendanceQuery.isError
      ? normalizeApiError(attendanceQuery.error || summaryQuery.error).message ||
        'Không thể tải dữ liệu ban đầu cho bảng điều khiển.'
      : null

  const [highlightedRecordId, setHighlightedRecordId] = useState<number | null>(null)
  const [selectedRecord, setSelectedRecord] = useState<AttendanceRecord | null>(null)
  const highlightTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const seenLiveIdsRef = useRef<Set<number>>(new Set())

  const matchesActiveFilters = useCallback(
    (record: AttendanceRecord): boolean => {
      if (numericSiteId !== undefined && record.siteId !== numericSiteId) {
        return false
      }
      if (numericDepartmentId !== undefined) {
        if (record.departmentId != null) {
          if (record.departmentId !== numericDepartmentId) return false
        } else if (activeDepartmentName) {
          const recDept = record.departmentName ?? record.department
          if (recDept !== activeDepartmentName) return false
        } else {
          return false
        }
      }
      return true
    },
    [numericSiteId, numericDepartmentId, activeDepartmentName]
  )

  const handleRecordReceived = useCallback(
    (record: AttendanceRecord) => {
      if (!matchesActiveFilters(record)) {
        return
      }
      const eventId = resolveRecordId(record)
      if (eventId != null) {
        setHighlightedRecordId(eventId)
      }
      if (highlightTimerRef.current) {
        clearTimeout(highlightTimerRef.current)
      }
      highlightTimerRef.current = setTimeout(() => {
        setHighlightedRecordId(null)
      }, 1500)

      if (eventId != null && seenLiveIdsRef.current.has(eventId)) {
        return
      }
      if (eventId != null) {
        seenLiveIdsRef.current.add(eventId)
      }

      const liveCache = queryClient.getQueryData<AttendanceRecord[]>(attendanceKeys.live())
      const alreadyUpdatedByHook = Boolean(
        eventId != null && liveCache?.some((r) => resolveRecordId(r) === eventId)
      )
      if (alreadyUpdatedByHook) {
        return
      }

      const today = formatLocalDateISO(new Date())
      queryClient.setQueriesData<AttendanceStats>({ queryKey: attendanceKeys.stats(today) }, (prev) => {
        if (!prev) return prev
        const total = prev.totalActiveEmployees ?? prev.totalEmployees ?? 0
        const newCheckedIn = (prev.checkedInCount ?? prev.presentCount ?? 0) + 1
        const newOnTime =
          record.status === 'ON_TIME' ? prev.onTimeCount + 1 : prev.onTimeCount
        const newLate = record.status === 'LATE' ? prev.lateCount + 1 : prev.lateCount
        const newAbsent = Math.max(0, total - newCheckedIn)

        return {
          ...prev,
          checkedInCount: newCheckedIn,
          presentCount: newCheckedIn,
          onTimeCount: newOnTime,
          lateCount: newLate,
          absentCount: newAbsent,
        }
      })
    },
    [queryClient, matchesActiveFilters]
  )

  useEffect(() => {
    return () => {
      if (highlightTimerRef.current) {
        clearTimeout(highlightTimerRef.current)
      }
    }
  }, [])

  const { latestEvents, isConnected, clearEvents } = useLiveAttendance({
    onRecordReceived: handleRecordReceived,
  })

  const loadDashboardData = useCallback(() => {
    clearEvents()
    seenLiveIdsRef.current.clear()
    void Promise.all([summaryQuery.refetch(), attendanceQuery.refetch()])
  }, [clearEvents, summaryQuery, attendanceQuery])

  const mergedRecords = useMemo(() => {
    const seen = new Set<number>()
    const merged: AttendanceRecord[] = []

    for (const r of latestEvents) {
      if (!matchesActiveFilters(r)) continue
      const rid = resolveRecordId(r)
      if (rid == null || !seen.has(rid)) {
        if (rid != null) seen.add(rid)
        merged.push(r)
      }
    }
    for (const r of initialRecords) {
      const rid = resolveRecordId(r)
      if (rid == null || !seen.has(rid)) {
        if (rid != null) seen.add(rid)
        merged.push(r)
      }
    }
    return merged.slice(0, 50)
  }, [latestEvents, initialRecords, matchesActiveFilters])

  const selectedIndex = useMemo(() => {
    if (!selectedRecord) return -1
    const selId = resolveRecordId(selectedRecord)
    return mergedRecords.findIndex((r) => resolveRecordId(r) === selId)
  }, [mergedRecords, selectedRecord])

  return (
    <div className="space-y-6" data-testid="admin-dashboard-view">
      {/* ── Tiêu đề trang & Thanh tác vụ ── */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="page-title">
            Chào mừng trở lại, {user?.fullName || 'Quản Trị Viên'}
          </h1>
          <p className="page-subtitle">
            Giám sát thời gian thực các trạm điểm danh biên, nhịp tim Kiosk và chỉ số chấm công toàn công ty
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <NativeSelect
            data-testid="dashboard-site-filter"
            aria-label="Lọc theo cơ sở"
            value={siteId}
            onChange={(e) => {
              setSiteId(e.target.value)
              setDepartmentId('')
            }}
            className="w-44 text-xs"
          >
            <option value="">Tất cả cơ sở</option>
            {sites.map((s) => (
              <option key={s.id} value={String(s.id)}>
                {s.siteName}
              </option>
            ))}
          </NativeSelect>

          <NativeSelect
            data-testid="dashboard-department-filter"
            aria-label="Lọc theo phòng ban"
            value={departmentId}
            onChange={(e) => setDepartmentId(e.target.value)}
            className="w-44 text-xs"
          >
            <option value="">Tất cả phòng ban</option>
            {departments.map((d) => (
              <option key={d.id} value={String(d.id)}>
                {d.departmentName}
              </option>
            ))}
          </NativeSelect>

          <Button
            type="button"
            data-testid="refresh-dashboard-btn"
            variant="secondary"
            size="md"
            onClick={loadDashboardData}
            isLoading={isRefreshing}
            leftIcon={<RefreshCw size={15} className={isLoading ? 'animate-spin' : ''} />}
          >
            Làm mới
          </Button>
        </div>
      </div>

      {/* ── Thông báo lỗi nếu có ── */}
      {errorMessage && (
        <div
          role="alert"
          aria-live="assertive"
          className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-sm font-medium flex items-center justify-between"
        >
          <span>{errorMessage}</span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={loadDashboardData}
            className="text-xs underline font-semibold text-rose-700 hover:text-rose-900"
          >
            Thử lại
          </Button>
        </div>
      )}

      {/* ── Lưới 4 Thẻ KPI Chỉ Số Thời Gian Thực ── */}
      <KpiCardsGrid stats={summary} isLoading={isLoading} />

      {/* ── Bảng Dữ Liệu Chấm Công Trực Tiếp ── */}
      <LiveAttendanceTable
        records={mergedRecords}
        isLoading={isLoading}
        isConnected={isConnected}
        highlightedRecordId={highlightedRecordId}
        onRowClick={(record) => setSelectedRecord(record)}
      />

      {/* ── Ngăn kéo chi tiết bản ghi chấm công (AttendanceDetailDrawer) ── */}
      <AttendanceDetailDrawer
        isOpen={Boolean(selectedRecord)}
        onClose={() => setSelectedRecord(null)}
        record={selectedRecord}
        onLoadHistory={attendanceService.getAttendanceHistory}
        hasPrev={selectedIndex > 0}
        hasNext={selectedIndex >= 0 && selectedIndex < mergedRecords.length - 1}
        onNavigatePrev={() => {
          if (selectedIndex > 0) setSelectedRecord(mergedRecords[selectedIndex - 1])
        }}
        onNavigateNext={() => {
          if (selectedIndex >= 0 && selectedIndex < mergedRecords.length - 1) {
            setSelectedRecord(mergedRecords[selectedIndex + 1])
          }
        }}
      />
    </div>
  )
}
