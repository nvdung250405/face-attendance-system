/**
 * Hợp đồng dữ liệu Điểm danh, Lịch công, Lịch sử chỉnh sửa & Bảng điều khiển
 * (openapi.yaml, stomp-websocket.yaml) [FR-13][FR-14][FR-15][FR-16].
 */

import type { LeaveType } from './holidayLeave'

export type CaptureSource = 'KIOSK_FACE' | 'KIOSK_PIN' | 'EXCUSE_APPROVED' | 'HR_MANUAL'

/** @deprecated Alias tương thích tạm thời tới Wave 2/3; ưu tiên `CaptureSource` */
export type VerificationMethod =
  | CaptureSource
  | 'VERIFICATION_FACE'
  | 'VERIFICATION_PIN'
  | 'FACE_MATCH'
  | 'FALLBACK_PIN'
  | 'MANUAL_HR'
  | 'HR_OVERRIDE'
  | 'ARCFACE_512D'
  | 'PIN'

export type PunchType = 'CHECK_IN' | 'CHECK_OUT'

/** Trạng thái bản ghi chấm công (AttendanceLog.status trong openapi.yaml) */
export type AttendanceLogStatus =
  | 'ON_TIME'
  | 'LATE'
  | 'EARLY_LEAVE'
  | 'OVERTIME'
  | 'ANOMALOUS'
  | 'INCOMPLETE'

/** Trạng thái ngày công trên Lịch công cá nhân (10 trạng thái chuẩn CalendarDayStatus trong openapi.yaml) */
export type CalendarDayStatus =
  | AttendanceLogStatus
  | 'ABSENT'
  | 'REST_DAY'
  | 'HOLIDAY'
  | 'ON_LEAVE'

/** Tập hợp đầy đủ 10 trạng thái chấm công ngày */
export type AttendanceStatus = CalendarDayStatus
export type DayAttendanceStatus = CalendarDayStatus
export type DynamicAttendanceStatus = CalendarDayStatus | (string & {})

export interface AttendanceLog {
  readonly id: number
  readonly userId: number
  readonly employeeCode?: string
  readonly fullName?: string
  readonly siteId?: number | null
  readonly departmentId?: number | null
  readonly departmentName?: string | null
  readonly kioskId?: string | null
  readonly captureSource: CaptureSource
  readonly punchType: PunchType
  readonly punchTimestamp: string // ISO-8601 (+07:00)
  readonly siteTimezone: string
  readonly workDate: string // YYYY-MM-DD
  readonly status: AttendanceLogStatus | AttendanceStatus
  readonly lateMinutes: number
  readonly overtimeMinutes: number
  readonly isOfflineSync: boolean
  /** @deprecated Alias hiển thị tạm thời tới Wave 2; luôn đọc `id` */
  readonly recordId?: number
  /** @deprecated Alias hiển thị tạm thời tới Wave 2; luôn đọc `userId` */
  readonly employeeId?: number
  /** @deprecated Alias hiển thị tạm thời tới Wave 2; luôn đọc `departmentName` */
  readonly department?: string
  /** @deprecated Alias hiển thị tạm thời tới Wave 2; luôn đọc `captureSource` */
  readonly verificationMethod?: VerificationMethod
}

export type AttendanceRecord = AttendanceLog

export interface AttendanceQueryParams {
  siteId?: number
  departmentId?: number
  userId?: number
  status?: AttendanceLogStatus | AttendanceStatus
  captureSource?: CaptureSource
  fromDate?: string // YYYY-MM-DD
  toDate?: string // YYYY-MM-DD
  page?: number
  size?: number
  sort?: string
}

export interface EmployeeAttendanceQueryParams {
  fromDate?: string // YYYY-MM-DD
  toDate?: string // YYYY-MM-DD
  page?: number
  size?: number
  sort?: string
}

export interface DashboardSummaryQueryParams {
  date?: string // YYYY-MM-DD
  siteId?: number
  departmentId?: number
}

export interface DashboardSummary {
  readonly date: string // YYYY-MM-DD
  readonly totalActiveEmployees: number
  readonly checkedInCount: number
  readonly onTimeCount: number
  readonly lateCount: number
  readonly absentCount: number
  readonly onLeaveCount: number
  readonly incompleteCount: number
  readonly openDlqCount: number
}

/** @deprecated Alias tương thích tạm thời tới Wave 2/3 cho widget KPI Dashboard */
export interface AttendanceStats extends DashboardSummary {
  readonly presentCount: number
  readonly totalEmployees?: number
}

export interface LiveAttendanceMessage extends AttendanceLog {
  readonly eventType: 'ATTENDANCE_PUNCHED' | string
  readonly employeeCode: string
  readonly fullName: string
  readonly siteId: number
}

export type LiveAttendanceEvent = LiveAttendanceMessage

export interface AttendanceCalendarDay {
  readonly workDate: string // YYYY-MM-DD
  readonly dayStatus: CalendarDayStatus
  readonly checkInAt?: string | null
  readonly checkOutAt?: string | null
  readonly lateMinutes?: number
  readonly overtimeMinutes?: number
  readonly holidayName?: string | null
  readonly leaveType?: LeaveType | null
}

export interface AttendanceCalendarResponse {
  readonly year: number
  readonly month: number
  readonly days: AttendanceCalendarDay[]
}

export interface CreateManualAttendanceRequest {
  userId: number
  punchType: PunchType
  punchTimestamp: string // ISO-8601
  reason: string
}

export interface UpdateAttendanceRequest {
  punchTimestamp?: string // ISO-8601
  punchType?: PunchType
  status?: AttendanceLogStatus
  reason: string
}

export type AdjustAttendanceRequest = UpdateAttendanceRequest

export interface AttendanceModificationHistory {
  readonly id: number
  readonly attendanceLogId: number
  readonly originalTimestamp: string | null
  readonly updatedTimestamp: string
  readonly originalStatus: AttendanceLogStatus | null
  readonly updatedStatus: AttendanceLogStatus
  readonly modifiedBy: number
  readonly reason: string
  readonly modifiedAt: string
}

/** @deprecated Kiểu dữ liệu hiển thị lịch công cũ cho Wave 2 migration */
export interface PersonalAttendanceDayRecord {
  date: string
  dayOfWeek?: string
  checkIn?: string | null
  checkOut?: string | null
  status: DynamicAttendanceStatus
  lateMinutes?: number
  overtimeMinutes?: number
  workingHours?: number
  shiftCode?: string
  verificationMethod?: VerificationMethod
  kioskId?: string | null
  holidayName?: string | null
  leaveType?: LeaveType | null
  checkInLogId?: number | null
  checkOutLogId?: number | null
}
