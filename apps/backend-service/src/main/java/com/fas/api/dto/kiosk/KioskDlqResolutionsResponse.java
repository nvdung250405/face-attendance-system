package com.fas.api.dto.kiosk;

import java.util.List;

/**
 * Response DTO for {@code GET /api/v1/kiosk/dlq-resolutions}.
 */
public record KioskDlqResolutionsResponse(
        List<String> resolvedLocalIds,
        String nextDlqCursor
) {
}
