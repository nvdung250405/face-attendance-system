/**
 * Dịch vụ Quản lý Hồ sơ Nhân sự Phía Quản trị (AdminEmployeeService)
 * (openapi.yaml: /api/v1/admin/employees*) [FR-05][FR-19][FR-22].
 */

import { apiClient } from './apiClient'
import { normalizeApiError } from './errorNormalizer'
import { employeeService } from './employeeService'
import {
  unwrapApiResponse,
  type ApiResponse,
  type BulkImportEmployeesResponse,
  type CreateEmployeeRequest,
  type EmployeeImportTemplateFormat,
  type EmployeeImportTemplateResult,
  type EmployeeItem,
  type EmployeeSearchCriteria,
  type PageResponse,
  type ResetCredentialsRequest,
  type ResetCredentialsResponse,
  type UpdateEmployeeRequest,
  type UpdateEmploymentStatusRequest,
  type UserProfile,
  type UserRole,
} from '@/types'

/**
 * Chuẩn hóa UserProfile từ API kèm các alias hiển thị chỉ đọc phục vụ chuyển tiếp UI Wave 2.
 */
export function adaptEmployeeItem(raw: UserProfile | EmployeeItem): EmployeeItem {
  const employmentStatus =
    raw.employmentStatus ?? (raw.status === 'PENDING_CONSENT' ? 'ACTIVE' : raw.status) ?? 'ACTIVE'
  const biometricStatus =
    raw.biometricStatus ?? (raw.hasBiometric ? 'ENROLLED' : 'NOT_CONSENTED')
  return {
    ...raw,
    employmentStatus,
    biometricStatus,
    status: raw.status ?? employmentStatus,
    department: raw.departmentName ?? raw.department ?? undefined,
    hasBiometric: raw.hasBiometric ?? biometricStatus === 'ENROLLED',
  }
}

function extractFilename(disposition: unknown, fallback: string): string {
  if (typeof disposition !== 'string') return fallback
  const match = disposition.match(/filename[^;=\n]*=((['"]).*?\2|[^;\n]*)/)
  if (match && match[1]) {
    return match[1].replace(/['"]/g, '').trim()
  }
  return fallback
}

export class AdminEmployeeService {
  /**
   * Tra cứu danh sách nhân sự có phân trang và bộ lọc (GET /api/v1/admin/employees)
   */
  async getEmployees(criteria?: EmployeeSearchCriteria): Promise<PageResponse<EmployeeItem>> {
    try {
      const params: EmployeeSearchCriteria = {}
      if (criteria?.search) params.search = criteria.search
      if (criteria?.siteId !== undefined) params.siteId = criteria.siteId
      if (criteria?.departmentId !== undefined) params.departmentId = criteria.departmentId
      if (criteria?.employmentStatus) params.employmentStatus = criteria.employmentStatus
      if (criteria?.biometricStatus) params.biometricStatus = criteria.biometricStatus
      if (criteria?.role) params.role = criteria.role
      if (criteria?.page !== undefined) params.page = criteria.page
      if (criteria?.size !== undefined) params.size = criteria.size
      if (criteria?.sort) params.sort = criteria.sort

      const response = await apiClient.get<
        ApiResponse<PageResponse<UserProfile>> | PageResponse<UserProfile>
      >('/api/v1/admin/employees', { params })
      const pageData = unwrapApiResponse(response.data)
      return {
        ...pageData,
        content: (pageData.content || []).map(adaptEmployeeItem),
      }
    } catch (error) {
      throw normalizeApiError(error)
    }
  }

  /**
   * Nạp toàn bộ nhân sự phân trang (size=100 tuân thủ @Max(100) backend) phục vụ bộ chọn phân ca.
   */
  async getAllEmployees(
    criteria?: Omit<EmployeeSearchCriteria, 'page' | 'size'>
  ): Promise<EmployeeItem[]> {
    try {
      const pageSize = 100
      const firstPage = await this.getEmployees({ ...criteria, page: 0, size: pageSize })
      const all: EmployeeItem[] = [...(firstPage.content || [])]
      const totalPages = firstPage.totalPages ?? 1

      if (totalPages > 1) {
        const pagePromises = []
        for (let p = 1; p < totalPages; p++) {
          pagePromises.push(this.getEmployees({ ...criteria, page: p, size: pageSize }))
        }
        const remainingResults = await Promise.all(pagePromises)
        for (const res of remainingResults) {
          if (res.content) {
            all.push(...res.content)
          }
        }
      }
      return all
    } catch (error) {
      throw normalizeApiError(error)
    }
  }

  /**
   * Lấy chi tiết hồ sơ nhân sự theo ID (GET /api/v1/admin/employees/{id})
   */
  async getEmployeeById(id: number): Promise<EmployeeItem> {
    try {
      const response = await apiClient.get<ApiResponse<UserProfile> | UserProfile>(
        `/api/v1/admin/employees/${id}`
      )
      return adaptEmployeeItem(unwrapApiResponse(response.data))
    } catch (error) {
      throw normalizeApiError(error)
    }
  }

  /**
   * Tạo mới hồ sơ nhân sự (POST /api/v1/admin/employees).
   * Cố ý không gửi trường role theo nguyên tắc SoD (mặc định EMPLOYEE).
   */
  async createEmployee(data: CreateEmployeeRequest): Promise<EmployeeItem> {
    try {
      const payload: CreateEmployeeRequest = {
        ...(data.employeeCode?.trim() ? { employeeCode: data.employeeCode.trim() } : {}),
        fullName: data.fullName,
        email: data.email,
        siteId: data.siteId,
        ...(data.allowedSiteIds !== undefined ? { allowedSiteIds: data.allowedSiteIds } : {}),
        ...(data.departmentId !== undefined ? { departmentId: data.departmentId } : {}),
      }

      const response = await apiClient.post<ApiResponse<UserProfile> | UserProfile>(
        '/api/v1/admin/employees',
        payload
      )
      return adaptEmployeeItem(unwrapApiResponse(response.data))
    } catch (error) {
      throw normalizeApiError(error)
    }
  }

  /**
   * Cập nhật toàn bộ hồ sơ nhân sự, siteId/allowedSiteIds (PUT /api/v1/admin/employees/{id})
   */
  async updateEmployee(id: number, data: UpdateEmployeeRequest): Promise<EmployeeItem> {
    try {
      const payload: UpdateEmployeeRequest = {
        fullName: data.fullName,
        email: data.email,
        siteId: data.siteId,
        ...(data.allowedSiteIds !== undefined ? { allowedSiteIds: data.allowedSiteIds } : {}),
        ...(data.departmentId !== undefined ? { departmentId: data.departmentId } : {}),
      }

      const response = await apiClient.put<ApiResponse<UserProfile> | UserProfile>(
        `/api/v1/admin/employees/${id}`,
        payload
      )
      return adaptEmployeeItem(unwrapApiResponse(response.data))
    } catch (error) {
      throw normalizeApiError(error)
    }
  }

  /**
   * Chuyển trạng thái làm việc (PATCH /api/v1/admin/employees/{id}/status)
   */
  async updateEmployeeStatus(
    id: number,
    request: UpdateEmploymentStatusRequest
  ): Promise<EmployeeItem> {
    try {
      const payload: UpdateEmploymentStatusRequest = {
        employmentStatus: request.employmentStatus,
        ...(request.terminatedDate !== undefined ? { terminatedDate: request.terminatedDate } : {}),
        ...(request.reason !== undefined ? { reason: request.reason } : {}),
      }

      const response = await apiClient.patch<ApiResponse<UserProfile> | UserProfile>(
        `/api/v1/admin/employees/${id}/status`,
        payload
      )
      return adaptEmployeeItem(unwrapApiResponse(response.data))
    } catch (error) {
      throw normalizeApiError(error)
    }
  }

  /**
   * Đặt lại mật khẩu hoặc mã PIN cho nhân viên (POST /api/v1/admin/employees/{id}/credentials/reset)
   */
  async resetCredentials(
    id: number,
    request: ResetCredentialsRequest
  ): Promise<ResetCredentialsResponse> {
    try {
      const payload: ResetCredentialsRequest = {
        resetType: request.resetType,
        ...(request.newPin !== undefined ? { newPin: request.newPin } : {}),
      }

      const response = await apiClient.post<
        ApiResponse<ResetCredentialsResponse> | ResetCredentialsResponse
      >(`/api/v1/admin/employees/${id}/credentials/reset`, payload)
      return unwrapApiResponse(response.data)
    } catch (error) {
      throw normalizeApiError(error)
    }
  }

  /**
   * Nhập hàng loạt hồ sơ nhân sự từ tệp .xlsx hoặc .csv (POST /api/v1/admin/employees/import)
   */
  async bulkImportEmployees(file: File): Promise<BulkImportEmployeesResponse> {
    try {
      const formData = new FormData()
      formData.append('file', file)

      const response = await apiClient.post<
        ApiResponse<BulkImportEmployeesResponse> | BulkImportEmployeesResponse
      >('/api/v1/admin/employees/import', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      })
      return unwrapApiResponse(response.data)
    } catch (error) {
      throw normalizeApiError(error)
    }
  }

  /**
   * Tải tệp mẫu nhập hàng loạt nhân sự (.xlsx hoặc .csv) (GET /api/v1/admin/employees/import/template)
   */
  async downloadImportTemplate(
    format: EmployeeImportTemplateFormat = 'xlsx'
  ): Promise<EmployeeImportTemplateResult> {
    try {
      const response = await apiClient.get<Blob>('/api/v1/admin/employees/import/template', {
        params: { format },
        responseType: 'blob',
      })
      const filename = extractFilename(
        response.headers?.['content-disposition'],
        `employee-import-template.${format}`
      )
      return {
        blob: response.data,
        filename,
      }
    } catch (error) {
      throw normalizeApiError(error)
    }
  }

  /**
   * Cập nhật vai trò người dùng (PATCH /api/v1/admin/users/{id}/role)
   */
  async updateUserRole(userId: number, role: UserRole): Promise<EmployeeItem> {
    const updated = await employeeService.updateUserRole(userId, role)
    return adaptEmployeeItem(updated)
  }
}

export const adminEmployeeService = new AdminEmployeeService()
