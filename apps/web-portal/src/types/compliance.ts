/**
 * Hợp đồng dữ liệu Quyền Chủ thể Dữ liệu (DSR), Kiểm toán & Tuân thủ NĐ 356/2025/NĐ-CP
 * (openapi.yaml, FR-08, FR-09, FR-10, FR-21).
 */

export interface WithdrawConsentRequest {
  reason?: string
}

export interface WithdrawConsentResponse {
  readonly id?: number
  readonly userId?: number
  readonly employeeCode?: string
  readonly withdrawnAt: string
  readonly retentionDeadline?: string
  readonly biometricDisposalDueAt: string // Hạn tiêu hủy 7 ngày theo NĐ 356/2025/NĐ-CP
  readonly processedAt?: string | null
  readonly createdAt?: string
  readonly clientIp?: string
  readonly status?: 'PENDING_DISPOSAL' | 'DISPOSED' | 'CANCELLED' | string
  readonly message?: string
  readonly reason?: string
}

export type DataSubjectRequestType = 'ACCESS' | 'CORRECTION' | 'ERASURE'
export type DataRequestType = DataSubjectRequestType

export type DataSubjectRequestStatus = 'RECEIVED' | 'IN_PROGRESS' | 'FULFILLED' | 'REJECTED'
export type DataRequestStatus = DataSubjectRequestStatus

export interface DataSubjectRequestItem {
  readonly id: number
  readonly userId: number
  readonly employeeCode?: string
  readonly fullName?: string
  readonly requestType: DataSubjectRequestType
  readonly description: string
  readonly status: DataSubjectRequestStatus
  readonly dueAt: string
  readonly isOverdue?: boolean
  readonly reviewNote?: string | null
  readonly handledBy?: number | string | null
  readonly respondedAt?: string | null
  readonly createdAt: string
  readonly updatedAt?: string
  /** @deprecated Alias tương thích tạm thời tới Wave 2/3 */
  readonly employeeId?: number
  /** @deprecated Alias tương thích tạm thời tới Wave 2/3 */
  readonly detail?: string
  /** @deprecated Alias tương thích tạm thời tới Wave 2/3 */
  readonly details?: string
  /** @deprecated Alias tương thích tạm thời tới Wave 2/3 */
  readonly reason?: string
  /** @deprecated Alias tương thích tạm thời tới Wave 2/3 */
  readonly submittedAt?: string
  /** @deprecated Alias tương thích tạm thời tới Wave 2/3 */
  readonly requestedAt?: string
  /** @deprecated Alias tương thích tạm thời tới Wave 2/3 */
  readonly handledAt?: string | null
  /** @deprecated Alias tương thích tạm thời tới Wave 2/3 */
  readonly completedAt?: string | null
  /** @deprecated Alias tương thích tạm thời tới Wave 2/3 */
  readonly handledByName?: string | null
  /** @deprecated Alias tương thích tạm thời tới Wave 2/3 */
  readonly adminNote?: string | null
  /** @deprecated Alias tương thích tạm thời tới Wave 2/3 */
  readonly response?: string | null
  /** @deprecated Alias tương thích tạm thời tới Wave 2/3 */
  readonly responseSummary?: string | null
}

export interface CreateDataSubjectRequest {
  requestType: DataSubjectRequestType
  description: string
  /** @deprecated Alias tương thích tạm thời tới Wave 2/3 */
  detail?: string
  /** @deprecated Alias tương thích tạm thời tới Wave 2/3 */
  details?: string
}

export interface UpdateDataSubjectRequest {
  status: DataSubjectRequestStatus
  reviewNote?: string
  /** @deprecated Alias tương thích tạm thời tới Wave 2/3 */
  response?: string
  /** @deprecated Alias tương thích tạm thời tới Wave 2/3 */
  adminNote?: string
}

export interface AuditLogItem {
  readonly id: number
  readonly actorId?: number | null
  readonly actorEmail?: string | null
  readonly action: string
  readonly entityType: string
  readonly entityId?: string | null
  readonly beforeState?: Record<string, unknown> | null
  readonly afterState?: Record<string, unknown> | null
  readonly ipAddress?: string | null
  readonly isFallbackOverride: boolean
  readonly createdAt: string
  /** @deprecated Alias tương thích tạm thời tới Wave 2/3 */
  readonly actor?: string
  /** @deprecated Alias tương thích tạm thời tới Wave 2/3 */
  readonly actorUsername?: string
  /** @deprecated Alias tương thích tạm thời tới Wave 2/3 */
  readonly targetResource?: string
  /** @deprecated Alias tương thích tạm thời tới Wave 2/3 */
  readonly target?: string
  /** @deprecated Alias tương thích tạm thời tới Wave 2/3 */
  readonly resource?: string
  /** @deprecated Alias tương thích tạm thời tới Wave 2/3 */
  readonly oldValues?: Record<string, unknown> | null
  /** @deprecated Alias tương thích tạm thời tới Wave 2/3 */
  readonly newValues?: Record<string, unknown> | null
  /** @deprecated Alias tương thích tạm thời tới Wave 2/3 */
  readonly timestamp?: string
}

export interface AuditLogQueryCriteria {
  page?: number
  size?: number
  sort?: string
  actorId?: number
  action?: string
  entityType?: string
  entityId?: string
  from?: string
  to?: string
  /** @deprecated Alias tương thích tạm thời tới Wave 2/3 */
  actorEmail?: string
  /** @deprecated Alias tương thích tạm thời tới Wave 2/3 */
  targetResource?: string
  /** @deprecated Alias tương thích tạm thời tới Wave 2/3 */
  startDate?: string
  /** @deprecated Alias tương thích tạm thời tới Wave 2/3 */
  endDate?: string
}

export interface DpoConsentAuditItem {
  readonly id: number
  readonly userId: number
  readonly employeeCode: string
  readonly fullName: string
  readonly sessionPurpose: 'INITIAL_ENROLL' | 'RE_ENROLL'
  readonly consentVersion: string
  readonly consentSignedAt: string
  readonly clientIp?: string | null
  /** @deprecated Alias tương thích tạm thời tới Wave 2/3 */
  readonly employeeId?: number
  /** @deprecated Alias tương thích tạm thời tới Wave 2/3 */
  readonly agreedAt?: string
  /** @deprecated Alias tương thích tạm thời tới Wave 2/3 */
  readonly ipAddress?: string
  /** @deprecated Alias tương thích tạm thời tới Wave 2/3 */
  readonly status?: string
}

export interface DpoConsentWithdrawalItem {
  readonly id: number
  readonly userId: number
  readonly employeeCode?: string
  readonly fullName?: string
  readonly withdrawnAt: string
  readonly biometricDisposalDueAt: string
  readonly processedAt?: string | null
  /** @deprecated Alias tương thích tạm thời tới Wave 2/3 */
  readonly employeeId?: number
  /** @deprecated Alias tương thích tạm thời tới Wave 2/3 */
  readonly status?: string
  /** @deprecated Alias tương thích tạm thời tới Wave 2/3 */
  readonly reason?: string | null
}

export interface RetentionScheduleItem {
  readonly userId: number
  readonly employeeCode: string
  readonly fullName: string
  readonly terminatedDate: string
  readonly purgeDueDate: string
  readonly pendingPurgeTemplatesCount: number
  /** @deprecated Alias tương thích tạm thời tới Wave 2/3 */
  readonly id?: number
  /** @deprecated Alias tương thích tạm thời tới Wave 2/3 */
  readonly employeeId?: number
  /** @deprecated Alias tương thích tạm thời tới Wave 2/3 */
  readonly resignedAt?: string | null
  /** @deprecated Alias tương thích tạm thời tới Wave 2/3 */
  readonly scheduledDestructionDate?: string
  /** @deprecated Alias tương thích tạm thời tới Wave 2/3 */
  readonly actualDestructionDate?: string | null
  /** @deprecated Alias tương thích tạm thời tới Wave 2/3 */
  readonly status?: 'SCHEDULED' | 'COMPLETED' | 'CANCELLED'
}
