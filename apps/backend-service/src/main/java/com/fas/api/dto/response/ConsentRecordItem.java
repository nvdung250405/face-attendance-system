package com.fas.api.dto.response;

import com.fas.data.enums.EnrollmentPurpose;

import java.time.Instant;

/**
 * Bản ghi thỏa thuận Informed Consent phục vụ Cán bộ Bảo vệ Dữ liệu DPO (API-BE-031, FR-BE-016).
 */
public record ConsentRecordItem(
        Long id,
        Long sessionId,
        Long userId,
        String employeeCode,
        String fullName,
        String email,
        EnrollmentPurpose sessionPurpose,
        String consentVersion,
        Instant consentSignedAt,
        String clientIp,
        Boolean isUsed
) {
    public ConsentRecordItem(
            Long sessionId,
            Long userId,
            String employeeCode,
            String fullName,
            String email,
            String consentVersion,
            Instant consentSignedAt,
            String clientIp,
            Boolean isUsed) {
        this(sessionId, sessionId, userId, employeeCode, fullName, email,
                EnrollmentPurpose.INITIAL_ENROLL, consentVersion, consentSignedAt, clientIp, isUsed);
    }
}
