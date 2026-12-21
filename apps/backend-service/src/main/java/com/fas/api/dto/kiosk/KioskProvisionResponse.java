package com.fas.api.dto.kiosk;

import com.fas.api.dto.response.KioskItemResponse;

/**
 * Provisioning response returning kiosk metadata and one-time plain secret.
 */
public record KioskProvisionResponse(
        KioskItemResponse kiosk,
        String kioskSecret
) {
}
