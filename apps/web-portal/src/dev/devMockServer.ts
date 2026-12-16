/**
 * Trình Giả Lập Dịch Vụ API Phục Vụ Phát Triển Giao Diện Độc Lập (Dev Mock Server).
 * Tích hợp axios-mock-adapter gắn vào apiClient để mô phỏng đầy đủ 81 Web OpenAPI operations.
 */

import MockAdapter from 'axios-mock-adapter'
import type { AxiosRequestConfig } from 'axios'
import { apiClient } from '@/services/apiClient'
import { formatLocalDateISO } from '@/utils/date'
import {
  extractDepartmentSlug,
  previewDepartmentCode,
  previewKioskId,
  previewShiftCode,
  previewSiteCode,
} from '@/utils/codePreview'
import type { EmployeePinStatus } from '@/services/credentialService'
import type {
  ApiResponse,
  AttendanceCalendarDay,
  AttendanceCalendarResponse,
  AttendanceLog,
  AttendanceModificationHistory,
  AuditLogItem,
  AuthTokenResponse,
  BulkImportEmployeesResponse,
  CreateEmployeeRequest,
  CreateLeaveRecordRequest,
  CreateManualAttendanceRequest,
  CreateShiftRequest,
  DashboardSummary,
  DataSubjectRequestItem,
  DepartmentItem,
  DepartmentPatchPayload,
  DepartmentPayload,
  DpoConsentAuditItem,
  DpoConsentWithdrawalItem,
  EmployeeItem,
  EmployeeShiftAssignment,
  ExcuseRequestItem,
  ForgotPasswordResponse,
  Holiday,
  HolidayRequest,
  KioskItem,
  KioskStatus,
  KioskUpdateRequest,
  LeaveRecord,
  OfflineSyncConflict,
  PageResponse,
  PatchShiftRequest,
  PayrollPeriodResponse,
  RegisterKioskRequest,
  RegisterKioskResponse,
  ResetCredentialsRequest,
  ResetCredentialsResponse,
  ResolveConflictRequest,
  RetentionScheduleItem,
  ShiftItem,
  SiteItem,
  SitePatchPayload,
  SitePayload,
  SubmitExcuseRequestPayload,
  TokenResponse,
  UpdateAttendanceRequest,
  UpdateDataSubjectRequest,
  UpdateEmployeeRequest,
  UpdateEmploymentStatusRequest,
  UpdateShiftRequest,
  UserProfile,
  UserRole,
  WithdrawConsentResponse,
  ConsentRequest,
  EnrollmentOtpResponse,
  NotificationItem,
} from '@/types'

function apiPath(pathPattern: string): RegExp {
  return new RegExp(`^(?:https?:\\/\\/[^/]+)?(?:\\/api\\/v1)?${pathPattern}(?:\\?.*)?$`)
}

function makeResponse<T>(data: T, message = 'Thành công', code = 'OK'): ApiResponse<T> {
  return {
    success: true,
    code,
    message,
    data,
    timestamp: new Date().toISOString(),
  }
}

function makePageResponse<T>(items: T[], page = 0, size = 20): PageResponse<T> {
  const safeSize = Math.max(1, size)
  const totalElements = items.length
  const totalPages = Math.max(1, Math.ceil(totalElements / safeSize))
  const content = items.slice(page * safeSize, (page + 1) * safeSize)
  return {
    content,
    page,
    size: safeSize,
    totalElements,
    totalPages,
    first: page === 0,
    last: page >= totalPages - 1,
  }
}

function parseBody<T = Record<string, unknown>>(config: AxiosRequestConfig): Partial<T> {
  if (!config.data) return {}
  if (typeof config.data === 'string') {
    try {
      return JSON.parse(config.data) as Partial<T>
    } catch {
      return {}
    }
  }
  return config.data as Partial<T>
}

function getQuery(config: AxiosRequestConfig): Record<string, string> {
  const merged: Record<string, string> = {}
  if (config.url && config.url.includes('?')) {
    const queryStr = config.url.split('?')[1] ?? ''
    new URLSearchParams(queryStr).forEach((val, key) => {
      merged[key] = val
    })
  }
  if (config.params && typeof config.params === 'object') {
    Object.entries(config.params as Record<string, unknown>).forEach(([key, val]) => {
      if (val !== undefined && val !== null) {
        merged[key] = String(val)
      }
    })
  }
  return merged
}

function extractId(url: string | undefined, pattern: RegExp): string | null {
  if (!url) return null
  const match = url.match(pattern)
  return match?.[1] ?? null
}

function computeKioskStatus(isActive: boolean, lastPingAt: string | null | undefined): KioskStatus {
  if (!isActive) return 'INACTIVE'
  if (!lastPingAt) return 'ACTIVE_OFFLINE'
  const ageMs = Date.now() - new Date(lastPingAt).getTime()
  return ageMs <= 5 * 60 * 1000 ? 'ACTIVE_ONLINE' : 'ACTIVE_OFFLINE'
}

// -----------------------------------------------------------------------------
// DỮ LIỆU MOCK KHỞI TẠO (IN-MEMORY STATE)
// -----------------------------------------------------------------------------

const initialSites: SiteItem[] = [
  {
    id: 1,
    siteCode: 'SITE-HN',
    siteName: 'Trụ sở Hà Nội',
    timezone: 'Asia/Ho_Chi_Minh',
    isActive: true,
  },
  {
    id: 2,
    siteCode: 'SITE-HCM',
    siteName: 'Chi nhánh TP.HCM',
    timezone: 'Asia/Ho_Chi_Minh',
    isActive: true,
  },
]

const initialDepartments: DepartmentItem[] = [
  { id: 1, departmentCode: 'BOD', departmentName: 'Ban Giám Đốc', siteId: 1, isActive: true },
  { id: 2, departmentCode: 'HR', departmentName: 'Phòng Nhân sự', siteId: 1, isActive: true },
  { id: 3, departmentCode: 'DPO', departmentName: 'Ban Pháp Chế & DPO', siteId: 1, isActive: true },
  { id: 4, departmentCode: 'ENG', departmentName: 'Phòng Kỹ thuật', siteId: 1, isActive: true },
  { id: 5, departmentCode: 'ACC', departmentName: 'Phòng Kế toán', siteId: 1, isActive: true },
  { id: 6, departmentCode: 'SALES', departmentName: 'Phòng Kinh doanh', siteId: 2, isActive: true },
]

const initialEmployees: EmployeeItem[] = [
  {
    id: 1,
    employeeCode: 'NV-ADM-001',
    fullName: 'Quản Trị Hệ Thống',
    email: 'admin@fas.com',
    role: 'ADMIN',
    siteId: 1,
    allowedSiteIds: [1, 2],
    departmentId: 1,
    departmentName: 'Ban Giám Đốc',
    employmentStatus: 'ACTIVE',
    biometricStatus: 'ENROLLED',
    terminatedDate: null,
    pinLockedUntil: null,
    status: 'ACTIVE',
    department: 'Ban Giám Đốc',
    hasBiometric: true,
    hasPin: true,
    createdAt: '2026-01-01T08:00:00+07:00',
  },
  {
    id: 2,
    employeeCode: 'NV-HR-001',
    fullName: 'Nguyễn Thị Thu Hà',
    email: 'hr.manager@fas.com',
    role: 'HR_MANAGER',
    siteId: 1,
    allowedSiteIds: [1, 2],
    departmentId: 2,
    departmentName: 'Phòng Nhân sự',
    employmentStatus: 'ACTIVE',
    biometricStatus: 'ENROLLED',
    terminatedDate: null,
    pinLockedUntil: null,
    status: 'ACTIVE',
    department: 'Phòng Nhân sự',
    hasBiometric: true,
    hasPin: true,
    createdAt: '2026-01-15T08:00:00+07:00',
  },
  {
    id: 3,
    employeeCode: 'NV-DPO-001',
    fullName: 'Trần Tuân Thủ DPO',
    email: 'dpo@fas.com',
    role: 'DPO',
    siteId: 1,
    allowedSiteIds: [1],
    departmentId: 3,
    departmentName: 'Ban Pháp Chế & DPO',
    employmentStatus: 'ACTIVE',
    biometricStatus: 'ENROLLED',
    terminatedDate: null,
    pinLockedUntil: null,
    status: 'ACTIVE',
    department: 'Ban Pháp Chế & DPO',
    hasBiometric: true,
    hasPin: true,
    createdAt: '2026-02-01T08:00:00+07:00',
  },
  {
    id: 1042,
    employeeCode: 'NV-1042',
    fullName: 'Ngô Văn Dũng',
    email: 'dung.nv@fas.com',
    role: 'EMPLOYEE',
    siteId: 1,
    allowedSiteIds: [1],
    departmentId: 4,
    departmentName: 'Phòng Kỹ thuật',
    employmentStatus: 'ACTIVE',
    biometricStatus: 'ENROLLED',
    terminatedDate: null,
    pinLockedUntil: null,
    status: 'ACTIVE',
    department: 'Phòng Kỹ thuật',
    hasBiometric: true,
    hasPin: true,
    createdAt: '2026-03-01T08:30:00+07:00',
  },
  {
    id: 1043,
    employeeCode: 'NV-1043',
    fullName: 'Lê Thị Mai',
    email: 'mai.lt@fas.com',
    role: 'EMPLOYEE',
    siteId: 1,
    allowedSiteIds: [1],
    departmentId: 5,
    departmentName: 'Phòng Kế toán',
    employmentStatus: 'ACTIVE',
    biometricStatus: 'NOT_CONSENTED',
    terminatedDate: null,
    pinLockedUntil: null,
    status: 'ACTIVE',
    department: 'Phòng Kế toán',
    hasBiometric: false,
    hasPin: false,
    createdAt: '2026-09-01T09:00:00+07:00',
  },
  {
    id: 1044,
    employeeCode: 'NV-1044',
    fullName: 'Phạm Văn Cường',
    email: 'cuong.pv@fas.com',
    role: 'EMPLOYEE',
    siteId: 2,
    allowedSiteIds: [2],
    departmentId: 6,
    departmentName: 'Phòng Kinh doanh',
    employmentStatus: 'TERMINATED',
    biometricStatus: 'WITHDRAWN',
    terminatedDate: '2026-10-10',
    pinLockedUntil: null,
    status: 'TERMINATED',
    department: 'Phòng Kinh doanh',
    hasBiometric: false,
    hasPin: false,
    createdAt: '2026-04-10T08:00:00+07:00',
  },
]

const initialKiosks: KioskItem[] = [
  {
    id: 'KIOSK-HN-01',
    siteId: 1,
    siteName: 'Trụ sở Hà Nội',
    locationName: 'Trạm chấm công Sảnh Chính Tầng 1',
    isActive: true,
    status: 'ACTIVE_ONLINE',
    lastPingAt: new Date(Date.now() - 60000).toISOString(),
    offlineCacheTtlHours: 24,
    dlqCount: 0,
    kioskId: 'KIOSK-HN-01',
    name: 'Trạm chấm công Sảnh Chính Tầng 1',
    location: 'Tòa nhà văn phòng Hà Nội - Sảnh A',
    ipAddress: '192.168.1.101',
    appVersion: 'v2.0.4',
    isOnline: true,
  },
  {
    id: 'KIOSK-HN-02',
    siteId: 1,
    siteName: 'Trụ sở Hà Nội',
    locationName: 'Trạm chấm công Cổng Sau Kho Vận',
    isActive: true,
    status: 'ACTIVE_OFFLINE',
    lastPingAt: new Date(Date.now() - 600000).toISOString(),
    offlineCacheTtlHours: 48,
    dlqCount: 2,
    kioskId: 'KIOSK-HN-02',
    name: 'Trạm chấm công Cổng Sau Kho Vận',
    location: 'Khu vực Kho Vận Tầng B1',
    ipAddress: '192.168.1.102',
    appVersion: 'v2.0.3',
    isOnline: false,
  },
  {
    id: 'KIOSK-HCM-01',
    siteId: 2,
    siteName: 'Chi nhánh TP.HCM',
    locationName: 'Trạm chấm công Chi nhánh HCM',
    isActive: false,
    status: 'INACTIVE',
    lastPingAt: new Date(Date.now() - 86400000).toISOString(),
    offlineCacheTtlHours: 24,
    dlqCount: 0,
    kioskId: 'KIOSK-HCM-01',
    name: 'Trạm chấm công Chi nhánh HCM',
    location: 'Văn phòng Quận 1 - Tầng 5',
    ipAddress: '192.168.10.50',
    appVersion: 'v2.0.2',
    isOnline: false,
  },
]

const initialShifts: ShiftItem[] = [
  {
    id: 1,
    shiftCode: 'CA_HANH_CHINH',
    shiftName: 'Ca Hành Chính',
    startTime: '08:00:00',
    endTime: '17:30:00',
    workingDays: ['MON', 'TUE', 'WED', 'THU', 'FRI'],
    gracePeriodMinutes: 15,
    maxPairingWindowHours: 16,
    isOvernight: false,
    isActive: true,
    name: 'Ca Hành Chính',
    createdAt: '2026-01-01T00:00:00+07:00',
  },
  {
    id: 2,
    shiftCode: 'CA_SANG',
    shiftName: 'Ca Sáng',
    startTime: '06:00:00',
    endTime: '14:30:00',
    workingDays: ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'],
    gracePeriodMinutes: 10,
    maxPairingWindowHours: 14,
    isOvernight: false,
    isActive: true,
    name: 'Ca Sáng',
    createdAt: '2026-01-01T00:00:00+07:00',
  },
  {
    id: 3,
    shiftCode: 'CA_CHIEU',
    shiftName: 'Ca Chiều',
    startTime: '14:00:00',
    endTime: '22:30:00',
    workingDays: ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'],
    gracePeriodMinutes: 10,
    maxPairingWindowHours: 14,
    isOvernight: false,
    isActive: true,
    name: 'Ca Chiều',
    createdAt: '2026-01-01T00:00:00+07:00',
  },
  {
    id: 4,
    shiftCode: 'CA_DEM',
    shiftName: 'Ca Đêm (+1 ngày)',
    startTime: '22:00:00',
    endTime: '06:30:00',
    workingDays: ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'],
    gracePeriodMinutes: 15,
    maxPairingWindowHours: 16,
    isOvernight: true,
    isActive: false,
    name: 'Ca Đêm (+1 ngày)',
    createdAt: '2026-02-01T00:00:00+07:00',
  },
]

const initialEmployeeShifts: EmployeeShiftAssignment[] = [
  {
    id: 1,
    userId: 1042,
    shiftId: 1,
    effectiveFrom: '2026-01-01',
    effectiveTo: '2026-12-31',
    employeeId: 1042,
    employeeCode: 'NV-1042',
    fullName: 'Ngô Văn Dũng',
    shiftCode: 'CA_HANH_CHINH',
    shiftName: 'Ca Hành Chính',
    effectiveStartDate: '2026-01-01',
    effectiveEndDate: '2026-12-31',
    createdAt: '2026-01-01T08:00:00+07:00',
  },
  {
    id: 2,
    userId: 1043,
    shiftId: 1,
    effectiveFrom: '2026-01-01',
    effectiveTo: '2026-12-31',
    employeeId: 1043,
    employeeCode: 'NV-1043',
    fullName: 'Lê Thị Mai',
    shiftCode: 'CA_HANH_CHINH',
    shiftName: 'Ca Hành Chính',
    effectiveStartDate: '2026-01-01',
    effectiveEndDate: '2026-12-31',
    createdAt: '2026-01-01T08:00:00+07:00',
  },
]

const initialHolidays: Holiday[] = [
  { id: 1, siteId: null, holidayDate: '2026-09-02', name: 'Quốc khánh 2/9', isActive: true },
  { id: 2, siteId: 1, holidayDate: '2026-10-10', name: 'Ngày Giải phóng Thủ đô', isActive: true },
]

const initialLeaveRecords: LeaveRecord[] = [
  {
    id: 1,
    userId: 1042,
    leaveType: 'ANNUAL_LEAVE',
    startDate: '2026-10-20',
    endDate: '2026-10-21',
    note: 'Nghỉ phép năm đã duyệt',
    status: 'ACTIVE',
    recordedBy: 2,
  },
]

const todayIso = formatLocalDateISO(new Date())

const initialAttendanceRecords: AttendanceLog[] = [
  {
    id: 1001,
    userId: 1042,
    employeeCode: 'NV-1042',
    fullName: 'Ngô Văn Dũng',
    siteId: 1,
    departmentId: 4,
    departmentName: 'Phòng Kỹ thuật',
    kioskId: 'KIOSK-HN-01',
    captureSource: 'KIOSK_FACE',
    punchType: 'CHECK_IN',
    punchTimestamp: `${todayIso}T08:12:30+07:00`,
    siteTimezone: 'Asia/Ho_Chi_Minh',
    workDate: todayIso,
    status: 'ON_TIME',
    lateMinutes: 0,
    overtimeMinutes: 0,
    isOfflineSync: false,
    recordId: 1001,
    employeeId: 1042,
    department: 'Phòng Kỹ thuật',
    verificationMethod: 'KIOSK_FACE',
  },
  {
    id: 1002,
    userId: 1043,
    employeeCode: 'NV-1043',
    fullName: 'Lê Thị Mai',
    siteId: 1,
    departmentId: 5,
    departmentName: 'Phòng Kế toán',
    kioskId: 'KIOSK-HN-02',
    captureSource: 'KIOSK_FACE',
    punchType: 'CHECK_IN',
    punchTimestamp: `${todayIso}T08:25:10+07:00`,
    siteTimezone: 'Asia/Ho_Chi_Minh',
    workDate: todayIso,
    status: 'LATE',
    lateMinutes: 10,
    overtimeMinutes: 0,
    isOfflineSync: false,
    recordId: 1002,
    employeeId: 1043,
    department: 'Phòng Kế toán',
    verificationMethod: 'KIOSK_FACE',
  },
  {
    id: 1003,
    userId: 2,
    employeeCode: 'NV-HR-001',
    fullName: 'Nguyễn Thị Thu Hà',
    siteId: 1,
    departmentId: 2,
    departmentName: 'Phòng Nhân sự',
    kioskId: 'KIOSK-HN-01',
    captureSource: 'KIOSK_PIN',
    punchType: 'CHECK_IN',
    punchTimestamp: `${todayIso}T07:55:00+07:00`,
    siteTimezone: 'Asia/Ho_Chi_Minh',
    workDate: todayIso,
    status: 'ON_TIME',
    lateMinutes: 0,
    overtimeMinutes: 0,
    isOfflineSync: false,
    recordId: 1003,
    employeeId: 2,
    department: 'Phòng Nhân sự',
    verificationMethod: 'KIOSK_PIN',
  },
  {
    id: 1004,
    userId: 1,
    employeeCode: 'NV-ADM-001',
    fullName: 'Quản Trị Hệ Thống',
    siteId: 1,
    departmentId: 1,
    departmentName: 'Ban Giám Đốc',
    kioskId: 'KIOSK-HN-01',
    captureSource: 'KIOSK_FACE',
    punchType: 'CHECK_IN',
    punchTimestamp: `${todayIso}T08:05:40+07:00`,
    siteTimezone: 'Asia/Ho_Chi_Minh',
    workDate: todayIso,
    status: 'ON_TIME',
    lateMinutes: 0,
    overtimeMinutes: 0,
    isOfflineSync: false,
    recordId: 1004,
    employeeId: 1,
    department: 'Ban Giám Đốc',
    verificationMethod: 'KIOSK_FACE',
  },
]

const initialExcuseRequests: ExcuseRequestItem[] = [
  {
    id: 1,
    userId: 1043,
    employeeCode: 'NV-1043',
    fullName: 'Lê Thị Mai',
    excuseType: 'ADJUST_PUNCH',
    attendanceLogId: 1002,
    targetDate: '2026-10-24',
    punchType: 'CHECK_IN',
    requestedPunchTimestamp: '2026-10-24T08:15:00+07:00',
    reason: 'Trục trặc kỹ thuật đường truyền mạng tại cổng Kiosk khiến thiết bị nhận diện chậm.',
    status: 'PENDING',
    rejectionReason: null,
    decidedBy: null,
    decidedAt: null,
    createdAt: '2026-10-24T08:45:00+07:00',
    decidedById: null,
    decidedByName: null,
    originalPunchTimestamp: '2026-10-24T08:25:10+07:00',
    updatedAt: '2026-10-24T08:45:00+07:00',
  },
  {
    id: 2,
    userId: 1042,
    employeeCode: 'NV-1042',
    fullName: 'Ngô Văn Dũng',
    excuseType: 'MISSING_PUNCH',
    attendanceLogId: null,
    targetDate: '2026-10-23',
    punchType: 'CHECK_OUT',
    requestedPunchTimestamp: '2026-10-23T17:35:00+07:00',
    reason: 'Được phân công xử lý sự cố khẩn cấp máy chủ chi nhánh cuối ngày.',
    status: 'APPROVED',
    rejectionReason: null,
    decidedBy: 2,
    decidedAt: '2026-10-23T19:00:00+07:00',
    createdAt: '2026-10-23T18:00:00+07:00',
    decidedById: 2,
    decidedByName: 'Nguyễn Thị Thu Hà',
    originalPunchTimestamp: null,
    updatedAt: '2026-10-23T19:00:00+07:00',
  },
]

const initialOfflineConflicts: OfflineSyncConflict[] = [
  {
    id: 1,
    kioskId: 'KIOSK-HN-02',
    localRecordId: 'local-sync-uuid-1001',
    userId: 1042,
    employeeCode: 'NV-1042',
    fullName: 'Ngô Văn Dũng',
    punchTimestamp: '2026-10-24T08:30:00+07:00',
    captureSource: 'KIOSK_FACE',
    failureCode: 'PERIOD_LOCKED',
    failureDetail: 'Dữ liệu đồng bộ ngoại tuyến phát sinh sau thời điểm chốt kỳ công.',
    status: 'OPEN',
    resolvedBy: null,
    resolvedAt: null,
    resolutionNote: null,
    createdAt: '2026-10-24T09:00:00+07:00',
  },
]

const initialPayrollPeriods: PayrollPeriodResponse[] = [
  {
    id: 1,
    periodYear: 2026,
    periodMonth: 10,
    status: 'OPEN',
    pendingExcuses: 1,
    incompleteLogs: 0,
    openConflicts: 1,
    lockedBy: null,
    lockedAt: null,
    unlockedBy: null,
    unlockedAt: null,
    unlockReason: null,
    periodCode: '2026-10',
    lockedById: null,
    lockedByName: null,
    unlockedById: null,
    unlockedByName: null,
    createdAt: '2026-10-01T00:00:00+07:00',
  },
  {
    id: 2,
    periodYear: 2026,
    periodMonth: 9,
    status: 'LOCKED',
    pendingExcuses: 0,
    incompleteLogs: 0,
    openConflicts: 0,
    lockedBy: 1,
    lockedAt: '2026-10-05T17:00:00+07:00',
    unlockedBy: null,
    unlockedAt: null,
    unlockReason: null,
    periodCode: '2026-09',
    lockedById: 1,
    lockedByName: 'Quản Trị Hệ Thống',
    unlockedById: null,
    unlockedByName: null,
    createdAt: '2026-09-01T00:00:00+07:00',
  },
  {
    id: 3,
    periodYear: 2026,
    periodMonth: 8,
    status: 'LOCKED',
    pendingExcuses: 0,
    incompleteLogs: 0,
    openConflicts: 0,
    lockedBy: 1,
    lockedAt: '2026-09-05T17:00:00+07:00',
    unlockedBy: null,
    unlockedAt: null,
    unlockReason: null,
    periodCode: '2026-08',
    lockedById: 1,
    lockedByName: 'Quản Trị Hệ Thống',
    unlockedById: null,
    unlockedByName: null,
    createdAt: '2026-08-01T00:00:00+07:00',
  },
]

const initialAuditLogs: AuditLogItem[] = [
  {
    id: 1,
    actorId: 1,
    actorEmail: 'admin@fas.com',
    action: 'KIOSK_REGISTERED',
    entityType: 'KIOSK',
    entityId: 'KIOSK-HN-01',
    beforeState: null,
    afterState: { locationName: 'Trạm chấm công Sảnh Chính Tầng 1', siteId: 1 },
    ipAddress: '192.168.1.50',
    isFallbackOverride: false,
    createdAt: '2026-10-24T08:00:00+07:00',
    targetResource: 'KIOSK-HN-01',
    oldValues: null,
    newValues: { locationName: 'Trạm chấm công Sảnh Chính Tầng 1', siteId: 1 },
  },
  {
    id: 2,
    actorId: 1042,
    actorEmail: 'dung.nv@fas.com',
    action: 'CONSENT_SIGNED',
    entityType: 'USER',
    entityId: '1042',
    beforeState: { biometricStatus: 'NOT_CONSENTED' },
    afterState: { biometricStatus: 'ENROLLED', consentVersion: 'v1.0-2026' },
    ipAddress: '192.168.1.100',
    isFallbackOverride: false,
    createdAt: '2026-10-24T08:10:00+07:00',
    targetResource: 'USER:1042',
    oldValues: { biometricStatus: 'NOT_CONSENTED' },
    newValues: { biometricStatus: 'ENROLLED', consentVersion: 'v1.0-2026' },
  },
  {
    id: 3,
    actorId: 2,
    actorEmail: 'hr.manager@fas.com',
    action: 'ATTENDANCE_ADJUSTED',
    entityType: 'ATTENDANCE_LOG',
    entityId: '1002',
    beforeState: { status: 'LATE', lateMinutes: 10 },
    afterState: { status: 'ON_TIME', lateMinutes: 0 },
    ipAddress: '192.168.1.55',
    isFallbackOverride: false,
    createdAt: '2026-10-24T08:30:00+07:00',
    targetResource: 'ATTENDANCE_LOG:1002',
    oldValues: { status: 'LATE', lateMinutes: 10 },
    newValues: { status: 'ON_TIME', lateMinutes: 0 },
  },
]

const initialDataSubjectRequests: DataSubjectRequestItem[] = [
  {
    id: 1,
    userId: 1042,
    employeeCode: 'NV-1042',
    fullName: 'Ngô Văn Dũng',
    requestType: 'ACCESS',
    description: 'Yêu cầu trích xuất toàn bộ dữ liệu điểm danh tháng 09/2026 theo Nghị định 356.',
    status: 'FULFILLED',
    dueAt: '2026-10-31T08:30:00+07:00',
    isOverdue: false,
    reviewNote: 'Đã gửi file trích xuất dữ liệu qua email cá nhân.',
    handledBy: 3,
    respondedAt: '2026-10-02T14:15:00+07:00',
    createdAt: '2026-10-01T08:30:00+07:00',
    updatedAt: '2026-10-02T14:15:00+07:00',
  },
  {
    id: 2,
    userId: 1042,
    employeeCode: 'NV-1042',
    fullName: 'Ngô Văn Dũng',
    requestType: 'CORRECTION',
    description: 'Cập nhật lại số điện thoại liên hệ khẩn cấp.',
    status: 'IN_PROGRESS',
    dueAt: '2026-11-09T10:00:00+07:00',
    isOverdue: false,
    reviewNote: 'Đang xác minh giấy tờ xác thực.',
    handledBy: 3,
    respondedAt: null,
    createdAt: '2026-10-10T10:00:00+07:00',
    updatedAt: '2026-10-11T09:00:00+07:00',
  },
  {
    id: 3,
    userId: 1043,
    employeeCode: 'NV-1043',
    fullName: 'Lê Thị Mai',
    requestType: 'ERASURE',
    description: 'Yêu cầu xóa dữ liệu sinh trắc học theo Nghị định 356/2025/NĐ-CP.',
    status: 'RECEIVED',
    dueAt: '2026-10-21T09:00:00+07:00',
    isOverdue: false,
    reviewNote: null,
    handledBy: null,
    respondedAt: null,
    createdAt: '2026-10-14T09:00:00+07:00',
    updatedAt: '2026-10-14T09:00:00+07:00',
  },
]

const initialNotifications: NotificationItem[] = [
  {
    id: 101,
    userId: 1042,
    eventType: 'EXCUSE_REQUEST_DECIDED',
    title: 'Đơn giải trình công đã được phê duyệt',
    body: 'Đơn giải trình công ngày 23/10/2026 của bạn đã được phê duyệt.',
    referenceType: 'EXCUSE_REQUEST',
    referenceId: '2',
    readAt: null,
    createdAt: '2026-10-24T08:12:30+07:00',
  },
  {
    id: 102,
    userId: 1042,
    eventType: 'ACCOUNT_CREATED',
    title: 'Kích hoạt tài khoản thành công',
    body: 'Tài khoản nhân sự của bạn đã sẵn sàng sử dụng.',
    referenceType: 'USER',
    referenceId: '1042',
    readAt: null,
    createdAt: '2026-10-01T08:00:00+07:00',
  },
  {
    id: 103,
    userId: 1042,
    eventType: 'DATA_REQUEST_UPDATED',
    title: 'Cập nhật yêu cầu quyền dữ liệu cá nhân',
    body: 'Yêu cầu trích xuất dữ liệu cá nhân đã được xử lý bởi DPO.',
    referenceType: 'DATA_SUBJECT_REQUEST',
    referenceId: '1',
    readAt: '2026-10-12T09:15:00+07:00',
    createdAt: '2026-10-12T09:10:00+07:00',
  },
]

// -----------------------------------------------------------------------------
// KHỞI TẠO DEV MOCK SERVER
// -----------------------------------------------------------------------------

export function initDevMockServer(
  options: { delayResponse?: number } = { delayResponse: 80 }
): MockAdapter {
  const mock = new MockAdapter(apiClient, {
    delayResponse: options.delayResponse ?? 80,
    onNoMatch: 'passthrough',
  })

  const sites: SiteItem[] = [...initialSites]
  const departments: DepartmentItem[] = [...initialDepartments]
  const employees: EmployeeItem[] = [...initialEmployees]
  const kiosks: KioskItem[] = [...initialKiosks]
  const shifts: ShiftItem[] = [...initialShifts]
  const employeeShifts: EmployeeShiftAssignment[] = [...initialEmployeeShifts]
  const holidays: Holiday[] = [...initialHolidays]
  const leaveRecords: LeaveRecord[] = [...initialLeaveRecords]
  const attendanceRecords: AttendanceLog[] = [...initialAttendanceRecords]
  const attendanceHistories: AttendanceModificationHistory[] = []
  const excuseRequests: ExcuseRequestItem[] = [...initialExcuseRequests]
  const offlineConflicts: OfflineSyncConflict[] = [...initialOfflineConflicts]
  const payrollPeriods: PayrollPeriodResponse[] = [...initialPayrollPeriods]
  const auditLogs: AuditLogItem[] = [...initialAuditLogs]
  const dataRequests: DataSubjectRequestItem[] = [...initialDataSubjectRequests]
  const notifications: NotificationItem[] = [...initialNotifications]

  const dpoConsents: DpoConsentAuditItem[] = [
    {
      id: 1,
      userId: 1042,
      employeeCode: 'NV-1042',
      fullName: 'Ngô Văn Dũng',
      sessionPurpose: 'INITIAL_ENROLL',
      consentVersion: 'v1.0-2026',
      consentSignedAt: '2026-10-13T09:15:00+07:00',
      clientIp: '192.168.1.100',
    },
    {
      id: 2,
      userId: 1043,
      employeeCode: 'NV-1043',
      fullName: 'Lê Thị Mai',
      sessionPurpose: 'RE_ENROLL',
      consentVersion: 'v1.0-2026',
      consentSignedAt: '2026-10-14T10:00:00+07:00',
      clientIp: '192.168.1.105',
    },
  ]

  const dpoWithdrawals: DpoConsentWithdrawalItem[] = [
    {
      id: 1,
      userId: 1042,
      employeeCode: 'NV-1042',
      fullName: 'Ngô Văn Dũng',
      withdrawnAt: '2026-10-14T09:00:00+07:00',
      biometricDisposalDueAt: '2026-10-21T09:00:00+07:00',
      processedAt: null,
      status: 'PENDING_DISPOSAL',
      reason: 'Chuyển sang phương thức chấm công bằng mã PIN',
    },
    {
      id: 2,
      userId: 1044,
      employeeCode: 'NV-1044',
      fullName: 'Phạm Văn Cường',
      withdrawnAt: '2026-10-10T10:00:00+07:00',
      biometricDisposalDueAt: '2026-10-17T10:00:00+07:00',
      processedAt: '2026-10-15T02:00:00+07:00',
      status: 'DISPOSED',
      reason: 'Nghỉ việc theo nguyện vọng cá nhân',
    },
  ]

  const retentionSchedule: RetentionScheduleItem[] = [
    {
      userId: 1044,
      employeeCode: 'NV-1044',
      fullName: 'Phạm Văn Cường',
      terminatedDate: '2026-10-10',
      purgeDueDate: '2026-10-30',
      pendingPurgeTemplatesCount: 3,
      status: 'SCHEDULED',
    },
  ]

  let currentUser: UserProfile = employees[3]
  let latestEmployeeWithdrawal: WithdrawConsentResponse | null = null
  let employeePinStatus: EmployeePinStatus = {
    hasPin: true,
    pinConfigured: true,
    isLocked: false,
    pinLockedUntil: null,
    pinUpdatedAt: '2026-10-01T08:30:00+07:00',
  }

  // ---------------------------------------------------------------------------
  // 1. AUTHENTICATION & SESSIONS (7 operations)
  // ---------------------------------------------------------------------------
  mock.onPost(apiPath('\\/auth\\/login')).reply((config) => {
    const body = parseBody<{
      identifier?: string
      email?: string
      username?: string
      password?: string
    }>(config)
    const rawId = String(body.identifier || body.email || body.username || '').trim().toLowerCase()
    const password = String(body.password || '')

    if (password === 'WrongPassword' || password === 'invalid') {
      return [
        401,
        {
          type: 'https://problem.fas.enterprise/errors/unauthorized',
          title: 'Unauthorized',
          status: 401,
          detail: 'Tài khoản hoặc mật khẩu không chính xác',
          code: 'UNAUTHORIZED',
          instance: '/api/v1/auth/login',
          timestamp: new Date().toISOString(),
        },
      ]
    }

    let user =
      employees.find(
        (e) => e.email.toLowerCase() === rawId || e.employeeCode.toLowerCase() === rawId
      ) ?? employees[3]

    if (rawId.includes('admin') || rawId.includes('quan-tri')) {
      user = employees[0]
    } else if (rawId.includes('hr') || rawId.includes('nhan-su')) {
      user = employees[1]
    } else if (rawId.includes('dpo') || rawId.includes('phap-che')) {
      user = employees[2]
    }

    currentUser = user
    const loginData: AuthTokenResponse = {
      accessToken: `dev-mock-jwt-${user.role.toLowerCase()}-${Date.now()}`,
      refreshToken: `dev-mock-refresh-${Date.now()}`,
      tokenType: 'Bearer',
      expiresIn: 900,
      expiresInSeconds: 900,
      user,
    }
    return [200, makeResponse(loginData, 'Đăng nhập thành công')]
  })

  mock.onPost(apiPath('\\/auth\\/refresh')).reply((config) => {
    const body = parseBody<{ refreshToken?: string }>(config)
    if (body.refreshToken === 'expired-token' || body.refreshToken === '') {
      return [
        401,
        {
          type: 'https://problem.fas.enterprise/errors/token-expired',
          title: 'Unauthorized',
          status: 401,
          detail: 'Refresh token đã hết hạn',
          code: 'UNAUTHORIZED',
          timestamp: new Date().toISOString(),
        },
      ]
    }
    const tokenData: TokenResponse = {
      accessToken: `dev-mock-refreshed-jwt-${Date.now()}`,
      refreshToken: `dev-mock-refreshed-uuid-${Date.now()}`,
      tokenType: 'Bearer',
      expiresIn: 900,
      expiresInSeconds: 900,
    }
    return [200, makeResponse(tokenData, 'Làm mới token thành công')]
  })

  mock.onPost(apiPath('\\/auth\\/logout')).reply(204)

  mock.onGet(apiPath('\\/auth\\/me')).reply((config) => {
    const auth = String(config.headers?.Authorization ?? '').toLowerCase()
    if (auth.includes('admin')) return [200, makeResponse(employees[0])]
    if (auth.includes('hr_manager')) return [200, makeResponse(employees[1])]
    if (auth.includes('dpo')) return [200, makeResponse(employees[2])]
    return [200, makeResponse(currentUser)]
  })

  mock.onPost(apiPath('\\/auth\\/change-password')).reply(204)

  mock.onPost(apiPath('\\/auth\\/forgot-password')).reply(() => {
    const res: ForgotPasswordResponse = {
      message: 'Nếu email hợp lệ và tài khoản đang hoạt động, liên kết đặt lại mật khẩu đã được gửi.',
    }
    return [202, res]
  })

  mock.onPost(apiPath('\\/auth\\/reset-password')).reply(204)

  // ---------------------------------------------------------------------------
  // 2. NOTIFICATIONS (4 operations)
  // ---------------------------------------------------------------------------
  mock.onGet(apiPath('\\/notifications\\/unread-count')).reply(() => {
    const unreadCount = notifications.filter((n) => !n.readAt).length
    return [200, makeResponse({ unreadCount })]
  })

  mock.onPatch(apiPath('\\/notifications\\/(\\d+)\\/read')).reply((config) => {
    const id = Number(extractId(config.url, /\/notifications\/(\d+)\/read/) ?? 101)
    const idx = notifications.findIndex((item) => item.id === id)
    if (idx >= 0) {
      notifications[idx] = { ...notifications[idx], readAt: new Date().toISOString() }
      return [200, makeResponse(notifications[idx])]
    }
    return [200, makeResponse(notifications[0])]
  })

  mock.onPost(apiPath('\\/notifications\\/read-all')).reply(() => {
    const nowIso = new Date().toISOString()
    notifications.forEach((item, idx) => {
      notifications[idx] = { ...item, readAt: nowIso }
    })
    return [204]
  })

  mock.onGet(apiPath('\\/notifications')).reply((config) => {
    const q = getQuery(config)
    const unreadOnly = q.unreadOnly === 'true'
    const list = unreadOnly ? notifications.filter((n) => !n.readAt) : [...notifications]
    const page = Number(q.page ?? 0)
    const size = Number(q.size ?? 20)
    return [200, makeResponse(makePageResponse(list, page, size))]
  })

  // ---------------------------------------------------------------------------
  // 3. EMPLOYEE SELF-SERVICE (12 operations)
  // ---------------------------------------------------------------------------
  mock.onGet(apiPath('\\/employee\\/attendance\\/calendar')).reply((config) => {
    const q = getQuery(config)
    const year = Number(q.year ?? 2026)
    const month = Number(q.month ?? 10)
    const daysInMonth = new Date(year, month, 0).getDate()
    const days: AttendanceCalendarDay[] = []

    for (let d = 1; d <= daysInMonth; d++) {
      const dateStr = `${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`
      const holiday = holidays.find(
        (h) =>
          h.isActive &&
          h.holidayDate === dateStr &&
          (h.siteId === null || h.siteId === currentUser.siteId)
      )
      if (holiday) {
        days.push({
          workDate: dateStr,
          dayStatus: 'HOLIDAY',
          holidayName: holiday.name,
          checkInAt: null,
          checkOutAt: null,
          lateMinutes: 0,
          overtimeMinutes: 0,
        })
        continue
      }

      const dow = new Date(year, month - 1, d).getDay()
      if (dow === 0 || dow === 6) {
        days.push({
          workDate: dateStr,
          dayStatus: 'REST_DAY',
          checkInAt: null,
          checkOutAt: null,
          lateMinutes: 0,
          overtimeMinutes: 0,
        })
        continue
      }

      const activeLeave = leaveRecords.find(
        (l) =>
          l.userId === currentUser.id &&
          l.status === 'ACTIVE' &&
          l.startDate <= dateStr &&
          dateStr <= l.endDate
      )
      if (activeLeave) {
        days.push({
          workDate: dateStr,
          dayStatus: 'ON_LEAVE',
          leaveType: activeLeave.leaveType,
          checkInAt: null,
          checkOutAt: null,
          lateMinutes: 0,
          overtimeMinutes: 0,
        })
        continue
      }

      if (d === 15) {
        days.push({
          workDate: dateStr,
          dayStatus: 'LATE',
          checkInAt: `${dateStr}T08:25:00+07:00`,
          checkOutAt: `${dateStr}T17:35:00+07:00`,
          lateMinutes: 10,
          overtimeMinutes: 0,
        })
      } else {
        days.push({
          workDate: dateStr,
          dayStatus: 'ON_TIME',
          checkInAt: `${dateStr}T08:12:00+07:00`,
          checkOutAt: `${dateStr}T17:30:00+07:00`,
          lateMinutes: 0,
          overtimeMinutes: 0,
        })
      }
    }

    const res: AttendanceCalendarResponse = { year, month, days }
    return [200, makeResponse(res)]
  })

  mock.onGet(apiPath('\\/employee\\/attendance')).reply((config) => {
    const q = getQuery(config)
    let logs = attendanceRecords.filter((r) => r.userId === currentUser.id)
    if (q.fromDate) logs = logs.filter((r) => r.workDate >= q.fromDate)
    if (q.toDate) logs = logs.filter((r) => r.workDate <= q.toDate)
    const page = Number(q.page ?? 0)
    const size = Number(q.size ?? 20)
    return [200, makeResponse(makePageResponse(logs, page, size))]
  })

  mock.onGet(apiPath('\\/employee\\/excuse-requests')).reply((config) => {
    const q = getQuery(config)
    let list = excuseRequests.filter((r) => r.userId === currentUser.id)
    if (q.status) list = list.filter((r) => r.status === q.status)
    const page = Number(q.page ?? 0)
    const size = Number(q.size ?? 20)
    return [200, makeResponse(makePageResponse(list, page, size))]
  })

  mock.onPost(apiPath('\\/employee\\/excuse-requests')).reply((config) => {
    const body = parseBody<SubmitExcuseRequestPayload>(config)
    const excuseType = body.excuseType ?? 'ADJUST_PUNCH'
    const newReq: ExcuseRequestItem = {
      id: excuseRequests.length + 1,
      userId: currentUser.id,
      employeeCode: currentUser.employeeCode,
      fullName: currentUser.fullName,
      excuseType,
      attendanceLogId: excuseType === 'MISSING_PUNCH' ? null : (body.attendanceLogId ?? 1001),
      targetDate: body.targetDate ?? new Date().toISOString().slice(0, 10),
      punchType: body.punchType ?? 'CHECK_IN',
      requestedPunchTimestamp: body.requestedPunchTimestamp ?? new Date().toISOString(),
      reason: body.reason ?? 'Giải trình giờ công cá nhân',
      status: 'PENDING',
      rejectionReason: null,
      decidedBy: null,
      decidedAt: null,
      createdAt: new Date().toISOString(),
      decidedById: null,
      decidedByName: null,
      updatedAt: new Date().toISOString(),
    }
    excuseRequests.unshift(newReq)
    return [201, makeResponse(newReq, 'Nộp đơn giải trình thành công')]
  })

  mock.onGet(apiPath('\\/employee\\/pin')).reply(() => [200, makeResponse(employeePinStatus)])

  mock.onPost(apiPath('\\/employee\\/pin\\/reset')).reply((config) => {
    const body = parseBody<{ accountPassword?: string; newPin?: string }>(config)
    if (!body.accountPassword || !body.newPin) {
      return [400, { title: 'Bad Request', detail: 'Thiếu mật khẩu tài khoản hoặc mã PIN mới' }]
    }
    employeePinStatus = {
      hasPin: true,
      pinConfigured: true,
      isLocked: false,
      pinLockedUntil: null,
      pinUpdatedAt: new Date().toISOString(),
      message: 'Đặt lại mã PIN dự phòng thành công.',
    }
    return [200, makeResponse(employeePinStatus)]
  })

  mock.onPost(apiPath('\\/employee\\/pin')).reply(() => {
    employeePinStatus = {
      hasPin: true,
      pinConfigured: true,
      isLocked: false,
      pinLockedUntil: null,
      pinUpdatedAt: new Date().toISOString(),
      message: 'Thiết lập mã PIN dự phòng thành công.',
    }
    return [200, makeResponse(employeePinStatus)]
  })

  mock.onPost(apiPath('\\/employee\\/consent\\/withdraw')).reply((config) => {
    const body = parseBody<{ reason?: string }>(config)
    const dueIso = new Date(Date.now() + 7 * 86400000).toISOString()
    const res: WithdrawConsentResponse = {
      id: 1,
      userId: currentUser.id,
      employeeCode: currentUser.employeeCode,
      withdrawnAt: new Date().toISOString(),
      biometricDisposalDueAt: dueIso,
      processedAt: null,
      retentionDeadline: dueIso,
      status: 'PENDING_DISPOSAL',
      reason: body.reason ?? '',
      message:
        'Rút cam kết thành công. Dữ liệu sinh trắc học sẽ được tiêu hủy trong vòng 7 ngày theo Nghị định 356/2025/NĐ-CP.',
    }
    latestEmployeeWithdrawal = res
    return [200, makeResponse(res)]
  })

  mock.onGet(apiPath('\\/employee\\/consent\\/withdrawal')).reply(() => {
    return [200, makeResponse(latestEmployeeWithdrawal)]
  })

  mock.onPost(apiPath('\\/employee\\/consent')).reply((config) => {
    const body = parseBody<ConsentRequest>(config)
    const otp = '839201'
    const res: EnrollmentOtpResponse = {
      enrollmentSessionId: 4091,
      otp,
      expiresAt: new Date(Date.now() + 48 * 3600 * 1000).toISOString(),
      sessionPurpose: body.sessionPurpose ?? 'INITIAL_ENROLL',
      consentVersion: body.consentVersion ?? 'v1.0-2026',
      consentSignedAt: new Date().toISOString(),
      qrCodeData: `fas-otp:${otp}:${currentUser.id}`,
      qrCodeDataUrl:
        'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIxMDAiIGhlaWdodD0iMTAwIj48cmVjdCB3aWR0aD0iMTAwIiBoZWlnaHQ9IjEwMCIgZmlsbD0iIzAwMCIvPjwvc3ZnPg==',
      kioskLocations: ['Trạm chấm công Tầng 1 - Sảnh chính', 'Trạm chấm công Tầng 2 - Khối Kỹ thuật'],
    }
    return [201, makeResponse(res, 'Ký cam kết Informed Consent thành công')]
  })

  mock.onGet(apiPath('\\/employee\\/data-requests')).reply((config) => {
    const q = getQuery(config)
    const list = dataRequests.filter((r) => r.userId === currentUser.id)
    const page = Number(q.page ?? 0)
    const size = Number(q.size ?? 20)
    return [200, makeResponse(makePageResponse(list, page, size))]
  })

  mock.onPost(apiPath('\\/employee\\/data-requests')).reply((config) => {
    const body = parseBody<{ requestType?: 'ACCESS' | 'CORRECTION' | 'ERASURE'; description?: string }>(config)
    const nowIso = new Date().toISOString()
    const newReq: DataSubjectRequestItem = {
      id: dataRequests.length + 1,
      userId: currentUser.id,
      employeeCode: currentUser.employeeCode,
      fullName: currentUser.fullName,
      requestType: body.requestType ?? 'ACCESS',
      description: body.description ?? 'Yêu cầu dữ liệu cá nhân',
      status: 'RECEIVED',
      dueAt: new Date(Date.now() + 72 * 3600 * 1000).toISOString(),
      isOverdue: false,
      reviewNote: null,
      handledBy: null,
      respondedAt: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    }
    dataRequests.unshift(newReq)
    return [201, makeResponse(newReq, 'Gửi yêu cầu dữ liệu cá nhân thành công')]
  })

  // ---------------------------------------------------------------------------
  // 4. ORG & CALENDAR (23 operations)
  // ---------------------------------------------------------------------------
  mock.onGet(apiPath('\\/admin\\/sites')).reply((config) => {
    const q = getQuery(config)
    const list = q.activeOnly === 'true' ? sites.filter((s) => s.isActive) : [...sites]
    return [200, makeResponse(list)]
  })

  mock.onPost(apiPath('\\/admin\\/sites')).reply((config) => {
    const body = parseBody<SitePayload>(config)
    const generatedSiteCode = (() => {
      const explicit = body.siteCode?.trim().toUpperCase()
      if (explicit) return explicit
      const base = previewSiteCode(body.siteName ?? '')
      const prefix = base.replace(/-\d+$/, '')
      const existing = new Set(sites.map((s) => s.siteCode.toUpperCase()))
      let seq = 1
      let candidate = `${prefix}-${String(seq).padStart(2, '0')}`
      while (existing.has(candidate)) {
        seq += 1
        candidate = `${prefix}-${String(seq).padStart(2, '0')}`
      }
      return candidate
    })()
    const created: SiteItem = {
      id: sites.length + 1,
      siteCode: generatedSiteCode,
      siteName: body.siteName ?? 'Cơ sở mới',
      timezone: body.timezone ?? 'Asia/Ho_Chi_Minh',
      isActive: body.isActive ?? true,
    }
    sites.push(created)
    return [201, makeResponse(created)]
  })

  mock.onPut(apiPath('\\/admin\\/sites\\/(\\d+)')).reply((config) => {
    const id = Number(extractId(config.url, /\/admin\/sites\/(\d+)/) ?? 1)
    const body = parseBody<SitePayload>(config)
    const idx = sites.findIndex((s) => s.id === id)
    if (idx >= 0) {
      sites[idx] = { ...sites[idx], ...body }
      return [200, makeResponse(sites[idx])]
    }
    return [200, makeResponse(sites[0])]
  })

  mock.onPatch(apiPath('\\/admin\\/sites\\/(\\d+)')).reply((config) => {
    const id = Number(extractId(config.url, /\/admin\/sites\/(\d+)/) ?? 1)
    const body = parseBody<SitePatchPayload>(config)
    const idx = sites.findIndex((s) => s.id === id)
    if (idx >= 0) {
      sites[idx] = { ...sites[idx], ...body }
      return [200, makeResponse(sites[idx])]
    }
    return [200, makeResponse(sites[0])]
  })

  mock.onGet(apiPath('\\/admin\\/departments')).reply((config) => {
    const q = getQuery(config)
    let list = [...departments]
    if (q.siteId) list = list.filter((d) => d.siteId === Number(q.siteId))
    if (q.activeOnly === 'true') list = list.filter((d) => d.isActive)
    return [200, makeResponse(list)]
  })

  mock.onPost(apiPath('\\/admin\\/departments')).reply((config) => {
    const body = parseBody<DepartmentPayload>(config)
    const generatedDeptCode = (() => {
      const explicit = body.departmentCode?.trim().toUpperCase()
      if (explicit) return explicit
      const base = previewDepartmentCode(body.departmentName ?? '')
      const prefix = base.replace(/-\d+$/, '')
      const existing = new Set(departments.map((d) => d.departmentCode.toUpperCase()))
      let seq = 1
      let candidate = `${prefix}-${String(seq).padStart(2, '0')}`
      while (existing.has(candidate)) {
        seq += 1
        candidate = `${prefix}-${String(seq).padStart(2, '0')}`
      }
      return candidate
    })()
    const created: DepartmentItem = {
      id: departments.length + 1,
      departmentCode: generatedDeptCode,
      departmentName: body.departmentName ?? 'Phòng ban mới',
      siteId: body.siteId ?? 1,
      isActive: body.isActive ?? true,
    }
    departments.push(created)
    return [201, makeResponse(created)]
  })

  mock.onPut(apiPath('\\/admin\\/departments\\/(\\d+)')).reply((config) => {
    const id = Number(extractId(config.url, /\/admin\/departments\/(\d+)/) ?? 1)
    const body = parseBody<DepartmentPayload>(config)
    const idx = departments.findIndex((d) => d.id === id)
    if (idx >= 0) {
      departments[idx] = { ...departments[idx], ...body }
      return [200, makeResponse(departments[idx])]
    }
    return [200, makeResponse(departments[0])]
  })

  mock.onPatch(apiPath('\\/admin\\/departments\\/(\\d+)')).reply((config) => {
    const id = Number(extractId(config.url, /\/admin\/departments\/(\d+)/) ?? 1)
    const body = parseBody<DepartmentPatchPayload>(config)
    const idx = departments.findIndex((d) => d.id === id)
    if (idx >= 0) {
      departments[idx] = { ...departments[idx], ...body }
      return [200, makeResponse(departments[idx])]
    }
    return [200, makeResponse(departments[0])]
  })

  mock.onGet(apiPath('\\/admin\\/shifts')).reply((config) => {
    const q = getQuery(config)
    const list = q.activeOnly === 'true' ? shifts.filter((s) => s.isActive) : [...shifts]
    return [200, makeResponse(list)]
  })

  mock.onPost(apiPath('\\/admin\\/shifts')).reply((config) => {
    const body = parseBody<CreateShiftRequest>(config)
    const generatedShiftCode = (() => {
      const explicit = body.shiftCode?.trim().toUpperCase()
      if (explicit) return explicit
      const base = previewShiftCode(
        body.shiftName ?? '',
        body.startTime ?? '08:00:00',
        body.endTime ?? '17:30:00'
      )
      const existing = new Set(shifts.map((s) => s.shiftCode.toUpperCase()))
      if (!existing.has(base)) return base
      let seq = 2
      let candidate = `${base}-${String(seq).padStart(2, '0')}`
      while (existing.has(candidate)) {
        seq += 1
        candidate = `${base}-${String(seq).padStart(2, '0')}`
      }
      return candidate
    })()
    const newShift: ShiftItem = {
      id: shifts.length + 1,
      shiftCode: generatedShiftCode,
      shiftName: body.shiftName ?? 'Ca Mới',
      startTime: body.startTime ?? '08:00:00',
      endTime: body.endTime ?? '17:30:00',
      workingDays: body.workingDays ?? ['MON', 'TUE', 'WED', 'THU', 'FRI'],
      gracePeriodMinutes: body.gracePeriodMinutes ?? 15,
      maxPairingWindowHours: body.maxPairingWindowHours ?? 16,
      isOvernight: body.isOvernight ?? false,
      isActive: body.isActive ?? true,
      name: body.shiftName ?? 'Ca Mới',
      createdAt: new Date().toISOString(),
    }
    shifts.push(newShift)
    return [201, makeResponse(newShift, 'Tạo ca làm việc thành công')]
  })

  mock.onPut(apiPath('\\/admin\\/shifts\\/(\\d+)')).reply((config) => {
    const id = Number(extractId(config.url, /\/admin\/shifts\/(\d+)/) ?? 1)
    const body = parseBody<UpdateShiftRequest>(config)
    const idx = shifts.findIndex((s) => s.id === id)
    if (idx >= 0) {
      shifts[idx] = {
        ...shifts[idx],
        ...body,
        name: body.shiftName ?? shifts[idx].name,
      }
      return [200, makeResponse(shifts[idx])]
    }
    return [200, makeResponse(shifts[0])]
  })

  mock.onPatch(apiPath('\\/admin\\/shifts\\/(\\d+)')).reply((config) => {
    const id = Number(extractId(config.url, /\/admin\/shifts\/(\d+)/) ?? 1)
    const body = parseBody<PatchShiftRequest>(config)
    const idx = shifts.findIndex((s) => s.id === id)
    if (idx >= 0) {
      shifts[idx] = {
        ...shifts[idx],
        ...body,
        name: body.shiftName ?? shifts[idx].name,
      }
      return [200, makeResponse(shifts[idx])]
    }
    return [200, makeResponse(shifts[0])]
  })

  mock.onPost(apiPath('\\/admin\\/employee-shifts\\/batch')).reply((config) => {
    const body = parseBody<{
      userIds?: number[]
      shiftId?: number
      effectiveFrom?: string
      effectiveTo?: string | null
    }>(config)
    const userIds = Array.isArray(body.userIds) ? body.userIds : []
    const shift = shifts.find((s) => s.id === body.shiftId) ?? shifts[0]
    const created: EmployeeShiftAssignment[] = userIds.map((uid) => {
      const emp = employees.find((e) => e.id === uid)
      const assignment: EmployeeShiftAssignment = {
        id: employeeShifts.length + 1,
        userId: uid,
        shiftId: shift.id,
        effectiveFrom: body.effectiveFrom ?? '2026-01-01',
        effectiveTo: body.effectiveTo ?? null,
        employeeId: uid,
        employeeCode: emp?.employeeCode ?? `NV-${uid}`,
        fullName: emp?.fullName ?? `Nhân viên #${uid}`,
        shiftCode: shift.shiftCode,
        shiftName: shift.shiftName,
        effectiveStartDate: body.effectiveFrom ?? '2026-01-01',
        effectiveEndDate: body.effectiveTo ?? null,
        createdAt: new Date().toISOString(),
      }
      employeeShifts.push(assignment)
      return assignment
    })
    return [201, makeResponse(created, 'Phân ca hàng loạt thành công')]
  })

  mock.onGet(apiPath('\\/admin\\/employee-shifts')).reply((config) => {
    const q = getQuery(config)
    let list = [...employeeShifts]
    if (q.userId) list = list.filter((es) => es.userId === Number(q.userId))
    if (q.shiftId) list = list.filter((es) => es.shiftId === Number(q.shiftId))
    if (q.siteId) {
      const siteUserIds = new Set(employees.filter((e) => e.siteId === Number(q.siteId)).map((e) => e.id))
      list = list.filter((es) => siteUserIds.has(es.userId))
    }
    const page = Number(q.page ?? 0)
    const size = Number(q.size ?? 20)
    return [200, makeResponse(makePageResponse(list, page, size))]
  })

  mock.onPost(apiPath('\\/admin\\/employee-shifts')).reply((config) => {
    const body = parseBody<{
      userId?: number
      shiftId?: number
      effectiveFrom?: string
      effectiveTo?: string | null
    }>(config)
    const uid = Number(body.userId ?? 1042)
    const emp = employees.find((e) => e.id === uid)
    const shift = shifts.find((s) => s.id === body.shiftId) ?? shifts[0]
    const assignment: EmployeeShiftAssignment = {
      id: employeeShifts.length + 1,
      userId: uid,
      shiftId: shift.id,
      effectiveFrom: body.effectiveFrom ?? '2026-01-01',
      effectiveTo: body.effectiveTo ?? null,
      employeeId: uid,
      employeeCode: emp?.employeeCode ?? `NV-${uid}`,
      fullName: emp?.fullName ?? `Nhân viên #${uid}`,
      shiftCode: shift.shiftCode,
      shiftName: shift.shiftName,
      effectiveStartDate: body.effectiveFrom ?? '2026-01-01',
      effectiveEndDate: body.effectiveTo ?? null,
      createdAt: new Date().toISOString(),
    }
    employeeShifts.push(assignment)
    return [201, makeResponse(assignment, 'Phân ca thành công')]
  })

  mock.onPatch(apiPath('\\/admin\\/employee-shifts\\/(\\d+)')).reply((config) => {
    const id = Number(extractId(config.url, /\/admin\/employee-shifts\/(\d+)/) ?? 1)
    const body = parseBody<{ effectiveTo?: string | null }>(config)
    const idx = employeeShifts.findIndex((es) => es.id === id)
    if (idx < 0) {
      return [
        404,
        {
          type: 'RESOURCE_NOT_FOUND',
          title: 'RESOURCE_NOT_FOUND',
          code: 'RESOURCE_NOT_FOUND',
          status: 404,
          detail: 'Không tìm thấy bản ghi phân ca.',
        },
      ]
    }
    const target = employeeShifts[idx]
    const nextEffectiveTo = body.effectiveTo ?? null
    if (nextEffectiveTo && nextEffectiveTo < target.effectiveFrom) {
      return [
        400,
        {
          type: 'VALIDATION_FAILED',
          title: 'VALIDATION_FAILED',
          code: 'VALIDATION_FAILED',
          status: 400,
          detail: 'Ngày kết thúc hiệu lực không được nhỏ hơn ngày bắt đầu.',
        },
      ]
    }
    const hasOverlap = employeeShifts.some((other) => {
      if (other.id === target.id || other.userId !== target.userId) return false
      const otherEnd = other.effectiveTo ?? '9999-12-31'
      const thisEnd = nextEffectiveTo ?? '9999-12-31'
      return target.effectiveFrom <= otherEnd && other.effectiveFrom <= thisEnd
    })
    if (hasOverlap) {
      return [
        409,
        {
          type: 'SHIFT_OVERLAPPING',
          title: 'SHIFT_OVERLAPPING',
          code: 'SHIFT_OVERLAPPING',
          status: 409,
          detail: 'Khoảng ngày hiệu lực bị chồng lấn với lịch phân ca khác.',
        },
      ]
    }
    const updated: EmployeeShiftAssignment = {
      ...target,
      effectiveTo: nextEffectiveTo,
      effectiveEndDate: nextEffectiveTo,
    }
    employeeShifts[idx] = updated
    return [200, makeResponse(updated, 'Cập nhật ngày kết thúc phân ca thành công')]
  })

  mock.onDelete(apiPath('\\/admin\\/employee-shifts\\/(\\d+)')).reply((config) => {
    const id = Number(extractId(config.url, /\/admin\/employee-shifts\/(\d+)/) ?? 1)
    const idx = employeeShifts.findIndex((es) => es.id === id)
    if (idx >= 0) employeeShifts.splice(idx, 1)
    return [204]
  })

  mock.onGet(apiPath('\\/admin\\/holidays')).reply((config) => {
    const q = getQuery(config)
    let list = [...holidays]
    if (q.year) list = list.filter((h) => h.holidayDate.startsWith(q.year))
    if (q.siteId) list = list.filter((h) => h.siteId === null || h.siteId === Number(q.siteId))
    return [200, makeResponse(list)]
  })

  mock.onPost(apiPath('\\/admin\\/holidays')).reply((config) => {
    const body = parseBody<HolidayRequest>(config)
    const created: Holiday = {
      id: holidays.length + 1,
      siteId: body.siteId ?? null,
      holidayDate: body.holidayDate ?? '2026-12-25',
      name: body.name ?? 'Ngày nghỉ lễ mới',
      isActive: body.isActive ?? true,
    }
    holidays.push(created)
    return [201, makeResponse(created)]
  })

  mock.onPut(apiPath('\\/admin\\/holidays\\/(\\d+)')).reply((config) => {
    const id = Number(extractId(config.url, /\/admin\/holidays\/(\d+)/) ?? 1)
    const body = parseBody<HolidayRequest>(config)
    const idx = holidays.findIndex((h) => h.id === id)
    if (idx >= 0) {
      holidays[idx] = { ...holidays[idx], ...body }
      return [200, makeResponse(holidays[idx])]
    }
    return [200, makeResponse(holidays[0])]
  })

  mock.onDelete(apiPath('\\/admin\\/holidays\\/(\\d+)')).reply((config) => {
    const id = Number(extractId(config.url, /\/admin\/holidays\/(\d+)/) ?? 1)
    const idx = holidays.findIndex((h) => h.id === id)
    if (idx >= 0) holidays.splice(idx, 1)
    return [204]
  })

  mock.onPatch(apiPath('\\/admin\\/leave-records\\/(\\d+)\\/cancel')).reply((config) => {
    const id = Number(extractId(config.url, /\/admin\/leave-records\/(\d+)\/cancel/) ?? 1)
    const idx = leaveRecords.findIndex((l) => l.id === id)
    if (idx >= 0) {
      leaveRecords[idx] = { ...leaveRecords[idx], status: 'CANCELLED' }
      return [200, makeResponse(leaveRecords[idx])]
    }
    return [200, makeResponse(leaveRecords[0])]
  })

  mock.onGet(apiPath('\\/admin\\/leave-records')).reply((config) => {
    const q = getQuery(config)
    let list = [...leaveRecords]
    if (q.userId) list = list.filter((l) => l.userId === Number(q.userId))
    if (q.fromDate) list = list.filter((l) => l.endDate >= q.fromDate)
    if (q.toDate) list = list.filter((l) => l.startDate <= q.toDate)
    const page = Number(q.page ?? 0)
    const size = Number(q.size ?? 20)
    return [200, makeResponse(makePageResponse(list, page, size))]
  })

  mock.onPost(apiPath('\\/admin\\/leave-records')).reply((config) => {
    const body = parseBody<CreateLeaveRecordRequest>(config)
    const created: LeaveRecord = {
      id: leaveRecords.length + 1,
      userId: body.userId ?? 1042,
      leaveType: body.leaveType ?? 'ANNUAL_LEAVE',
      startDate: body.startDate ?? '2026-10-25',
      endDate: body.endDate ?? '2026-10-26',
      note: body.note ?? null,
      status: 'ACTIVE',
      recordedBy: currentUser.id,
    }
    leaveRecords.push(created)
    return [201, makeResponse(created)]
  })

  // ---------------------------------------------------------------------------
  // 5. ATTENDANCE, EXCUSES, DLQ, PAYROLL & REPORTS (15 operations)
  // ---------------------------------------------------------------------------
  mock.onGet(apiPath('\\/admin\\/dashboard\\/summary')).reply((config) => {
    const q = getQuery(config)
    const summary: DashboardSummary = {
      date: q.date ?? new Date().toISOString().slice(0, 10),
      totalActiveEmployees: employees.filter((e) => e.employmentStatus === 'ACTIVE').length,
      checkedInCount: attendanceRecords.length,
      onTimeCount: attendanceRecords.filter((r) => r.status === 'ON_TIME').length,
      lateCount: attendanceRecords.filter((r) => r.status === 'LATE').length,
      absentCount: Math.max(
        0,
        employees.filter((e) => e.employmentStatus === 'ACTIVE').length - attendanceRecords.length
      ),
      onLeaveCount: leaveRecords.filter((l) => l.status === 'ACTIVE').length,
      incompleteCount: attendanceRecords.filter((r) => r.status === 'INCOMPLETE').length,
      openDlqCount: offlineConflicts.filter((c) => c.status === 'OPEN').length,
    }
    return [200, makeResponse(summary)]
  })

  mock.onGet(apiPath('\\/admin\\/attendance\\/(\\d+)\\/history')).reply((config) => {
    const id = Number(extractId(config.url, /\/admin\/attendance\/(\d+)\/history/) ?? 1001)
    const list = attendanceHistories.filter((h) => h.attendanceLogId === id)
    return [200, makeResponse(list)]
  })

  mock.onPatch(apiPath('\\/admin\\/attendance\\/(\\d+)')).reply((config) => {
    const id = Number(extractId(config.url, /\/admin\/attendance\/(\d+)/) ?? 0)
    const body = parseBody<UpdateAttendanceRequest>(config)
    const recIndex = attendanceRecords.findIndex((r) => r.id === id)
    if (recIndex >= 0) {
      const prev = attendanceRecords[recIndex]
      const updated: AttendanceLog = {
        ...prev,
        ...(body.punchTimestamp ? { punchTimestamp: body.punchTimestamp } : {}),
        ...(body.punchType ? { punchType: body.punchType } : {}),
        ...(body.status ? { status: body.status } : {}),
      }
      attendanceRecords[recIndex] = updated
      attendanceHistories.push({
        id: attendanceHistories.length + 1,
        attendanceLogId: id,
        originalTimestamp: prev.punchTimestamp,
        updatedTimestamp: updated.punchTimestamp,
        originalStatus: prev.status as AttendanceModificationHistory['originalStatus'],
        updatedStatus: updated.status as AttendanceModificationHistory['updatedStatus'],
        modifiedBy: currentUser.id,
        reason: body.reason ?? 'Điều chỉnh thủ công',
        modifiedAt: new Date().toISOString(),
      })
      return [200, makeResponse(updated, 'Điều chỉnh điểm danh thành công')]
    }
    return [200, makeResponse(attendanceRecords[0], 'Điều chỉnh điểm danh thành công')]
  })

  mock.onGet(apiPath('\\/admin\\/attendance')).reply((config) => {
    const q = getQuery(config)
    let list = [...attendanceRecords]
    if (q.siteId) list = list.filter((r) => r.siteId === Number(q.siteId))
    if (q.departmentId) list = list.filter((r) => r.departmentId === Number(q.departmentId))
    if (q.userId) list = list.filter((r) => r.userId === Number(q.userId))
    if (q.status) list = list.filter((r) => r.status === q.status)
    if (q.captureSource) list = list.filter((r) => r.captureSource === q.captureSource)
    if (q.fromDate) list = list.filter((r) => r.workDate >= q.fromDate)
    if (q.toDate) list = list.filter((r) => r.workDate <= q.toDate)
    const page = Number(q.page ?? 0)
    const size = Number(q.size ?? 20)
    return [200, makeResponse(makePageResponse(list, page, size))]
  })

  mock.onPost(apiPath('\\/admin\\/attendance')).reply((config) => {
    const body = parseBody<CreateManualAttendanceRequest>(config)
    const uid = Number(body.userId ?? 1042)
    const emp = employees.find((e) => e.id === uid)
    const ts = body.punchTimestamp ?? new Date().toISOString()
    const created: AttendanceLog = {
      id: 1000 + attendanceRecords.length + 1,
      userId: uid,
      employeeCode: emp?.employeeCode ?? `NV-${uid}`,
      fullName: emp?.fullName ?? `Nhân viên #${uid}`,
      siteId: emp?.siteId ?? 1,
      departmentId: emp?.departmentId ?? null,
      departmentName: emp?.departmentName ?? null,
      kioskId: null,
      captureSource: 'HR_MANUAL',
      punchType: body.punchType ?? 'CHECK_IN',
      punchTimestamp: ts,
      siteTimezone: 'Asia/Ho_Chi_Minh',
      workDate: ts.slice(0, 10),
      status: 'ON_TIME',
      lateMinutes: 0,
      overtimeMinutes: 0,
      isOfflineSync: false,
      department: emp?.departmentName ?? undefined,
      verificationMethod: 'HR_MANUAL',
    }
    attendanceRecords.unshift(created)
    return [201, makeResponse(created, 'Bổ sung chấm công thủ công thành công')]
  })

  mock.onPost(apiPath('\\/admin\\/excuse-requests\\/(\\d+)\\/approve')).reply((config) => {
    const id = Number(extractId(config.url, /\/admin\/excuse-requests\/(\d+)\/approve/) ?? 1)
    const idx = excuseRequests.findIndex((r) => r.id === id)
    if (idx >= 0) {
      excuseRequests[idx] = {
        ...excuseRequests[idx],
        status: 'APPROVED',
        decidedBy: currentUser.id,
        decidedById: currentUser.id,
        decidedByName: currentUser.fullName,
        decidedAt: new Date().toISOString(),
      }
      return [200, makeResponse(excuseRequests[idx], 'Duyệt đơn giải trình thành công')]
    }
    return [200, makeResponse(excuseRequests[0])]
  })

  mock.onPost(apiPath('\\/admin\\/excuse-requests\\/(\\d+)\\/reject')).reply((config) => {
    const id = Number(extractId(config.url, /\/admin\/excuse-requests\/(\d+)\/reject/) ?? 1)
    const body = parseBody<{ rejectionReason?: string }>(config)
    const idx = excuseRequests.findIndex((r) => r.id === id)
    if (idx >= 0) {
      excuseRequests[idx] = {
        ...excuseRequests[idx],
        status: 'REJECTED',
        decidedBy: currentUser.id,
        decidedById: currentUser.id,
        decidedByName: currentUser.fullName,
        decidedAt: new Date().toISOString(),
        rejectionReason: body.rejectionReason ?? 'Không đủ căn cứ chấp thuận',
      }
      return [200, makeResponse(excuseRequests[idx], 'Từ chối đơn giải trình thành công')]
    }
    return [200, makeResponse(excuseRequests[0])]
  })

  mock.onGet(apiPath('\\/admin\\/excuse-requests')).reply((config) => {
    const q = getQuery(config)
    let list = [...excuseRequests]
    if (q.status) list = list.filter((r) => r.status === q.status)
    const page = Number(q.page ?? 0)
    const size = Number(q.size ?? 20)
    return [200, makeResponse(makePageResponse(list, page, size))]
  })

  mock.onPost(apiPath('\\/admin\\/offline-sync-conflicts\\/(\\d+)\\/resolve')).reply((config) => {
    const id = Number(
      extractId(config.url, /\/admin\/offline-sync-conflicts\/(\d+)\/resolve/) ?? 1
    )
    const body = parseBody<ResolveConflictRequest>(config)
    const idx = offlineConflicts.findIndex((c) => c.id === id)
    if (idx >= 0) {
      offlineConflicts[idx] = {
        ...offlineConflicts[idx],
        status: body.resolution ?? 'RESOLVED_MANUAL',
        resolutionNote: body.resolutionNote ?? null,
        resolvedBy: currentUser.id,
        resolvedAt: new Date().toISOString(),
      }
      return [200, makeResponse(offlineConflicts[idx])]
    }
    return [200, makeResponse(offlineConflicts[0])]
  })

  mock.onGet(apiPath('\\/admin\\/offline-sync-conflicts')).reply((config) => {
    const q = getQuery(config)
    let list = [...offlineConflicts]
    if (q.status) list = list.filter((c) => c.status === q.status)
    if (q.kioskId) list = list.filter((c) => c.kioskId === q.kioskId)
    const page = Number(q.page ?? 0)
    const size = Number(q.size ?? 20)
    return [200, makeResponse(makePageResponse(list, page, size))]
  })

  mock.onPost(apiPath('\\/admin\\/payroll-periods\\/([^/]+)\\/lock')).reply((config) => {
    const period = extractId(config.url, /\/admin\/payroll-periods\/([^/]+)\/lock/) ?? '2026-10'
    const [year, month] = period.split('-').map(Number)
    const idx = payrollPeriods.findIndex((p) => p.periodYear === year && p.periodMonth === month)
    if (idx >= 0) {
      payrollPeriods[idx] = {
        ...payrollPeriods[idx],
        status: 'LOCKED',
        lockedBy: currentUser.id,
        lockedById: currentUser.id,
        lockedByName: currentUser.fullName,
        lockedAt: new Date().toISOString(),
      }
      return [200, makeResponse(payrollPeriods[idx], 'Chốt kỳ công thành công')]
    }
    return [200, makeResponse(payrollPeriods[0])]
  })

  mock.onPost(apiPath('\\/admin\\/payroll-periods\\/([^/]+)\\/unlock')).reply((config) => {
    const period = extractId(config.url, /\/admin\/payroll-periods\/([^/]+)\/unlock/) ?? '2026-09'
    const body = parseBody<{ unlockReason?: string }>(config)
    const [year, month] = period.split('-').map(Number)
    const idx = payrollPeriods.findIndex((p) => p.periodYear === year && p.periodMonth === month)
    if (idx >= 0) {
      payrollPeriods[idx] = {
        ...payrollPeriods[idx],
        status: 'OPEN',
        unlockedBy: currentUser.id,
        unlockedById: currentUser.id,
        unlockedByName: currentUser.fullName,
        unlockedAt: new Date().toISOString(),
        unlockReason: body.unlockReason ?? 'Mở khóa điều chỉnh bổ sung',
      }
      return [200, makeResponse(payrollPeriods[idx], 'Mở lại kỳ công thành công')]
    }
    return [200, makeResponse(payrollPeriods[0])]
  })

  mock.onGet(apiPath('\\/admin\\/payroll-periods\\/([^/]+)')).reply((config) => {
    const period = extractId(config.url, /\/admin\/payroll-periods\/([^/]+)/) ?? '2026-10'
    const [year, month] = period.split('-').map(Number)
    const found =
      payrollPeriods.find((p) => p.periodYear === year && p.periodMonth === month) ??
      payrollPeriods[0]
    return [200, makeResponse(found)]
  })

  mock.onGet(apiPath('\\/admin\\/payroll-periods')).reply((config) => {
    const q = getQuery(config)
    const list = q.year
      ? payrollPeriods.filter((p) => p.periodYear === Number(q.year))
      : [...payrollPeriods]
    return [200, makeResponse(list)]
  })

  mock.onGet(apiPath('\\/admin\\/reports\\/export')).reply(() => {
    const dummyBlob = new Blob(['mock,timesheet,report\n1,2,3'], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    })
    return [
      200,
      dummyBlob,
      { 'content-disposition': 'attachment; filename="attendance-report-dev.xlsx"' },
    ]
  })

  // ---------------------------------------------------------------------------
  // 6. ADMIN EMPLOYEES, ROLES, KIOSKS & AUDIT LOGS (14 operations)
  // ---------------------------------------------------------------------------
  mock.onGet(apiPath('\\/admin\\/employees\\/import\\/template')).reply((config) => {
    const q = getQuery(config)
    const format = q.format === 'csv' ? 'csv' : 'xlsx'
    const blob = new Blob(['employeeCode,fullName,email,siteCode,departmentCode,role\n'], {
      type:
        format === 'csv'
          ? 'text/csv;charset=utf-8'
          : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    })
    return [
      200,
      blob,
      { 'content-disposition': `attachment; filename="employee-import-template.${format}"` },
    ]
  })

  mock.onPost(apiPath('\\/admin\\/employees\\/import')).reply(() => {
    const res: BulkImportEmployeesResponse = {
      importedCount: 3,
      fileName: 'employees-import.xlsx',
      importedAt: new Date().toISOString(),
    }
    return [201, makeResponse(res, 'Nhập hàng loạt nhân sự thành công')]
  })

  mock.onPost(apiPath('\\/admin\\/employees\\/(\\d+)\\/credentials\\/reset')).reply((config) => {
    const userId = Number(
      extractId(config.url, /\/admin\/employees\/(\d+)\/credentials\/reset/) ?? 1
    )
    const body = parseBody<ResetCredentialsRequest>(config)
    const resetType = body.resetType ?? 'PASSWORD'
    const res: ResetCredentialsResponse = {
      userId,
      resetType,
      sessionsRevoked: true,
      passwordResetEmailQueued: resetType === 'PASSWORD' || resetType === 'BOTH',
    }
    return [200, makeResponse(res)]
  })

  mock.onPatch(apiPath('\\/admin\\/employees\\/(\\d+)\\/status')).reply((config) => {
    const id = Number(extractId(config.url, /\/admin\/employees\/(\d+)\/status/) ?? 1)
    const body = parseBody<UpdateEmploymentStatusRequest>(config)
    const idx = employees.findIndex((e) => e.id === id)
    if (idx >= 0) {
      const employmentStatus = body.employmentStatus ?? 'ACTIVE'
      employees[idx] = {
        ...employees[idx],
        employmentStatus,
        terminatedDate:
          employmentStatus === 'TERMINATED'
            ? (body.terminatedDate ?? new Date().toISOString().slice(0, 10))
            : null,
        status: employmentStatus,
      }
      return [200, makeResponse(employees[idx])]
    }
    return [200, makeResponse(employees[0])]
  })

  mock.onPut(apiPath('\\/admin\\/employees\\/(\\d+)')).reply((config) => {
    const id = Number(extractId(config.url, /\/admin\/employees\/(\d+)/) ?? 1)
    const body = parseBody<UpdateEmployeeRequest>(config)
    const idx = employees.findIndex((e) => e.id === id)
    if (idx >= 0) {
      const dept = departments.find((d) => d.id === body.departmentId)
      employees[idx] = {
        ...employees[idx],
        ...body,
        departmentName: dept?.departmentName ?? employees[idx].departmentName,
        department: dept?.departmentName ?? employees[idx].department,
      }
      return [200, makeResponse(employees[idx])]
    }
    return [200, makeResponse(employees[0])]
  })

  mock.onGet(apiPath('\\/admin\\/employees\\/(\\d+)')).reply((config) => {
    const id = Number(extractId(config.url, /\/admin\/employees\/(\d+)/) ?? 1)
    const emp = employees.find((e) => e.id === id) ?? employees[0]
    return [200, makeResponse(emp)]
  })

  mock.onGet(apiPath('\\/admin\\/employees')).reply((config) => {
    const q = getQuery(config)
    let list = [...employees]
    if (q.siteId) list = list.filter((e) => e.siteId === Number(q.siteId))
    if (q.departmentId) list = list.filter((e) => e.departmentId === Number(q.departmentId))
    if (q.employmentStatus) list = list.filter((e) => e.employmentStatus === q.employmentStatus)
    if (q.biometricStatus) list = list.filter((e) => e.biometricStatus === q.biometricStatus)
    if (q.role) list = list.filter((e) => e.role === q.role)
    if (q.search) {
      const kw = q.search.toLowerCase()
      list = list.filter(
        (e) =>
          e.fullName.toLowerCase().includes(kw) ||
          e.employeeCode.toLowerCase().includes(kw) ||
          e.email.toLowerCase().includes(kw)
      )
    }
    const page = Number(q.page ?? 0)
    const size = Number(q.size ?? 20)
    return [200, makeResponse(makePageResponse(list, page, size))]
  })

  mock.onPost(apiPath('\\/admin\\/employees')).reply((config) => {
    const body = parseBody<CreateEmployeeRequest>(config)
    const dept = departments.find((d) => d.id === body.departmentId)
    const generatedEmployeeCode = (() => {
      const explicit = body.employeeCode?.trim().toUpperCase()
      if (explicit) return explicit
      const deptSlug = extractDepartmentSlug(dept?.departmentName ?? '')
      const yearSuffix = new Date().getFullYear().toString().slice(-2)
      const existing = new Set(employees.map((e) => e.employeeCode.toUpperCase()))
      let seq = employees.length + 1
      let candidate = `EMP-${deptSlug}-${yearSuffix}${String(seq).padStart(4, '0')}`
      while (existing.has(candidate)) {
        seq += 1
        candidate = `EMP-${deptSlug}-${yearSuffix}${String(seq).padStart(4, '0')}`
      }
      return candidate
    })()
    const newEmp: EmployeeItem = {
      id: 1050 + employees.length,
      employeeCode: generatedEmployeeCode,
      fullName: body.fullName ?? 'Nhân viên mới',
      email: body.email ?? 'nv.new@fas.com',
      role: 'EMPLOYEE',
      siteId: body.siteId ?? 1,
      allowedSiteIds: body.allowedSiteIds ?? [body.siteId ?? 1],
      departmentId: body.departmentId ?? null,
      departmentName: dept?.departmentName ?? null,
      employmentStatus: 'ACTIVE',
      biometricStatus: 'NOT_CONSENTED',
      terminatedDate: null,
      pinLockedUntil: null,
      status: 'ACTIVE',
      department: dept?.departmentName ?? undefined,
      hasBiometric: false,
      hasPin: false,
      createdAt: new Date().toISOString(),
    }
    employees.push(newEmp)
    return [201, makeResponse(newEmp, 'Tạo hồ sơ nhân sự thành công')]
  })

  mock.onPatch(apiPath('\\/admin\\/users\\/(\\d+)\\/role')).reply((config) => {
    const id = Number(extractId(config.url, /\/admin\/users\/(\d+)\/role/) ?? 1)
    const body = parseBody<{ role?: UserRole }>(config)
    const newRole: UserRole = body.role ?? 'EMPLOYEE'
    const idx = employees.findIndex((e) => e.id === id)
    if (idx >= 0) {
      employees[idx] = { ...employees[idx], role: newRole }
      return [200, makeResponse(employees[idx], 'Cập nhật vai trò người dùng thành công')]
    }
    return [200, makeResponse({ ...employees[0], id, role: newRole })]
  })

  mock.onPost(apiPath('\\/admin\\/kiosks\\/([^/]+)\\/rotate-secret')).reply((config) => {
    const kioskId = extractId(config.url, /\/admin\/kiosks\/([^/]+)\/rotate-secret/) ?? 'KIOSK-HN-01'
    const kiosk = kiosks.find((k) => k.id === kioskId) ?? kiosks[0]
    const res: RegisterKioskResponse = {
      kiosk,
      kioskSecret: `kiosk-rotated-secret-${Date.now()}`,
    }
    return [200, makeResponse(res)]
  })

  mock.onPut(apiPath('\\/admin\\/kiosks\\/([^/]+)')).reply((config) => {
    const kioskId = extractId(config.url, /\/admin\/kiosks\/([^/]+)/) ?? 'KIOSK-HN-01'
    const body = parseBody<KioskUpdateRequest>(config)
    const idx = kiosks.findIndex((k) => k.id === kioskId)
    if (idx >= 0) {
      const nextActive = body.isActive ?? kiosks[idx].isActive
      const nextStatus = computeKioskStatus(nextActive, kiosks[idx].lastPingAt)
      kiosks[idx] = {
        ...kiosks[idx],
        ...body,
        status: nextStatus,
        isOnline: nextStatus === 'ACTIVE_ONLINE',
      }
      return [200, makeResponse(kiosks[idx])]
    }
    return [200, makeResponse(kiosks[0])]
  })

  mock.onGet(apiPath('\\/admin\\/kiosks')).reply((config) => {
    const q = getQuery(config)
    let list = [...kiosks]
    if (q.siteId) list = list.filter((k) => k.siteId === Number(q.siteId))
    if (q.status) list = list.filter((k) => k.status === q.status)
    return [200, makeResponse(list)]
  })

  mock.onPost(apiPath('\\/admin\\/kiosks')).reply((config) => {
    const body = parseBody<RegisterKioskRequest>(config)
    const site = sites.find((s) => s.id === body.siteId)
    const explicitId = body.id?.trim().toUpperCase()
    if (explicitId && kiosks.some((k) => k.id === explicitId)) {
      return [
        409,
        {
          type: 'CONFLICT',
          title: 'CONFLICT',
          code: 'CONFLICT',
          status: 409,
          detail: `Mã trạm Kiosk ${explicitId} đã tồn tại trong hệ thống.`,
        },
      ]
    }
    const newId =
      explicitId ||
      (() => {
        const base = previewKioskId(body.locationName ?? '')
        const existing = new Set(kiosks.map((k) => k.id.toUpperCase()))
        if (!existing.has(base)) return base
        const prefix = /-\d+$/.test(base) ? base.replace(/-\d+$/, '') : base
        let seq = /-\d+$/.test(base) ? 1 : 2
        let candidate = `${prefix}-${String(seq).padStart(2, '0')}`
        while (existing.has(candidate)) {
          seq += 1
          candidate = `${prefix}-${String(seq).padStart(2, '0')}`
        }
        return candidate
      })()
    const newKiosk: KioskItem = {
      id: newId,
      siteId: body.siteId ?? 1,
      siteName: site?.siteName ?? 'Trụ sở Hà Nội',
      locationName: body.locationName ?? 'Trạm chấm công Mới',
      isActive: true,
      status: 'ACTIVE_OFFLINE',
      lastPingAt: null,
      offlineCacheTtlHours: body.offlineCacheTtlHours ?? 24,
      dlqCount: 0,
      kioskId: newId,
      name: body.locationName ?? 'Trạm chấm công Mới',
      location: body.locationName ?? 'Trạm chấm công Mới',
      isOnline: false,
    }
    kiosks.push(newKiosk)
    const res: RegisterKioskResponse = {
      kiosk: newKiosk,
      kioskSecret: `kiosk-token-uuid-${Date.now()}`,
    }
    return [201, makeResponse(res, 'Đăng ký trạm Kiosk thành công')]
  })

  mock.onGet(apiPath('\\/admin\\/audit-logs')).reply((config) => {
    const q = getQuery(config)
    let list = [...auditLogs]
    if (q.action) list = list.filter((l) => l.action === q.action)
    if (q.entityType) list = list.filter((l) => l.entityType === q.entityType)
    const page = Number(q.page ?? 0)
    const size = Number(q.size ?? 20)
    return [200, makeResponse(makePageResponse(list, page, size))]
  })

  // ---------------------------------------------------------------------------
  // 7. DPO COMPLIANCE (6 operations)
  // ---------------------------------------------------------------------------
  mock.onGet(apiPath('\\/dpo\\/consents')).reply((config) => {
    const q = getQuery(config)
    const page = Number(q.page ?? 0)
    const size = Number(q.size ?? 20)
    return [200, makeResponse(makePageResponse(dpoConsents, page, size))]
  })

  mock.onGet(apiPath('\\/dpo\\/retention-schedule')).reply((config) => {
    const q = getQuery(config)
    const page = Number(q.page ?? 0)
    const size = Number(q.size ?? 20)
    return [200, makeResponse(makePageResponse(retentionSchedule, page, size))]
  })

  mock.onGet(apiPath('\\/dpo\\/consent-withdrawals')).reply((config) => {
    const q = getQuery(config)
    const list =
      q.pendingOnly === 'true'
        ? dpoWithdrawals.filter((w) => !w.processedAt)
        : [...dpoWithdrawals]
    const page = Number(q.page ?? 0)
    const size = Number(q.size ?? 20)
    return [200, makeResponse(makePageResponse(list, page, size))]
  })

  mock.onPatch(apiPath('\\/dpo\\/data-requests\\/(\\d+)')).reply((config) => {
    const id = Number(extractId(config.url, /\/dpo\/data-requests\/(\d+)/) ?? 1)
    const body = parseBody<UpdateDataSubjectRequest>(config)
    const idx = dataRequests.findIndex((r) => r.id === id)
    if (idx >= 0) {
      const nowIso = new Date().toISOString()
      dataRequests[idx] = {
        ...dataRequests[idx],
        status: body.status ?? 'FULFILLED',
        reviewNote: body.reviewNote ?? body.response ?? dataRequests[idx].reviewNote ?? null,
        handledBy: 3,
        respondedAt: nowIso,
        updatedAt: nowIso,
      }
      return [200, makeResponse(dataRequests[idx])]
    }
    return [200, makeResponse(dataRequests[0])]
  })

  mock.onGet(apiPath('\\/dpo\\/data-requests')).reply((config) => {
    const q = getQuery(config)
    let list = [...dataRequests]
    if (q.status) list = list.filter((r) => r.status === q.status)
    if (q.requestType) list = list.filter((r) => r.requestType === q.requestType)
    if (q.overdueOnly === 'true') list = list.filter((r) => Boolean(r.isOverdue))
    const page = Number(q.page ?? 0)
    const size = Number(q.size ?? 20)
    return [200, makeResponse(makePageResponse(list, page, size))]
  })

  mock.onGet(apiPath('\\/dpo\\/audit-logs')).reply((config) => {
    const q = getQuery(config)
    const list = q.action ? auditLogs.filter((l) => l.action === q.action) : [...auditLogs]
    const page = Number(q.page ?? 0)
    const size = Number(q.size ?? 20)
    return [200, makeResponse(makePageResponse(list, page, size))]
  })

  if (typeof console !== 'undefined' && console.info) {
    console.info('[DevMockServer] FAS Web Portal dev mock server loaded (81 Web OpenAPI paths).')
  }

  return mock
}
