package com.fas.api.dto.request;

import com.fas.data.enums.ExcuseType;
import com.fas.data.enums.PunchType;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

import java.time.Instant;
import java.time.LocalDate;

/**
 * Request payload for submitting an attendance excuse request ({@code ADJUST_PUNCH} or {@code MISSING_PUNCH}).
 */
public record SubmitExcuseRequest(
        ExcuseType excuseType,

        Long attendanceLogId,

        LocalDate targetDate,

        PunchType punchType,

        @NotBlank(message = "Lý do giải trình không được để trống")
        @Size(max = 1000, message = "Lý do giải trình tối đa 1000 ký tự")
        String reason,

        Instant requestedPunchTimestamp
) {

    public SubmitExcuseRequest(
            Long attendanceLogId,
            String reason,
            Instant requestedPunchTimestamp) {
        this(ExcuseType.ADJUST_PUNCH, attendanceLogId, null, PunchType.CHECK_IN, reason, requestedPunchTimestamp);
    }
}
