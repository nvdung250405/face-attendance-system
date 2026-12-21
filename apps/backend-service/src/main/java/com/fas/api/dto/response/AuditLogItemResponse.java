package com.fas.api.dto.response;

import java.time.Instant;

/**
 * Bản ghi nhật ký kiểm toán trả về cho Quản trị viên và DPO (API-BE-030, FR-BE-016, ADR-0007).
 */
public record AuditLogItemResponse(
        Long id,
        Long actorId,
        String actorEmail,
        String action,
        String entityType,
        String entityId,
        Object beforeState,
        Object afterState,
        String ipAddress,
        boolean isFallbackOverride,
        Instant createdAt
) {
    public AuditLogItemResponse(
            Long id,
            Long actorId,
            String actorEmail,
            String action,
            String entityType,
            String entityId,
            Object beforeState,
            Object afterState,
            String ipAddress,
            Instant createdAt) {
        this(id, actorId, actorEmail, action, entityType, entityId,
                beforeState, afterState, ipAddress, false, createdAt);
    }
}
