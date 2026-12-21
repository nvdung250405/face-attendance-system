package com.fas.api.dto.response;

import io.swagger.v3.oas.annotations.media.Schema;

/**
 * Unread notification count response ({@code GET /api/v1/notifications/unread-count}).
 */
public record UnreadCountResponse(
        @Schema(requiredMode = Schema.RequiredMode.REQUIRED, example = "3")
        long unreadCount
) {
}
