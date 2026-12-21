/**
 * Hợp đồng dữ liệu Hàng đợi Lỗi Đồng bộ Ngoại tuyến (DLQ - OfflineSyncConflict)
 * (openapi.yaml) [FR-04].
 */

export type ConflictStatus = 'OPEN' | 'RESOLVED_MANUAL' | 'DISMISSED'
export type ConflictResolution = 'RESOLVED_MANUAL' | 'DISMISSED'
export type KioskCaptureSource = 'KIOSK_FACE' | 'KIOSK_PIN'

export interface OfflineSyncConflict {
  readonly id: number
  readonly kioskId: string
  readonly localRecordId: string
  readonly userId: number
  readonly employeeCode?: string
  readonly fullName?: string
  readonly punchTimestamp: string // ISO-8601
  readonly captureSource: KioskCaptureSource
  readonly failureCode: string
  readonly failureDetail?: string | null
  readonly status: ConflictStatus
  readonly resolvedBy?: number | null
  readonly resolvedAt?: string | null
  readonly resolutionNote?: string | null
  readonly createdAt: string
}

export interface ResolveConflictRequest {
  resolution: ConflictResolution
  resolutionNote: string
  overridePunchTimestamp?: string | null // ISO-8601
}

export interface OfflineSyncConflictQueryParams {
  status?: ConflictStatus
  kioskId?: string
  siteId?: number
  page?: number
  size?: number
  sort?: string
}
