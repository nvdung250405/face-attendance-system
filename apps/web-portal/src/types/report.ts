/**
 * Hợp đồng dữ liệu Kết xuất Báo cáo Bảng công (openapi.yaml) [FR-18].
 */

export interface ExportReportParams {
  fromDate?: string // YYYY-MM-DD
  toDate?: string // YYYY-MM-DD
  siteId?: number
  departmentId?: number
  userId?: number
  /** Chỉ dùng cho tên tệp mặc định phía client; không gửi lên query string API */
  period?: string
}

export interface ExportReportResult {
  readonly blob: Blob
  readonly filename: string
}

export interface AttendanceReportItem {
  recordId?: number | string
  employeeCode: string
  fullName: string
  department?: string
  punchTimestamp: string
  punchType?: string
  status: string
  lateMinutes?: number
  kioskId?: string | null
  verificationMethod?: string
}

export interface ClientReportOptions {
  companyName?: string
  reportTitle?: string
  period?: string
  generatedAt?: string
  departmentName?: string
  records: AttendanceReportItem[]
  stats?: {
    totalEmployees?: number
    presentCount?: number
    onTimeCount?: number
    lateCount?: number
    absentCount?: number
    faceRecognitionRate?: number
  }
}
