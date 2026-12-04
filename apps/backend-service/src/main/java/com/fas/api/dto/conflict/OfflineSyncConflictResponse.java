package com.fas.api.dto.conflict;

import com.fas.data.entity.OfflineSyncConflict;
import com.fas.data.enums.CaptureSource;
import com.fas.data.enums.OfflineSyncConflictStatus;

import java.time.Instant;

/**
 * Response DTO representing an offline sync dead-letter queue conflict record.
 */
public record OfflineSyncConflictResponse(
        Long id,
        String kioskId,
        String localRecordId,
        Long userId,
        String employeeCode,
        String fullName,
        Instant punchTimestamp,
        CaptureSource captureSource,
        String failureCode,
        String failureDetail,
        OfflineSyncConflictStatus status,
        Long resolvedBy,
        Instant resolvedAt,
        String resolutionNote,
        Instant createdAt
) {

    /**
     * Maps an {@link OfflineSyncConflict} entity to {@link OfflineSyncConflictResponse}.
     */
    public static OfflineSyncConflictResponse fromEntity(OfflineSyncConflict entity) {
        return new OfflineSyncConflictResponse(
                entity.getId(),
                entity.getKiosk() != null ? entity.getKiosk().getId() : null,
                entity.getLocalRecordId(),
                entity.getUser() != null ? entity.getUser().getId() : null,
                entity.getUser() != null ? entity.getUser().getEmployeeCode() : null,
                entity.getUser() != null ? entity.getUser().getFullName() : null,
                entity.getPunchTimestamp(),
                entity.getCaptureSource(),
                entity.getFailureCode(),
                entity.getFailureDetail(),
                entity.getStatus(),
                entity.getResolvedBy() != null ? entity.getResolvedBy().getId() : null,
                entity.getResolvedAt(),
                entity.getResolutionNote(),
                entity.getCreatedAt()
        );
    }
}
