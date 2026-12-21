/**
 * Dịch vụ Đơn Giải trình Công phía Nhân viên và Quản trị
 * (openapi.yaml: /api/v1/employee/excuse-requests, /api/v1/admin/excuse-requests*) [FR-15].
 */

import { apiClient } from './apiClient'
import { normalizeApiError } from './errorNormalizer'
import {
  unwrapApiResponse,
  type AdminExcuseQueryParams,
  type ApiResponse,
  type ApproveExcuseRequestPayload,
  type EmployeeExcuseQueryParams,
  type ExcuseRequestItem,
  type PageResponse,
  type RejectExcuseRequestPayload,
  type SubmitExcuseRequestPayload,
} from '@/types'

function adaptExcuseRequest(raw: ExcuseRequestItem): ExcuseRequestItem {
  return {
    ...raw,
    decidedById: raw.decidedBy,
  }
}

export class ExcuseService {
  /**
   * Nhân viên gửi đơn giải trình sửa công (ADJUST_PUNCH) hoặc bổ sung lượt thiếu (MISSING_PUNCH)
   * (POST /api/v1/employee/excuse-requests)
   */
  async submitExcuseRequest(payload: SubmitExcuseRequestPayload): Promise<ExcuseRequestItem> {
    try {
      const requestBody: SubmitExcuseRequestPayload = {
        excuseType: payload.excuseType,
        attendanceLogId:
          payload.excuseType === 'MISSING_PUNCH' ? null : (payload.attendanceLogId ?? null),
        targetDate: payload.targetDate,
        punchType: payload.punchType,
        requestedPunchTimestamp: payload.requestedPunchTimestamp ?? null,
        reason: payload.reason,
      }

      const response = await apiClient.post<ApiResponse<ExcuseRequestItem> | ExcuseRequestItem>(
        '/api/v1/employee/excuse-requests',
        requestBody
      )
      return adaptExcuseRequest(unwrapApiResponse(response.data))
    } catch (error) {
      throw normalizeApiError(error)
    }
  }

  /**
   * Nhân viên tra cứu danh sách đơn giải trình cá nhân (GET /api/v1/employee/excuse-requests)
   */
  async getMyExcuseRequests(
    params?: EmployeeExcuseQueryParams
  ): Promise<PageResponse<ExcuseRequestItem>> {
    try {
      const queryParams: EmployeeExcuseQueryParams = {}
      if (params?.status) queryParams.status = params.status
      if (params?.page !== undefined) queryParams.page = params.page
      if (params?.size !== undefined) queryParams.size = params.size
      if (params?.sort) queryParams.sort = params.sort

      const response = await apiClient.get<
        ApiResponse<PageResponse<ExcuseRequestItem>> | PageResponse<ExcuseRequestItem>
      >('/api/v1/employee/excuse-requests', { params: queryParams })
      const pageData = unwrapApiResponse(response.data)
      return {
        ...pageData,
        content: (pageData.content || []).map(adaptExcuseRequest),
      }
    } catch (error) {
      throw normalizeApiError(error)
    }
  }

  /**
   * Quản trị viên / HR tra cứu danh sách đơn giải trình (GET /api/v1/admin/excuse-requests)
   */
  async getAdminExcuseRequests(
    params?: AdminExcuseQueryParams
  ): Promise<PageResponse<ExcuseRequestItem>> {
    try {
      const queryParams: AdminExcuseQueryParams = {}
      if (params?.status) queryParams.status = params.status
      if (params?.siteId !== undefined) queryParams.siteId = params.siteId
      if (params?.departmentId !== undefined) queryParams.departmentId = params.departmentId
      if (params?.page !== undefined) queryParams.page = params.page
      if (params?.size !== undefined) queryParams.size = params.size
      if (params?.sort) queryParams.sort = params.sort

      const response = await apiClient.get<
        ApiResponse<PageResponse<ExcuseRequestItem>> | PageResponse<ExcuseRequestItem>
      >('/api/v1/admin/excuse-requests', { params: queryParams })
      const pageData = unwrapApiResponse(response.data)
      return {
        ...pageData,
        content: (pageData.content || []).map(adaptExcuseRequest),
      }
    } catch (error) {
      throw normalizeApiError(error)
    }
  }

  /**
   * Phê duyệt đơn giải trình (POST /api/v1/admin/excuse-requests/{id}/approve; body `{ note }`)
   */
  async approveExcuseRequest(id: number, note?: string): Promise<ExcuseRequestItem> {
    try {
      const payload: ApproveExcuseRequestPayload = note !== undefined ? { note } : {}
      const response = await apiClient.post<ApiResponse<ExcuseRequestItem> | ExcuseRequestItem>(
        `/api/v1/admin/excuse-requests/${id}/approve`,
        payload
      )
      return adaptExcuseRequest(unwrapApiResponse(response.data))
    } catch (error) {
      throw normalizeApiError(error)
    }
  }

  /**
   * Từ chối đơn giải trình kèm lý do bắt buộc (POST /api/v1/admin/excuse-requests/{id}/reject)
   */
  async rejectExcuseRequest(id: number, rejectionReason: string): Promise<ExcuseRequestItem> {
    try {
      const payload: RejectExcuseRequestPayload = { rejectionReason }
      const response = await apiClient.post<ApiResponse<ExcuseRequestItem> | ExcuseRequestItem>(
        `/api/v1/admin/excuse-requests/${id}/reject`,
        payload
      )
      return adaptExcuseRequest(unwrapApiResponse(response.data))
    } catch (error) {
      throw normalizeApiError(error)
    }
  }
}

export const excuseService = new ExcuseService()
