package com.fas.api.dto.attendance;

import com.fas.data.entity.AttendanceModificationHistory;
import com.fas.data.enums.AttendanceStatus;

import java.time.Instant;

/**
 * Immutable attendance modification history record DTO.
 */
public record AttendanceModificationHistoryResponse(
        Long id,
        Long attendanceLogId,
        Instant originalTimestamp,
        Instant updatedTimestamp,
        AttendanceStatus originalStatus,
        AttendanceStatus updatedStatus,
        Long modifiedBy,
        String modifiedByIdentifier,
        String reason,
        Instant modifiedAt
) {

    /**
     * Maps an {@link AttendanceModificationHistory} entity to response DTO.
     */
    public static AttendanceModificationHistoryResponse fromEntity(AttendanceModificationHistory entity) {
        return new AttendanceModificationHistoryResponse(
                entity.getId(),
                entity.getAttendanceLogId(),
                entity.getOriginalTimestamp(),
                entity.getUpdatedTimestamp(),
                parseStatus(entity.getOriginalStatus()),
                parseStatus(entity.getUpdatedStatus()),
                entity.getModifiedByUser() != null ? entity.getModifiedByUser().getId() : null,
                entity.getModifiedBy(),
                entity.getReason(),
                entity.getCreatedAt()
        );
    }

    private static AttendanceStatus parseStatus(String raw) {
        if (raw == null || raw.isBlank()) {
            return null;
        }
        try {
            return AttendanceStatus.valueOf(raw.trim());
        } catch (IllegalArgumentException ex) {
            return null;
        }
    }
}
