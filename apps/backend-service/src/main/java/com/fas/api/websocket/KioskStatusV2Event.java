package com.fas.api.websocket;

import com.fas.data.enums.KioskStatus;
import com.fasterxml.jackson.annotation.JsonInclude;

import java.time.OffsetDateTime;
import java.util.Locale;

/**
 * Kiosk fleet status event broadcast on {@code /topic/kiosk-status}
 * matching {@code stomp-websocket.yaml} ({@code KioskStatusEvent}).
 */
@JsonInclude(JsonInclude.Include.NON_NULL)
public record KioskStatusV2Event(
        String kioskId,
        Long siteId,
        String status,
        OffsetDateTime lastPingAt,
        Integer dlqCount) {

    public static final String STATUS_ACTIVE_ONLINE = KioskStatus.ACTIVE_ONLINE.name();
    public static final String STATUS_ACTIVE_OFFLINE = KioskStatus.ACTIVE_OFFLINE.name();
    public static final String STATUS_INACTIVE = KioskStatus.INACTIVE.name();

    /**
     * Normalizes legacy ({@code ONLINE}, {@code OFFLINE}) and v2 status labels to
     * {@code ACTIVE_ONLINE}, {@code ACTIVE_OFFLINE}, or {@code INACTIVE}.
     */
    public static String normalizeStatus(String rawStatus) {
        if (rawStatus == null || rawStatus.isBlank()) {
            return STATUS_ACTIVE_OFFLINE;
        }
        String normalized = rawStatus.trim().toUpperCase(Locale.ROOT);
        return switch (normalized) {
            case "ONLINE", "ACTIVE_ONLINE" -> STATUS_ACTIVE_ONLINE;
            case "OFFLINE", "ACTIVE_OFFLINE" -> STATUS_ACTIVE_OFFLINE;
            case "INACTIVE", "DISABLED" -> STATUS_INACTIVE;
            default -> normalized;
        };
    }
}
