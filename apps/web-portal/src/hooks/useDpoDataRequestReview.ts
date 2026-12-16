/**
 * Hook cập nhật trạng thái Yêu cầu Chủ thể Dữ liệu (DSR) cho DPO (UI-13, CODE-REV-04).
 * Tách lời gọi dataSubjectService khỏi DpoDataRequestsReviewTable để giữ 0 direct HTTP trong components/.
 */

import { useCallback } from 'react'
import { dataSubjectService } from '@/services/dataSubjectService'
import { normalizeApiError } from '@/services/errorNormalizer'
import type { UpdateDataSubjectRequest } from '@/types'

export function useDpoDataRequestReview() {
  const updateDataRequestStatus = useCallback(
    async (id: number, payload: UpdateDataSubjectRequest) => {
      try {
        return await dataSubjectService.updateDataRequestStatus(id, payload)
      } catch (err: unknown) {
        const normalized = normalizeApiError(err)
        throw new Error(normalized.message || 'Không thể cập nhật trạng thái DSR.', { cause: err })
      }
    },
    []
  )

  return { updateDataRequestStatus }
}
