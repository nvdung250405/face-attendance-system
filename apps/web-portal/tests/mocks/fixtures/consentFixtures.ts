/**
 * Chuẩn Fixtures Phản Hồi Cam Kết Sinh Trắc Informed Consent
 * (openapi.yaml, stomp-websocket.yaml, FR-06, FR-07, FR-08).
 */

import type {
  ApiResponse,
  ConsentWithdrawalResponse,
  EnrollmentOtpResponse,
  EnrollmentSuccessMessage,
  WithdrawConsentResponse,
} from '@/types'

export const mockConsentSubmitSuccess: ApiResponse<EnrollmentOtpResponse> = {
  success: true,
  code: 'CONSENT_ACCEPTED',
  message: 'Ký cam kết điện tử thành công. Vui lòng quét mã tại trạm Kiosk.',
  data: {
    enrollmentSessionId: 4091,
    otp: '839201',
    expiresAt: new Date(Date.now() + 48 * 3600 * 1000).toISOString(),
    sessionPurpose: 'INITIAL_ENROLL',
    consentVersion: 'v1.0-2026',
    consentSignedAt: '2026-10-13T09:15:00.000+07:00',
    qrCodeData: 'fas-otp:839201:1042',
    qrCodeDataUrl:
      'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIxMDAiIGhlaWdodD0iMTAwIj48cmVjdCB3aWR0aD0iMTAwIiBoZWlnaHQ9IjEwMCIgZmlsbD0iIzAwMCIvPjwvc3ZnPg==',
    kioskLocations: ['Trạm Kiosk Tầng 1 - Sảnh chính', 'Trạm Kiosk Tầng 2 - Khối Kỹ thuật'],
  },
  timestamp: '2026-10-13T09:15:00.000+07:00',
}

export const mockEnrollmentCompletedEvent: EnrollmentSuccessMessage = {
  status: 'ENROLLMENT_SUCCESS',
  enrollmentSessionId: 4091,
  sessionPurpose: 'INITIAL_ENROLL',
  userId: 1042,
  employeeCode: 'NV-1042',
  fullName: 'Ngô Văn Dũng',
  templateCount: 3,
  poses: ['FRONTAL', 'LEFT_TILT', 'RIGHT_TILT'],
  message: 'Khuôn mặt đã được quét và kích hoạt thành công trên trạm KIOSK-HN-01',
  activatedAt: '2026-10-13T09:20:00.000+07:00',
}

export const mockWithdrawConsentSuccess: ApiResponse<WithdrawConsentResponse> = {
  success: true,
  code: 'CONSENT_WITHDRAWN',
  message:
    'Rút cam kết Informed Consent thành công. Dữ liệu khuôn mặt sẽ được tiêu hủy theo hạn quy định.',
  data: {
    id: 1,
    userId: 1042,
    employeeCode: 'NV-1042',
    withdrawnAt: '2026-10-13T09:30:00.000+07:00',
    biometricDisposalDueAt: '2026-10-20T09:30:00.000+07:00',
    processedAt: null,
    status: 'PENDING_DISPOSAL',
    retentionDeadline: '2026-10-20T09:30:00.000+07:00',
    message: 'Dữ liệu sinh trắc học sẽ được tiêu hủy trước ngày 20/10/2026.',
  },
  timestamp: '2026-10-13T09:30:00.000+07:00',
}

export const mockLatestConsentWithdrawal: ConsentWithdrawalResponse = {
  id: 1,
  userId: 1042,
  withdrawnAt: '2026-10-13T09:30:00.000+07:00',
  biometricDisposalDueAt: '2026-10-20T09:30:00.000+07:00',
  processedAt: null,
}
