package com.fas.api.dto.kiosk;

import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.List;

/**
 * Response DTO for {@code POST /api/v1/kiosk/ping}.
 */
public record KioskPingResponse(
        String kioskId,
        String status,
        OffsetDateTime lastPingAt,
        int offlineCacheTtlHours,
        Instant serverTime,
        List<String> resolvedLocalIds,
        String nextDlqCursor
) {
}
