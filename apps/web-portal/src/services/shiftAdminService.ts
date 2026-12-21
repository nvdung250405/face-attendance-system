/**
 * Dịch vụ Quản lý Ca & Phân ca Nhân sự Phía Quản trị (ShiftAdminService)
 * (openapi.yaml: /api/v1/admin/shifts*, /api/v1/admin/employee-shifts*) [FR-11].
 */

import { apiClient } from './apiClient'
import { normalizeApiError } from './errorNormalizer'
import {
  unwrapApiResponse,
  type ApiResponse,
  type AssignShiftRequest,
  type BatchAssignShiftRequest,
  type CreateShiftRequest,
  type EmployeeShiftAssignment,
  type EmployeeShiftQueryCriteria,
  type PageResponse,
  type PatchShiftRequest,
  type ShiftItem,
  type UpdateEmployeeShiftRequest,
  type UpdateShiftRequest,
  type Weekday,
} from '@/types'

export interface ShiftQueryCriteria {
  activeOnly?: boolean
}

function normalizeTimeToHms(time: string): string {
  const trimmed = time.trim()
  return trimmed.length === 5 ? `${trimmed}:00` : trimmed
}

function formatTimeHm(time: string): string {
  return typeof time === 'string' && time.length > 5 ? time.substring(0, 5) : time
}

function adaptShift(raw: ShiftItem): ShiftItem {
  const workingDays: Weekday[] = Array.isArray(raw.workingDays) ? raw.workingDays : []
  return {
    ...raw,
    name: raw.shiftName,
    startTime: formatTimeHm(raw.startTime),
    endTime: formatTimeHm(raw.endTime),
    workingDays,
    gracePeriodMinutes: raw.gracePeriodMinutes ?? 15,
    maxPairingWindowHours: raw.maxPairingWindowHours ?? 16,
    isOvernight: Boolean(raw.isOvernight),
    isActive: Boolean(raw.isActive),
  }
}

function adaptEmployeeShift(raw: EmployeeShiftAssignment): EmployeeShiftAssignment {
  return {
    ...raw,
    employeeId: raw.userId,
    effectiveStartDate: raw.effectiveFrom,
    effectiveEndDate: raw.effectiveTo,
  }
}

export class ShiftAdminService {
  /**
   * Lấy danh sách mẫu ca làm việc (GET /api/v1/admin/shifts)
   */
  async getShifts(criteria?: ShiftQueryCriteria): Promise<ShiftItem[]> {
    try {
      const params: ShiftQueryCriteria = {}
      if (criteria?.activeOnly !== undefined) params.activeOnly = criteria.activeOnly

      const response = await apiClient.get<ApiResponse<ShiftItem[]> | ShiftItem[]>(
        '/api/v1/admin/shifts',
        { params }
      )
      return (unwrapApiResponse(response.data) || []).map(adaptShift)
    } catch (error) {
      throw normalizeApiError(error)
    }
  }

  /**
   * Tạo mẫu ca làm việc mới (POST /api/v1/admin/shifts)
   */
  async createShift(data: CreateShiftRequest): Promise<ShiftItem> {
    try {
      const payload: CreateShiftRequest = {
        ...(data.shiftCode?.trim() ? { shiftCode: data.shiftCode.trim() } : {}),
        shiftName: data.shiftName,
        startTime: normalizeTimeToHms(data.startTime),
        endTime: normalizeTimeToHms(data.endTime),
        workingDays: data.workingDays,
        gracePeriodMinutes: data.gracePeriodMinutes ?? 15,
        maxPairingWindowHours: data.maxPairingWindowHours ?? 16,
        isOvernight: data.isOvernight ?? false,
        isActive: data.isActive ?? true,
      }

      const response = await apiClient.post<ApiResponse<ShiftItem> | ShiftItem>(
        '/api/v1/admin/shifts',
        payload
      )
      return adaptShift(unwrapApiResponse(response.data))
    } catch (error) {
      throw normalizeApiError(error)
    }
  }

  /**
   * Cập nhật toàn bộ mẫu ca làm việc (PUT /api/v1/admin/shifts/{id})
   */
  async replaceShift(id: number, data: UpdateShiftRequest): Promise<ShiftItem> {
    try {
      const payload: UpdateShiftRequest = {
        shiftCode: data.shiftCode,
        shiftName: data.shiftName,
        startTime: normalizeTimeToHms(data.startTime),
        endTime: normalizeTimeToHms(data.endTime),
        workingDays: data.workingDays,
        gracePeriodMinutes: data.gracePeriodMinutes ?? 15,
        maxPairingWindowHours: data.maxPairingWindowHours ?? 16,
        isOvernight: data.isOvernight ?? false,
        isActive: data.isActive ?? true,
      }

      const response = await apiClient.put<ApiResponse<ShiftItem> | ShiftItem>(
        `/api/v1/admin/shifts/${id}`,
        payload
      )
      return adaptShift(unwrapApiResponse(response.data))
    } catch (error) {
      throw normalizeApiError(error)
    }
  }

  /**
   * Cập nhật một phần hoặc bật/tắt trạng thái ca làm việc (PATCH /api/v1/admin/shifts/{id})
   */
  async patchShift(id: number, data: PatchShiftRequest): Promise<ShiftItem> {
    try {
      const payload: PatchShiftRequest = {}
      if (data.shiftName !== undefined) payload.shiftName = data.shiftName
      if (data.gracePeriodMinutes !== undefined) payload.gracePeriodMinutes = data.gracePeriodMinutes
      if (data.maxPairingWindowHours !== undefined) {
        payload.maxPairingWindowHours = data.maxPairingWindowHours
      }
      if (data.isActive !== undefined) payload.isActive = data.isActive

      const response = await apiClient.patch<ApiResponse<ShiftItem> | ShiftItem>(
        `/api/v1/admin/shifts/${id}`,
        payload
      )
      return adaptShift(unwrapApiResponse(response.data))
    } catch (error) {
      throw normalizeApiError(error)
    }
  }

  /**
   * Điều phối PUT (cập nhật toàn bộ) hoặc PATCH (cập nhật một phần / bật tắt isActive).
   */
  async updateShift(
    id: number,
    data: UpdateShiftRequest | PatchShiftRequest
  ): Promise<ShiftItem> {
    if (
      'shiftCode' in data &&
      'startTime' in data &&
      'endTime' in data &&
      'workingDays' in data
    ) {
      return this.replaceShift(id, data)
    }
    return this.patchShift(id, data)
  }

  /**
   * Danh sách phân ca nhân viên có lọc và phân trang (GET /api/v1/admin/employee-shifts)
   */
  async getEmployeeShifts(
    criteria?: EmployeeShiftQueryCriteria
  ): Promise<PageResponse<EmployeeShiftAssignment>> {
    try {
      const params: EmployeeShiftQueryCriteria = {}
      if (criteria?.userId !== undefined) params.userId = criteria.userId
      if (criteria?.shiftId !== undefined) params.shiftId = criteria.shiftId
      if (criteria?.siteId !== undefined) params.siteId = criteria.siteId
      if (criteria?.page !== undefined) params.page = criteria.page
      if (criteria?.size !== undefined) params.size = criteria.size
      if (criteria?.sort) params.sort = criteria.sort

      const response = await apiClient.get<
        ApiResponse<PageResponse<EmployeeShiftAssignment>> | PageResponse<EmployeeShiftAssignment>
      >('/api/v1/admin/employee-shifts', { params })
      const pageData = unwrapApiResponse(response.data)
      return {
        ...pageData,
        content: (pageData.content || []).map(adaptEmployeeShift),
      }
    } catch (error) {
      throw normalizeApiError(error)
    }
  }

  /**
   * Phân ca đơn lẻ cho nhân viên (POST /api/v1/admin/employee-shifts)
   */
  async assignShift(data: AssignShiftRequest): Promise<EmployeeShiftAssignment> {
    try {
      const payload: AssignShiftRequest = {
        userId: data.userId,
        shiftId: data.shiftId,
        effectiveFrom: data.effectiveFrom,
        effectiveTo: data.effectiveTo ?? null,
      }

      const response = await apiClient.post<
        ApiResponse<EmployeeShiftAssignment> | EmployeeShiftAssignment
      >('/api/v1/admin/employee-shifts', payload)
      return adaptEmployeeShift(unwrapApiResponse(response.data))
    } catch (error) {
      throw normalizeApiError(error)
    }
  }

  /**
   * Phân ca hàng loạt nguyên tử (POST /api/v1/admin/employee-shifts/batch -> EmployeeShift[])
   */
  async assignShiftBatch(data: BatchAssignShiftRequest): Promise<EmployeeShiftAssignment[]> {
    try {
      const payload: BatchAssignShiftRequest = {
        userIds: data.userIds,
        shiftId: data.shiftId,
        effectiveFrom: data.effectiveFrom,
        effectiveTo: data.effectiveTo ?? null,
      }

      const response = await apiClient.post<
        ApiResponse<EmployeeShiftAssignment[]> | EmployeeShiftAssignment[]
      >('/api/v1/admin/employee-shifts/batch', payload)
      return (unwrapApiResponse(response.data) || []).map(adaptEmployeeShift)
    } catch (error) {
      throw normalizeApiError(error)
    }
  }

  /**
   * Cập nhật ngày kết thúc hiệu lực phân ca nhân sự (PATCH /api/v1/admin/employee-shifts/{id})
   */
  async updateEmployeeShift(
    id: number,
    data: UpdateEmployeeShiftRequest
  ): Promise<EmployeeShiftAssignment> {
    try {
      const payload: UpdateEmployeeShiftRequest = {
        effectiveTo: data.effectiveTo ?? null,
      }

      const response = await apiClient.patch<
        ApiResponse<EmployeeShiftAssignment> | EmployeeShiftAssignment
      >(`/api/v1/admin/employee-shifts/${id}`, payload)
      return adaptEmployeeShift(unwrapApiResponse(response.data))
    } catch (error) {
      throw normalizeApiError(error)
    }
  }

  /**
   * Gỡ phân ca nhân sự (DELETE /api/v1/admin/employee-shifts/{id})
   */
  async removeShiftAssignment(id: number): Promise<void> {
    try {
      await apiClient.delete(`/api/v1/admin/employee-shifts/${id}`)
    } catch (error) {
      throw normalizeApiError(error)
    }
  }
}

export const shiftAdminService = new ShiftAdminService()
