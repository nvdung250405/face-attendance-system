/**
 * Dịch vụ Quản lý Cơ sở (Site) và Phòng ban (Department) (openapi.yaml, FR-11).
 */

import { apiClient } from './apiClient'
import { normalizeApiError } from './errorNormalizer'
import {
  unwrapApiResponse,
  type ApiResponse,
  type DepartmentItem,
  type DepartmentPatchPayload,
  type DepartmentPayload,
  type SiteItem,
  type SitePatchPayload,
  type SitePayload,
} from '@/types'

export interface DepartmentListParams {
  siteId?: number
  activeOnly?: boolean
}

export class SiteDepartmentService {
  /**
   * Danh sách cơ sở (GET /api/v1/admin/sites)
   */
  async listSites(activeOnly?: boolean): Promise<SiteItem[]> {
    try {
      const params = activeOnly !== undefined ? { activeOnly } : undefined
      const response = await apiClient.get<SiteItem[] | ApiResponse<SiteItem[]>>(
        '/api/v1/admin/sites',
        { params }
      )
      const data = unwrapApiResponse(response.data)
      return Array.isArray(data) ? data : []
    } catch (error) {
      throw normalizeApiError(error)
    }
  }

  /**
   * Tạo cơ sở mới (POST /api/v1/admin/sites — độc quyền ADMIN)
   */
  async createSite(payload: SitePayload): Promise<SiteItem> {
    try {
      const response = await apiClient.post<SiteItem | ApiResponse<SiteItem>>(
        '/api/v1/admin/sites',
        payload
      )
      return unwrapApiResponse(response.data)
    } catch (error) {
      throw normalizeApiError(error)
    }
  }

  /**
   * Cập nhật toàn bộ thông tin cơ sở (PUT /api/v1/admin/sites/{id} — độc quyền ADMIN)
   */
  async updateSite(id: number, payload: SitePayload): Promise<SiteItem> {
    try {
      const response = await apiClient.put<SiteItem | ApiResponse<SiteItem>>(
        `/api/v1/admin/sites/${id}`,
        payload
      )
      return unwrapApiResponse(response.data)
    } catch (error) {
      throw normalizeApiError(error)
    }
  }

  /**
   * Cập nhật một phần hoặc bật/tắt trạng thái cơ sở (PATCH /api/v1/admin/sites/{id} — độc quyền ADMIN)
   */
  async patchSite(id: number, payload: SitePatchPayload): Promise<SiteItem> {
    try {
      const response = await apiClient.patch<SiteItem | ApiResponse<SiteItem>>(
        `/api/v1/admin/sites/${id}`,
        payload
      )
      return unwrapApiResponse(response.data)
    } catch (error) {
      throw normalizeApiError(error)
    }
  }

  /**
   * Danh sách phòng ban (GET /api/v1/admin/departments)
   */
  async listDepartments(params?: DepartmentListParams): Promise<DepartmentItem[]> {
    try {
      const response = await apiClient.get<DepartmentItem[] | ApiResponse<DepartmentItem[]>>(
        '/api/v1/admin/departments',
        { params }
      )
      const data = unwrapApiResponse(response.data)
      return Array.isArray(data) ? data : []
    } catch (error) {
      throw normalizeApiError(error)
    }
  }

  /**
   * Tạo phòng ban mới (POST /api/v1/admin/departments — HR_MANAGER / ADMIN)
   */
  async createDepartment(payload: DepartmentPayload): Promise<DepartmentItem> {
    try {
      const response = await apiClient.post<DepartmentItem | ApiResponse<DepartmentItem>>(
        '/api/v1/admin/departments',
        payload
      )
      return unwrapApiResponse(response.data)
    } catch (error) {
      throw normalizeApiError(error)
    }
  }

  /**
   * Cập nhật toàn bộ thông tin phòng ban (PUT /api/v1/admin/departments/{id} — HR_MANAGER / ADMIN)
   */
  async updateDepartment(id: number, payload: DepartmentPayload): Promise<DepartmentItem> {
    try {
      const response = await apiClient.put<DepartmentItem | ApiResponse<DepartmentItem>>(
        `/api/v1/admin/departments/${id}`,
        payload
      )
      return unwrapApiResponse(response.data)
    } catch (error) {
      throw normalizeApiError(error)
    }
  }

  /**
   * Cập nhật một phần hoặc bật/tắt phòng ban (PATCH /api/v1/admin/departments/{id} — HR_MANAGER / ADMIN)
   */
  async patchDepartment(id: number, payload: DepartmentPatchPayload): Promise<DepartmentItem> {
    try {
      const response = await apiClient.patch<DepartmentItem | ApiResponse<DepartmentItem>>(
        `/api/v1/admin/departments/${id}`,
        payload
      )
      return unwrapApiResponse(response.data)
    } catch (error) {
      throw normalizeApiError(error)
    }
  }
}

export const siteDepartmentService = new SiteDepartmentService()
