package com.fas.api.dto.response;

import io.swagger.v3.oas.annotations.media.Schema;

import java.time.Instant;

/**
 * Bản ghi lịch trình lưu trữ và tiêu hủy dữ liệu sinh trắc học phục vụ DPO (API-BE-031, FR-BE-016).
 */
public record RetentionScheduleItem(
        Long sourceId,
        @Schema(requiredMode = Schema.RequiredMode.REQUIRED)
        Long userId,
        @Schema(requiredMode = Schema.RequiredMode.REQUIRED)
        String employeeCode,
        @Schema(requiredMode = Schema.RequiredMode.REQUIRED)
        String fullName,
        String email,
        String triggerDate,
        @Schema(requiredMode = Schema.RequiredMode.REQUIRED)
        String terminatedDate,
        String scheduledDisposalDate,
        @Schema(requiredMode = Schema.RequiredMode.REQUIRED)
        String purgeDueDate,
        int activeTemplatesCount,
        @Schema(requiredMode = Schema.RequiredMode.REQUIRED)
        int pendingPurgeTemplatesCount,
        boolean isDisposed,
        Instant processedAt,
        String retentionType
) {
    public RetentionScheduleItem(
            Long sourceId,
            Long userId,
            String employeeCode,
            String fullName,
            String email,
            String triggerDate,
            String terminatedDate,
            String scheduledDisposalDate,
            String purgeDueDate,
            int activeTemplatesCount,
            boolean isDisposed,
            Instant processedAt,
            String retentionType) {
        this(sourceId, userId, employeeCode, fullName, email, triggerDate, terminatedDate,
                scheduledDisposalDate, purgeDueDate, activeTemplatesCount, activeTemplatesCount,
                isDisposed, processedAt, retentionType);
    }

    public RetentionScheduleItem(
            Long sourceId,
            String employeeCode,
            String fullName,
            String email,
            String triggerDate,
            String scheduledDisposalDate,
            boolean isDisposed,
            Instant processedAt,
            String retentionType) {
        this(sourceId, sourceId, employeeCode, fullName, email,
                triggerDate, triggerDate, scheduledDisposalDate, scheduledDisposalDate,
                isDisposed ? 0 : 1, isDisposed ? 0 : 1, isDisposed, processedAt, retentionType);
    }
}
