/**
 * Hợp đồng dữ liệu Chấp thuận có Thông tin (Informed Consent) & Đăng ký Khuôn mặt 3 góc
 * (openapi.yaml, stomp-websocket.yaml) [FR-06][FR-07][FR-08].
 */

export type SessionPurpose = 'INITIAL_ENROLL' | 'RE_ENROLL'
export type PoseType = 'FRONTAL' | 'LEFT_TILT' | 'RIGHT_TILT'

export interface ConsentRequest {
  consentVersion: string
  sessionPurpose: SessionPurpose
  readConfirmed: true
}

export interface EnrollmentOtpResponse {
  readonly enrollmentSessionId: number
  readonly otp: string
  readonly expiresAt: string
  readonly sessionPurpose: SessionPurpose
  readonly consentVersion: string
  /** @deprecated Alias hiển thị tạm thời phía client tới Wave 2 */
  readonly qrCodeData?: string
  readonly qrCodeDataUrl?: string
  readonly consentSignedAt?: string
  readonly kioskLocations?: string[]
  readonly notice?: string
}

export type ConsentResult = EnrollmentOtpResponse

export interface ConsentFlowSession {
  consentSigned: boolean
  enrollmentSessionId: number
  sessionPurpose: SessionPurpose
  consentVersion: string
  otp: string
  qrCodeData: string
  qrCodeDataUrl?: string
  expiresAt: string
  kioskTargetHint?: string
  kioskLocations?: string[]
}

export interface ConsentWithdrawalResponse {
  readonly id: number
  readonly userId: number
  readonly withdrawnAt: string
  readonly biometricDisposalDueAt: string
  readonly processedAt?: string | null
}

/** Sự kiện STOMP trên /user/queue/enrollment (stomp-websocket.yaml: EnrollmentSuccessEvent; không chứa OTP) */
export interface EnrollmentSuccessMessage {
  readonly status: 'ENROLLMENT_SUCCESS'
  readonly enrollmentSessionId: number
  readonly sessionPurpose: SessionPurpose
  readonly userId: number
  readonly employeeCode?: string
  readonly fullName?: string
  readonly templateCount: number
  readonly poses: PoseType[]
  readonly message?: string
  readonly activatedAt: string
}

export type { DataSubjectRequestItem } from './compliance'
