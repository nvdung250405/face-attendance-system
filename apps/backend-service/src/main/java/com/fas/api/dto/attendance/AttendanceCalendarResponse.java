package com.fas.api.dto.attendance;

import java.util.List;

/**
 * Monthly employee attendance calendar response.
 */
public record AttendanceCalendarResponse(
        int year,
        int month,
        List<AttendanceCalendarDayResponse> days
) {
}
