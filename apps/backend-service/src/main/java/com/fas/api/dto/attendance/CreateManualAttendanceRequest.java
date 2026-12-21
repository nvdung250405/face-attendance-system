package com.fas.api.dto.attendance;

import com.fas.data.enums.PunchType;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.time.OffsetDateTime;

/**
 * Request DTO for manually creating an attendance log entry by HR/Admin.
 */
public record CreateManualAttendanceRequest(
        @NotNull(message = "userId không được để trống")
        Long userId,

        @NotNull(message = "punchType không được để trống")
        PunchType punchType,

        @NotNull(message = "punchTimestamp không được để trống")
        OffsetDateTime punchTimestamp,

        @NotBlank(message = "reason không được để trống")
        @Size(min = 5, max = 500, message = "reason phải có độ dài từ 5 đến 500 ký tự")
        String reason
) {
}
