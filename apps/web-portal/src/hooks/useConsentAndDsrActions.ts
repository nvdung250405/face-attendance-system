/**
 * Hooks thao tác Đồng thuận Sinh trắc học & Yêu cầu DSR (UI-15, UI-17, CODE-REV-04).
 * Tách lời gọi consentService / dataSubjectService khỏi components/consent/ để giữ 0 direct HTTP trong components/.
 */

import { useCallback } from 'react'
import { consentService } from '@/services/consentService'
import { dataSubjectService } from '@/services/dataSubjectService'
import { normalizeApiError } from '@/services/errorNormalizer'
import {
  useEnrollmentStatus,
  type EnrollmentSuccessEvent,
} from '@/services/hooks/useEnrollmentStatus'
import type {
  CreateDataSubjectRequest,
  WithdrawConsentRequest,
} from '@/types'

export { useEnrollmentStatus, type EnrollmentSuccessEvent }

export function useConsentModalActions() {
  const getStoredConsentSession = useCallback(
    () => consentService.getStoredConsentSession(),
    []
  )

  const clearConsentSession = useCallback(() => {
    consentService.clearConsentSession()
  }, [])

  const submitConsent = useCallback(
    async (payload: Parameters<typeof consentService.submitConsent>[0]) => {
    try {
      return await consentService.submitConsent(payload)
    } catch (err: unknown) {
      const normalized = normalizeApiError(err)
      throw new Error(normalized.message || 'Không thể gửi xác nhận đồng thuận. Vui lòng thử lại.', {
        cause: err,
      })
    }
  }, [])

  return {
    getStoredConsentSession,
    clearConsentSession,
    submitConsent,
  }
}

export function useConsentWithdrawal() {
  const withdrawConsent = useCallback(async (payload: WithdrawConsentRequest) => {
    try {
      return await dataSubjectService.withdrawConsent(payload)
    } catch (err: unknown) {
      const normalized = normalizeApiError(err)
      throw new Error(
        normalized.message || 'Không thể rút chấp thuận sinh trắc. Vui lòng thử lại sau.',
        { cause: err }
      )
    }
  }, [])

  return { withdrawConsent }
}

export function useCreateDsr() {
  const createEmployeeDataRequest = useCallback(async (payload: CreateDataSubjectRequest) => {
    try {
      return await dataSubjectService.createEmployeeDataRequest(payload)
    } catch (err: unknown) {
      const normalized = normalizeApiError(err)
      throw new Error(
        normalized.fieldErrors?.description ||
          normalized.message ||
          'Không thể gửi yêu cầu. Vui lòng thử lại.',
        { cause: err }
      )
    }
  }, [])

  return { createEmployeeDataRequest }
}
