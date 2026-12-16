/**
 * Dịch vụ Xử lý Hàng đợi Lỗi Đồng bộ Ngoại tuyến (DLQ - OfflineSyncConflict)
 * (openapi.yaml: /api/v1/admin/offline-sync-conflicts*) [FR-04].
 */

import { apiClient } from './apiClient'
import { normalizeApiError } from './errorNormalizer'
import {
  unwrapApiResponse,
  type ApiResponse,
  type OfflineSyncConflict,
  type OfflineSyncConflictQueryParams,
  type PageResponse,
  type ResolveConflictRequest,
} from '@/types'

export class DlqService {
  /**
   * Danh sách bản ghi lỗi đồng bộ ngoại tuyến phân trang (GET /api/v1/admin/offline-sync-conflicts)
   */
  async getConflicts(
    params?: OfflineSyncConflictQueryParams
  ): Promise<PageResponse<OfflineSyncConflict>> {
    try {
      const queryParams: OfflineSyncConflictQueryParams = {}
      if (params?.status) queryParams.status = params.status
      if (params?.kioskId) queryParams.kioskId = params.kioskId
      if (params?.siteId !== undefined) queryParams.siteId = params.siteId
      if (params?.page !== undefined) queryParams.page = params.page
      if (params?.size !== undefined) queryParams.size = params.size
      if (params?.sort) queryParams.sort = params.sort

      const response = await apiClient.get<
        ApiResponse<PageResponse<OfflineSyncConflict>> | PageResponse<OfflineSyncConflict>
      >('/api/v1/admin/offline-sync-conflicts', { params: queryParams })
      return unwrapApiResponse(response.data)
    } catch (error) {
      throw normalizeApiError(error)
    }
  }

  /**
   * Giải tỏa bản ghi DLQ (RESOLVED_MANUAL hoặc DISMISSED; No Self-Approval)
   * (POST /api/v1/admin/offline-sync-conflicts/{id}/resolve)
   */
  async resolveConflict(
    id: number,
    data: ResolveConflictRequest
  ): Promise<OfflineSyncConflict> {
    try {
      const payload: ResolveConflictRequest = {
        resolution: data.resolution,
        resolutionNote: data.resolutionNote,
        ...(data.overridePunchTimestamp !== undefined
          ? { overridePunchTimestamp: data.overridePunchTimestamp }
          : {}),
      }
      const response = await apiClient.post<
        ApiResponse<OfflineSyncConflict> | OfflineSyncConflict
      >(`/api/v1/admin/offline-sync-conflicts/${id}/resolve`, payload)
      return unwrapApiResponse(response.data)
    } catch (error) {
      throw normalizeApiError(error)
    }
  }
}

export const dlqService = new DlqService()
