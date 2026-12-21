package com.fas.api.dto.leave;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.time.LocalDate;

/**
 * Request payload for recording an employee leave entry.
 *
 * @param userId    target employee identifier
 * @param leaveType leave category code (e.g., ANNUAL_LEAVE)
 * @param startDate inclusive start date
 * @param endDate   inclusive end date
 * @param note      optional leave note
 */
public record CreateLeaveRecordRequest(
        @NotNull(message = "Mã người dùng không được để trống")
        Long userId,

        @NotBlank(message = "Loại nghỉ phép không được để trống")
        @Size(max = 32, message = "Loại nghỉ phép không được vượt quá 32 ký tự")
        String leaveType,

        @NotNull(message = "Ngày bắt đầu không được để trống")
        LocalDate startDate,

        @NotNull(message = "Ngày kết thúc không được để trống")
        LocalDate endDate,

        @Size(max = 500, message = "Ghi chú không được vượt quá 500 ký tự")
        String note
) {
}
