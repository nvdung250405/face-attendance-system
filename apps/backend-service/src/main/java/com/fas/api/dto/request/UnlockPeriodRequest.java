package com.fas.api.dto.request;

import com.fasterxml.jackson.annotation.JsonAlias;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

/**
 * Request DTO for unlocking a locked payroll period ({@code POST /api/v1/admin/payroll-periods/{period}/unlock}).
 */
public record UnlockPeriodRequest(
        @JsonAlias("unlockReason")
        @NotBlank(message = "Lý do mở lại kỳ công không được để trống")
        @Size(max = 500, message = "Lý do mở lại tối đa 500 ký tự")
        String reason
) {
}
