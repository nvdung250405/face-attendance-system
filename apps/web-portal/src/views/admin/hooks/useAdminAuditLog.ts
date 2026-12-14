/**
 * Custom hook quản lý trạng thái, bộ lọc và truy vấn nhật ký kiểm toán & tuân thủ DPO [UI-13].
 * Thực thi Phân tách Nhiệm vụ (SoD - NFR-15):
 * - ADMIN: xem /api/v1/admin/audit-logs + chế độ chỉ đọc trên các tab tuân thủ/DSR.
 * - DPO: xem /api/v1/dpo/audit-logs (chỉ đọc) + quyền ghi độc quyền trên DSR (/api/v1/dpo/data-requests/{id}).
 */

import { useState, useEffect, useCallback, useRef } from 'react'
import { complianceAdminService, type DpoAuditLogQueryCriteria } from '@/services/complianceAdminService'
import { dataSubjectService } from '@/services/dataSubjectService'
import { normalizeApiError } from '@/services/errorNormalizer'
import { useAuthStore } from '@/store/authStore'
import type {
  AuditLogItem,
  AuditLogQueryCriteria,
  DataSubjectRequestItem,
  DpoConsentAuditItem,
  DpoConsentWithdrawalItem,
  RetentionScheduleItem,
  UpdateDataSubjectRequest,
} from '@/types'

export type ComplianceTab =
  | 'AUDIT_LOGS'
  | 'DPO_AUDIT_LOGS'
  | 'DPO_CONSENTS'
  | 'RETENTION_SCHEDULE'
  | 'DPO_WITHDRAWALS'
  | 'DPO_DATA_REQUESTS'

function toFromIso(dateStr: string): string | undefined {
  return dateStr ? `${dateStr}T00:00:00+07:00` : undefined
}

function toToIso(dateStr: string): string | undefined {
  return dateStr ? `${dateStr}T23:59:59+07:00` : undefined
}

export const useAdminAuditLog = () => {
  const role = useAuthStore((s) => s.user?.role)
  const canViewAuditLogs = role === 'ADMIN'
  const canEditDataRequests = role === 'DPO'
  const canViewDpoAuditLogs = role === 'DPO' || role === 'ADMIN'

  const [activeTab, setActiveTab] = useState<ComplianceTab>(
    canViewAuditLogs ? 'AUDIT_LOGS' : 'DPO_AUDIT_LOGS'
  )

  // Tab 1: Admin Audit logs state
  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>([])
  const [isAuditLoading, setIsAuditLoading] = useState(canViewAuditLogs)
  const [auditTotal, setAuditTotal] = useState(0)
  const [page, setPage] = useState(0)
  const [pageSize, setPageSize] = useState(20)
  const [totalPages, setTotalPages] = useState(1)
  const [filterAction, setFilterAction] = useState('')
  const [filterEmail, setFilterEmail] = useState('')
  const [filterStartDate, setFilterStartDate] = useState('')
  const [filterEndDate, setFilterEndDate] = useState('')

  // Tab 1B: DPO Compliance Audit logs state (/dpo/audit-logs)
  const [dpoAuditLogs, setDpoAuditLogs] = useState<AuditLogItem[]>([])
  const [isDpoAuditLoading, setIsDpoAuditLoading] = useState(false)
  const [dpoAuditTotal, setDpoAuditTotal] = useState(0)
  const [dpoAuditPage, setDpoAuditPage] = useState(0)
  const [dpoAuditPageSize, setDpoAuditPageSize] = useState(20)
  const [dpoAuditTotalPages, setDpoAuditTotalPages] = useState(1)
  const [dpoFilterAction, setDpoFilterAction] = useState('')
  const [dpoFilterFrom, setDpoFilterFrom] = useState('')
  const [dpoFilterTo, setDpoFilterTo] = useState('')

  // Tab 2: DPO Consents state
  const [dpoConsents, setDpoConsents] = useState<DpoConsentAuditItem[]>([])
  const [isConsentsLoading, setIsConsentsLoading] = useState(false)
  const [consentsPage, setConsentsPage] = useState(0)
  const [consentsPageSize, setConsentsPageSize] = useState(20)
  const [consentsTotal, setConsentsTotal] = useState(0)
  const [consentsTotalPages, setConsentsTotalPages] = useState(1)

  // Tab 3: Retention Schedule state
  const [retentionItems, setRetentionItems] = useState<RetentionScheduleItem[]>([])
  const [isRetentionLoading, setIsRetentionLoading] = useState(false)
  const [retentionPage, setRetentionPage] = useState(0)
  const [retentionPageSize, setRetentionPageSize] = useState(20)
  const [retentionTotal, setRetentionTotal] = useState(0)
  const [retentionTotalPages, setRetentionTotalPages] = useState(1)

  // Tab 4: DPO Consent Withdrawals state
  const [dpoWithdrawals, setDpoWithdrawals] = useState<DpoConsentWithdrawalItem[]>([])
  const [isWithdrawalsLoading, setIsWithdrawalsLoading] = useState(false)
  const [withdrawalsPage, setWithdrawalsPage] = useState(0)
  const [withdrawalsPageSize, setWithdrawalsPageSize] = useState(20)
  const [withdrawalsTotal, setWithdrawalsTotal] = useState(0)
  const [withdrawalsTotalPages, setWithdrawalsTotalPages] = useState(1)

  // Tab 5: DPO Data Subject Requests state
  const [dpoDataRequests, setDpoDataRequests] = useState<DataSubjectRequestItem[]>([])
  const [isDataRequestsLoading, setIsDataRequestsLoading] = useState(false)
  const [dataRequestsPage, setDataRequestsPage] = useState(0)
  const [dataRequestsPageSize, setDataRequestsPageSize] = useState(20)
  const [dataRequestsTotal, setDataRequestsTotal] = useState(0)
  const [dataRequestsTotalPages, setDataRequestsTotalPages] = useState(1)

  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [selectedLogDetail, setSelectedLogDetail] = useState<AuditLogItem | null>(null)

  const auditAbortRef = useRef<AbortController | null>(null)
  const dpoAuditAbortRef = useRef<AbortController | null>(null)

  const loadAuditLogs = useCallback(
    async (
      targetPage = 0,
      targetPageSize = 20,
      criteriaOverrides?: Partial<AuditLogQueryCriteria>
    ) => {
      auditAbortRef.current?.abort()
      const controller = new AbortController()
      auditAbortRef.current = controller

      try {
        setIsAuditLoading(true)
        setErrorMessage(null)
        const actionVal =
          criteriaOverrides?.action !== undefined ? criteriaOverrides.action : filterAction
        const actorOrEntity = filterEmail.trim()
        const numericActorId =
          actorOrEntity && /^\d+$/.test(actorOrEntity) ? Number(actorOrEntity) : undefined
        const criteria: AuditLogQueryCriteria = {
          page: targetPage,
          size: targetPageSize,
          action: actionVal.trim() || undefined,
          actorId: numericActorId,
          entityType: !numericActorId && actorOrEntity ? actorOrEntity : undefined,
          from:
            criteriaOverrides?.from !== undefined
              ? criteriaOverrides.from
              : toFromIso(filterStartDate),
          to:
            criteriaOverrides?.to !== undefined
              ? criteriaOverrides.to
              : toToIso(filterEndDate),
          ...criteriaOverrides,
        }
        const data = await complianceAdminService.getAuditLogs(criteria)
        if (controller.signal.aborted) return
        setAuditLogs(data.content)
        setAuditTotal(data.totalElements)
        setTotalPages(Math.max(1, data.totalPages || 1))
        setPage(targetPage)
        setPageSize(targetPageSize)
      } catch (err) {
        if (controller.signal.aborted) return
        const error = normalizeApiError(err)
        setErrorMessage(error.message || 'Không thể tải nhật ký kiểm toán.')
      } finally {
        if (!controller.signal.aborted) {
          setIsAuditLoading(false)
        }
      }
    },
    [filterAction, filterEmail, filterStartDate, filterEndDate]
  )

  const loadDpoAuditLogs = useCallback(
    async (
      targetPage = 0,
      targetPageSize = 20,
      overrides?: Partial<DpoAuditLogQueryCriteria>
    ) => {
      dpoAuditAbortRef.current?.abort()
      const controller = new AbortController()
      dpoAuditAbortRef.current = controller

      try {
        setIsDpoAuditLoading(true)
        setErrorMessage(null)
        const actionVal = overrides?.action !== undefined ? overrides.action : dpoFilterAction
        const criteria: DpoAuditLogQueryCriteria = {
          page: targetPage,
          size: targetPageSize,
          action: actionVal.trim() || undefined,
          from: overrides?.from !== undefined ? overrides.from : toFromIso(dpoFilterFrom),
          to: overrides?.to !== undefined ? overrides.to : toToIso(dpoFilterTo),
        }
        const data = await complianceAdminService.getDpoAuditLogs(criteria)
        if (controller.signal.aborted) return
        setDpoAuditLogs(data.content)
        setDpoAuditTotal(data.totalElements)
        setDpoAuditTotalPages(Math.max(1, data.totalPages || 1))
        setDpoAuditPage(targetPage)
        setDpoAuditPageSize(targetPageSize)
      } catch (err) {
        if (controller.signal.aborted) return
        const error = normalizeApiError(err)
        setErrorMessage(error.message || 'Không thể tải nhật ký kiểm toán tuân thủ DPO.')
      } finally {
        if (!controller.signal.aborted) {
          setIsDpoAuditLoading(false)
        }
      }
    },
    [dpoFilterAction, dpoFilterFrom, dpoFilterTo]
  )

  const loadDpoConsents = useCallback(async (targetPage = 0, targetPageSize = 20) => {
    try {
      setIsConsentsLoading(true)
      setErrorMessage(null)
      const data = await complianceAdminService.getDpoConsents({
        page: targetPage,
        size: targetPageSize,
      })
      setDpoConsents(Array.from(data))
      setConsentsTotal(data.totalElements ?? data.length)
      setConsentsTotalPages(Math.max(1, data.totalPages ?? 1))
      setConsentsPage(targetPage)
      setConsentsPageSize(targetPageSize)
    } catch (err) {
      const error = normalizeApiError(err)
      setErrorMessage(error.message || 'Không thể tải danh sách cam kết DPO.')
    } finally {
      setIsConsentsLoading(false)
    }
  }, [])

  const loadRetentionSchedule = useCallback(async (targetPage = 0, targetPageSize = 20) => {
    try {
      setIsRetentionLoading(true)
      setErrorMessage(null)
      const data = await complianceAdminService.getDpoRetentionSchedule({
        page: targetPage,
        size: targetPageSize,
      })
      setRetentionItems(Array.from(data))
      setRetentionTotal(data.totalElements ?? data.length)
      setRetentionTotalPages(Math.max(1, data.totalPages ?? 1))
      setRetentionPage(targetPage)
      setRetentionPageSize(targetPageSize)
    } catch (err) {
      const error = normalizeApiError(err)
      setErrorMessage(error.message || 'Không thể tải lịch trình tiêu hủy dữ liệu.')
    } finally {
      setIsRetentionLoading(false)
    }
  }, [])

  const loadDpoConsentWithdrawals = useCallback(async (targetPage = 0, targetPageSize = 20) => {
    try {
      setIsWithdrawalsLoading(true)
      setErrorMessage(null)
      const data = await complianceAdminService.getDpoConsentWithdrawals({
        page: targetPage,
        size: targetPageSize,
      })
      setDpoWithdrawals(Array.from(data))
      setWithdrawalsTotal(data.totalElements ?? data.length)
      setWithdrawalsTotalPages(Math.max(1, data.totalPages ?? 1))
      setWithdrawalsPage(targetPage)
      setWithdrawalsPageSize(targetPageSize)
    } catch (err) {
      const error = normalizeApiError(err)
      setErrorMessage(error.message || 'Không thể tải danh sách rút cam kết DPO.')
    } finally {
      setIsWithdrawalsLoading(false)
    }
  }, [])

  const loadDpoDataRequests = useCallback(async (targetPage = 0, targetPageSize = 20) => {
    try {
      setIsDataRequestsLoading(true)
      setErrorMessage(null)
      const data = await dataSubjectService.getDpoDataRequests({
        page: targetPage,
        size: targetPageSize,
      })
      setDpoDataRequests(Array.from(data))
      setDataRequestsTotal(data.totalElements ?? data.length)
      setDataRequestsTotalPages(Math.max(1, data.totalPages ?? 1))
      setDataRequestsPage(targetPage)
      setDataRequestsPageSize(targetPageSize)
    } catch (err) {
      const error = normalizeApiError(err)
      setErrorMessage(error.message || 'Không thể tải danh sách yêu cầu quyền chủ thể dữ liệu.')
    } finally {
      setIsDataRequestsLoading(false)
    }
  }, [])

  const handleUpdateDataRequest = useCallback(
    async (id: number, data: UpdateDataSubjectRequest) => {
      if (!canEditDataRequests) {
        const errMsg =
          'Thao tác vi phạm Phân tách Nhiệm vụ (SoD): Chỉ DPO mới có quyền xử lý DSR.'
        setErrorMessage(errMsg)
        throw new Error(errMsg)
      }
      try {
        setErrorMessage(null)
        await dataSubjectService.updateDataRequestStatus(id, data)
        await loadDpoDataRequests(dataRequestsPage, dataRequestsPageSize)
      } catch (err) {
        const error = normalizeApiError(err)
        setErrorMessage(error.message || 'Không thể cập nhật trạng thái yêu cầu dữ liệu.')
        throw err
      }
    },
    [canEditDataRequests, loadDpoDataRequests, dataRequestsPage, dataRequestsPageSize]
  )

  useEffect(() => {
    let active = true
    void Promise.resolve().then(() => {
      if (!active) return
      if (canViewAuditLogs) {
        void loadAuditLogs(0, 20)
      } else {
        setIsAuditLoading(false)
        setActiveTab((prev) => (prev === 'AUDIT_LOGS' ? 'DPO_AUDIT_LOGS' : prev))
        void loadDpoAuditLogs(0, 20)
      }
    })
    return () => {
      active = false
      auditAbortRef.current?.abort()
      dpoAuditAbortRef.current?.abort()
    }
  }, [canViewAuditLogs, loadAuditLogs, loadDpoAuditLogs])

  const handleTabChange = (tab: ComplianceTab) => {
    if (tab === 'AUDIT_LOGS' && !canViewAuditLogs) {
      return
    }
    setActiveTab(tab)
    if (tab === 'AUDIT_LOGS' && auditLogs.length === 0) {
      void loadAuditLogs(page, pageSize)
    } else if (tab === 'DPO_AUDIT_LOGS' && dpoAuditLogs.length === 0) {
      void loadDpoAuditLogs(dpoAuditPage, dpoAuditPageSize)
    } else if (tab === 'DPO_CONSENTS' && dpoConsents.length === 0) {
      void loadDpoConsents()
    } else if (tab === 'RETENTION_SCHEDULE' && retentionItems.length === 0) {
      void loadRetentionSchedule()
    } else if (tab === 'DPO_WITHDRAWALS' && dpoWithdrawals.length === 0) {
      void loadDpoConsentWithdrawals()
    } else if (tab === 'DPO_DATA_REQUESTS' && dpoDataRequests.length === 0) {
      void loadDpoDataRequests()
    }
  }

  const handleFilterSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    void loadAuditLogs(0, pageSize, {
      action: filterAction.trim() || undefined,
      from: toFromIso(filterStartDate),
      to: toToIso(filterEndDate),
    })
  }

  const handleResetFilter = () => {
    setFilterAction('')
    setFilterEmail('')
    setFilterStartDate('')
    setFilterEndDate('')
    void loadAuditLogs(0, pageSize, {
      action: '',
      actorId: undefined,
      entityType: undefined,
      from: undefined,
      to: undefined,
    })
  }

  const handleDpoAuditFilterSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    void loadDpoAuditLogs(0, dpoAuditPageSize, {
      action: dpoFilterAction.trim() || undefined,
      from: toFromIso(dpoFilterFrom),
      to: toToIso(dpoFilterTo),
    })
  }

  const handleDpoAuditResetFilter = () => {
    setDpoFilterAction('')
    setDpoFilterFrom('')
    setDpoFilterTo('')
    void loadDpoAuditLogs(0, dpoAuditPageSize, {
      action: '',
      from: undefined,
      to: undefined,
    })
  }

  return {
    canViewAuditLogs,
    canViewDpoAuditLogs,
    canEditDataRequests,
    activeTab,
    auditLogs,
    isAuditLoading,
    auditTotal,
    page,
    pageSize,
    totalPages,
    filterAction,
    setFilterAction,
    filterEmail,
    setFilterEmail,
    filterStartDate,
    setFilterStartDate,
    filterEndDate,
    setFilterEndDate,
    dpoAuditLogs,
    isDpoAuditLoading,
    dpoAuditTotal,
    dpoAuditPage,
    dpoAuditPageSize,
    dpoAuditTotalPages,
    dpoFilterAction,
    setDpoFilterAction,
    dpoFilterFrom,
    setDpoFilterFrom,
    dpoFilterTo,
    setDpoFilterTo,
    dpoConsents,
    isConsentsLoading,
    consentsPage,
    consentsPageSize,
    consentsTotal,
    consentsTotalPages,
    retentionItems,
    isRetentionLoading,
    retentionPage,
    retentionPageSize,
    retentionTotal,
    retentionTotalPages,
    dpoWithdrawals,
    isWithdrawalsLoading,
    withdrawalsPage,
    withdrawalsPageSize,
    withdrawalsTotal,
    withdrawalsTotalPages,
    dpoDataRequests,
    isDataRequestsLoading,
    dataRequestsPage,
    dataRequestsPageSize,
    dataRequestsTotal,
    dataRequestsTotalPages,
    errorMessage,
    selectedLogDetail,
    setSelectedLogDetail,
    loadAuditLogs,
    loadDpoAuditLogs,
    loadDpoConsents,
    loadRetentionSchedule,
    loadDpoConsentWithdrawals,
    loadDpoDataRequests,
    handleUpdateDataRequest,
    handleTabChange,
    handleFilterSubmit,
    handleResetFilter,
    handleDpoAuditFilterSubmit,
    handleDpoAuditResetFilter,
  }
}
