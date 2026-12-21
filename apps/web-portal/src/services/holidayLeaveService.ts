/**
 * Dịch vụ Quản lý Ngày nghỉ lễ (Holiday) & Nghỉ phép (LeaveRecord)
 * (openapi.yaml: /api/v1/admin/holidays*, /api/v1/admin/leave-records*) [FR-12].
 */

import { apiClient } from './apiClient'
import { normalizeApiError } from './errorNormalizer'
import {
  unwrapApiResponse,
  type ApiResponse,
  type CancelLeaveRecordRequest,
  type CreateLeaveRecordRequest,
  type Holiday,
  type HolidayQueryParams,
  type HolidayRequest,
  type LeaveRecord,
  type LeaveRecordQueryParams,
  type PageResponse,
} from '@/types'

export class HolidayLeaveService {
  /**
   * Danh sách ngày nghỉ lễ theo năm/cơ sở (GET /api/v1/admin/holidays)
   */
  async getHolidays(params?: HolidayQueryParams): Promise<Holiday[]> {
    try {
      const queryParams: HolidayQueryParams = {}
      if (params?.year !== undefined) queryParams.year = params.year
      if (params?.siteId !== undefined) queryParams.siteId = params.siteId

      const response = await apiClient.get<ApiResponse<Holiday[]> | Holiday[]>(
        '/api/v1/admin/holidays',
        { params: queryParams }
      )
      return unwrapApiResponse(response.data) || []
    } catch (error) {
      throw normalizeApiError(error)
    }
  }

  /**
   * Tạo ngày nghỉ lễ mới (chặn nếu rơi vào kỳ lương LOCKED) (POST /api/v1/admin/holidays)
   */
  async createHoliday(data: HolidayRequest): Promise<Holiday> {
    try {
      const payload: HolidayRequest = {
        holidayDate: data.holidayDate,
        name: data.name,
        ...(data.siteId !== undefined ? { siteId: data.siteId } : {}),
        ...(data.isActive !== undefined ? { isActive: data.isActive } : {}),
      }
      const response = await apiClient.post<ApiResponse<Holiday> | Holiday>(
        '/api/v1/admin/holidays',
        payload
      )
      return unwrapApiResponse(response.data)
    } catch (error) {
      throw normalizeApiError(error)
    }
  }

  /**
   * Cập nhật ngày nghỉ lễ (PUT /api/v1/admin/holidays/{id})
   */
  async updateHoliday(id: number, data: HolidayRequest): Promise<Holiday> {
    try {
      const payload: HolidayRequest = {
        holidayDate: data.holidayDate,
        name: data.name,
        ...(data.siteId !== undefined ? { siteId: data.siteId } : {}),
        ...(data.isActive !== undefined ? { isActive: data.isActive } : {}),
      }
      const response = await apiClient.put<ApiResponse<Holiday> | Holiday>(
        `/api/v1/admin/holidays/${id}`,
        payload
      )
      return unwrapApiResponse(response.data)
    } catch (error) {
      throw normalizeApiError(error)
    }
  }

  /**
   * Xóa/vô hiệu hóa ngày nghỉ lễ (DELETE /api/v1/admin/holidays/{id})
   */
  async deleteHoliday(id: number): Promise<void> {
    try {
      await apiClient.delete(`/api/v1/admin/holidays/${id}`)
    } catch (error) {
      throw normalizeApiError(error)
    }
  }

  /**
   * Danh sách bản ghi nghỉ phép có lọc và phân trang (GET /api/v1/admin/leave-records)
   */
  async getLeaveRecords(params?: LeaveRecordQueryParams): Promise<PageResponse<LeaveRecord>> {
    try {
      const queryParams: LeaveRecordQueryParams = {}
      if (params?.userId !== undefined) queryParams.userId = params.userId
      if (params?.siteId !== undefined) queryParams.siteId = params.siteId
      if (params?.fromDate) queryParams.fromDate = params.fromDate
      if (params?.toDate) queryParams.toDate = params.toDate
      if (params?.page !== undefined) queryParams.page = params.page
      if (params?.size !== undefined) queryParams.size = params.size
      if (params?.sort) queryParams.sort = params.sort

      const response = await apiClient.get<
        ApiResponse<PageResponse<LeaveRecord>> | PageResponse<LeaveRecord>
      >('/api/v1/admin/leave-records', { params: queryParams })
      return unwrapApiResponse(response.data)
    } catch (error) {
      throw normalizeApiError(error)
    }
  }

  /**
   * Ghi nhận nghỉ phép cho nhân viên khác (POST /api/v1/admin/leave-records; No Self-Approval)
   */
  async createLeaveRecord(data: CreateLeaveRecordRequest): Promise<LeaveRecord> {
    try {
      const payload: CreateLeaveRecordRequest = {
        userId: data.userId,
        leaveType: data.leaveType,
        startDate: data.startDate,
        endDate: data.endDate,
        ...(data.note !== undefined ? { note: data.note } : {}),
      }
      const response = await apiClient.post<ApiResponse<LeaveRecord> | LeaveRecord>(
        '/api/v1/admin/leave-records',
        payload
      )
      return unwrapApiResponse(response.data)
    } catch (error) {
      throw normalizeApiError(error)
    }
  }

  /**
   * Hủy bản ghi nghỉ phép (PATCH /api/v1/admin/leave-records/{id}/cancel; No Self-Approval)
   */
  async cancelLeaveRecord(id: number, data?: CancelLeaveRecordRequest): Promise<LeaveRecord> {
    try {
      const payload: CancelLeaveRecordRequest =
        data?.reason !== undefined ? { reason: data.reason } : {}
      const response = await apiClient.patch<ApiResponse<LeaveRecord> | LeaveRecord>(
        `/api/v1/admin/leave-records/${id}/cancel`,
        payload
      )
      return unwrapApiResponse(response.data)
    } catch (error) {
      throw normalizeApiError(error)
    }
  }
}

export const holidayLeaveService = new HolidayLeaveService()
