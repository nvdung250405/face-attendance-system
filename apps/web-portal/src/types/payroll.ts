/**
 * Hợp đồng dữ liệu Quản lý Kỳ công & Khóa Kỳ (openapi.yaml) [FR-17].
 */

export type PayrollPeriodStatus = 'OPEN' | 'LOCKED'

export interface PayrollPeriodResponse {
  readonly id: number
  readonly periodYear: number
  readonly periodMonth: number
  readonly status: PayrollPeriodStatus
  readonly pendingExcuses: number
  readonly incompleteLogs: number
  readonly openConflicts: number
  readonly lockedBy?: number | null
  readonly lockedAt?: string | null
  readonly unlockedBy?: number | null
  readonly unlockedAt?: string | null
  readonly unlockReason?: string | null
  /** @deprecated Alias hiển thị tạm thời tới Wave 2; định dạng YYYY-MM */
  readonly periodCode?: string
  /** @deprecated Alias hiển thị tạm thời tới Wave 2; luôn đọc `lockedBy` */
  readonly lockedById?: number | null
  readonly lockedByName?: string | null
  /** @deprecated Alias hiển thị tạm thời tới Wave 2; luôn đọc `unlockedBy` */
  readonly unlockedById?: number | null
  readonly unlockedByName?: string | null
  readonly createdAt?: string
  readonly updatedAt?: string
}

export type PayrollPeriod = PayrollPeriodResponse

export interface UnlockPeriodRequest {
  unlockReason: string
}
