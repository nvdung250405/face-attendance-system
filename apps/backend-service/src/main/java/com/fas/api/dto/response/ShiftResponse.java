package com.fas.api.dto.response;

import java.time.LocalTime;
import java.util.List;

/**
 * Response DTO representing a shift definition.
 */
public record ShiftResponse(
        Long id,
        String shiftCode,
        String shiftName,
        LocalTime startTime,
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
