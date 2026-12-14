import { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useDebounce, useUrlFilterState } from '@/hooks'
import { attendanceKeys, departmentKeys, employeeKeys, siteKeys } from '@/services/queryClient'
import {
  useDashboardSummaryQuery,
  useAdminAttendanceQuery,
} from '@/services/hooks/useAttendanceQueries'
import { normalizeApiError } from '@/services/errorNormalizer'
import { attendanceService } from '@/services/attendanceService'
import { adminEmployeeService } from '@/services/adminEmployeeService'
import { siteDepartmentService } from '@/services/siteDepartmentService'
import { useAuthStore } from '@/store/authStore'
import { isDateInLockedPeriod, usePayrollPeriodStore } from '@/store/payrollPeriodStore'
import { toHanoiDateISO } from '@/utils/date'
import { useLiveAttendanceBuffer } from './useLiveAttendanceBuffer'
import type {
  AttendanceLogStatus,
  AttendanceRecord,
  CaptureSource,
  CreateManualAttendanceRequest,
  DashboardSummary,
  UpdateAttendanceRequest,
} from '@/types'

export const resolveAttendanceRecordId = (r: AttendanceRecord): number => r.id ?? r.recordId ?? 0

const DEFAULT_ATTENDANCE_FILTERS = {
  keyword: '',
  siteId: '',
  departmentId: '',
  userId: '',
  status: '',
  captureSource: '',
  fromDate: '',
  toDate: '',
  page: '0',
  size: '50',
}

const REPLACE_FILTER_KEYS: Array<keyof typeof DEFAULT_ATTENDANCE_FILTERS> = ['keyword']

export function useAdminAttendanceData() {
  const queryClient = useQueryClient()
  const currentUser = useAuthStore((s) => s.user)

  const [liveSummaryState, setLiveSummaryState] = useState<{
    updatedAt: number
    data: DashboardSummary
  } | null>(null)
  const [selectedRecordIds, setSelectedRecordIds] = useState<number[]>([])
  const [dismissedErrorKey, setDismissedErrorKey] = useState<string | null>(null)

  const periods = usePayrollPeriodStore((state) => state.periods)
  const selectedPeriod = usePayrollPeriodStore((state) => state.selectedPeriod)
  const ensurePeriodsLoaded = usePayrollPeriodStore((state) => state.ensurePeriodsLoaded)

  useEffect(() => {
    void ensurePeriodsLoaded()
  }, [ensurePeriodsLoaded])

  const sitesQuery = useQuery({
    queryKey: siteKeys.list(),
    queryFn: () => siteDepartmentService.listSites(),
  })
  const departmentsQuery = useQuery({
    queryKey: departmentKeys.list(),
    queryFn: () => siteDepartmentService.listDepartments(),
  })
  const employeesQuery = useQuery({
    queryKey: employeeKeys.list({ employmentStatus: 'ACTIVE' }),
    queryFn: () => adminEmployeeService.getAllEmployees({ employmentStatus: 'ACTIVE' }),
  })
  const sites = useMemo(() => sitesQuery.data ?? [], [sitesQuery.data])
  const departments = useMemo(() => departmentsQuery.data ?? [], [departmentsQuery.data])
  const employees = useMemo(() => employeesQuery.data ?? [], [employeesQuery.data])

  const {
    state: urlFilters,
    setFilterValues,
    resetFilters: resetUrlFilters,
  } = useUrlFilterState({
    defaults: DEFAULT_ATTENDANCE_FILTERS,
    replaceKeys: REPLACE_FILTER_KEYS,
  })

  const keyword = urlFilters.keyword
  const debouncedKeyword = useDebounce(keyword, 350)
  const siteId: number | '' = urlFilters.siteId ? Number(urlFilters.siteId) : ''
  const departmentId: number | '' = urlFilters.departmentId ? Number(urlFilters.departmentId) : ''
  const userId: number | '' = urlFilters.userId ? Number(urlFilters.userId) : ''
  const status = urlFilters.status as AttendanceLogStatus | ''
  const captureSource = urlFilters.captureSource as CaptureSource | ''
  const fromDate = urlFilters.fromDate
  const toDate = urlFilters.toDate

  const setKeyword = useCallback(
    (val: string) => setFilterValues({ keyword: val, page: '0' }, { replace: true }),
    [setFilterValues]
  )
  const setSiteId = useCallback(
    (val: number | '') =>
      setFilterValues({ siteId: val === '' ? '' : String(val), departmentId: '', page: '0' }),
    [setFilterValues]
  )
  const setDepartmentId = useCallback(
    (val: number | '') =>
      setFilterValues({ departmentId: val === '' ? '' : String(val), page: '0' }),
    [setFilterValues]
  )
  const setUserId = useCallback(
    (val: number | '') => setFilterValues({ userId: val === '' ? '' : String(val), page: '0' }),
    [setFilterValues]
  )
  const setStatus = useCallback(
    (val: AttendanceLogStatus | '') => setFilterValues({ status: val, page: '0' }),
    [setFilterValues]
  )
  const setCaptureSource = useCallback(
    (val: CaptureSource | '') => setFilterValues({ captureSource: val, page: '0' }),
    [setFilterValues]
  )
  const setFromDate = useCallback(
    (val: string) => setFilterValues({ fromDate: val, page: '0' }),
    [setFilterValues]
  )
  const setToDate = useCallback(
    (val: string) => setFilterValues({ toDate: val, page: '0' }),
    [setFilterValues]
  )

  useEffect(() => {
    const years = new Set<number>()
    if (fromDate) {
      const y = Number(fromDate.slice(0, 4))
      if (!Number.isNaN(y)) years.add(y)
    }
    if (toDate) {
      const y = Number(toDate.slice(0, 4))
      if (!Number.isNaN(y)) years.add(y)
    }
    years.forEach((y) => {
      void ensurePeriodsLoaded(y)
    })
  }, [fromDate, toDate, ensurePeriodsLoaded])

  const page = Math.max(0, Number(urlFilters.page) || 0)
  const pageSize = Math.max(1, Number(urlFilters.size) || 50)
  const setPage = useCallback(
    (val: number) => setFilterValues({ page: String(Math.max(0, val)) }),
    [setFilterValues]
  )
  const setPageSize = useCallback(
    (val: number) => setFilterValues({ size: String(val), page: '0' }),
    [setFilterValues]
  )
  const [totalElements, setTotalElements] = useState<number>(0)

  const totalPages = useMemo(() => Math.max(1, Math.ceil(totalElements / pageSize)), [totalElements, pageSize])
  const effectivePage = Math.min(page, Math.max(0, totalPages - 1))

  const attendanceParams = useMemo(
    () => ({
      page: effectivePage,
      size: pageSize,
      siteId: siteId === '' ? undefined : siteId,
      departmentId: departmentId === '' ? undefined : departmentId,
      userId: userId === '' ? undefined : userId,
      status: status || undefined,
      captureSource: captureSource || undefined,
      fromDate: fromDate || undefined,
      toDate: toDate || undefined,
    }),
    [effectivePage, pageSize, siteId, departmentId, userId, status, captureSource, fromDate, toDate]
  )

  const paramsKey = useMemo(() => JSON.stringify(attendanceParams), [attendanceParams])

  const attendanceQuery = useAdminAttendanceQuery(attendanceParams)
  const summaryQuery = useDashboardSummaryQuery({
    siteId: siteId === '' ? undefined : siteId,
    departmentId: departmentId === '' ? undefined : departmentId,
  })

  const summary = useMemo(() => {
    if (liveSummaryState && liveSummaryState.updatedAt === summaryQuery.dataUpdatedAt) {
      return liveSummaryState.data
    }
    return summaryQuery.data ?? null
  }, [liveSummaryState, summaryQuery.data, summaryQuery.dataUpdatedAt])

  const isLoading = attendanceQuery.isPending || attendanceQuery.isFetching
  const errorMessage =
    dismissedErrorKey !== paramsKey && attendanceQuery.isError
      ? normalizeApiError(attendanceQuery.error).message || 'Không thể tải danh sách điểm danh.'
      : null

  const shouldSyncFromQueryRef = useRef<boolean>(true)
  const lastParamsKeyRef = useRef<string>(paramsKey)

  const recordMatchesFilters = useCallback(
    (rec: AttendanceRecord): boolean => {
      const kw = debouncedKeyword.trim().toLowerCase()
      if (kw) {
        const matches =
          (rec.employeeCode || '').toLowerCase().includes(kw) ||
          (rec.fullName || '').toLowerCase().includes(kw)
        if (!matches) return false
      }
      if (siteId !== '' && rec.siteId != null && rec.siteId !== siteId) return false
      if (departmentId !== '' && rec.departmentId != null && rec.departmentId !== departmentId) {
        return false
      }
      if (userId !== '' && rec.userId !== userId) return false
      if (status && rec.status !== status) return false
      if (captureSource && (rec.captureSource ?? rec.verificationMethod) !== captureSource) {
        return false
      }

      const datePart = rec.punchTimestamp ? toHanoiDateISO(rec.punchTimestamp) : ''
      if (fromDate && datePart && datePart < fromDate) return false
      if (toDate && datePart && datePart > toDate) return false

      return true
    },
    [debouncedKeyword, siteId, departmentId, userId, status, captureSource, fromDate, toDate]
  )

  const handleStatsIncrement = useCallback(
    (newRecord: AttendanceRecord) => {
      const newId = resolveAttendanceRecordId(newRecord)
      const liveCache = queryClient.getQueryData<AttendanceRecord[]>(attendanceKeys.live())
      if (liveCache?.some((r) => resolveAttendanceRecordId(r) === newId)) {
        return
      }
      setLiveSummaryState((prev) => {
        const base =
          prev && prev.updatedAt === summaryQuery.dataUpdatedAt ? prev.data : summaryQuery.data
        if (!base) return prev
        const total = base.totalActiveEmployees ?? 0
        const newCheckedIn = (base.checkedInCount ?? 0) + 1
        const newOnTime =
          newRecord.status === 'ON_TIME' ? base.onTimeCount + 1 : base.onTimeCount
        const newLate = newRecord.status === 'LATE' ? base.lateCount + 1 : base.lateCount
        return {
          updatedAt: summaryQuery.dataUpdatedAt,
          data: {
            ...base,
            checkedInCount: newCheckedIn,
            onTimeCount: newOnTime,
            lateCount: newLate,
            absentCount: Math.max(0, total - newCheckedIn),
          },
        }
      })
    },
    [queryClient, summaryQuery.data, summaryQuery.dataUpdatedAt]
  )

  const handleRecordAdded = useCallback(() => {
    setTotalElements((prev) => prev + 1)
  }, [])

  const {
    records,
    setRecords,
    isLiveEnabled,
    pendingLiveCount,
    flushPendingRecords,
    handleToggleLiveMode,
    highlightedRecordId,
    isConnected,
  } = useLiveAttendanceBuffer({
    filterPredicate: recordMatchesFilters,
    onStatsIncrement: handleStatsIncrement,
    onRecordAdded: handleRecordAdded,
  })

  useEffect(() => {
    if (!attendanceQuery.data) return
    if (lastParamsKeyRef.current !== paramsKey || shouldSyncFromQueryRef.current) {
      lastParamsKeyRef.current = paramsKey
      shouldSyncFromQueryRef.current = false
      setRecords(attendanceQuery.data.content || [])
      setTotalElements(attendanceQuery.data.totalElements || 0)
    }
  }, [attendanceQuery.data, paramsKey, setRecords])

  const fetchAttendanceData = useCallback(async () => {
    setDismissedErrorKey(null)
    shouldSyncFromQueryRef.current = true
    const [pageResult, statsResult] = await Promise.allSettled([
      attendanceQuery.refetch(),
      summaryQuery.refetch(),
    ])
    if (pageResult.status === 'fulfilled' && pageResult.value.data) {
      shouldSyncFromQueryRef.current = false
      setRecords(pageResult.value.data.content || [])
      setTotalElements(pageResult.value.data.totalElements || 0)
    }
    if (statsResult.status === 'fulfilled' && statsResult.value.data) {
      setLiveSummaryState({
        updatedAt: statsResult.value.dataUpdatedAt,
        data: statsResult.value.data,
      })
    }
  }, [attendanceQuery, summaryQuery, setRecords])

  const displayRecords = useMemo(() => {
    const kw = debouncedKeyword.trim().toLowerCase()
    if (!kw) return records
    return records.filter(
      (r) =>
        (r.employeeCode || '').toLowerCase().includes(kw) ||
        (r.fullName || '').toLowerCase().includes(kw)
    )
  }, [records, debouncedKeyword])

  const activeDepartmentName = useMemo(() => {
    if (departmentId === '') return undefined
    return departments.find((d) => d.id === departmentId)?.departmentName
  }, [departments, departmentId])

  const exportableRecords = useMemo(() => {
    return displayRecords.map((r) => ({
      recordId: resolveAttendanceRecordId(r),
      employeeCode: r.employeeCode || `#${r.userId}`,
      fullName: r.fullName || '—',
      department: r.departmentName ?? r.department,
      punchTimestamp: r.punchTimestamp,
      punchType: r.punchType,
      status: r.status,
      lateMinutes: r.lateMinutes,
      kioskId: r.kioskId,
      verificationMethod: r.captureSource ?? r.verificationMethod,
    }))
  }, [displayRecords])

  const faceRecognitionRatio = useMemo(() => {
    if (records.length === 0) return '100%'
    const faceCount = records.filter((r) => {
      const src: string | undefined = r.captureSource ?? r.verificationMethod
      return (
        src === 'KIOSK_FACE' ||
        src === 'VERIFICATION_FACE' ||
        src === 'FACE_MATCH' ||
        src === 'ARCFACE_512D'
      )
    }).length
    return `${Math.round((faceCount / records.length) * 100)}%`
  }, [records])

  const handleToggleSelectRecord = useCallback((recordId: number) => {
    setSelectedRecordIds((prev) =>
      prev.includes(recordId) ? prev.filter((id) => id !== recordId) : [...prev, recordId]
    )
  }, [])

  const handleToggleSelectAll = useCallback(() => {
    setSelectedRecordIds((prev) => {
      const currentDisplayIds = displayRecords.map(resolveAttendanceRecordId)
      const allSelected =
        currentDisplayIds.length > 0 && currentDisplayIds.every((id) => prev.includes(id))
      if (allSelected) {
        return prev.filter((id) => !currentDisplayIds.includes(id))
      }
      return Array.from(new Set([...prev, ...currentDisplayIds]))
    })
  }, [displayRecords])

  const selectedRecords = useMemo(() => {
    return records.filter((r) => selectedRecordIds.includes(resolveAttendanceRecordId(r)))
  }, [records, selectedRecordIds])

  const selectedLockedCount = useMemo(() => {
    return selectedRecords.filter((r) => isDateInLockedPeriod(r.punchTimestamp, periods)).length
  }, [selectedRecords, periods])

  const currentUserId = currentUser?.id
  const selectedSelfCount = useMemo(() => {
    if (currentUserId === undefined) return 0
    return selectedRecords.filter((r) => r.userId === currentUserId).length
  }, [selectedRecords, currentUserId])

  const isActiveFilterLocked = useMemo(() => {
    if (fromDate || toDate) {
      return (
        (Boolean(fromDate) && isDateInLockedPeriod(fromDate, periods)) ||
        (Boolean(toDate) && isDateInLockedPeriod(toDate, periods))
      )
    }
    return selectedPeriod?.status === 'LOCKED'
  }, [fromDate, toDate, periods, selectedPeriod?.status])

  const handleResetFilters = useCallback(() => {
    resetUrlFilters()
  }, [resetUrlFilters])

  const hasActiveFilters = useMemo(() => {
    return Boolean(
      keyword ||
        siteId !== '' ||
        departmentId !== '' ||
        userId !== '' ||
        status ||
        captureSource ||
        fromDate ||
        toDate
    )
  }, [keyword, siteId, departmentId, userId, status, captureSource, fromDate, toDate])

  const adjustAttendance = useCallback(
    (recordId: number, payload: UpdateAttendanceRequest) =>
      attendanceService.adjustAttendance(recordId, payload),
    []
  )

  const createManualAttendance = useCallback(
    (payload: CreateManualAttendanceRequest) =>
      attendanceService.createManualAttendance(payload),
    []
  )

  const loadActiveEmployees = useCallback(
    () => adminEmployeeService.getAllEmployees({ employmentStatus: 'ACTIVE' }),
    []
  )

  return {
    summary,
    sites,
    departments,
    employees,
    keyword,
    setKeyword,
    siteId,
    setSiteId,
    departmentId,
    setDepartmentId,
    userId,
    setUserId,
    status,
    setStatus,
    captureSource,
    setCaptureSource,
    fromDate,
    setFromDate,
    toDate,
    setToDate,
    page: effectivePage,
    setPage,
    pageSize,
    setPageSize,
    totalElements,
    totalPages,
    isLoading,
    errorMessage,
    dismissError: () => setDismissedErrorKey(paramsKey),
    isLiveEnabled,
    pendingLiveCount,
    flushPendingRecords,
    handleToggleLiveMode,
    highlightedRecordId,
    isConnected,
    displayRecords,
    activeDepartmentName,
    exportableRecords,
    faceRecognitionRatio,
    selectedRecordIds,
    setSelectedRecordIds,
    selectedRecords,
    selectedLockedCount,
    selectedSelfCount,
    isActiveFilterLocked,
    hasActiveFilters,
    handleToggleSelectRecord,
    handleToggleSelectAll,
    handleResetFilters,
    fetchAttendanceData,
    adjustAttendance,
    createManualAttendance,
    loadActiveEmployees,
  }
}
