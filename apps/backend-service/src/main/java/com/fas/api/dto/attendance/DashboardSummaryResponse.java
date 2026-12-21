package com.fas.api.dto.attendance;

import java.time.LocalDate;

/**
 * Response DTO for the live attendance dashboard KPI summary.
 */
public record DashboardSummaryResponse(
        LocalDate date,
        long totalActiveEmployees,
        long checkedInCount,
        long onTimeCount,
        long lateCount,
        long absentCount,
        long onLeaveCount,
        long incompleteCount,
        long openDlqCount
) {
}
