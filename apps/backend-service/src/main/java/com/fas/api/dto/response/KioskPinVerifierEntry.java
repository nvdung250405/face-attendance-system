package com.fas.api.dto.response;

import java.time.OffsetDateTime;

/**
 * Offline PIN verifier entry bound to a specific Edge Kiosk device (ADR-0005).
 */
public record KioskPinVerifierEntry(
        Long userId,
        String employeeCode,
        String fullName,
        String userPinSalt,
        String kioskVerifier,
        String pinVerifier,
        OffsetDateTime verifierPinUpdatedAt,
        OffsetDateTime pinUpdatedAt,
        OffsetDateTime pinLockedUntil
) {
}
