/**
 * Fixtures cho Tổ chức (Site, Department), Ca & Phân ca, Lễ & Nghỉ phép,
 * Giải trình công, DLQ, Kỳ công & PIN (openapi.yaml, FR-04, FR-05, FR-11, FR-12, FR-15, FR-17).
 */

import type {
  ApiResponse,
  DepartmentItem,
  EmployeeShiftAssignment,
  ExcuseRequestItem,
  Holiday,
  LeaveRecord,
  OfflineSyncConflict,
  PaginatedResult,
  PayrollPeriodResponse,
  ShiftItem,
  SiteItem,
} from '@/types'
import type { EmployeePinStatus } from '@/services/credentialService'

export const mockSiteList: SiteItem[] = [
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

export const mockDepartmentList: DepartmentItem[] = [
  { id: 1, departmentCode: 'BOD', departmentName: 'Ban Giám Đốc', siteId: 1, isActive: true },
  { id: 2, departmentCode: 'HR', departmentName: 'Phòng Nhân sự', siteId: 1, isActive: true },
  { id: 3, departmentCode: 'DPO', departmentName: 'Ban Pháp Chế & DPO', siteId: 1, isActive: true },
  { id: 4, departmentCode: 'ENG', departmentName: 'Phòng Kỹ thuật', siteId: 1, isActive: true },
  { id: 5, departmentCode: 'ACC', departmentName: 'Phòng Kế toán', siteId: 1, isActive: true },
  { id: 6, departmentCode: 'SALES', departmentName: 'Phòng Kinh doanh', siteId: 2, isActive: true },
]

export const mockShiftList: ShiftItem[] = [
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
    shiftCode: 'CA_DEM',
    shiftName: 'Ca Đêm',
    startTime: '22:00:00',
    endTime: '06:30:00',
    workingDays: ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'],
    gracePeriodMinutes: 10,
    maxPairingWindowHours: 14,
    isOvernight: true,
    isActive: true,
    name: 'Ca Đêm',
    createdAt: '2026-01-15T00:00:00+07:00',
  },
]

export const mockEmployeeShiftAssignments: EmployeeShiftAssignment[] = [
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
]

export const mockEmployeeShiftsPageResponse: ApiResponse<
  PaginatedResult<EmployeeShiftAssignment>
> = {
  success: true,
  code: 'OK',
  message: 'Thành công',
  data: {
    content: mockEmployeeShiftAssignments,
    page: 0,
    size: 20,
    totalElements: mockEmployeeShiftAssignments.length,
    totalPages: 1,
    first: true,
    last: true,
  },
  timestamp: '2026-10-14T10:00:00.000+07:00',
}

export const mockHolidayList: Holiday[] = [
  {
    id: 1,
    siteId: null,
    holidayDate: '2026-09-02',
    name: 'Quốc khánh 2/9',
    isActive: true,
  },
  {
    id: 2,
    siteId: 1,
    holidayDate: '2026-10-10',
    name: 'Ngày Giải phóng Thủ đô',
    isActive: true,
  },
]

export const mockLeaveRecords: LeaveRecord[] = [
  {
    id: 1,
    userId: 1042,
    leaveType: 'ANNUAL_LEAVE',
    startDate: '2026-10-20',
    endDate: '2026-10-21',
    note: 'Nghỉ phép năm đã duyệt',
    status: 'ACTIVE',
    recordedBy: 101,
  },
]

export const mockLeaveRecordsPageResponse: ApiResponse<PaginatedResult<LeaveRecord>> = {
  success: true,
  code: 'OK',
  message: 'Thành công',
  data: {
    content: mockLeaveRecords,
    page: 0,
    size: 20,
    totalElements: mockLeaveRecords.length,
    totalPages: 1,
    first: true,
    last: true,
  },
  timestamp: '2026-10-14T10:00:00.000+07:00',
}

export const mockExcuseRequests: ExcuseRequestItem[] = [
  {
    id: 1,
    userId: 1043,
    employeeCode: 'NV-1043',
    fullName: 'Lê Thị Mai',
    excuseType: 'ADJUST_PUNCH',
    attendanceLogId: 98230,
    targetDate: '2026-10-13',
    punchType: 'CHECK_IN',
    requestedPunchTimestamp: '2026-10-13T08:15:00+07:00',
    reason: 'Sự cố mạng tại cổng Kiosk khiến thiết bị xác thực chậm.',
    status: 'PENDING',
    rejectionReason: null,
    decidedBy: null,
    decidedAt: null,
    createdAt: '2026-10-13T08:45:00+07:00',
    decidedById: null,
    decidedByName: null,
    originalPunchTimestamp: '2026-10-13T08:35:12+07:00',
    updatedAt: '2026-10-13T08:45:00+07:00',
  },
  {
    id: 2,
    userId: 1042,
    employeeCode: 'NV-1042',
    fullName: 'Ngô Văn Dũng',
    excuseType: 'MISSING_PUNCH',
    attendanceLogId: null,
    targetDate: '2026-10-12',
    punchType: 'CHECK_OUT',
    requestedPunchTimestamp: '2026-10-12T17:35:00+07:00',
    reason: 'Kiosk bảo trì định kỳ cuối ngày nên không quét được lượt ra.',
    status: 'APPROVED',
    rejectionReason: null,
    decidedBy: 101,
    decidedAt: '2026-10-13T09:00:00+07:00',
    createdAt: '2026-10-12T18:00:00+07:00',
    decidedById: 101,
    decidedByName: 'Nguyễn Quản Trị Nhân Sự',
    originalPunchTimestamp: null,
    updatedAt: '2026-10-13T09:00:00+07:00',
  },
]

export const mockExcuseRequestsPageResponse: ApiResponse<PaginatedResult<ExcuseRequestItem>> = {
  success: true,
  code: 'OK',
  message: 'Thành công',
  data: {
    content: mockExcuseRequests,
    page: 0,
    size: 20,
    totalElements: mockExcuseRequests.length,
    totalPages: 1,
    first: true,
    last: true,
  },
  timestamp: '2026-10-14T10:00:00.000+07:00',
}

export const mockOfflineSyncConflicts: OfflineSyncConflict[] = [
  {
    id: 1,
    kioskId: 'KIOSK-HN-02',
    localRecordId: 'loc-uuid-001',
    userId: 1042,
    employeeCode: 'NV-1042',
    fullName: 'Ngô Văn Dũng',
    punchTimestamp: '2026-10-13T08:31:00+07:00',
    captureSource: 'KIOSK_FACE',
    failureCode: 'PERIOD_LOCKED',
    failureDetail: 'Bản ghi ngoại tuyến đồng bộ trễ sau khi kỳ công đã tạm khóa.',
    status: 'OPEN',
    resolvedBy: null,
    resolvedAt: null,
    resolutionNote: null,
    createdAt: '2026-10-13T09:05:00+07:00',
  },
]

export const mockOfflineSyncConflictsPageResponse: ApiResponse<
  PaginatedResult<OfflineSyncConflict>
> = {
  success: true,
  code: 'OK',
  message: 'Thành công',
  data: {
    content: mockOfflineSyncConflicts,
    page: 0,
    size: 20,
    totalElements: mockOfflineSyncConflicts.length,
    totalPages: 1,
    first: true,
    last: true,
  },
  timestamp: '2026-10-14T10:00:00.000+07:00',
}

export const mockPayrollPeriods: PayrollPeriodResponse[] = [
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
]

export const mockPinStatus: EmployeePinStatus = {
  hasPin: true,
  pinConfigured: true,
  isLocked: false,
  pinLockedUntil: null,
  pinUpdatedAt: '2026-10-01T08:30:00+07:00',
}
