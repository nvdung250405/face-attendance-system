package com.fas.common.util;

import java.time.ZoneId;

/**
 * Shared timezone constants for the FAS backend.
 */
public final class TimeConstants {

    /**
     * Standard API contract timezone: ISO-8601 with +07:00 offset.
     */
    public static final ZoneId VIETNAM_ZONE = ZoneId.of("Asia/Ho_Chi_Minh");

    private TimeConstants() {
    }
}
