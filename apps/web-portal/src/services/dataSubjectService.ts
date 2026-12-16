/**
 * Dịch vụ Quyền Chủ thể Dữ liệu (DSR) & Rút Chấp thuận
 * (openapi.yaml: /api/v1/employee/consent/withdraw*, /api/v1/employee/data-requests, /api/v1/dpo/data-requests*)
 * [FR-08][FR-09].
 */

import { isAxiosError } from 'axios'
import { apiClient } from './apiClient'
import { normalizeApiError } from './errorNormalizer'
import type { PaginatedList } from './complianceAdminService'
import {
  unwrapApiResponse,
  type ApiResponse,
  type CreateDataSubjectRequest,
  type DataSubjectRequestItem,
  type DataSubjectRequestStatus,
  type DataSubjectRequestType,
  type PageResponse,
  type UpdateDataSubjectRequest,
  type WithdrawConsentRequest,
  type WithdrawConsentResponse,
} from '@/types'

export interface DpoDataRequestsQueryCriteria {
  status?: DataSubjectRequestStatus
  requestType?: DataSubjectRequestType
  overdueOnly?: boolean
  page?: number
  size?: number
  sort?: string
}

export interface EmployeeDataRequestsQueryCriteria {
  page?: number
  size?: number
  sort?: string
}

export function adaptDataSubjectRequest(raw: unknown): DataSubjectRequestItem {
  if (!raw || typeof raw !== 'object') {
    return {
      id: 0,
      userId: 0,
      requestType: 'ACCESS',
      description: '',
      status: 'RECEIVED',
      dueAt: '',
      createdAt: '',
    }
  }

  const item = raw as Record<string, unknown>
  const userId = Number(item.userId ?? item.employeeId ?? 0)
  const description = String(item.description ?? item.detail ?? item.details ?? item.reason ?? '')
  const reviewNote =
    item.reviewNote !== undefined && item.reviewNote !== null
      ? String(item.reviewNote)
      : item.response !== undefined && item.response !== null
        ? String(item.response)
        : item.adminNote !== undefined && item.adminNote !== null
          ? String(item.adminNote)
          : null
  const createdAt = String(item.createdAt ?? item.submittedAt ?? '')
  const handledBy =
    item.handledBy !== undefined && item.handledBy !== null
      ? (item.handledBy as number | string)
      : null
  const respondedAt = item.respondedAt
    ? String(item.respondedAt)
    : item.handledAt
      ? String(item.handledAt)
      : null

  return {
    id: Number(item.id ?? 0),
    userId,
    employeeCode: item.employeeCode ? String(item.employeeCode) : undefined,
    fullName: item.fullName ? String(item.fullName) : undefined,
    requestType: (item.requestType as DataSubjectRequestType) || 'ACCESS',
    description,
    status: (item.status as DataSubjectRequestStatus) || 'RECEIVED',
    dueAt: item.dueAt ? String(item.dueAt) : '',
    isOverdue: item.isOverdue !== undefined ? Boolean(item.isOverdue) : undefined,
    reviewNote,
    handledBy,
    respondedAt,
    createdAt,
    updatedAt: item.updatedAt ? String(item.updatedAt) : undefined,
    // Alias tương thích hiển thị tạm thời tới Wave 2
    employeeId: userId,
    detail: description,
    details: description,
    reason: description,
    submittedAt: createdAt,
    requestedAt: createdAt,
    handledAt: respondedAt,
    completedAt: respondedAt,
    handledByName: item.handledByName ? String(item.handledByName) : undefined,
    adminNote: reviewNote,
    response: reviewNote,
    responseSummary: reviewNote,
  }
}

function toDsrPaginatedList(
  raw: unknown,
  page = 0,
  size = 20
): PaginatedList<DataSubjectRequestItem> {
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

  const mapped = list.map((item) => adaptDataSubjectRequest(item)) as PaginatedList<DataSubjectRequestItem>
  mapped.totalElements = totalElements ?? mapped.length
  mapped.totalPages = totalPages ?? Math.max(1, Math.ceil(mapped.totalElements / (size || 20)))
  mapped.page = page
  mapped.size = size
  return mapped
}

export class DataSubjectService {
  /**
   * Nhân viên rút lại chấp thuận sinh trắc học (POST /api/v1/employee/consent/withdraw)
   */
  async withdrawConsent(request?: WithdrawConsentRequest): Promise<WithdrawConsentResponse> {
    try {
      const response = await apiClient.post<
        ApiResponse<WithdrawConsentResponse> | WithdrawConsentResponse
      >('/api/v1/employee/consent/withdraw', request ?? {})
      return unwrapApiResponse(response.data)
    } catch (error) {
      throw normalizeApiError(error)
    }
  }

  /**
   * Tra cứu lượt rút chấp thuận gần nhất của nhân viên (GET /api/v1/employee/consent/withdrawal)
   */
  async getLatestWithdrawal(): Promise<WithdrawConsentResponse | null> {
    try {
      const response = await apiClient.get<
        ApiResponse<WithdrawConsentResponse | null> | WithdrawConsentResponse | null
      >('/api/v1/employee/consent/withdrawal')
      const data = unwrapApiResponse(response.data)
      if (!data) return null
      return {
        ...data,
        retentionDeadline: data.retentionDeadline || data.biometricDisposalDueAt || '',
        biometricDisposalDueAt: data.biometricDisposalDueAt || data.retentionDeadline || '',
      }
    } catch (error) {
      if (isAxiosError(error) && error.response?.status === 404) {
        return null
      }
      throw normalizeApiError(error)
    }
  }

  /**
   * Tạo Yêu cầu Chủ thể Dữ liệu (ACCESS, CORRECTION, ERASURE) (POST /api/v1/employee/data-requests)
   */
  async createEmployeeDataRequest(
    request: CreateDataSubjectRequest
  ): Promise<DataSubjectRequestItem> {
    try {
      const payload = {
        requestType: request.requestType,
        description: request.description ?? request.detail ?? request.details ?? '',
      }

      const response = await apiClient.post<
        ApiResponse<DataSubjectRequestItem> | DataSubjectRequestItem
      >('/api/v1/employee/data-requests', payload)
      return adaptDataSubjectRequest(unwrapApiResponse(response.data))
    } catch (error) {
      throw normalizeApiError(error)
    }
  }

  /**
   * Danh sách DSR cá nhân phân trang (GET /api/v1/employee/data-requests)
   */
  async getEmployeeDataRequests(
    criteria?: EmployeeDataRequestsQueryCriteria
  ): Promise<PaginatedList<DataSubjectRequestItem>> {
    try {
      const params: EmployeeDataRequestsQueryCriteria = {}
      if (criteria?.page !== undefined) params.page = criteria.page
      if (criteria?.size !== undefined) params.size = criteria.size
      if (criteria?.sort) params.sort = criteria.sort

      const response = await apiClient.get<
        | ApiResponse<PageResponse<DataSubjectRequestItem> | DataSubjectRequestItem[]>
        | PageResponse<DataSubjectRequestItem>
        | DataSubjectRequestItem[]
      >('/api/v1/employee/data-requests', { params })
      const data = unwrapApiResponse(response.data)
      return toDsrPaginatedList(data, criteria?.page ?? 0, criteria?.size ?? 20)
    } catch (error) {
      throw normalizeApiError(error)
    }
  }

  /**
   * DPO tra cứu danh sách Yêu cầu Chủ thể Dữ liệu (GET /api/v1/dpo/data-requests)
   */
  async getDpoDataRequests(
    criteria?: DpoDataRequestsQueryCriteria
  ): Promise<PaginatedList<DataSubjectRequestItem>> {
    try {
      const params: DpoDataRequestsQueryCriteria = {}
      if (criteria?.status) params.status = criteria.status
      if (criteria?.requestType) params.requestType = criteria.requestType
      if (criteria?.overdueOnly !== undefined) params.overdueOnly = criteria.overdueOnly
      if (criteria?.page !== undefined) params.page = criteria.page
      if (criteria?.size !== undefined) params.size = criteria.size
      if (criteria?.sort) params.sort = criteria.sort

      const response = await apiClient.get<
        | ApiResponse<PageResponse<DataSubjectRequestItem> | DataSubjectRequestItem[]>
        | PageResponse<DataSubjectRequestItem>
        | DataSubjectRequestItem[]
      >('/api/v1/dpo/data-requests', { params })
      const data = unwrapApiResponse(response.data)
      return toDsrPaginatedList(data, criteria?.page ?? 0, criteria?.size ?? 20)
    } catch (error) {
      throw normalizeApiError(error)
    }
  }

  async getDataRequests(
    criteria?: DpoDataRequestsQueryCriteria
  ): Promise<PaginatedList<DataSubjectRequestItem>> {
    return this.getDpoDataRequests(criteria)
  }

  /**
   * Cập nhật quyết định vòng đời DSR (độc quyền DPO) (PATCH /api/v1/dpo/data-requests/{id})
   */
  async updateDataRequestStatus(
    id: number,
    data: UpdateDataSubjectRequest
  ): Promise<DataSubjectRequestItem> {
    try {
      const reviewNote = data.reviewNote ?? data.response ?? data.adminNote
      const payload: { status: DataSubjectRequestStatus; reviewNote?: string } = {
        status: data.status,
        ...(reviewNote !== undefined ? { reviewNote } : {}),
      }

      const response = await apiClient.patch<
        ApiResponse<DataSubjectRequestItem> | DataSubjectRequestItem
      >(`/api/v1/dpo/data-requests/${id}`, payload)
      return adaptDataSubjectRequest(unwrapApiResponse(response.data))
    } catch (error) {
      throw normalizeApiError(error)
    }
  }
}

export const dataSubjectService = new DataSubjectService()
