package com.fas.api.dto.response;

import com.fas.data.enums.KioskStatus;
import io.swagger.v3.oas.annotations.media.Schema;

import java.time.Instant;

/**
 * Kiosk metadata and connectivity status DTO.
 */
public record KioskItemResponse(
        @Schema(requiredMode = Schema.RequiredMode.REQUIRED)
        String id,
        @Schema(requiredMode = Schema.RequiredMode.REQUIRED)
        Long siteId,
        @Schema(requiredMode = Schema.RequiredMode.REQUIRED)
        String locationName,
        @Schema(requiredMode = Schema.RequiredMode.REQUIRED)
        Boolean isActive,
        @Schema(requiredMode = Schema.RequiredMode.REQUIRED)
        KioskStatus status,
        Instant lastPingAt,
        @Schema(requiredMode = Schema.RequiredMode.REQUIRED)
        Integer offlineCacheTtlHours,
        @Schema(requiredMode = Schema.RequiredMode.REQUIRED)
        int dlqCount,
        Instant createdAt,
        boolean isOnline
) {

    public KioskItemResponse(
            String id,
            Long siteId,
            String locationName,
            Boolean isActive,
            KioskStatus status,
            Instant lastPingAt,
            Integer offlineCacheTtlHours,
            Instant createdAt,
            boolean isOnline) {
        this(id, siteId, locationName, isActive, status, lastPingAt,
                offlineCacheTtlHours, 0, createdAt, isOnline);
    }

    public KioskItemResponse(
            String id,
            String locationName,
            Boolean isActive,
            Instant lastPingAt,
            Instant createdAt,
            boolean isOnline) {
        this(
                id,
                null,
                locationName,
                isActive,
                !Boolean.TRUE.equals(isActive)
                        ? KioskStatus.INACTIVE
                        : (isOnline ? KioskStatus.ACTIVE_ONLINE : KioskStatus.ACTIVE_OFFLINE),
                lastPingAt,
                24,
                0,
                createdAt,
                isOnline
        );
    }
}
