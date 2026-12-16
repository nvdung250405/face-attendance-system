/**
 * Dịch vụ Kiểm toán, Quản trị Kiosk & Tuân thủ DPO
 * (openapi.yaml: /api/v1/admin/audit-logs, /api/v1/admin/kiosks*, /api/v1/dpo/*)
 * [FR-08][FR-09][FR-10][FR-20][FR-21].
 */

import { apiClient } from './apiClient'
import { normalizeApiError } from './errorNormalizer'
import {
  unwrapApiResponse,
  type ApiResponse,
  type AuditLogItem,
  type AuditLogQueryCriteria,
  type DpoConsentAuditItem,
  type DpoConsentWithdrawalItem,
  type KioskItem,
  type KioskStatus,
  type KioskUpdateRequest,
  type PageResponse,
  type RegisterKioskRequest,
  type RegisterKioskResponse,
  type RetentionScheduleItem,
} from '@/types'

export interface DpoAuditLogQueryCriteria {
  action?: string
  from?: string
  to?: string
  page?: number
  size?: number
  sort?: string
}

export interface DpoConsentsQueryCriteria {
  userId?: number
  consentVersion?: string
  page?: number
  size?: number
  sort?: string
}

export interface DpoConsentWithdrawalsQueryCriteria {
  pendingOnly?: boolean
  page?: number
  size?: number
  sort?: string
}

export interface DpoRetentionQueryCriteria {
  page?: number
  size?: number
  sort?: string
}

export interface PaginatedList<T> extends Array<T> {
  totalElements?: number
  totalPages?: number
  page?: number
  size?: number
}

function parseStateObject(val: unknown): Record<string, unknown> | null {
  if (val && typeof val === 'object' && !Array.isArray(val)) {
    return val as Record<string, unknown>
  }
  if (typeof val === 'string' && val.trim()) {
    try {
      return JSON.parse(val) as Record<string, unknown>
    } catch {
      return { raw: val }
    }
  }
  return null
}

function toPaginatedList<T>(
  raw: unknown,
  adaptFn: (item: unknown, idx: number) => T,
  page = 0,
  size = 20
): PaginatedList<T> {
  let list: unknown[] = []
  let totalElements: number | undefined
  let totalPages: number | undefined

  if (Array.isArray(raw)) {
    list = raw
    totalElements = raw.length
    totalPages = 1
  } else if (raw && typeof raw === 'object') {
    const obj = raw as Record<string, unknown>
    if (Array.isArray(obj.content)) {
      list = obj.content
      totalElements = typeof obj.totalElements === 'number' ? obj.totalElements : undefined
      totalPages = typeof obj.totalPages === 'number' ? obj.totalPages : undefined
    } else if (Array.isArray(obj.items)) {
      list = obj.items
      totalElements =
        typeof obj.totalElements === 'number'
          ? obj.totalElements
          : typeof obj.total === 'number'
            ? obj.total
            : list.length
      totalPages = typeof obj.totalPages === 'number' ? obj.totalPages : 1
    }
  }

  const mapped = list.map((item, idx) => adaptFn(item, idx)) as PaginatedList<T>
  mapped.totalElements = totalElements ?? mapped.length
  mapped.totalPages = totalPages ?? Math.max(1, Math.ceil(mapped.totalElements / (size || 20)))
  mapped.page = page
  mapped.size = size
  return mapped
}

export function adaptAuditLog(raw: unknown, index = 0): AuditLogItem {
  if (!raw || typeof raw !== 'object') {
    return {
      id: index + 1,
      action: 'UNKNOWN',
      entityType: '',
      isFallbackOverride: false,
      createdAt: '',
    }
  }

  const item = raw as Record<string, unknown>
  const id = Number(item.id ?? index + 1)
  const action = String(item.action ?? '')
  const entityType = String(item.entityType ?? '')
  const entityId = item.entityId !== undefined && item.entityId !== null ? String(item.entityId) : null
  const actorId = item.actorId !== undefined && item.actorId !== null ? Number(item.actorId) : null
  const actorEmail = item.actorEmail ? String(item.actorEmail) : null

  const targetResource = item.targetResource
    ? String(item.targetResource)
    : entityType && entityId
      ? `${entityType}:${entityId}`
      : entityType || entityId || undefined

  const beforeState = parseStateObject(item.beforeState ?? item.oldValues)
  const afterState = parseStateObject(item.afterState ?? item.newValues)
  const createdAt = String(item.createdAt ?? item.timestamp ?? '')

  return {
    id,
    actorId,
    actorEmail,
    action,
    entityType,
    entityId,
    beforeState,
    afterState,
    ipAddress: item.ipAddress ? String(item.ipAddress) : null,
    isFallbackOverride: Boolean(item.isFallbackOverride),
    createdAt,
    // Alias tương thích hiển thị tạm thời tới Wave 2
    actor: item.actor ? String(item.actor) : (actorEmail ?? undefined),
    actorUsername: item.actorUsername ? String(item.actorUsername) : undefined,
    targetResource,
    target: item.target ? String(item.target) : targetResource,
    resource: item.resource ? String(item.resource) : targetResource,
    oldValues: beforeState,
    newValues: afterState,
    timestamp: createdAt,
  }
}

export function adaptDpoConsent(raw: unknown, index = 0): DpoConsentAuditItem {
  if (!raw || typeof raw !== 'object') {
    return {
      id: index + 1,
      userId: 0,
      employeeCode: '',
      fullName: '',
      sessionPurpose: 'INITIAL_ENROLL',
      consentVersion: 'v1.0-2026',
      consentSignedAt: '',
      clientIp: null,
    }
  }

  const item = raw as Record<string, unknown>
  const userId = Number(item.userId ?? item.employeeId ?? 0)
  const consentSignedAt = String(item.consentSignedAt ?? item.agreedAt ?? '')
  const clientIp = item.clientIp
    ? String(item.clientIp)
    : item.ipAddress
      ? String(item.ipAddress)
      : null

  return {
    id: Number(item.id ?? item.sessionId ?? index + 1),
    userId,
    employeeCode: String(item.employeeCode ?? ''),
    fullName: String(item.fullName ?? ''),
    sessionPurpose:
      item.sessionPurpose === 'RE_ENROLL' ? 'RE_ENROLL' : 'INITIAL_ENROLL',
    consentVersion: String(item.consentVersion ?? 'v1.0-2026'),
    consentSignedAt,
    clientIp,
    // Alias tương thích hiển thị tạm thời tới Wave 2
    employeeId: userId,
    agreedAt: consentSignedAt,
    ipAddress: clientIp ?? '',
    status: item.status ? String(item.status) : 'ACTIVE',
  }
}

export function adaptDpoConsentWithdrawal(raw: unknown, index = 0): DpoConsentWithdrawalItem {
  if (!raw || typeof raw !== 'object') {
    return {
      id: index + 1,
      userId: 0,
      withdrawnAt: '',
      biometricDisposalDueAt: '',
      processedAt: null,
    }
  }

  const item = raw as Record<string, unknown>
  const userId = Number(item.userId ?? item.employeeId ?? 0)
  const withdrawnAt = String(item.withdrawnAt ?? item.createdAt ?? '')
  const biometricDisposalDueAt = String(
    item.biometricDisposalDueAt ?? item.retentionDeadline ?? item.scheduledDestructionDate ?? ''
  )
  const processedAt = item.processedAt ? String(item.processedAt) : null

  return {
    id: Number(item.id ?? item.withdrawalId ?? index + 1),
    userId,
    employeeCode: item.employeeCode ? String(item.employeeCode) : undefined,
    fullName: item.fullName ? String(item.fullName) : undefined,
    withdrawnAt,
    biometricDisposalDueAt,
    processedAt,
    // Alias tương thích hiển thị tạm thời tới Wave 2
    employeeId: userId,
    status: item.status
      ? String(item.status)
      : processedAt
        ? 'DISPOSED'
        : 'PENDING_DISPOSAL',
    reason: item.reason ? String(item.reason) : null,
  }
}

export function adaptRetentionSchedule(raw: unknown, index = 0): RetentionScheduleItem {
  if (!raw || typeof raw !== 'object') {
    return {
      userId: index + 1,
      employeeCode: '',
      fullName: '',
      terminatedDate: '',
      purgeDueDate: '',
      pendingPurgeTemplatesCount: 0,
    }
  }

  const item = raw as Record<string, unknown>
  const userId = Number(item.userId ?? item.employeeId ?? item.id ?? index + 1)
  const terminatedDate = String(item.terminatedDate ?? item.resignedAt ?? '')
  const purgeDueDate = String(
    item.purgeDueDate ?? item.scheduledDestructionDate ?? item.scheduledDisposalDate ?? ''
  )
  const pendingPurgeTemplatesCount = Number(item.pendingPurgeTemplatesCount ?? 0)

  return {
    userId,
    employeeCode: String(item.employeeCode ?? ''),
    fullName: String(item.fullName ?? ''),
    terminatedDate,
    purgeDueDate,
    pendingPurgeTemplatesCount,
    // Alias tương thích hiển thị tạm thời tới Wave 2
    id: userId,
    employeeId: userId,
    resignedAt: terminatedDate || null,
    scheduledDestructionDate: purgeDueDate,
    actualDestructionDate: item.actualDestructionDate ? String(item.actualDestructionDate) : null,
    status:
      item.status && ['SCHEDULED', 'COMPLETED', 'CANCELLED'].includes(String(item.status))
        ? (item.status as 'SCHEDULED' | 'COMPLETED' | 'CANCELLED')
        : pendingPurgeTemplatesCount === 0
          ? 'COMPLETED'
          : 'SCHEDULED',
  }
}

export function adaptKioskItem(raw: unknown, index = 0): KioskItem {
  if (!raw || typeof raw !== 'object') {
    return {
      id: `KIOSK-${index + 1}`,
      siteId: 0,
      locationName: '—',
      isActive: false,
      status: 'INACTIVE',
      lastPingAt: null,
      offlineCacheTtlHours: 24,
      dlqCount: 0,
    }
  }

  const item = raw as Record<string, unknown>
  const id = String(item.id ?? item.kioskId ?? `KIOSK-${index + 1}`)
  const siteId = Number(item.siteId ?? 0)
  const locationName = String(item.locationName ?? item.location ?? item.name ?? `Trạm ${id}`)
  const isActive = item.isActive !== false
  const lastPingAt = item.lastPingAt ? String(item.lastPingAt) : null
  const rawDlqCount = Number(item.dlqCount ?? 0)
  const dlqCount = Number.isFinite(rawDlqCount) && rawDlqCount >= 0 ? Math.floor(rawDlqCount) : 0

  const status: KioskStatus = (() => {
    if (
      typeof item.status === 'string' &&
      ['ACTIVE_ONLINE', 'ACTIVE_OFFLINE', 'INACTIVE'].includes(item.status)
    ) {
      return item.status as KioskStatus
    }
    if (!isActive) return 'INACTIVE'
    const lastPingMs = lastPingAt ? new Date(lastPingAt).getTime() : 0
    const isFresh = Boolean(lastPingMs && Date.now() - lastPingMs <= 5 * 60 * 1000)
    return isFresh ? 'ACTIVE_ONLINE' : 'ACTIVE_OFFLINE'
  })()

  return {
    id,
    siteId,
    siteName: item.siteName ? String(item.siteName) : undefined,
    locationName,
    isActive,
    status,
    lastPingAt,
    offlineCacheTtlHours: Number(item.offlineCacheTtlHours ?? 24),
    dlqCount,
    // Alias tương thích hiển thị tạm thời tới Wave 2
    kioskId: id,
    name: item.name ? String(item.name) : locationName,
    location: item.location ? String(item.location) : locationName,
    ipAddress: item.ipAddress ? String(item.ipAddress) : undefined,
    appVersion: item.appVersion ? String(item.appVersion) : undefined,
    isOnline: status === 'ACTIVE_ONLINE',
  }
}

export class ComplianceAdminService {
  /**
   * Tra cứu chỉ đọc toàn bộ nhật ký kiểm toán hệ thống (độc quyền ADMIN)
   * (GET /api/v1/admin/audit-logs)
   */
  async getAuditLogs(criteria?: AuditLogQueryCriteria): Promise<PageResponse<AuditLogItem>> {
    try {
      const params: Record<string, string | number> = {}
      if (criteria?.actorId !== undefined) params.actorId = criteria.actorId
      if (criteria?.action) params.action = criteria.action
      if (criteria?.entityType) params.entityType = criteria.entityType
      if (criteria?.entityId) params.entityId = criteria.entityId
      if (criteria?.from) params.from = criteria.from
      if (criteria?.to) params.to = criteria.to
      if (criteria?.page !== undefined) params.page = criteria.page
      if (criteria?.size !== undefined) params.size = criteria.size
      if (criteria?.sort) params.sort = criteria.sort

      const response = await apiClient.get<
        ApiResponse<PageResponse<AuditLogItem>> | PageResponse<AuditLogItem>
      >('/api/v1/admin/audit-logs', { params })
      const data = unwrapApiResponse(response.data)
      return {
        ...data,
        content: Array.isArray(data?.content)
          ? data.content.map((item, idx) => adaptAuditLog(item, idx))
          : [],
      }
    } catch (error) {
      throw normalizeApiError(error)
    }
  }

  /**
   * Tra cứu lát cắt AuditLog tuân thủ chỉ đọc (DPO / ADMIN)
   * (GET /api/v1/dpo/audit-logs)
   */
  async getDpoAuditLogs(
    criteria?: DpoAuditLogQueryCriteria
  ): Promise<PageResponse<AuditLogItem>> {
    try {
      const params: DpoAuditLogQueryCriteria = {}
      if (criteria?.action) params.action = criteria.action
      if (criteria?.from) params.from = criteria.from
      if (criteria?.to) params.to = criteria.to
      if (criteria?.page !== undefined) params.page = criteria.page
      if (criteria?.size !== undefined) params.size = criteria.size
      if (criteria?.sort) params.sort = criteria.sort

      const response = await apiClient.get<
        ApiResponse<PageResponse<AuditLogItem>> | PageResponse<AuditLogItem>
      >('/api/v1/dpo/audit-logs', { params })
      const data = unwrapApiResponse(response.data)
      return {
        ...data,
        content: Array.isArray(data?.content)
          ? data.content.map((item, idx) => adaptAuditLog(item, idx))
          : [],
      }
    } catch (error) {
      throw normalizeApiError(error)
    }
  }

  /**
   * Danh sách thiết bị Kiosk theo cơ sở và trạng thái (GET /api/v1/admin/kiosks)
   */
  async getKiosks(criteria?: { siteId?: number; status?: KioskStatus }): Promise<KioskItem[]> {
    try {
      const params: { siteId?: number; status?: KioskStatus } = {}
      if (criteria?.siteId !== undefined) params.siteId = criteria.siteId
      if (criteria?.status) params.status = criteria.status

      const response = await apiClient.get<
        ApiResponse<PageResponse<Record<string, unknown>> | Record<string, unknown>[]>
        | PageResponse<Record<string, unknown>>
        | Record<string, unknown>[]
      >('/api/v1/admin/kiosks', { params })
      const raw = unwrapApiResponse(response.data)
      let list: Record<string, unknown>[] = []
      if (Array.isArray(raw)) {
        list = raw
      } else if (raw && typeof raw === 'object' && 'content' in raw && Array.isArray(raw.content)) {
        list = raw.content
      }
      return list.map((item, idx) => adaptKioskItem(item, idx))
    } catch (error) {
      throw normalizeApiError(error)
    }
  }

  /**
   * Đăng ký thiết bị Kiosk mới gắn Site (POST /api/v1/admin/kiosks)
   */
  async registerKiosk(data: RegisterKioskRequest): Promise<RegisterKioskResponse> {
    try {
      const payload = {
        ...(data.id?.trim() ? { id: data.id.trim() } : {}),
        siteId: data.siteId,
        locationName: data.locationName,
        ...(data.offlineCacheTtlHours !== undefined
          ? { offlineCacheTtlHours: data.offlineCacheTtlHours }
          : {}),
      }
      const response = await apiClient.post<
        ApiResponse<Record<string, unknown>> | Record<string, unknown>
      >('/api/v1/admin/kiosks', payload)
      const resData = unwrapApiResponse(response.data)
      const kioskSecret = String(resData.kioskSecret ?? resData.secretToken ?? '')
      return {
        kiosk: adaptKioskItem(resData.kiosk ?? resData, 0),
        kioskSecret,
        secretToken: kioskSecret,
      }
    } catch (error) {
      throw normalizeApiError(error)
    }
  }

  /**
   * Cập nhật toàn bộ cấu hình Kiosk (PUT /api/v1/admin/kiosks/{id})
   */
  async updateKiosk(id: string, data: KioskUpdateRequest): Promise<KioskItem> {
    try {
      const payload: KioskUpdateRequest = {
        siteId: data.siteId,
        locationName: data.locationName,
        isActive: data.isActive,
        offlineCacheTtlHours: data.offlineCacheTtlHours,
      }
      const response = await apiClient.put<
        ApiResponse<Record<string, unknown>> | Record<string, unknown>
      >(`/api/v1/admin/kiosks/${id}`, payload)
      return adaptKioskItem(unwrapApiResponse(response.data))
    } catch (error) {
      throw normalizeApiError(error)
    }
  }

  /**
   * Xoay vòng bí mật X-Kiosk-Secret (POST /api/v1/admin/kiosks/{id}/rotate-secret)
   */
  async rotateKioskSecret(id: string): Promise<RegisterKioskResponse> {
    try {
      const response = await apiClient.post<
        ApiResponse<Record<string, unknown>> | Record<string, unknown>
      >(`/api/v1/admin/kiosks/${id}/rotate-secret`)
      const rotData = unwrapApiResponse(response.data)
      const kioskSecret = String(
        rotData.kioskSecret ?? rotData.newSecretToken ?? rotData.secretToken ?? ''
      )
      return {
        kiosk: adaptKioskItem(rotData.kiosk ?? rotData, 0),
        kioskSecret,
        secretToken: kioskSecret,
      }
    } catch (error) {
      throw normalizeApiError(error)
    }
  }

  /**
   * Danh sách bằng chứng Informed Consent (DPO / ADMIN chỉ đọc) (GET /api/v1/dpo/consents)
   */
  async getDpoConsents(
    criteria?: DpoConsentsQueryCriteria
  ): Promise<PaginatedList<DpoConsentAuditItem>> {
    try {
      const params: DpoConsentsQueryCriteria = {}
      if (criteria?.userId !== undefined) params.userId = criteria.userId
      if (criteria?.consentVersion) params.consentVersion = criteria.consentVersion
      if (criteria?.page !== undefined) params.page = criteria.page
      if (criteria?.size !== undefined) params.size = criteria.size
      if (criteria?.sort) params.sort = criteria.sort

      const response = await apiClient.get<
        ApiResponse<unknown> | unknown
      >('/api/v1/dpo/consents', { params })
      return toPaginatedList(
        unwrapApiResponse(response.data),
        adaptDpoConsent,
        criteria?.page ?? 0,
        criteria?.size ?? 20
      )
    } catch (error) {
      throw normalizeApiError(error)
    }
  }

  /**
   * Lịch tiêu hủy mẫu sinh trắc học sau 20 ngày nghỉ việc (GET /api/v1/dpo/retention-schedule)
   */
  async getDpoRetentionSchedule(
    criteria?: DpoRetentionQueryCriteria
  ): Promise<PaginatedList<RetentionScheduleItem>> {
    try {
      const params: DpoRetentionQueryCriteria = {}
      if (criteria?.page !== undefined) params.page = criteria.page
      if (criteria?.size !== undefined) params.size = criteria.size
      if (criteria?.sort) params.sort = criteria.sort

      const response = await apiClient.get<ApiResponse<unknown> | unknown>(
        '/api/v1/dpo/retention-schedule',
        { params }
      )
      return toPaginatedList(
        unwrapApiResponse(response.data),
        adaptRetentionSchedule,
        criteria?.page ?? 0,
        criteria?.size ?? 20
      )
    } catch (error) {
      throw normalizeApiError(error)
    }
  }

  async getRetentionSchedule(
    criteria?: DpoRetentionQueryCriteria
  ): Promise<PaginatedList<RetentionScheduleItem>> {
    return this.getDpoRetentionSchedule(criteria)
  }

  /**
   * Danh sách rút chấp thuận và lịch tiêu hủy 7 ngày (GET /api/v1/dpo/consent-withdrawals)
   */
  async getDpoConsentWithdrawals(
    criteria?: DpoConsentWithdrawalsQueryCriteria
  ): Promise<PaginatedList<DpoConsentWithdrawalItem>> {
    try {
      const params: DpoConsentWithdrawalsQueryCriteria = {}
      if (criteria?.pendingOnly !== undefined) params.pendingOnly = criteria.pendingOnly
      if (criteria?.page !== undefined) params.page = criteria.page
      if (criteria?.size !== undefined) params.size = criteria.size
      if (criteria?.sort) params.sort = criteria.sort

      const response = await apiClient.get<ApiResponse<unknown> | unknown>(
        '/api/v1/dpo/consent-withdrawals',
        { params }
      )
      return toPaginatedList(
        unwrapApiResponse(response.data),
        adaptDpoConsentWithdrawal,
        criteria?.page ?? 0,
        criteria?.size ?? 20
      )
    } catch (error) {
      throw normalizeApiError(error)
    }
  }

  async getConsentWithdrawals(
    criteria?: DpoConsentWithdrawalsQueryCriteria
  ): Promise<PaginatedList<DpoConsentWithdrawalItem>> {
    return this.getDpoConsentWithdrawals(criteria)
  }
}

export const complianceAdminService = new ComplianceAdminService()
