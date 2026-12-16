package com.fas.api.dto.request;

import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.Size;

import java.time.LocalTime;
import java.util.List;

/**
 * Request DTO for updating a shift definition via {@code PUT} or {@code PATCH}
 * ({@code /api/v1/admin/shifts/{id}}).
 */
public record UpdateShiftRequest(
        @Size(max = 32, message = "Mã ca không được vượt quá 32 ký tự")
        String shiftCode,

        @Size(max = 64, message = "Tên ca không được vượt quá 64 ký tự")
        String shiftName,

        @Schema(type = "string", format = "time", example = "08:00:00")
        LocalTime startTime,

        @Schema(type = "string", format = "time", example = "17:00:00")
        LocalTime endTime,

        @Min(value = 0, message = "Thời gian ân hạn tối thiểu là 0 phút")
        @Max(value = 60, message = "Thời gian ân hạn tối đa là 60 phút")
        Integer gracePeriodMinutes,

        Boolean isActive,

        Boolean isOvernight,

        List<String> workingDays,

        @Min(value = 8, message = "Cửa sổ ghép ca tối thiểu 8 giờ")
        @Max(value = 20, message = "Cửa sổ ghép ca tối đa 20 giờ")
        Integer maxPairingWindowHours) {

    public UpdateShiftRequest(
            String shiftName,
            LocalTime startTime,
            LocalTime endTime,
            Integer gracePeriodMinutes,
            Boolean isActive) {
        this(null, shiftName, startTime, endTime, gracePeriodMinutes, isActive, false, null, null);
    }

    public UpdateShiftRequest(
            String shiftName,
            LocalTime startTime,
            LocalTime endTime,
            Integer gracePeriodMinutes,
            Boolean isActive,
            Boolean isOvernight) {
        this(null, shiftName, startTime, endTime, gracePeriodMinutes, isActive, isOvernight, null, null);
    }
}
