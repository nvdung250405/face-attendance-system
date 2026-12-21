/**
 * Hợp đồng dữ liệu Ngày nghỉ lễ (Holiday) & Nghỉ phép (LeaveRecord)
 * (openapi.yaml) [FR-12].
 */

export interface Holiday {
  readonly id: number
  readonly siteId: number | null // null = áp dụng toàn công ty
  readonly holidayDate: string // YYYY-MM-DD
  readonly name: string
  readonly isActive: boolean
}

export interface HolidayRequest {
  siteId?: number | null
  holidayDate: string // YYYY-MM-DD
  name: string
  isActive?: boolean
}

export interface HolidayQueryParams {
  year?: number
  siteId?: number
}

export type LeaveStatus = 'ACTIVE' | 'CANCELLED'

export type LeaveType =
  | 'ANNUAL_LEAVE'
  | 'SICK_LEAVE'
  | 'UNPAID_LEAVE'
  | 'MATERNITY_LEAVE'
  | 'SPECIAL_LEAVE'
  | 'OTHER'

export const LEAVE_TYPE_LABELS: Record<LeaveType, string> = {
  ANNUAL_LEAVE: 'Nghỉ phép năm',
  SICK_LEAVE: 'Nghỉ ốm',
  UNPAID_LEAVE: 'Nghỉ không lương',
  MATERNITY_LEAVE: 'Nghỉ thai sản',
  SPECIAL_LEAVE: 'Nghỉ chế độ đặc biệt',
  OTHER: 'Nghỉ phép khác',
}

export function getLeaveTypeLabel(leaveType?: string | null): string {
  if (!leaveType) return 'Nghỉ phép'
  return LEAVE_TYPE_LABELS[leaveType as LeaveType] ?? 'Nghỉ phép khác'
}

export interface LeaveRecord {
  readonly id: number
  readonly userId: number
  readonly leaveType: LeaveType
  readonly startDate: string // YYYY-MM-DD
  readonly endDate: string // YYYY-MM-DD
  readonly note?: string | null
  readonly status: LeaveStatus
  readonly recordedBy: number
}

export interface CreateLeaveRecordRequest {
  userId: number
  leaveType: LeaveType
  startDate: string // YYYY-MM-DD
  endDate: string // YYYY-MM-DD
  note?: string
}

export interface CancelLeaveRecordRequest {
  reason?: string
}

export interface LeaveRecordQueryParams {
  userId?: number
  siteId?: number
  fromDate?: string // YYYY-MM-DD
  toDate?: string // YYYY-MM-DD
  page?: number
  size?: number
  sort?: string
}
