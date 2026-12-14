/**
 * Custom hook quản lý trạng thái, bộ lọc và truy vấn nhật ký kiểm toán & tuân thủ DPO [UI-13].
 * Thực thi Phân tách Nhiệm vụ (SoD - NFR-15):
 * - ADMIN: xem /api/v1/admin/audit-logs + chế độ chỉ đọc trên các tab tuân thủ/DSR.
 * - DPO: xem /api/v1/dpo/audit-logs (chỉ đọc) + quyền ghi độc quyền trên DSR (/api/v1/dpo/data-requests/{id}).
 */

import { useState, useEffect, useCallback, useRef, useMemo } from 'react'
import { adminEmployeeService } from '@/services/adminEmployeeService'
import {
  complianceAdminService,
  type DpoAuditLogQueryCriteria,
  type DpoConsentWithdrawalsQueryCriteria,
  type DpoConsentsQueryCriteria,
} from '@/services/complianceAdminService'
import {
  dataSubjectService,
  type DpoDataRequestsQueryCriteria,
} from '@/services/dataSubjectService'
import { normalizeApiError } from '@/services/errorNormalizer'
import { useAuthStore } from '@/store/authStore'
import type { SearchableComboboxOption } from '@/components/ui'
import type {
  AuditLogItem,
  AuditLogQueryCriteria,
  DataSubjectRequestItem,
  DataSubjectRequestStatus,
  DataSubjectRequestType,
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

function parsePositiveId(value: string): number | undefined {
  const trimmed = value.trim()
  if (!trimmed || !/^\d+$/.test(trimmed)) return undefined
  const num = Number(trimmed)
  return Number.isFinite(num) && num > 0 ? num : undefined
}

export const useAdminAuditLog = (initialTab?: ComplianceTab) => {
  const role = useAuthStore((s) => s.user?.role)
  const canViewAuditLogs = role === 'ADMIN'
  const canEditDataRequests = role === 'DPO'
  const canViewDpoAuditLogs = role === 'DPO' || role === 'ADMIN'

  const defaultTab: ComplianceTab = canViewAuditLogs ? 'AUDIT_LOGS' : 'DPO_AUDIT_LOGS'
  const resolvedInitialTab: ComplianceTab =
    initialTab && (initialTab !== 'AUDIT_LOGS' || canViewAuditLogs) ? initialTab : defaultTab

  const [activeTab, setActiveTab] = useState<ComplianceTab>(resolvedInitialTab)
  const activeTabRef = useRef<ComplianceTab>(activeTab)
  useEffect(() => {
    activeTabRef.current = activeTab
  }, [activeTab])

  // Danh sách nhân viên cho SearchableCombobox (chỉ nạp khi role === 'ADMIN')
  const [employeeOptions, setEmployeeOptions] = useState<SearchableComboboxOption[]>([])

  // Tab 1: Admin Audit logs state
  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>([])
  const [isAuditLoading, setIsAuditLoading] = useState(
    canViewAuditLogs && resolvedInitialTab === 'AUDIT_LOGS'
  )
  const [auditTotal, setAuditTotal] = useState(0)
  const [page, setPage] = useState(0)
  const [pageSize, setPageSize] = useState(20)
  const [totalPages, setTotalPages] = useState(1)
  const [filterAction, setFilterAction] = useState('')
  const [filterActorId, setFilterActorId] = useState('')
  const [filterEntityType, setFilterEntityType] = useState('')
  const [filterEntityId, setFilterEntityId] = useState('')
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
  const [consentsFilterUserId, setConsentsFilterUserId] = useState('')
  const [consentsFilterVersion, setConsentsFilterVersion] = useState('')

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
  const [withdrawalsPendingOnly, setWithdrawalsPendingOnly] = useState(false)

  // Tab 5: DPO Data Subject Requests state
  const [dpoDataRequests, setDpoDataRequests] = useState<DataSubjectRequestItem[]>([])
  const [isDataRequestsLoading, setIsDataRequestsLoading] = useState(false)
  const [dataRequestsPage, setDataRequestsPage] = useState(0)
  const [dataRequestsPageSize, setDataRequestsPageSize] = useState(20)
  const [dataRequestsTotal, setDataRequestsTotal] = useState(0)
  const [dataRequestsTotalPages, setDataRequestsTotalPages] = useState(1)
  const [dsrFilterStatus, setDsrFilterStatus] = useState<DataSubjectRequestStatus | ''>('')
  const [dsrFilterRequestType, setDsrFilterRequestType] = useState<DataSubjectRequestType | ''>('')
  const [dsrFilterOverdueOnly, setDsrFilterOverdueOnly] = useState(false)

  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [selectedLogDetail, setSelectedLogDetail] = useState<AuditLogItem | null>(null)

  // Refs lưu bộ lọc mới nhất để callbacks ổn định và không trigger refetch khi gõ phím
  const auditFiltersRef = useRef({
    filterAction,
    filterActorId,
    filterEntityType,
    filterEntityId,
    filterStartDate,
    filterEndDate,
  })
  const dpoAuditFiltersRef = useRef({ dpoFilterAction, dpoFilterFrom, dpoFilterTo })
  const consentsFiltersRef = useRef({ consentsFilterUserId, consentsFilterVersion })
  const withdrawalsFiltersRef = useRef({ withdrawalsPendingOnly })
  const dsrFiltersRef = useRef({ dsrFilterStatus, dsrFilterRequestType, dsrFilterOverdueOnly })

  useEffect(() => {
    auditFiltersRef.current = {
      filterAction,
      filterActorId,
      filterEntityType,
      filterEntityId,
      filterStartDate,
      filterEndDate,
    }
    dpoAuditFiltersRef.current = { dpoFilterAction, dpoFilterFrom, dpoFilterTo }
    consentsFiltersRef.current = { consentsFilterUserId, consentsFilterVersion }
    withdrawalsFiltersRef.current = { withdrawalsPendingOnly }
    dsrFiltersRef.current = { dsrFilterStatus, dsrFilterRequestType, dsrFilterOverdueOnly }
  })

  // AbortController cho cả 5 tab + employee options
  const auditAbortRef = useRef<AbortController | null>(null)
  const dpoAuditAbortRef = useRef<AbortController | null>(null)
  const consentsAbortRef = useRef<AbortController | null>(null)
  const retentionAbortRef = useRef<AbortController | null>(null)
  const withdrawalsAbortRef = useRef<AbortController | null>(null)
  const dataRequestsAbortRef = useRef<AbortController | null>(null)
  const actorsAbortRef = useRef<AbortController | null>(null)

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
        const current = auditFiltersRef.current
        const actionVal =
          criteriaOverrides && 'action' in criteriaOverrides
            ? criteriaOverrides.action ?? ''
            : current.filterAction
        const actorIdVal =
          criteriaOverrides && 'actorId' in criteriaOverrides
            ? criteriaOverrides.actorId
            : parsePositiveId(current.filterActorId)
        const entityTypeVal =
          criteriaOverrides && 'entityType' in criteriaOverrides
            ? criteriaOverrides.entityType
            : current.filterEntityType.trim() || undefined
        const entityIdVal =
          criteriaOverrides && 'entityId' in criteriaOverrides
            ? criteriaOverrides.entityId
            : current.filterEntityId.trim() || undefined

        const criteria: AuditLogQueryCriteria = {
          page: targetPage,
          size: targetPageSize,
          action: actionVal.trim() || undefined,
          actorId: actorIdVal,
          entityType: entityTypeVal,
          entityId: entityIdVal,
          from:
            criteriaOverrides && 'from' in criteriaOverrides
              ? criteriaOverrides.from
              : toFromIso(current.filterStartDate),
          to:
            criteriaOverrides && 'to' in criteriaOverrides
              ? criteriaOverrides.to
              : toToIso(current.filterEndDate),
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
    []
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
        const current = dpoAuditFiltersRef.current
        const actionVal =
          overrides && 'action' in overrides ? overrides.action ?? '' : current.dpoFilterAction
        const criteria: DpoAuditLogQueryCriteria = {
          page: targetPage,
          size: targetPageSize,
          action: actionVal.trim() || undefined,
          from:
            overrides && 'from' in overrides ? overrides.from : toFromIso(current.dpoFilterFrom),
          to: overrides && 'to' in overrides ? overrides.to : toToIso(current.dpoFilterTo),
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
        setErrorMessage(error.message || 'Không thể tải nhật ký kiểm toán tuân thủ.')
      } finally {
        if (!controller.signal.aborted) {
          setIsDpoAuditLoading(false)
        }
      }
    },
    []
  )

  const loadDpoConsents = useCallback(
    async (
      targetPage = 0,
      targetPageSize = 20,
      overrides?: Partial<DpoConsentsQueryCriteria>
    ) => {
      consentsAbortRef.current?.abort()
      const controller = new AbortController()
      consentsAbortRef.current = controller

      try {
        setIsConsentsLoading(true)
        setErrorMessage(null)
        const current = consentsFiltersRef.current
        const userIdVal =
          overrides && 'userId' in overrides
            ? overrides.userId
            : parsePositiveId(current.consentsFilterUserId)
        const versionVal =
          overrides && 'consentVersion' in overrides
            ? overrides.consentVersion
            : current.consentsFilterVersion.trim() || undefined

        const data = await complianceAdminService.getDpoConsents({
          page: targetPage,
          size: targetPageSize,
          userId: userIdVal,
          consentVersion: versionVal,
        })
        if (controller.signal.aborted) return
        setDpoConsents(Array.from(data))
        setConsentsTotal(data.totalElements ?? data.length)
        setConsentsTotalPages(Math.max(1, data.totalPages ?? 1))
        setConsentsPage(targetPage)
        setConsentsPageSize(targetPageSize)
      } catch (err) {
        if (controller.signal.aborted) return
        const error = normalizeApiError(err)
        setErrorMessage(error.message || 'Không thể tải danh sách hồ sơ đồng thuận.')
      } finally {
        if (!controller.signal.aborted) {
          setIsConsentsLoading(false)
        }
      }
    },
    []
  )

  const loadRetentionSchedule = useCallback(async (targetPage = 0, targetPageSize = 20) => {
    retentionAbortRef.current?.abort()
    const controller = new AbortController()
    retentionAbortRef.current = controller

    try {
      setIsRetentionLoading(true)
      setErrorMessage(null)
      const data = await complianceAdminService.getDpoRetentionSchedule({
        page: targetPage,
        size: targetPageSize,
      })
      if (controller.signal.aborted) return
      setRetentionItems(Array.from(data))
      setRetentionTotal(data.totalElements ?? data.length)
      setRetentionTotalPages(Math.max(1, data.totalPages ?? 1))
      setRetentionPage(targetPage)
      setRetentionPageSize(targetPageSize)
    } catch (err) {
      if (controller.signal.aborted) return
      const error = normalizeApiError(err)
      setErrorMessage(error.message || 'Không thể tải lịch trình tiêu hủy dữ liệu.')
    } finally {
      if (!controller.signal.aborted) {
        setIsRetentionLoading(false)
      }
    }
  }, [])

  const loadDpoConsentWithdrawals = useCallback(
    async (
      targetPage = 0,
      targetPageSize = 20,
      overrides?: Partial<DpoConsentWithdrawalsQueryCriteria>
    ) => {
      withdrawalsAbortRef.current?.abort()
      const controller = new AbortController()
      withdrawalsAbortRef.current = controller

      try {
        setIsWithdrawalsLoading(true)
        setErrorMessage(null)
        const current = withdrawalsFiltersRef.current
        const pendingOnlyVal =
          overrides && 'pendingOnly' in overrides
            ? overrides.pendingOnly
            : current.withdrawalsPendingOnly
              ? true
              : undefined

        const data = await complianceAdminService.getDpoConsentWithdrawals({
          page: targetPage,
          size: targetPageSize,
          pendingOnly: pendingOnlyVal,
        })
        if (controller.signal.aborted) return
        setDpoWithdrawals(Array.from(data))
        setWithdrawalsTotal(data.totalElements ?? data.length)
        setWithdrawalsTotalPages(Math.max(1, data.totalPages ?? 1))
        setWithdrawalsPage(targetPage)
        setWithdrawalsPageSize(targetPageSize)
      } catch (err) {
        if (controller.signal.aborted) return
        const error = normalizeApiError(err)
        setErrorMessage(error.message || 'Không thể tải danh sách rút đồng thuận.')
      } finally {
        if (!controller.signal.aborted) {
          setIsWithdrawalsLoading(false)
        }
      }
    },
    []
  )

  const loadDpoDataRequests = useCallback(
    async (
      targetPage = 0,
      targetPageSize = 20,
      overrides?: Partial<DpoDataRequestsQueryCriteria>
    ) => {
      dataRequestsAbortRef.current?.abort()
      const controller = new AbortController()
      dataRequestsAbortRef.current = controller

      try {
        setIsDataRequestsLoading(true)
        setErrorMessage(null)
        const current = dsrFiltersRef.current
        const statusVal =
          overrides && 'status' in overrides
            ? overrides.status
            : current.dsrFilterStatus || undefined
        const requestTypeVal =
          overrides && 'requestType' in overrides
            ? overrides.requestType
            : current.dsrFilterRequestType || undefined
        const overdueOnlyVal =
          overrides && 'overdueOnly' in overrides
            ? overrides.overdueOnly
            : current.dsrFilterOverdueOnly
              ? true
              : undefined

        const data = await dataSubjectService.getDpoDataRequests({
          page: targetPage,
          size: targetPageSize,
          status: statusVal,
          requestType: requestTypeVal,
          overdueOnly: overdueOnlyVal,
        })
        if (controller.signal.aborted) return
        setDpoDataRequests(Array.from(data))
        setDataRequestsTotal(data.totalElements ?? data.length)
        setDataRequestsTotalPages(Math.max(1, data.totalPages ?? 1))
        setDataRequestsPage(targetPage)
        setDataRequestsPageSize(targetPageSize)
      } catch (err) {
        if (controller.signal.aborted) return
        const error = normalizeApiError(err)
        setErrorMessage(error.message || 'Không thể tải danh sách yêu cầu quyền chủ thể dữ liệu.')
      } finally {
        if (!controller.signal.aborted) {
          setIsDataRequestsLoading(false)
        }
      }
    },
    []
  )

  const handleUpdateDataRequest = useCallback(
    async (id: number, data: UpdateDataSubjectRequest) => {
      if (!canEditDataRequests) {
        const errMsg = 'Bạn không có quyền xử lý yêu cầu dữ liệu cá nhân.'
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

  // Nạp danh sách nhân sự cho combobox CHỈ khi role === 'ADMIN' (RBAC guard tránh 403 với DPO)
  useEffect(() => {
    if (!canViewAuditLogs) {
      return
    }
    actorsAbortRef.current?.abort()
    const controller = new AbortController()
    actorsAbortRef.current = controller

    void adminEmployeeService
      .getAllEmployees()
      .then((employees) => {
        if (controller.signal.aborted) return
        setEmployeeOptions(
          employees.map((emp) => ({
            value: String(emp.id),
            label: `${emp.fullName} (${emp.employeeCode})`,
            description: emp.email || undefined,
          }))
        )
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setEmployeeOptions([])
        }
      })

    return () => {
      controller.abort()
    }
  }, [canViewAuditLogs])

  const actorOptions = useMemo<SearchableComboboxOption[]>(
    () => (canViewAuditLogs ? employeeOptions : []),
    [canViewAuditLogs, employeeOptions]
  )

  // Suy diễn options cho DpoConsentsTable: ADMIN dùng danh sách nhân sự; DPO suy diễn từ dpoConsents đã tải
  const consentUserOptions = useMemo<SearchableComboboxOption[]>(() => {
    if (role === 'ADMIN' && employeeOptions.length > 0) {
      return employeeOptions
    }
    const seen = new Map<string, SearchableComboboxOption>()
    for (const item of dpoConsents) {
      const key = String(item.userId)
      if (item.userId && !seen.has(key)) {
        seen.set(key, {
          value: key,
          label: item.fullName
            ? `${item.fullName} (${item.employeeCode || `NV-${item.userId}`})`
            : item.employeeCode || `NV-${item.userId}`,
          description: item.employeeCode || undefined,
        })
      }
    }
    return Array.from(seen.values())
  }, [role, employeeOptions, dpoConsents])

  // Tải lười dữ liệu theo tab đang chọn khi mount / đổi quyền
  useEffect(() => {
    let active = true
    void Promise.resolve().then(() => {
      if (!active) return
      let currentTab = activeTabRef.current
      if (!canViewAuditLogs && currentTab === 'AUDIT_LOGS') {
        currentTab = 'DPO_AUDIT_LOGS'
        setIsAuditLoading(false)
        setActiveTab('DPO_AUDIT_LOGS')
      }

      switch (currentTab) {
        case 'AUDIT_LOGS':
          if (canViewAuditLogs) void loadAuditLogs(0, 20)
          break
        case 'DPO_AUDIT_LOGS':
          void loadDpoAuditLogs(0, 20)
          break
        case 'DPO_CONSENTS':
          void loadDpoConsents(0, 20)
          break
        case 'RETENTION_SCHEDULE':
          void loadRetentionSchedule(0, 20)
          break
        case 'DPO_WITHDRAWALS':
          void loadDpoConsentWithdrawals(0, 20)
          break
        case 'DPO_DATA_REQUESTS':
          void loadDpoDataRequests(0, 20)
          break
      }
    })
    return () => {
      active = false
      auditAbortRef.current?.abort()
      dpoAuditAbortRef.current?.abort()
      consentsAbortRef.current?.abort()
      retentionAbortRef.current?.abort()
      withdrawalsAbortRef.current?.abort()
      dataRequestsAbortRef.current?.abort()
      actorsAbortRef.current?.abort()
    }
  }, [
    canViewAuditLogs,
    loadAuditLogs,
    loadDpoAuditLogs,
    loadDpoConsents,
    loadRetentionSchedule,
    loadDpoConsentWithdrawals,
    loadDpoDataRequests,
  ])

  const handleTabChange = useCallback(
    (tab: ComplianceTab) => {
      if (tab === 'AUDIT_LOGS' && !canViewAuditLogs) {
        return
      }
      setActiveTab(tab)
      if (tab === 'AUDIT_LOGS' && auditLogs.length === 0) {
        void loadAuditLogs(page, pageSize)
      } else if (tab === 'DPO_AUDIT_LOGS' && dpoAuditLogs.length === 0) {
        void loadDpoAuditLogs(dpoAuditPage, dpoAuditPageSize)
      } else if (tab === 'DPO_CONSENTS' && dpoConsents.length === 0) {
        void loadDpoConsents(consentsPage, consentsPageSize)
      } else if (tab === 'RETENTION_SCHEDULE' && retentionItems.length === 0) {
        void loadRetentionSchedule(retentionPage, retentionPageSize)
      } else if (tab === 'DPO_WITHDRAWALS' && dpoWithdrawals.length === 0) {
        void loadDpoConsentWithdrawals(withdrawalsPage, withdrawalsPageSize)
      } else if (tab === 'DPO_DATA_REQUESTS' && dpoDataRequests.length === 0) {
        void loadDpoDataRequests(dataRequestsPage, dataRequestsPageSize)
      }
    },
    [
      canViewAuditLogs,
      auditLogs.length,
      dpoAuditLogs.length,
      dpoConsents.length,
      retentionItems.length,
      dpoWithdrawals.length,
      dpoDataRequests.length,
      page,
      pageSize,
      dpoAuditPage,
      dpoAuditPageSize,
      consentsPage,
      consentsPageSize,
      retentionPage,
      retentionPageSize,
      withdrawalsPage,
      withdrawalsPageSize,
      dataRequestsPage,
      dataRequestsPageSize,
      loadAuditLogs,
      loadDpoAuditLogs,
      loadDpoConsents,
      loadRetentionSchedule,
      loadDpoConsentWithdrawals,
      loadDpoDataRequests,
    ]
  )

  const handleFilterSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    void loadAuditLogs(0, pageSize)
  }

  const handleResetFilter = () => {
    setFilterAction('')
    setFilterActorId('')
    setFilterEntityType('')
    setFilterEntityId('')
    setFilterStartDate('')
    setFilterEndDate('')
    void loadAuditLogs(0, pageSize, {
      action: '',
      actorId: undefined,
      entityType: undefined,
      entityId: undefined,
      from: undefined,
      to: undefined,
    })
  }

  const handleDpoAuditFilterSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    void loadDpoAuditLogs(0, dpoAuditPageSize)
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

  const handleConsentsFilterSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    void loadDpoConsents(0, consentsPageSize)
  }

  const handleConsentsResetFilter = () => {
    setConsentsFilterUserId('')
    setConsentsFilterVersion('')
    void loadDpoConsents(0, consentsPageSize, {
      userId: undefined,
      consentVersion: undefined,
    })
  }

  const handleToggleWithdrawalsPendingOnly = (checked: boolean) => {
    setWithdrawalsPendingOnly(checked)
    void loadDpoConsentWithdrawals(0, withdrawalsPageSize, {
      pendingOnly: checked ? true : undefined,
    })
  }

  const handleDsrFilterSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    void loadDpoDataRequests(0, dataRequestsPageSize)
  }

  const handleDsrResetFilter = () => {
    setDsrFilterStatus('')
    setDsrFilterRequestType('')
    setDsrFilterOverdueOnly(false)
    void loadDpoDataRequests(0, dataRequestsPageSize, {
      status: undefined,
      requestType: undefined,
      overdueOnly: undefined,
    })
  }

  return {
    canViewAuditLogs,
    canViewDpoAuditLogs,
    canEditDataRequests,
    activeTab,
    actorOptions,
    consentUserOptions,
    auditLogs,
    isAuditLoading,
    auditTotal,
    page,
    pageSize,
    totalPages,
    filterAction,
    setFilterAction,
    filterActorId,
    setFilterActorId,
    filterEntityType,
    setFilterEntityType,
    filterEntityId,
    setFilterEntityId,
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
    consentsFilterUserId,
    setConsentsFilterUserId,
    consentsFilterVersion,
    setConsentsFilterVersion,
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
    withdrawalsPendingOnly,
    dpoDataRequests,
    isDataRequestsLoading,
    dataRequestsPage,
    dataRequestsPageSize,
    dataRequestsTotal,
    dataRequestsTotalPages,
    dsrFilterStatus,
    setDsrFilterStatus,
    dsrFilterRequestType,
    setDsrFilterRequestType,
    dsrFilterOverdueOnly,
    setDsrFilterOverdueOnly,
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
    handleConsentsFilterSubmit,
    handleConsentsResetFilter,
    handleToggleWithdrawalsPendingOnly,
    handleDsrFilterSubmit,
    handleDsrResetFilter,
  }
}
