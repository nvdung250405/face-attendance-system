package com.fas.api.dto.request;

import com.fas.data.enums.AttendanceStatus;
import com.fas.data.enums.PunchType;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

import java.time.OffsetDateTime;

/**
 * Request DTO for manually adjusting an attendance log ({@code PATCH /api/v1/admin/attendance/{id}}).
 */
public record AdjustAttendanceRequest(
        OffsetDateTime punchTimestamp,
        PunchType punchType,
        AttendanceStatus status,
        @NotBlank(message = "Lý do điều chỉnh không được để trống")
        @Size(min = 5, max = 500, message = "Lý do điều chỉnh phải từ 5 đến 500 ký tự")
        String reason
) {

    public AdjustAttendanceRequest(
            OffsetDateTime punchTimestamp,
            AttendanceStatus status,
            String reason) {
        this(punchTimestamp, null, status, reason);
    }
}
