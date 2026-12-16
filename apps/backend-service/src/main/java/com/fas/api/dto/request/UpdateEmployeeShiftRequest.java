package com.fas.api.dto.request;

import io.swagger.v3.oas.annotations.media.Schema;

import java.time.LocalDate;

/**
 * Request DTO for updating the end date ({@code effectiveTo}) of an existing employee shift assignment
 * ({@code PATCH /api/v1/admin/employee-shifts/{id}}).
 *
 * @param effectiveTo new effective end date, or {@code null} to keep the assignment open-ended
 */
public record UpdateEmployeeShiftRequest(
        @Schema(
                description = "Ngày kết thúc hiệu lực mới (hoặc null để mở lại vô thời hạn)",
                nullable = true,
                requiredMode = Schema.RequiredMode.REQUIRED
        )
        LocalDate effectiveTo
) {
}
