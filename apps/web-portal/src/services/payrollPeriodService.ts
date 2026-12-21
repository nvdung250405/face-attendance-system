/**
 * Dịch vụ Quản lý Kỳ công & Khóa Kỳ Phía Quản trị (PayrollPeriodService)
 * (openapi.yaml: /api/v1/admin/payroll-periods*) [FR-17].
 */

import { apiClient } from './apiClient'
import { normalizeApiError } from './errorNormalizer'
import {
  unwrapApiResponse,
  type ApiResponse,
  type PageResponse,
  type PayrollPeriod,
  type PayrollPeriodResponse,
  type UnlockPeriodRequest,
} from '@/types'

export interface PayrollPeriodQueryCriteria {
  year?: number
}

function adaptPayrollPeriod(raw: PayrollPeriodResponse): PayrollPeriod {
  const monthStr = String(raw.periodMonth).padStart(2, '0')
  return {
    ...raw,
    pendingExcuses: raw.pendingExcuses ?? 0,
    incompleteLogs: raw.incompleteLogs ?? 0,
    openConflicts: raw.openConflicts ?? 0,
    periodCode: `${raw.periodYear}-${monthStr}`,
    lockedById: raw.lockedBy ?? null,
    unlockedById: raw.unlockedBy ?? null,
  }
}

export class PayrollPeriodService {
  /**
   * Lấy danh sách kỳ tính lương theo năm (GET /api/v1/admin/payroll-periods)
   */
  async getPayrollPeriods(criteria?: PayrollPeriodQueryCriteria): Promise<PayrollPeriodResponse[]> {
    try {
      const params: PayrollPeriodQueryCriteria = {}
      if (criteria?.year !== undefined) params.year = criteria.year

      const response = await apiClient.get<
        | ApiResponse<PageResponse<PayrollPeriodResponse> | PayrollPeriodResponse[]>
        | PageResponse<PayrollPeriodResponse>
        | PayrollPeriodResponse[]
      >('/api/v1/admin/payroll-periods', { params })
      const data = unwrapApiResponse(response.data)
      if (Array.isArray(data)) return data.map(adaptPayrollPeriod)
      if (data && typeof data === 'object' && 'content' in data && Array.isArray(data.content)) {
        return data.content.map(adaptPayrollPeriod)
      }
      return []
    } catch (error) {
      throw normalizeApiError(error)
    }
  }

  /**
   * Chi tiết một kỳ tính lương theo mã YYYY-MM (GET /api/v1/admin/payroll-periods/{period})
   */
  async getPayrollPeriod(period: string): Promise<PayrollPeriodResponse> {
    try {
      const response = await apiClient.get<
        ApiResponse<PayrollPeriodResponse> | PayrollPeriodResponse
      >(`/api/v1/admin/payroll-periods/${period}`)
      return adaptPayrollPeriod(unwrapApiResponse(response.data))
    } catch (error) {
      throw normalizeApiError(error)
    }
  }

  /**
   * Khóa kỳ tính lương (POST /api/v1/admin/payroll-periods/{period}/lock)
   */
  async lockPeriod(period: string): Promise<PayrollPeriodResponse> {
    try {
      const response = await apiClient.post<
        ApiResponse<PayrollPeriodResponse> | PayrollPeriodResponse
      >(`/api/v1/admin/payroll-periods/${period}/lock`)
      return adaptPayrollPeriod(unwrapApiResponse(response.data))
    } catch (error) {
      throw normalizeApiError(error)
    }
  }

  /**
   * Mở khóa kỳ tính lương (POST /api/v1/admin/payroll-periods/{period}/unlock; độc quyền ADMIN kèm unlockReason)
   */
  async unlockPeriod(
    period: string,
    request: UnlockPeriodRequest
  ): Promise<PayrollPeriodResponse> {
    try {
      const payload: UnlockPeriodRequest = {
        unlockReason: request.unlockReason,
      }
      const response = await apiClient.post<
        ApiResponse<PayrollPeriodResponse> | PayrollPeriodResponse
      >(`/api/v1/admin/payroll-periods/${period}/unlock`, payload)
      return adaptPayrollPeriod(unwrapApiResponse(response.data))
    } catch (error) {
      throw normalizeApiError(error)
    }
  }
}

export const payrollPeriodService = new PayrollPeriodService()
