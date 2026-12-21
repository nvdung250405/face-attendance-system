package com.fas.api.dto.response;

import com.fas.data.enums.EnrollmentPurpose;

import java.time.OffsetDateTime;

/**
 * Kết quả ký thỏa thuận Informed Consent và sinh mã OTP kích hoạt
 * ({@code POST /api/v1/employee/consent} - APD-BE-002, ADR-0001).
 */
public record ConsentResult(
        Long enrollmentSessionId,
        String otp,
        String qrCodeDataUrl,
        OffsetDateTime expiresAt,
        OffsetDateTime consentSignedAt,
        EnrollmentPurpose sessionPurpose,
        String consentVersion,
        String notice) {

    public ConsentResult(
            String otp,
            String qrCodeDataUrl,
            OffsetDateTime expiresAt,
            OffsetDateTime consentSignedAt,
            String notice) {
        this(null, otp, qrCodeDataUrl, expiresAt, consentSignedAt,
                EnrollmentPurpose.INITIAL_ENROLL, null, notice);
    }
}
