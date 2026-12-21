package com.fas.api.dto.response;

import com.fas.data.entity.PayrollPeriod;
import com.fas.data.enums.PayrollPeriodStatus;

import java.time.Instant;

/**
 * Response DTO representing a monthly payroll period.
 */
public record PayrollPeriodResponse(
        Long id,
        Integer periodYear,
        Integer periodMonth,
        PayrollPeriodStatus status,
        Long lockedBy,
        String lockedByName,
        Instant lockedAt,
        Long unlockedBy,
        String unlockedByName,
        Instant unlockedAt,
        String unlockReason,
        Instant createdAt,
        Instant updatedAt,
        long pendingExcuses,
        long incompleteLogs,
        long openConflicts
) {

    public PayrollPeriodResponse(
            Long id,
            Integer periodYear,
            Integer periodMonth,
            PayrollPeriodStatus status,
            Long lockedBy,
            String lockedByName,
            Instant lockedAt,
            Long unlockedBy,
            String unlockedByName,
            Instant unlockedAt,
            String unlockReason,
            Instant createdAt,
            Instant updatedAt) {
        this(
                id,
                periodYear,
                periodMonth,
                status,
                lockedBy,
                lockedByName,
                lockedAt,
                unlockedBy,
                unlockedByName,
                unlockedAt,
                unlockReason,
                createdAt,
                updatedAt,
                0L,
                0L,
                0L);
    }

    public Long lockedById() {
        return lockedBy;
    }

    public Long unlockedById() {
        return unlockedBy;
    }

    public static PayrollPeriodResponse fromEntity(PayrollPeriod entity) {
        return fromEntity(entity, 0L, 0L, 0L);
    }

    public static PayrollPeriodResponse fromEntity(
            PayrollPeriod entity,
            long pendingExcuses,
            long incompleteLogs,
            long openConflicts) {
        Long lockedById = entity.getLockedBy() != null ? entity.getLockedBy().getId() : null;
        String lockedByName = entity.getLockedBy() != null ? entity.getLockedBy().getFullName() : null;
        Long unlockedById = entity.getUnlockedBy() != null ? entity.getUnlockedBy().getId() : null;
        String unlockedByName = entity.getUnlockedBy() != null ? entity.getUnlockedBy().getFullName() : null;

        return new PayrollPeriodResponse(
                entity.getId(),
                entity.getPeriodYear(),
                entity.getPeriodMonth(),
                entity.getStatus(),
                lockedById,
                lockedByName,
                entity.getLockedAt(),
                unlockedById,
                unlockedByName,
                entity.getUnlockedAt(),
                entity.getUnlockReason(),
                entity.getCreatedAt(),
                entity.getUpdatedAt(),
                pendingExcuses,
                incompleteLogs,
                openConflicts
        );
    }
}
