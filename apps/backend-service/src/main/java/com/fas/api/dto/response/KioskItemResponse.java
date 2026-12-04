package com.fas.api.dto.response;

import com.fas.data.enums.KioskStatus;

import java.time.Instant;

/**
 * Kiosk metadata and connectivity status DTO.
 */
public record KioskItemResponse(
        String id,
        Long siteId,
        String locationName,
        Boolean isActive,
        KioskStatus status,
        Instant lastPingAt,
        Integer offlineCacheTtlHours,
        Instant createdAt,
        boolean isOnline
) {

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
                createdAt,
                isOnline
        );
    }
}
