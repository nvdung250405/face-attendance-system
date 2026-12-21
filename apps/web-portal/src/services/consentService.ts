/**
 * Dịch vụ Ký Chấp thuận có Thông tin (Informed Consent)
 * (openapi.yaml: POST /api/v1/employee/consent) [FR-06][FR-08].
 */

import { apiClient } from './apiClient'
import { normalizeApiError } from './errorNormalizer'
import { safeSessionStorage, STORAGE_KEYS } from './storage'
import { registerSessionCleanupHook } from './sessionCleanup'
import {
  unwrapApiResponse,
  type ApiResponse,
  type ConsentFlowSession,
  type ConsentRequest,
  type EnrollmentOtpResponse,
} from '@/types'

export const CONSENT_ENDPOINT = '/api/v1/employee/consent'

export class ConsentService {
  private inMemorySession: ConsentFlowSession | null = null

  /**
   * Đọc phiên ký cam kết tạm thời từ RAM nếu còn hạn (OTP chỉ lưu trong RAM).
   */
  getStoredConsentSession(): ConsentFlowSession | null {
    try {
      const storageMarker = safeSessionStorage.getItem<{ consentSigned?: boolean; expiresAt?: string }>(
        STORAGE_KEYS.CONSENT_SESSION
      )
      if (!storageMarker) {
        this.inMemorySession = null
        return null
      }

      if (!this.inMemorySession || !this.inMemorySession.otp) {
        return null
      }

      if (this.inMemorySession.expiresAt) {
        const expiresTime = new Date(this.inMemorySession.expiresAt).getTime()
        if (!isNaN(expiresTime) && Date.now() > expiresTime) {
          this.clearConsentSession()
          return null
        }
      }

      return this.inMemorySession
    } catch {
      return null
    }
  }

  /**
   * Lưu phiên ký cam kết: OTP lưu trong RAM, SessionStorage chỉ lưu metadata không nhạy cảm.
   */
  storeConsentSession(data: ConsentFlowSession): void {
    this.inMemorySession = data
    safeSessionStorage.setItem(STORAGE_KEYS.CONSENT_SESSION, {
      consentSigned: data.consentSigned,
      expiresAt: data.expiresAt,
    })
  }

  /**
   * Xóa sạch phiên ký cam kết khỏi RAM và SessionStorage.
   */
  clearConsentSession(): void {
    this.inMemorySession = null
    safeSessionStorage.removeItem(STORAGE_KEYS.CONSENT_SESSION)
  }

  /**
   * Ký Chấp thuận có Thông tin và nhận OTP 48 giờ (POST /api/v1/employee/consent)
   */
  async submitConsent(request: ConsentRequest): Promise<EnrollmentOtpResponse> {
    try {
      const payload: ConsentRequest = {
        consentVersion: request.consentVersion,
        sessionPurpose: request.sessionPurpose,
        readConfirmed: true,
      }

      const response = await apiClient.post<
        ApiResponse<EnrollmentOtpResponse> | EnrollmentOtpResponse
      >(CONSENT_ENDPOINT, payload)
      const result = unwrapApiResponse(response.data)

      if (!result || !result.otp) {
        throw new Error('Phản hồi ký cam kết không chứa mã OTP hợp lệ')
      }

      const sessionData: ConsentFlowSession = {
        consentSigned: true,
        enrollmentSessionId: result.enrollmentSessionId,
        sessionPurpose: result.sessionPurpose,
        consentVersion: result.consentVersion,
        otp: result.otp,
        qrCodeData: result.qrCodeData || `otp:${result.otp}`,
        qrCodeDataUrl: result.qrCodeDataUrl,
        expiresAt: result.expiresAt,
        kioskLocations: result.kioskLocations,
        kioskTargetHint: result.kioskLocations?.[0],
      }

      this.storeConsentSession(sessionData)
      return result
    } catch (error) {
      throw normalizeApiError(error)
    }
  }
}

export const consentService = new ConsentService()

registerSessionCleanupHook(() => {
  consentService.clearConsentSession()
})
