package com.fas.api.dto.response;

import io.swagger.v3.oas.annotations.media.Schema;

import java.time.Instant;

/**
 * Kiosk server readiness and clock synchronization response ({@code GET /api/v1/kiosk/health}).
 */
public record KioskServerHealthResponse(
        @Schema(requiredMode = Schema.RequiredMode.REQUIRED, example = "UP")
        String status,

        @Schema(requiredMode = Schema.RequiredMode.REQUIRED)
        Instant serverTime
) {
}
