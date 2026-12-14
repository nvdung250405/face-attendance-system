/**
 * Dịch vụ Điểm danh, Bảng điều khiển & Lịch công Cá nhân
 * (openapi.yaml: /api/v1/admin/dashboard/summary, /api/v1/admin/attendance*, /api/v1/employee/attendance*)
 * [FR-13][FR-14][FR-15][FR-16].
 */

import { apiClient } from './apiClient'
import { normalizeApiError } from './errorNormalizer'
import { sanitizeFormula } from '@/utils/security'
import { formatDateTime } from '@/utils/date'
import {
  unwrapApiResponse,
  type ApiResponse,
  type AttendanceCalendarResponse,
  type AttendanceLog,
  type AttendanceModificationHistory,
  type AttendanceQueryParams,
  type CreateManualAttendanceRequest,
  type DashboardSummary,
  type DashboardSummaryQueryParams,
  type EmployeeAttendanceQueryParams,
  type PageResponse,
  type PersonalAttendanceDayRecord,
  type UpdateAttendanceRequest,
} from '@/types'

export const sanitizeFormulaValue = sanitizeFormula
export { sanitizeFormula }

const CALENDAR_STATUS_LABELS: Record<string, string> = {
  ON_TIME: 'Đúng giờ',
  LATE: 'Đi muộn',
  EARLY_LEAVE: 'Về sớm',
  OVERTIME: 'Tăng ca',
  INCOMPLETE: 'Thiếu lượt ra',
  ANOMALOUS: 'Bất thường',
  ABSENT: 'Vắng mặt',
  REST_DAY: 'Nghỉ tuần',
  HOLIDAY: 'Nghỉ lễ',
  ON_LEAVE: 'Nghỉ phép',
}

const CAPTURE_SOURCE_LABELS: Record<string, string> = {
  KIOSK_FACE: 'Khuôn mặt',
  KIOSK_PIN: 'Mã PIN',
  EXCUSE_APPROVED: 'Giải trình duyệt',
  HR_MANUAL: 'HR thủ công',
  VERIFICATION_PIN: 'Mã PIN',
}

/**
 * Chuẩn hóa AttendanceLog từ API kèm các alias hiển thị chỉ đọc phục vụ chuyển tiếp UI Wave 2.
 */
export function adaptAttendanceLog(raw: AttendanceLog): AttendanceLog {
  return {
    ...raw,
    recordId: raw.id,
    employeeId: raw.userId,
    department: raw.departmentName ?? undefined,
    verificationMethod: raw.captureSource,
  }
}

export class AttendanceService {
  /**
   * Tổng hợp chỉ số KPI bảng điều khiển chấm công (GET /api/v1/admin/dashboard/summary)
   */
  async getDashboardSummary(params?: DashboardSummaryQueryParams): Promise<DashboardSummary> {
    try {
      const queryParams: DashboardSummaryQueryParams = {}
      if (params?.date) queryParams.date = params.date
      if (params?.siteId !== undefined) queryParams.siteId = params.siteId
      if (params?.departmentId !== undefined) queryParams.departmentId = params.departmentId

      const response = await apiClient.get<ApiResponse<DashboardSummary> | DashboardSummary>(
        '/api/v1/admin/dashboard/summary',
        { params: queryParams }
      )
      return unwrapApiResponse(response.data)
    } catch (error) {
      throw normalizeApiError(error)
    }
  }

  /**
   * Tra cứu danh sách điểm danh toàn hệ thống (GET /api/v1/admin/attendance)
   */
  async getAdminAttendance(
    params?: AttendanceQueryParams
  ): Promise<PageResponse<AttendanceLog>> {
    try {
      const queryParams: AttendanceQueryParams = {}
      if (params?.siteId !== undefined) queryParams.siteId = params.siteId
      if (params?.departmentId !== undefined) queryParams.departmentId = params.departmentId
      if (params?.userId !== undefined) queryParams.userId = params.userId
      if (params?.status) queryParams.status = params.status
      if (params?.captureSource) queryParams.captureSource = params.captureSource
      if (params?.fromDate) queryParams.fromDate = params.fromDate
      if (params?.toDate) queryParams.toDate = params.toDate
      if (params?.page !== undefined) queryParams.page = params.page
      if (params?.size !== undefined) queryParams.size = params.size
      if (params?.sort) queryParams.sort = params.sort

      const response = await apiClient.get<
        ApiResponse<PageResponse<AttendanceLog>> | PageResponse<AttendanceLog>
      >('/api/v1/admin/attendance', { params: queryParams })
      const pageData = unwrapApiResponse(response.data)
      return {
        ...pageData,
        content: (pageData.content || []).map(adaptAttendanceLog),
      }
    } catch (error) {
      throw normalizeApiError(error)
    }
  }

  /**
   * Bổ sung thủ công bản ghi chấm công (POST /api/v1/admin/attendance; No Self-Approval)
   */
  async createManualAttendance(data: CreateManualAttendanceRequest): Promise<AttendanceLog> {
    try {
      const payload: CreateManualAttendanceRequest = {
        userId: data.userId,
        punchType: data.punchType,
        punchTimestamp: data.punchTimestamp,
        reason: data.reason,
      }
      const response = await apiClient.post<ApiResponse<AttendanceLog> | AttendanceLog>(
        '/api/v1/admin/attendance',
        payload
      )
      return adaptAttendanceLog(unwrapApiResponse(response.data))
    } catch (error) {
      throw normalizeApiError(error)
    }
  }

  /**
   * Điều chỉnh thủ công bản ghi chấm công (PATCH /api/v1/admin/attendance/{id})
   */
  async adjustAttendance(id: number, data: UpdateAttendanceRequest): Promise<AttendanceLog> {
    try {
      const payload: UpdateAttendanceRequest = {
        reason: data.reason,
        ...(data.punchTimestamp !== undefined ? { punchTimestamp: data.punchTimestamp } : {}),
        ...(data.punchType !== undefined ? { punchType: data.punchType } : {}),
        ...(data.status !== undefined ? { status: data.status } : {}),
      }
      const response = await apiClient.patch<ApiResponse<AttendanceLog> | AttendanceLog>(
        `/api/v1/admin/attendance/${id}`,
        payload
      )
      return adaptAttendanceLog(unwrapApiResponse(response.data))
    } catch (error) {
      throw normalizeApiError(error)
    }
  }

  /**
   * Tra cứu chuỗi lịch sử chỉnh sửa bất biến của một bản ghi công (GET /api/v1/admin/attendance/{id}/history)
   */
  async getAttendanceHistory(id: number): Promise<AttendanceModificationHistory[]> {
    try {
      const response = await apiClient.get<
        ApiResponse<AttendanceModificationHistory[]> | AttendanceModificationHistory[]
      >(`/api/v1/admin/attendance/${id}/history`)
      return unwrapApiResponse(response.data) || []
    } catch (error) {
      throw normalizeApiError(error)
    }
  }

  /**
   * Tra cứu danh sách lượt chấm công cá nhân phân trang (GET /api/v1/employee/attendance)
   */
  async getMyAttendance(
    params?: EmployeeAttendanceQueryParams
  ): Promise<PageResponse<AttendanceLog>> {
    try {
      const queryParams: EmployeeAttendanceQueryParams = {}
      if (params?.fromDate) queryParams.fromDate = params.fromDate
      if (params?.toDate) queryParams.toDate = params.toDate
      if (params?.page !== undefined) queryParams.page = params.page
      if (params?.size !== undefined) queryParams.size = params.size
      if (params?.sort) queryParams.sort = params.sort

      const response = await apiClient.get<
        ApiResponse<PageResponse<AttendanceLog>> | PageResponse<AttendanceLog>
      >('/api/v1/employee/attendance', { params: queryParams })
      const pageData = unwrapApiResponse(response.data)
      return {
        ...pageData,
        content: (pageData.content || []).map(adaptAttendanceLog),
      }
    } catch (error) {
      throw normalizeApiError(error)
    }
  }

  /**
   * Tra cứu lịch công cá nhân theo tháng (GET /api/v1/employee/attendance/calendar)
   */
  async getMyAttendanceCalendar(params: {
    year: number
    month: number
  }): Promise<AttendanceCalendarResponse> {
    try {
      const response = await apiClient.get<
        ApiResponse<AttendanceCalendarResponse> | AttendanceCalendarResponse
      >('/api/v1/employee/attendance/calendar', {
        params: { year: params.year, month: params.month },
      })
      return unwrapApiResponse(response.data)
    } catch (error) {
      throw normalizeApiError(error)
    }
  }

  /**
   * Xuất bảng công cá nhân CSV có chống Formula Injection (CWE-1236)
   */
  exportPersonalAttendanceCsv(
    month: number,
    year: number,
    records: PersonalAttendanceDayRecord[],
    employeeInfo: { fullName: string; employeeCode: string; department?: string }
  ): string {
    const headers = [
      'Ngày',
      'Thứ',
      'Giờ vào',
      'Giờ ra',
      'Trạng thái',
      'Số phút trễ',
      'Số giờ làm',
      'Mã ca',
      'Phương thức',
      'Trạm Kiosk',
    ]

    const rows = records.map((r) => [
      sanitizeFormulaValue(r.date),
      sanitizeFormulaValue(r.dayOfWeek || ''),
      sanitizeFormulaValue(r.checkIn || '--:--'),
      sanitizeFormulaValue(r.checkOut || '--:--'),
      sanitizeFormulaValue(CALENDAR_STATUS_LABELS[r.status] || r.status),
      sanitizeFormulaValue(r.lateMinutes ? `${r.lateMinutes} phút` : '0'),
      sanitizeFormulaValue(r.workingHours != null ? `${r.workingHours}h` : ''),
      sanitizeFormulaValue(r.shiftCode || ''),
      sanitizeFormulaValue(
        CAPTURE_SOURCE_LABELS[r.verificationMethod || ''] || 'Khuôn mặt'
      ),
      sanitizeFormulaValue(r.kioskId || ''),
    ])

    const escapeCell = (val: string) => {
      if (val.includes(',') || val.includes('"') || val.includes('\n')) {
        return `"${val.replace(/"/g, '""')}"`
      }
      return val
    }

    const metaLines = [
      `BẢNG CHẤM CÔNG CÁ NHÂN THÁNG ${month}/${year}`,
      `Nhân viên: ${sanitizeFormulaValue(employeeInfo.fullName)} (${sanitizeFormulaValue(employeeInfo.employeeCode)})`,
      `Phòng ban: ${sanitizeFormulaValue(employeeInfo.department || 'Chung')}`,
      `Thời điểm xuất: ${formatDateTime(new Date().toISOString())}`,
      '',
    ]

    const csvContent =
      '\uFEFF' +
      metaLines.join('\n') +
      headers.map(escapeCell).join(',') +
      '\n' +
      rows.map((row) => row.map(escapeCell).join(',')).join('\n')

    if (typeof window !== 'undefined') {
      const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' })
      const filename = `bang-cong-${employeeInfo.employeeCode}-${year}-${String(month).padStart(2, '0')}.csv`
      const url = window.URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = filename
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      window.URL.revokeObjectURL(url)
    }

    return csvContent
  }
}

export const attendanceService = new AttendanceService()
