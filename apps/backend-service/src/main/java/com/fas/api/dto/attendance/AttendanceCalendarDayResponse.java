package com.fas.api.dto.attendance;

import com.fas.data.enums.CalendarDayStatus;

import java.time.LocalDate;
import java.time.OffsetDateTime;

/**
 * Single day entry in an employee monthly attendance calendar.
 */
public record AttendanceCalendarDayResponse(
        LocalDate workDate,
        CalendarDayStatus dayStatus,
        OffsetDateTime checkInAt,
        OffsetDateTime checkOutAt,
        int lateMinutes,
        int overtimeMinutes,
        String holidayName,
        String leaveType
) {
}
