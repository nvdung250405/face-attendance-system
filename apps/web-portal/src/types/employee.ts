/**
 * Hợp đồng dữ liệu Quản lý Nhân sự (openapi.yaml: UserProfile, CreateEmployeeRequest,
 * UpdateEmployeeRequest, UpdateEmploymentStatusRequest, ResetCredentialsRequest/Response,
 * BulkImportEmployeesResponse) [FR-19][FR-22].
 */

import type { BulkImportRowError } from './api'
import type {
  BiometricStatus,
  EmploymentStatus,
  UserProfile,
  UserRole,
  UserStatus,
} from './auth'

export type { BulkImportRowError }

export interface EmployeeItem extends UserProfile {
  /** @deprecated Alias hiển thị tạm thời tới Wave 2; luôn đọc `employmentStatus` */
  readonly status?: UserStatus
  /** @deprecated Alias hiển thị tạm thời tới Wave 2; luôn đọc `departmentName` */
  readonly department?: string
  /** @deprecated Alias hiển thị tạm thời tới Wave 2; suy từ `biometricStatus === 'ENROLLED'` */
  readonly hasBiometric?: boolean
  /** @deprecated Alias hiển thị tạm thời tới Wave 2 */
  readonly hasPin?: boolean
}

export interface CreateEmployeeRequest {
  employeeCode?: string
  fullName: string
  email: string
  siteId: number
  allowedSiteIds?: number[]
  departmentId?: number | null
}

export type CreateEmployeeResponse = EmployeeItem

export interface UpdateEmployeeRequest {
  fullName: string
  email: string
  siteId: number
  allowedSiteIds?: number[]
  departmentId?: number | null
}

export interface UpdateEmploymentStatusRequest {
  employmentStatus: EmploymentStatus
  terminatedDate?: string | null // YYYY-MM-DD, bắt buộc khi TERMINATED
  reason?: string
}

export type CredentialResetType = 'PASSWORD' | 'PIN' | 'BOTH'

export interface ResetCredentialsRequest {
  resetType: CredentialResetType
  newPin?: string
}

export interface ResetCredentialsResponse {
  readonly userId: number
  readonly resetType: CredentialResetType | string
  readonly sessionsRevoked: boolean
  readonly passwordResetEmailQueued: boolean
}

export interface EmployeeSearchCriteria {
  search?: string
  siteId?: number
  departmentId?: number
  employmentStatus?: EmploymentStatus
  biometricStatus?: BiometricStatus
  role?: UserRole
  page?: number
  size?: number
  sort?: string
}

export interface BulkImportEmployeesResponse {
  readonly importedCount: number
  readonly fileName: string
  readonly importedAt: string
}

export type EmployeeImportTemplateFormat = 'xlsx' | 'csv'

export interface EmployeeImportTemplateResult {
  readonly blob: Blob
  readonly filename: string
}
