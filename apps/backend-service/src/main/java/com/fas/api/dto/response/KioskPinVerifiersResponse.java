package com.fas.api.dto.response;

import java.util.List;

/**
 * Unicast response payload for Edge Kiosk offline PIN vault synchronization (ADR-0005).
 */
public record KioskPinVerifiersResponse(
        Long siteId,
        Long watermark,
        Integer offlineCacheTtlHours,
        List<KioskPinVerifierEntry> verifiers
) {
}
