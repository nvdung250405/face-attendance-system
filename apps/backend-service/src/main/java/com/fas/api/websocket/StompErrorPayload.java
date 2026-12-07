package com.fas.api.websocket;

/**
 * Structured STOMP ERROR frame payload matching {@code stomp-websocket.yaml}
 * ({@code StompErrorPayload}).
 *
 * @param code        machine-readable STOMP error/revocation code
 * @param description human-readable explanation of the rejection or forced disconnect
 */
public record StompErrorPayload(
        String code,
        String description) {

    public static final String CODE_UNAUTHORIZED_TOPIC = "UNAUTHORIZED_TOPIC";
    public static final String CODE_FORBIDDEN_SITE_SCOPE = "FORBIDDEN_SITE_SCOPE";
    public static final String CODE_SESSION_REVOKED = "SESSION_REVOKED";
    public static final String CODE_ROLE_CHANGED = "ROLE_CHANGED";
    public static final String CODE_KIOSK_DEACTIVATED = "KIOSK_DEACTIVATED";
    public static final String CODE_KIOSK_SECRET_ROTATED = "KIOSK_SECRET_ROTATED";
}
