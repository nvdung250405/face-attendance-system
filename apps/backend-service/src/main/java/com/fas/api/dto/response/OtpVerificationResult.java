package com.fas.api.dto.response;

import com.fas.data.enums.EnrollmentPurpose;
import com.fasterxml.jackson.annotation.JsonGetter;

import java.time.OffsetDateTime;

/**
 * Kết quả thẩm định mã OTP kích hoạt tại trạm Kiosk
 * ({@code POST /api/v1/kiosk/verify-otp} - APD-BE-001).
 *
 * @param sessionToken        token tạm thời cho phép Kiosk nạp vector khuôn mặt
 * @param employeeId          mã định danh nhân viên sở hữu phiên đăng ký
 * @param employeeCode        mã nhân viên
 * @param fullName            họ tên nhân viên
 * @param department          phòng ban công tác
 * @param enrollmentSessionId mã định danh phiên đăng ký (OpenAPI v1.0)
 * @param sessionPurpose      mục đích đăng ký (INITIAL_ENROLL / RE_ENROLL)
 * @param expiresAt           thời điểm hết hạn phiên xác minh OTP
 */
public record OtpVerificationResult(
        String sessionToken,
        Long employeeId,
        String employeeCode,
        String fullName,
        String department,
        Long enrollmentSessionId,
        EnrollmentPurpose sessionPurpose,
        OffsetDateTime expiresAt) {

    /**
     * Backward-compatible 5-arg constructor.
     */
    public OtpVerificationResult(
            String sessionToken,
            Long employeeId,
            String employeeCode,
            String fullName,
            String department) {
        this(sessionToken, employeeId, employeeCode, fullName, department, null, null, null);
    }

    /**
     * OpenAPI {@code KioskVerifyOtpResponse.userId} alias.
     */
    @JsonGetter("userId")
    public Long userId() {
        return employeeId;
    }
}
