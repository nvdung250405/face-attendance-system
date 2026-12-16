/**
 * Dịch vụ Quản lý Vai trò Người dùng (User Role Management)
 * (openapi.yaml: PATCH /api/v1/admin/users/{id}/role) [FR-19].
 */

import { apiClient } from './apiClient'
import { normalizeApiError } from './errorNormalizer'
import { unwrapApiResponse, type ApiResponse, type EmployeeItem, type UserRole } from '@/types'

export async function updateUserRole(userId: number, role: UserRole): Promise<EmployeeItem> {
  try {
    const response = await apiClient.patch<ApiResponse<EmployeeItem> | EmployeeItem>(
      `/api/v1/admin/users/${userId}/role`,
      { role }
    )
    return unwrapApiResponse(response.data)
  } catch (error) {
    throw normalizeApiError(error)
  }
}

export const employeeService = {
  updateUserRole,
}
