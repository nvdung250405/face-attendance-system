import { useState, useEffect, useCallback, useMemo } from 'react'
import { toast } from '@/components/ui'
import { payrollPeriodService } from '@/services/payrollPeriodService'
import { reportExportService } from '@/services/reportExportService'
import { normalizeApiError } from '@/services/errorNormalizer'
import { usePayrollPeriodStore } from '@/store/payrollPeriodStore'
import { useAuthStore } from '@/store/authStore'
import type { PayrollPeriodResponse, PayrollPeriodUnresolvedItems } from '@/types'

function buildPeriodDateRange(year: number, month: number): { fromDate: string; toDate: string } {
  const m = String(month).padStart(2, '0')
  const lastDay = new Date(year, month, 0).getDate()
  return {
    fromDate: `${year}-${m}-01`,
    toDate: `${year}-${m}-${String(lastDay).padStart(2, '0')}`,
  }
}

export function useAdminPayrollPeriod() {
  const currentUser = useAuthStore((state) => state.user)
  const isAdmin = currentUser?.role === 'ADMIN'

  const periods = usePayrollPeriodStore((state) => state.periods)
  const selectedPeriod = usePayrollPeriodStore((state) => state.selectedPeriod)
  const isAdjustmentLocked = usePayrollPeriodStore((state) => state.isAdjustmentLocked)
  const setPeriods = usePayrollPeriodStore((state) => state.setPeriods)
  const setSelectedPeriod = usePayrollPeriodStore((state) => state.setSelectedPeriod)
  const updatePeriodStatus = usePayrollPeriodStore((state) => state.updatePeriodStatus)

  const memoizedPeriods = useMemo(() => {
    return periods.map((period) => ({
      ...period,
      isPeriodLocked: period.status === 'LOCKED',
      isCurrentSelected: selectedPeriod?.id === period.id,
    }))
  }, [periods, selectedPeriod?.id])

  const [selectedYear, setSelectedYear] = useState<number>(new Date().getFullYear())
  const [isLoading, setIsLoading] = useState<boolean>(true)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  const [page, setPage] = useState<number>(0)
  const [pageSize, setPageSize] = useState<number>(10)

  const totalElements = memoizedPeriods.length
  const totalPages = Math.max(1, Math.ceil(totalElements / pageSize))
  const safePage = Math.min(Math.max(0, page), totalPages - 1)
  const paginatedPeriods = useMemo(() => {
    const start = safePage * pageSize
    return memoizedPeriods.slice(start, start + pageSize)
  }, [memoizedPeriods, safePage, pageSize])

  const [periodToLock, setPeriodToLock] = useState<PayrollPeriodResponse | null>(null)
  const [isLocking, setIsLocking] = useState<boolean>(false)
  const [lockError, setLockError] = useState<string | null>(null)
  const [lockUnresolvedItems, setLockUnresolvedItems] =
    useState<PayrollPeriodUnresolvedItems | null>(null)

  const [periodToUnlock, setPeriodToUnlock] = useState<PayrollPeriodResponse | null>(null)
  const [isUnlocking, setIsUnlocking] = useState<boolean>(false)
  const [exportingPeriodId, setExportingPeriodId] = useState<number | null>(null)

  const loadPayrollPeriods = useCallback(async () => {
    try {
      setIsLoading(true)
      setErrorMessage(null)
      const data = await payrollPeriodService.getPayrollPeriods({ year: selectedYear })
      setPeriods(data || [])
    } catch (err) {
      const error = normalizeApiError(err)
      const msg = error.message || 'Không thể tải danh sách kỳ công.'
      setErrorMessage(msg)
      toast.error(msg)
    } finally {
      setIsLoading(false)
    }
  }, [selectedYear, setPeriods])

  useEffect(() => {
    let active = true
    void Promise.resolve().then(() => {
      if (active) void loadPayrollPeriods()
    })
    return () => {
      active = false
    }
  }, [loadPayrollPeriods])

  const handleOpenLockModal = (period: PayrollPeriodResponse) => {
    setLockError(null)
    setLockUnresolvedItems(null)
    setPeriodToLock(period)
  }

  const handleCloseLockModal = () => {
    setPeriodToLock(null)
    setLockError(null)
    setLockUnresolvedItems(null)
  }

  const handleConfirmLockPeriod = async () => {
    if (!periodToLock) return
    const periodCode = `${periodToLock.periodYear}-${String(periodToLock.periodMonth).padStart(2, '0')}`

    try {
      setIsLocking(true)
      setLockError(null)
      setLockUnresolvedItems(null)
      const updated = await payrollPeriodService.lockPeriod(periodCode)
      updatePeriodStatus(periodToLock.id, 'LOCKED', {
        lockedByName: updated.lockedByName || currentUser?.fullName || 'Quản trị viên Nhân sự',
        lockedAt: updated.lockedAt || new Date().toISOString(),
      })
      toast.success(
        `Đã chốt thành công kỳ công ${periodToLock.periodMonth}/${periodToLock.periodYear}. Toàn bộ chức năng điều chỉnh công của kỳ này đã được khóa.`
      )
      setPeriodToLock(null)
    } catch (err) {
      const error = normalizeApiError(err)
      setLockError(error.message || 'Không thể chốt kỳ công. Vui lòng kiểm tra lại.')
      if (error.unresolvedItems) {
        setLockUnresolvedItems(error.unresolvedItems)
      }
      toast.error(error.message || 'Không thể chốt kỳ công. Vui lòng kiểm tra lại.')
    } finally {
      setIsLocking(false)
    }
  }

  const handleOpenUnlockModal = (period: PayrollPeriodResponse) => {
    setPeriodToUnlock(period)
  }

  const handleCloseUnlockModal = () => {
    setPeriodToUnlock(null)
  }

  const handleConfirmUnlockPeriod = async (unlockReason: string) => {
    if (!periodToUnlock) return
    const periodCode = `${periodToUnlock.periodYear}-${String(periodToUnlock.periodMonth).padStart(2, '0')}`

    try {
      setIsUnlocking(true)
      await payrollPeriodService.unlockPeriod(periodCode, { unlockReason })
      updatePeriodStatus(periodToUnlock.id, 'OPEN')
      toast.success(
        `Đã mở lại thành công kỳ công ${periodToUnlock.periodMonth}/${periodToUnlock.periodYear}. Các nút điều chỉnh công đã được mở khóa.`
      )
      setPeriodToUnlock(null)
      await loadPayrollPeriods()
    } catch (err) {
      const error = normalizeApiError(err)
      throw error
    } finally {
      setIsUnlocking(false)
    }
  }

  const handleExportPeriodReport = async (period: PayrollPeriodResponse) => {
    const periodCode = `${period.periodYear}-${String(period.periodMonth).padStart(2, '0')}`
    const { fromDate, toDate } = buildPeriodDateRange(period.periodYear, period.periodMonth)
    try {
      setExportingPeriodId(period.id)
      const result = await reportExportService.exportTimesheetReport({
        fromDate,
        toDate,
        period: periodCode,
      })
      reportExportService.triggerDownload(result.blob, result.filename)
      toast.success(`Đã xuất thành công bảng công kỳ ${period.periodMonth}/${period.periodYear}.`)
    } catch (err) {
      const error = normalizeApiError(err)
      toast.error(
        error.message || `Không thể xuất bảng công kỳ ${period.periodMonth}/${period.periodYear}. Vui lòng thử lại.`
      )
    } finally {
      setExportingPeriodId(null)
    }
  }

  return {
    isAdmin,
    selectedPeriod,
    isAdjustmentLocked,
    setSelectedPeriod,
    memoizedPeriods,
    selectedYear,
    setSelectedYear,
    isLoading,
    errorMessage,
    page: safePage,
    pageSize,
    totalElements,
    totalPages,
    paginatedPeriods,
    setPage,
    setPageSize,
    periodToLock,
    isLocking,
    lockError,
    lockUnresolvedItems,
    periodToUnlock,
    isUnlocking,
    exportingPeriodId,
    loadPayrollPeriods,
    handleOpenLockModal,
    handleCloseLockModal,
    handleConfirmLockPeriod,
    handleOpenUnlockModal,
    handleCloseUnlockModal,
    handleConfirmUnlockPeriod,
    handleExportPeriodReport,
  }
}
