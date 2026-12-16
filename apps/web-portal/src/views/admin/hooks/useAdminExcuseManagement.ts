/**
 * useAdminExcuseManagement: Custom hook quản lý trạng thái, tải danh sách, lọc và phê duyệt/từ chối
 * đơn giải trình công cho AdminExcuseManagementView [UI-09, FR-15, ADR-0007].
 */

import { useState, useEffect, useCallback, useMemo } from 'react'
import { toast } from '@/components/ui'
import { excuseService } from '@/services/excuseService'
import { siteDepartmentService } from '@/services/siteDepartmentService'
import { normalizeApiError } from '@/services/errorNormalizer'
import { useAuthStore } from '@/store/authStore'
import { isDateInLockedPeriod, usePayrollPeriodStore } from '@/store/payrollPeriodStore'
import type {
  DepartmentItem,
  ExcuseRequestItem,
  ExcuseRequestStatus,
  SiteItem,
} from '@/types'

export function useAdminExcuseManagement() {
  const currentUser = useAuthStore((s) => s.user)

  const [requests, setRequests] = useState<ExcuseRequestItem[]>([])
  const [pendingCount, setPendingCount] = useState(0)
  const [isLoading, setIsLoading] = useState(true)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  const [sites, setSites] = useState<SiteItem[]>([])
  const [departments, setDepartments] = useState<DepartmentItem[]>([])
  const [siteId, setSiteId] = useState<string>('')
  const [departmentId, setDepartmentId] = useState<string>('')
  const [selectedStatus, setSelectedStatus] = useState<ExcuseRequestStatus | 'ALL'>('PENDING')

  const [page, setPage] = useState(0)
  const [pageSize, setPageSize] = useState(15)
  const [totalPages, setTotalPages] = useState(1)
  const [totalElements, setTotalElements] = useState(0)

  const [detailTarget, setDetailTarget] = useState<ExcuseRequestItem | null>(null)
  const [approveTarget, setApproveTarget] = useState<ExcuseRequestItem | null>(null)
  const [approveError, setApproveError] = useState<string | null>(null)
  const [isProcessingApprove, setIsProcessingApprove] = useState(false)

  const [rejectTarget, setRejectTarget] = useState<ExcuseRequestItem | null>(null)
  const [rejectError, setRejectError] = useState<string | null>(null)
  const [isProcessingReject, setIsProcessingReject] = useState(false)

  const periods = usePayrollPeriodStore((state) => state.periods)
  const selectedPeriod = usePayrollPeriodStore((state) => state.selectedPeriod)
  const ensurePeriodsLoaded = usePayrollPeriodStore((state) => state.ensurePeriodsLoaded)

  useEffect(() => {
    void ensurePeriodsLoaded()
    void Promise.allSettled([
      siteDepartmentService.listSites().then(setSites),
      siteDepartmentService.listDepartments().then(setDepartments),
    ])
  }, [ensurePeriodsLoaded])

  const filteredDepartments = useMemo(() => {
    if (!siteId) return departments
    const numericSite = Number(siteId)
    return departments.filter((d) => d.siteId == null || d.siteId === numericSite)
  }, [departments, siteId])

  const fetchExcuseRequests = useCallback(
    async (targetPage = 0, statusFilter = selectedStatus, targetPageSize = pageSize) => {
      setIsLoading(true)
      setErrorMessage(null)
      try {
        const queryStatus = statusFilter === 'ALL' ? undefined : statusFilter
        const res = await excuseService.getAdminExcuseRequests({
          status: queryStatus,
          siteId: siteId ? Number(siteId) : undefined,
          departmentId: departmentId ? Number(departmentId) : undefined,
          page: targetPage,
          size: targetPageSize,
        })
        setRequests(res.content || [])
        setTotalPages(Math.max(1, res.totalPages || 1))
        setTotalElements(res.totalElements || 0)
        setPage(targetPage)
        if (statusFilter === 'PENDING') {
          setPendingCount(res.totalElements ?? (res.content || []).length)
        } else {
          void excuseService
            .getAdminExcuseRequests({
              status: 'PENDING',
              siteId: siteId ? Number(siteId) : undefined,
              departmentId: departmentId ? Number(departmentId) : undefined,
              page: 0,
              size: 1,
            })
            .then((pendingRes) => {
              setPendingCount(pendingRes.totalElements ?? (pendingRes.content || []).length)
            })
            .catch(() => {})
        }
      } catch (err: unknown) {
        const errorObj = normalizeApiError(err)
        setErrorMessage(errorObj.message || 'Không thể tải danh sách đơn giải trình.')
      } finally {
        setIsLoading(false)
      }
    },
    [selectedStatus, siteId, departmentId, pageSize]
  )

  useEffect(() => {
    let active = true
    void Promise.resolve().then(() => {
      if (active) void fetchExcuseRequests(0, selectedStatus)
    })
    return () => {
      active = false
    }
  }, [fetchExcuseRequests, selectedStatus])

  const handleConfirmApprove = async (note?: string) => {
    if (!approveTarget) return
    if (currentUser?.id !== undefined && approveTarget.userId === currentUser.id) {
      setApproveError('Không thể tự phê duyệt đơn giải trình của chính mình.')
      return
    }
    setIsProcessingApprove(true)
    setApproveError(null)

    try {
      await excuseService.approveExcuseRequest(approveTarget.id, note)
      toast.success(`Đã phê duyệt đơn giải trình #${approveTarget.id} thành công!`)
      setApproveTarget(null)
      setApproveError(null)
      await fetchExcuseRequests(page, selectedStatus)
    } catch (err: unknown) {
      const errorObj = normalizeApiError(err)
      setApproveError(errorObj.message || 'Phê duyệt thất bại. Vui lòng kiểm tra lại.')
    } finally {
      setIsProcessingApprove(false)
    }
  }

  const handleConfirmReject = async (reason: string) => {
    if (!rejectTarget) return
    if (currentUser?.id !== undefined && rejectTarget.userId === currentUser.id) {
      setRejectError('Không thể tự từ chối đơn giải trình của chính mình.')
      return
    }

    setIsProcessingReject(true)
    setRejectError(null)

    try {
      await excuseService.rejectExcuseRequest(rejectTarget.id, reason)
      toast.success(`Đã từ chối đơn giải trình #${rejectTarget.id}.`)
      setRejectTarget(null)
      await fetchExcuseRequests(page, selectedStatus)
    } catch (err: unknown) {
      const errorObj = normalizeApiError(err)
      setRejectError(errorObj.message || 'Từ chối thất bại. Vui lòng kiểm tra lại.')
      throw err
    } finally {
      setIsProcessingReject(false)
    }
  }

  const hasLockedPeriodNotice = useMemo(() => {
    if (selectedPeriod?.status === 'LOCKED') return true
    return requests.some((r) =>
      isDateInLockedPeriod(r.targetDate || r.originalPunchTimestamp || r.createdAt, periods)
    )
  }, [selectedPeriod?.status, requests, periods])

  const isDetailSelf =
    Boolean(detailTarget) &&
    currentUser?.id !== undefined &&
    detailTarget?.userId === currentUser.id
  const isDetailLocked = Boolean(
    detailTarget &&
      isDateInLockedPeriod(
        detailTarget.targetDate || detailTarget.originalPunchTimestamp || detailTarget.createdAt,
        periods
      )
  )

  return {
    currentUser,
    periods,
    requests,
    isLoading,
    errorMessage,
    sites,
    filteredDepartments,
    siteId,
    setSiteId,
    departmentId,
    setDepartmentId,
    selectedStatus,
    setSelectedStatus,
    page,
    setPage,
    pageSize,
    setPageSize,
    totalPages,
    totalElements,
    detailTarget,
    setDetailTarget,
    approveTarget,
    setApproveTarget,
    approveError,
    setApproveError,
    isProcessingApprove,
    rejectTarget,
    setRejectTarget,
    rejectError,
    setRejectError,
    isProcessingReject,
    pendingCount,
    hasLockedPeriodNotice,
    isDetailSelf,
    isDetailLocked,
    fetchExcuseRequests,
    handleConfirmApprove,
    handleConfirmReject,
  }
}
