/**
 * Fixtures cho Quyền Chủ thể Dữ liệu (DSR), Nhật ký Kiểm toán & Tuân thủ DPO
 * (openapi.yaml, FR-08, FR-09, FR-10, FR-21).
 */

import type {
  ApiResponse,
  AuditLogItem,
  DataSubjectRequestItem,
  DpoConsentAuditItem,
  DpoConsentWithdrawalItem,
  PaginatedResult,
  RetentionScheduleItem,
} from '@/types'

export const mockDataSubjectRequests: DataSubjectRequestItem[] = [
  {
    id: 1,
    userId: 1042,
    employeeCode: 'NV-1042',
    fullName: 'Ngô Văn Dũng',
    requestType: 'ACCESS',
    description: 'Yêu cầu trích xuất toàn bộ dữ liệu điểm danh tháng 09/2026.',
    status: 'FULFILLED',
    dueAt: '2026-10-31T08:30:00.000+07:00',
    isOverdue: false,
    reviewNote: 'Đã gửi file trích xuất dữ liệu qua email cá nhân.',
    handledBy: 102,
    respondedAt: '2026-10-02T14:15:00.000+07:00',
    createdAt: '2026-10-01T08:30:00.000+07:00',
    updatedAt: '2026-10-02T14:15:00.000+07:00',
    employeeId: 1042,
    details: 'Yêu cầu trích xuất toàn bộ dữ liệu điểm danh tháng 09/2026.',
    submittedAt: '2026-10-01T08:30:00.000+07:00',
    handledAt: '2026-10-02T14:15:00.000+07:00',
    adminNote: 'Đã gửi file trích xuất dữ liệu qua email cá nhân.',
  },
  {
    id: 2,
    userId: 1042,
    employeeCode: 'NV-1042',
    fullName: 'Ngô Văn Dũng',
    requestType: 'CORRECTION',
    description: 'Đính chính sai sót thông tin số điện thoại liên hệ khẩn cấp.',
    status: 'IN_PROGRESS',
    dueAt: '2026-11-09T10:00:00.000+07:00',
    isOverdue: false,
    reviewNote: 'Đang xác minh giấy tờ tùy thân.',
    handledBy: 102,
    respondedAt: null,
    createdAt: '2026-10-10T10:00:00.000+07:00',
    updatedAt: '2026-10-11T09:00:00.000+07:00',
    employeeId: 1042,
    details: 'Đính chính sai sót thông tin số điện thoại liên hệ khẩn cấp.',
    submittedAt: '2026-10-10T10:00:00.000+07:00',
    handledAt: null,
    adminNote: 'Đang xác minh giấy tờ tùy thân.',
  },
  {
    id: 3,
    userId: 1045,
    employeeCode: 'NV-1045',
    fullName: 'Lê Thị Thu',
    requestType: 'ERASURE',
    description: 'Yêu cầu xóa toàn bộ dữ liệu sinh trắc học theo Nghị định 356/2025/NĐ-CP.',
    status: 'RECEIVED',
    dueAt: '2026-10-21T09:00:00.000+07:00',
    isOverdue: false,
    reviewNote: null,
    handledBy: null,
    respondedAt: null,
    createdAt: '2026-10-14T09:00:00.000+07:00',
    updatedAt: '2026-10-14T09:00:00.000+07:00',
    employeeId: 1045,
    details: 'Yêu cầu xóa toàn bộ dữ liệu sinh trắc học theo Nghị định 356/2025/NĐ-CP.',
    submittedAt: '2026-10-14T09:00:00.000+07:00',
    handledAt: null,
    adminNote: null,
  },
]

export const mockDataSubjectRequestsPageResponse: ApiResponse<
  PaginatedResult<DataSubjectRequestItem>
> = {
  success: true,
  code: 'OK',
  message: 'Lấy danh sách yêu cầu dữ liệu thành công',
  data: {
    content: mockDataSubjectRequests,
    page: 0,
    size: 20,
    totalElements: mockDataSubjectRequests.length,
    totalPages: 1,
    first: true,
    last: true,
  },
  timestamp: '2026-10-14T10:00:00.000+07:00',
}

export const mockDataSubjectRequestsResponse: ApiResponse<DataSubjectRequestItem[]> = {
  success: true,
  code: 'OK',
  message: 'Lấy danh sách yêu cầu dữ liệu thành công',
  data: mockDataSubjectRequests,
  timestamp: '2026-10-14T10:00:00.000+07:00',
}

export const mockCreateDataSubjectRequestSuccess: ApiResponse<DataSubjectRequestItem> = {
  success: true,
  code: 'CREATED',
  message: 'Yêu cầu về quyền dữ liệu cá nhân đã được gửi đến DPO thành công',
  data: {
    id: 4,
    userId: 1042,
    employeeCode: 'NV-1042',
    fullName: 'Ngô Văn Dũng',
    requestType: 'ACCESS',
    description: 'Yêu cầu xuất tệp dữ liệu cá nhân theo định dạng JSON.',
    status: 'RECEIVED',
    dueAt: '2026-11-13T15:00:00.000+07:00',
    isOverdue: false,
    reviewNote: null,
    handledBy: null,
    respondedAt: null,
    createdAt: '2026-10-14T15:00:00.000+07:00',
    updatedAt: '2026-10-14T15:00:00.000+07:00',
    employeeId: 1042,
    details: 'Yêu cầu xuất tệp dữ liệu cá nhân theo định dạng JSON.',
    submittedAt: '2026-10-14T15:00:00.000+07:00',
    handledAt: null,
    adminNote: null,
  },
  timestamp: '2026-10-14T15:00:00.000+07:00',
}

export const mockCreatedDataSubjectRequest: DataSubjectRequestItem =
  mockCreateDataSubjectRequestSuccess.data

export const mockAuditLogList: AuditLogItem[] = [
  {
    id: 1,
    actorId: 1,
    actorEmail: 'admin@company.com',
    action: 'KIOSK_REGISTERED',
    entityType: 'KIOSK',
    entityId: 'KIOSK-HN-01',
    beforeState: null,
    afterState: { locationName: 'Trạm Kiosk Sảnh Chính Tầng 1', siteId: 1 },
    ipAddress: '192.168.1.50',
    isFallbackOverride: false,
    createdAt: '2026-10-14T08:00:00.000+07:00',
    targetResource: 'KIOSK-HN-01',
    oldValues: null,
    newValues: { locationName: 'Trạm Kiosk Sảnh Chính Tầng 1', siteId: 1 },
  },
  {
    id: 2,
    actorId: 1042,
    actorEmail: 'dung.nv@company.com',
    action: 'CONSENT_SIGNED',
    entityType: 'USER',
    entityId: '1042',
    beforeState: { biometricStatus: 'NOT_CONSENTED' },
    afterState: { biometricStatus: 'CONSENTED_PENDING_ENROLL', consentVersion: 'v1.0-2026' },
    ipAddress: '192.168.1.100',
    isFallbackOverride: false,
    createdAt: '2026-10-14T08:15:00.000+07:00',
    targetResource: 'USER:1042',
    oldValues: { biometricStatus: 'NOT_CONSENTED' },
    newValues: { biometricStatus: 'CONSENTED_PENDING_ENROLL', consentVersion: 'v1.0-2026' },
  },
  {
    id: 3,
    actorId: 1045,
    actorEmail: 'thu.lt@company.com',
    action: 'CONSENT_WITHDRAWN',
    entityType: 'CONSENT_WITHDRAWAL',
    entityId: '1045',
    beforeState: { biometricStatus: 'ENROLLED' },
    afterState: {
      biometricStatus: 'WITHDRAWN',
      biometricDisposalDueAt: '2026-10-21T09:00:00.000+07:00',
    },
    ipAddress: '192.168.1.105',
    isFallbackOverride: false,
    createdAt: '2026-10-14T09:00:00.000+07:00',
    targetResource: 'CONSENT_WITHDRAWAL:1045',
    oldValues: { biometricStatus: 'ENROLLED' },
    newValues: {
      biometricStatus: 'WITHDRAWN',
      biometricDisposalDueAt: '2026-10-21T09:00:00.000+07:00',
    },
  },
]

export const mockAuditLogsPaginatedResponse: PaginatedResult<AuditLogItem> = {
  content: mockAuditLogList,
  page: 0,
  size: 10,
  totalElements: 3,
  totalPages: 1,
  first: true,
  last: true,
}

export const mockDpoConsentList: DpoConsentAuditItem[] = [
  {
    id: 1,
    userId: 1042,
    employeeCode: 'NV-1042',
    fullName: 'Ngô Văn Dũng',
    sessionPurpose: 'INITIAL_ENROLL',
    consentVersion: 'v1.0-2026',
    consentSignedAt: '2026-10-14T08:15:00.000+07:00',
    clientIp: '192.168.1.100',
    employeeId: 1042,
    agreedAt: '2026-10-14T08:15:00.000+07:00',
    ipAddress: '192.168.1.100',
    status: 'ACTIVE',
  },
  {
    id: 2,
    userId: 1045,
    employeeCode: 'NV-1045',
    fullName: 'Lê Thị Thu',
    sessionPurpose: 'RE_ENROLL',
    consentVersion: 'v1.0-2026',
    consentSignedAt: '2026-10-10T14:20:00.000+07:00',
    clientIp: '192.168.1.105',
    employeeId: 1045,
    agreedAt: '2026-10-10T14:20:00.000+07:00',
    ipAddress: '192.168.1.105',
    status: 'WITHDRAWN',
  },
]

export const mockDpoConsentsPaginatedResponse: PaginatedResult<DpoConsentAuditItem> = {
  content: mockDpoConsentList,
  page: 0,
  size: 20,
  totalElements: mockDpoConsentList.length,
  totalPages: 1,
  first: true,
  last: true,
}

export const mockDpoConsentWithdrawalList: DpoConsentWithdrawalItem[] = [
  {
    id: 1,
    userId: 1042,
    employeeCode: 'NV-1042',
    fullName: 'Ngô Văn Dũng',
    withdrawnAt: '2026-10-14T09:00:00.000+07:00',
    biometricDisposalDueAt: '2026-10-21T09:00:00.000+07:00',
    processedAt: null,
    employeeId: 1042,
    status: 'PENDING_DISPOSAL',
    reason: 'Rút cam kết và chuyển sang chấm công bằng mã PIN',
  },
  {
    id: 2,
    userId: 1045,
    employeeCode: 'NV-1045',
    fullName: 'Lê Thị Thu',
    withdrawnAt: '2026-10-01T10:00:00.000+07:00',
    biometricDisposalDueAt: '2026-10-08T10:00:00.000+07:00',
    processedAt: '2026-10-07T16:00:00.000+07:00',
    employeeId: 1045,
    status: 'DISPOSED',
    reason: 'Nghỉ việc theo nguyện vọng cá nhân',
  },
]

export const mockDpoConsentWithdrawalsPaginatedResponse: PaginatedResult<DpoConsentWithdrawalItem> =
  {
    content: mockDpoConsentWithdrawalList,
    page: 0,
    size: 20,
    totalElements: mockDpoConsentWithdrawalList.length,
    totalPages: 1,
    first: true,
    last: true,
  }

export const mockRetentionScheduleList: RetentionScheduleItem[] = [
  {
    userId: 1044,
    employeeCode: 'NV-1044',
    fullName: 'Phạm Văn Cường',
    terminatedDate: '2026-10-10',
    purgeDueDate: '2026-10-30',
    pendingPurgeTemplatesCount: 3,
    id: 1044,
    employeeId: 1044,
    resignedAt: '2026-10-10',
    scheduledDestructionDate: '2026-10-30',
    actualDestructionDate: null,
    status: 'SCHEDULED',
  },
  {
    userId: 1020,
    employeeCode: 'NV-1020',
    fullName: 'Lê Văn C',
    terminatedDate: '2026-09-15',
    purgeDueDate: '2026-10-05',
    pendingPurgeTemplatesCount: 0,
    id: 1020,
    employeeId: 1020,
    resignedAt: '2026-09-15',
    scheduledDestructionDate: '2026-10-05',
    actualDestructionDate: '2026-10-05T02:00:00.000+07:00',
    status: 'COMPLETED',
  },
]

export const mockRetentionSchedulePaginatedResponse: PaginatedResult<RetentionScheduleItem> = {
  content: mockRetentionScheduleList,
  page: 0,
  size: 20,
  totalElements: mockRetentionScheduleList.length,
  totalPages: 1,
  first: true,
  last: true,
}
