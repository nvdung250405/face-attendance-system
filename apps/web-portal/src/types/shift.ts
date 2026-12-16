/**
 * Hợp đồng dữ liệu Ca làm việc và Phân ca Nhân sự (openapi.yaml) [FR-11].
 */

export type Weekday = 'MON' | 'TUE' | 'WED' | 'THU' | 'FRI' | 'SAT' | 'SUN'

export interface ShiftItem {
  readonly id: number
  readonly shiftCode: string
  readonly shiftName: string
  readonly startTime: string // HH:mm:ss hoặc HH:mm khi hiển thị
  readonly endTime: string // HH:mm:ss hoặc HH:mm khi hiển thị
  readonly workingDays: Weekday[]
  readonly gracePeriodMinutes: number // 0-60 phút
  readonly maxPairingWindowHours: number // 8-20 giờ
  readonly isOvernight: boolean
  readonly isActive: boolean
  /** @deprecated Alias hiển thị tạm thời tới Wave 2; luôn đọc `shiftName` */
  readonly name?: string
  readonly createdAt?: string
  readonly updatedAt?: string
}

export interface CreateShiftRequest {
  shiftCode?: string
  shiftName: string
  startTime: string // HH:mm:ss
  endTime: string // HH:mm:ss
  workingDays: Weekday[]
  gracePeriodMinutes?: number
  maxPairingWindowHours?: number
  isOvernight?: boolean
  isActive?: boolean
}

export type UpdateShiftRequest = CreateShiftRequest

export interface PatchShiftRequest {
  shiftName?: string
  gracePeriodMinutes?: number
  maxPairingWindowHours?: number
  isActive?: boolean
}

export interface EmployeeShiftAssignment {
  readonly id: number
  readonly userId: number
  readonly shiftId: number
  readonly effectiveFrom: string // YYYY-MM-DD
  readonly effectiveTo: string | null
  /** @deprecated Alias hiển thị tạm thời tới Wave 2; luôn đọc `userId` */
  readonly employeeId?: number
  readonly employeeCode?: string
  readonly fullName?: string
  readonly shiftCode?: string
  readonly shiftName?: string
  /** @deprecated Alias hiển thị tạm thời tới Wave 2; luôn đọc `effectiveFrom` */
  readonly effectiveStartDate?: string
  /** @deprecated Alias hiển thị tạm thời tới Wave 2; luôn đọc `effectiveTo` */
  readonly effectiveEndDate?: string | null
  readonly createdAt?: string
}

export interface AssignShiftRequest {
  userId: number
  shiftId: number
  effectiveFrom: string // YYYY-MM-DD
  effectiveTo?: string | null // YYYY-MM-DD
}

export interface BatchAssignShiftRequest {
  userIds: number[]
  shiftId: number
  effectiveFrom: string // YYYY-MM-DD
  effectiveTo?: string | null // YYYY-MM-DD
}

export interface UpdateEmployeeShiftRequest {
  effectiveTo: string | null // YYYY-MM-DD hoặc null để bỏ ngày kết thúc
}

export interface EmployeeShiftQueryCriteria {
  userId?: number
  shiftId?: number
  siteId?: number
  page?: number
  size?: number
  sort?: string
}

export interface OverlapConflictInfo {
  readonly conflictingAssignmentId?: number
  readonly suggestedStartDate?: string
  readonly suggestedEndDate?: string
  readonly message?: string
}
