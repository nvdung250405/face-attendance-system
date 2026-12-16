/**
 * Hợp đồng dữ liệu Đơn Giải trình Công (openapi.yaml) [FR-15].
 */

import type { PunchType } from './attendance'

export type ExcuseType = 'ADJUST_PUNCH' | 'MISSING_PUNCH'
export type ExcuseRequestStatus = 'PENDING' | 'APPROVED' | 'REJECTED'

export interface SubmitExcuseRequestPayload {
  excuseType: ExcuseType
  attendanceLogId?: number | null // Bắt buộc khi ADJUST_PUNCH; null khi MISSING_PUNCH
  targetDate: string // YYYY-MM-DD
  punchType: PunchType
  requestedPunchTimestamp?: string | null // Bắt buộc khi MISSING_PUNCH (ISO-8601)
  reason: string
}

export interface ApproveExcuseRequestPayload {
  note?: string
}

export interface RejectExcuseRequestPayload {
  rejectionReason: string
}

export interface ExcuseRequestItem {
  readonly id: number
  readonly userId: number
  readonly employeeCode?: string
  readonly fullName?: string
  readonly excuseType: ExcuseType
  readonly attendanceLogId: number | null
  readonly targetDate: string // YYYY-MM-DD
  readonly punchType: PunchType
  readonly requestedPunchTimestamp: string | null
  readonly reason: string
  readonly status: ExcuseRequestStatus
  readonly rejectionReason: string | null
  readonly decidedBy: number | null
  readonly decidedAt: string | null
  readonly createdAt: string
  /** @deprecated Alias hiển thị tạm thời tới Wave 2; luôn đọc `decidedBy` */
  readonly decidedById?: number | null
  readonly decidedByName?: string | null
  readonly originalPunchTimestamp?: string | null
  readonly updatedAt?: string
}

export interface AdminExcuseQueryParams {
  status?: ExcuseRequestStatus
  siteId?: number
  departmentId?: number
  page?: number
  size?: number
  sort?: string
}

export interface EmployeeExcuseQueryParams {
  status?: ExcuseRequestStatus
  page?: number
  size?: number
  sort?: string
}

export type ExcuseQueryParams = AdminExcuseQueryParams
