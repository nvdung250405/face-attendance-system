package com.fas.security.websocket;

import com.fas.api.websocket.StompErrorPayload;
import org.springframework.security.access.AccessDeniedException;

/**
 * {@link AccessDeniedException} carrying a structured {@link StompErrorPayload}
 * for rendering STOMP {@code ERROR} frames via {@link FasStompErrorHandler}.
 */
public class StompAccessDeniedException extends AccessDeniedException {

    private final StompErrorPayload errorPayload;

    public StompAccessDeniedException(String code, String description) {
        super(description);
        this.errorPayload = new StompErrorPayload(code, description);
    }

    public StompErrorPayload getErrorPayload() {
        return errorPayload;
    }
}
