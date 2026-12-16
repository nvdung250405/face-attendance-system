package com.fas.api.dto.response;

import io.swagger.v3.oas.annotations.media.Schema;

import java.time.LocalTime;
import java.util.List;

/**
 * Response DTO representing a shift definition.
 */
public record ShiftResponse(
        Long id,
        String shiftCode,
        String shiftName,
        @Schema(type = "string", format = "time", example = "08:00:00")
        LocalTime startTime,
        @Schema(type = "string", format = "time", example = "17:00:00")
        LocalTime endTime,
        Integer gracePeriodMinutes,
        Boolean isActive,
        Boolean isOvernight,
        List<String> workingDays,
        Integer maxPairingWindowHours) {

    public ShiftResponse(
            Long id,
            String shiftCode,
            String shiftName,
            LocalTime startTime,
            LocalTime endTime,
            Integer gracePeriodMinutes,
            Boolean isActive) {
        this(id, shiftCode, shiftName, startTime, endTime, gracePeriodMinutes, isActive, false,
                List.of("MON", "TUE", "WED", "THU", "FRI"), 16);
    }

    public ShiftResponse(
            Long id,
            String shiftCode,
            String shiftName,
            LocalTime startTime,
            LocalTime endTime,
            Integer gracePeriodMinutes,
            Boolean isActive,
            Boolean isOvernight) {
        this(id, shiftCode, shiftName, startTime, endTime, gracePeriodMinutes, isActive, isOvernight,
                List.of("MON", "TUE", "WED", "THU", "FRI"), 16);
    }
}
