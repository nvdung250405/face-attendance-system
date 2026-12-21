package com.fas.security.websocket;

/**
 * Metadata attached to STOMP {@link org.springframework.security.core.Authentication}
 * details after successful {@code CONNECT} authentication.
 */
public record StompSessionDetails(
        Long userId,
        String kioskId,
        Long siteId,
        String role,
        Integer tokenVersion) {
}
