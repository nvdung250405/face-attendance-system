package com.fas.api.dto.request;

import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.time.LocalTime;
import java.util.List;

/**
 * Request DTO for creating a shift definition ({@code POST /api/v1/admin/shifts}).
 */
public record CreateShiftRequest(
        @Size(max = 32, message = "Mã ca không được vượt quá 32 ký tự")
        String shiftCode,

        @NotBlank(message = "Tên ca không được để trống")
        @Size(max = 64, message = "Tên ca không được vượt quá 64 ký tự")
        String shiftName,

        @NotNull(message = "Giờ bắt đầu không được để trống")
        @Schema(type = "string", format = "time", example = "08:00:00")
        LocalTime startTime,

        @NotNull(message = "Giờ kết thúc không được để trống")
        @Schema(type = "string", format = "time", example = "17:00:00")
        LocalTime endTime,

        @Min(value = 0, message = "Thời gian ân hạn tối thiểu là 0 phút")
        @Max(value = 60, message = "Thời gian ân hạn tối đa là 60 phút")
        Integer gracePeriodMinutes,

        Boolean isOvernight,

        List<String> workingDays,

        @Min(value = 8, message = "Cửa sổ ghép ca tối thiểu 8 giờ")
        @Max(value = 20, message = "Cửa sổ ghép ca tối đa 20 giờ")
        Integer maxPairingWindowHours,

        Boolean isActive) {

    public CreateShiftRequest(
            String shiftCode,
            String shiftName,
            LocalTime startTime,
            LocalTime endTime,
            Integer gracePeriodMinutes) {
        this(shiftCode, shiftName, startTime, endTime, gracePeriodMinutes, false, null, null, true);
    }

    public CreateShiftRequest(
            String shiftCode,
            String shiftName,
            LocalTime startTime,
            LocalTime endTime,
            Integer gracePeriodMinutes,
            Boolean isOvernight) {
        this(shiftCode, shiftName, startTime, endTime, gracePeriodMinutes, isOvernight, null, null, true);
    }
}
