package com.fas.api.dto.kiosk;

import jakarta.validation.constraints.Min;

/**
 * Optional request body for kiosk heartbeat {@code POST /api/v1/kiosk/ping}.
 */
public record KioskPingRequest(
        String appVersion,
        @Min(value = 0, message = "dlqCount phải lớn hơn hoặc bằng 0")
        Integer dlqCount,
        Long clockSkewMs,
        String dlqResolutionCursor
) {
}
