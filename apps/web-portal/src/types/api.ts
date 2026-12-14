/**
 * Chuẩn hóa cấu trúc bao bọc phản hồi API, phân trang và ProblemDetails Extension theo OpenAPI
 * (openapi.yaml, APD-BE-002, APD-BE-004, DATA-WEB-004).
 */

export interface ApiResponse<T> {
  success: boolean
  code: string
  message: string
  data: T
  timestamp: string // ISO-8601 kèm múi giờ (+07:00)
}

export interface PageResponse<T> {
  content: T[]
  page: number
  size: number
  totalElements: number
  totalPages: number
  first: boolean
  last: boolean
}

export type PaginatedResult<T> = PageResponse<T>

export interface ApiError {
  success: false
  code: string
  message: string
  timestamp: string
  details?: Record<string, string>
}

export interface BulkImportRowError {
  readonly rowNumber: number
  readonly field: string
  readonly reason: string
}

export interface PayrollPeriodUnresolvedItems {
  readonly pendingExcuses: number
  readonly incompleteLogs: number
  readonly openConflicts: number
}

/**
 * Trích xuất payload dữ liệu từ phản hồi raw OpenAPI hoặc wrapper ApiResponse<T> cũ.
 */
export function unwrapApiResponse<T>(payload: ApiResponse<T> | T): T {
  if (
    payload !== null &&
    typeof payload === 'object' &&
    'success' in payload &&
    'data' in payload &&
    (payload as ApiResponse<T>).data !== undefined
  ) {
    return (payload as ApiResponse<T>).data
  }
  return payload as T
}
