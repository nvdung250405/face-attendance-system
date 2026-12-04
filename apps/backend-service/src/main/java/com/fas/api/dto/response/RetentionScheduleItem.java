package com.fas.api.dto.response;

import java.time.Instant;

/**
 * Bản ghi lịch trình lưu trữ và tiêu hủy dữ liệu sinh trắc học phục vụ DPO (API-BE-031, FR-BE-016).
 */
public record RetentionScheduleItem(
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
        String retentionType
) {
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
                isDisposed ? 0 : 1, isDisposed, processedAt, retentionType);
    }
}
