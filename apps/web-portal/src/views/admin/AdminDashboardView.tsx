/**
 * AdminDashboardView: Bảng Điều Khiển Chấm Công Trực Tiếp & Thẻ KPI [UI-02, FR-14].
 * - Kết nối GET /api/v1/admin/dashboard/summary qua useDashboardSummaryQuery (tương thích useAttendanceStatsQuery).
 * - Cập nhật tức thời qua STOMP /topic/live-attendance theo LiveAttendanceEvent.id.
 * - Nhấp vào dòng bảng mở AttendanceDetailDrawer để xem chi tiết & lịch sử chỉnh sửa.
 */

import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { RefreshCw } from 'lucide-react'
import { Button, FilterToolbar, InlineErrorBanner, Input, PageHeader, SearchableCombobox } from '@/components/ui'
import { useUrlFilterState } from '@/hooks'
import { normalizeApiError } from '@/services/errorNormalizer'
import { attendanceService } from '@/services/attendanceService'
import { siteDepartmentService } from '@/services/siteDepartmentService'
import { attendanceKeys, departmentKeys, siteKeys } from '@/services/queryClient'
import {
  useDashboardSummaryQuery,
  useAdminAttendanceQuery,
} from '@/services/hooks/useAttendanceQueries'
import { useLiveAttendance } from '@/services/hooks/useLiveAttendance'
import { formatLocalDateISO } from '@/utils/date'
import { KpiCardsGrid } from '@/components/dashboard/KpiCardsGrid'
import { LiveAttendanceTable } from '@/components/dashboard/LiveAttendanceTable'
import { AttendanceDetailModal } from '@/components/attendance'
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
  const queryClient = useQueryClient()
  const today = useMemo(() => formatLocalDateISO(new Date()), [])
  const urlDefaults = useMemo(
    () => ({ date: today, siteId: '', departmentId: '' }),
    [today]
  )
  const { state: urlState, setFilterValues } = useUrlFilterState({
    defaults: urlDefaults,
  })

  const date = urlState.date || today
  const siteId = urlState.siteId
  const departmentId = urlState.departmentId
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
  const siteOptions = useMemo(
    () => [
      { value: '', label: 'Tất cả cơ sở' },
      ...sites.map((s) => ({
        value: String(s.id),
        label: `${s.siteName} (${s.siteCode})`,
      })),
    ],
    [sites]
  )
  const departments = useMemo(() => departmentsQuery.data ?? [], [departmentsQuery.data])
  const activeDepartmentName = useMemo(() => {
    if (numericDepartmentId === undefined) return undefined
    return departments.find((d) => d.id === numericDepartmentId)?.departmentName
  }, [departments, numericDepartmentId])

  const summaryQuery = useDashboardSummaryQuery({
    date,
    siteId: numericSiteId,
    departmentId: numericDepartmentId,
  })
  const attendanceQuery = useAdminAttendanceQuery({
    page: 0,
    size: 50,
    fromDate: date,
    toDate: date,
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
      if (date !== today || record.workDate !== date) {
        return false
      }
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
    [date, today, numericSiteId, numericDepartmentId, activeDepartmentName]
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

    if (date === today) {
      for (const r of latestEvents) {
        if (!matchesActiveFilters(r)) continue
        const rid = resolveRecordId(r)
        if (rid == null || !seen.has(rid)) {
          if (rid != null) seen.add(rid)
          merged.push(r)
        }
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
  }, [date, today, latestEvents, initialRecords, matchesActiveFilters])

  const selectedIndex = useMemo(() => {
    if (!selectedRecord) return -1
    const selId = resolveRecordId(selectedRecord)
    return mergedRecords.findIndex((r) => resolveRecordId(r) === selId)
  }, [mergedRecords, selectedRecord])

  return (
    <div className="space-y-6" data-testid="admin-dashboard-view">
      {/* ── Tiêu đề trang & Nút làm mới ── */}
      <PageHeader
        title="Chấm công trực tiếp"
        subtitle="Giám sát sự kiện chấm công thời gian thực và chỉ số điểm danh trong ngày."
        actions={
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
        }
      />

      {/* ── Thông báo lỗi nếu có ── */}
      {errorMessage && (
        <InlineErrorBanner message={errorMessage} onRetry={loadDashboardData} />
      )}

      {/* ── Lưới 4 Thẻ KPI Chỉ Số Thời Gian Thực ── */}
      <KpiCardsGrid stats={summary} isLoading={isLoading} />

      {/* ── Thanh lọc phạm vi ngày / cơ sở / phòng ban ── */}
      <FilterToolbar>
        <Input
          type="date"
          inputSize="sm"
          wrapperClassName="w-auto"
          data-testid="dashboard-date-filter"
          aria-label="Chọn ngày"
          value={date}
          onChange={(e) => setFilterValues({ date: e.target.value || today })}
          className="w-40 rounded-lg border-slate-200 px-3 text-xs font-medium text-slate-700 shadow-2xs"
        />

        <SearchableCombobox
          id="dashboard-site-filter"
          data-testid="dashboard-site-filter"
          aria-label="Lọc theo cơ sở"
          size="sm"
          searchable={sites.length > 15}
          value={siteId}
          onChange={(val) => setFilterValues({ siteId: val, departmentId: '' })}
          options={siteOptions}
          placeholder="Tất cả cơ sở"
          className="w-full sm:w-56"
        />

        <FilterToolbar.Select
          data-testid="dashboard-department-filter"
          aria-label="Lọc theo phòng ban"
          value={departmentId}
          onChange={(val) => setFilterValues({ departmentId: val })}
          placeholder="Tất cả phòng ban"
          className="w-full sm:w-48"
          options={departments.map((d) => ({
            value: String(d.id),
            label: d.departmentName,
          }))}
        />

        <FilterToolbar.Reset
          visible={date !== today || Boolean(siteId || departmentId)}
          onClick={() => setFilterValues({ date: today, siteId: '', departmentId: '' })}
          data-testid="dashboard-reset-filters-btn"
          label="Đặt lại"
        />
      </FilterToolbar>

      {/* ── Bảng Dữ Liệu Chấm Công Trực Tiếp ── */}
      <LiveAttendanceTable
        title="Sự kiện chấm công trực tiếp"
        records={mergedRecords}
        isLoading={isLoading}
        isConnected={isConnected}
        showFilters={false}
        highlightedRecordId={highlightedRecordId}
        onRowClick={(record) => setSelectedRecord(record)}
      />

      {/* ── Modal chi tiết bản ghi chấm công (AttendanceDetailModal) ── */}
      <AttendanceDetailModal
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
