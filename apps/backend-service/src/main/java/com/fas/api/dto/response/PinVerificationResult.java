package com.fas.api.dto.response;

import com.fas.data.enums.AttendanceStatus;
import com.fas.data.enums.PunchType;
import com.fasterxml.jackson.annotation.JsonInclude;

import java.time.LocalDate;
import java.time.OffsetDateTime;

/**
 * Kết quả thẩm định mã PIN dự phòng thành công tại trạm Kiosk
 * ({@code POST /api/v1/kiosk/verify-pin} - APD-BE-012, API-BE-022).
 */
@JsonInclude(JsonInclude.Include.NON_NULL)
public record PinVerificationResult(
        Long employeeId,
        String employeeCode,
        String fullName,
        String department,
        Long attendanceLogId,
        Long userId,
        PunchType punchType,
        AttendanceStatus status,
        OffsetDateTime punchTimestamp,
        LocalDate workDate,
        String siteTimezone,
        Integer lateMinutes,
        Integer overtimeMinutes) {

    public PinVerificationResult(
            Long employeeId,
            String employeeCode,
            String fullName,
            String department) {
        this(employeeId, employeeCode, fullName, department,
                null, null, null, null, null, null, null, null, null);
    }
}
