package com.fas.api.dto.conflict;

import com.fas.data.entity.OfflineSyncConflict;
import com.fas.data.enums.CaptureSource;
import com.fas.data.enums.KioskCaptureSource;
import com.fas.data.enums.OfflineSyncConflictStatus;
import io.swagger.v3.oas.annotations.media.Schema;

import java.time.Instant;

/**
 * Response DTO representing an offline sync dead-letter queue conflict record.
 */
public record OfflineSyncConflictResponse(
        @Schema(requiredMode = Schema.RequiredMode.REQUIRED)
        Long id,
        @Schema(requiredMode = Schema.RequiredMode.REQUIRED)
        String kioskId,
        @Schema(requiredMode = Schema.RequiredMode.REQUIRED)
        String localRecordId,
        @Schema(requiredMode = Schema.RequiredMode.REQUIRED)
        Long userId,
        String employeeCode,
        String fullName,
        @Schema(requiredMode = Schema.RequiredMode.REQUIRED)
        Instant punchTimestamp,
        @Schema(requiredMode = Schema.RequiredMode.REQUIRED)
        KioskCaptureSource captureSource,
        @Schema(requiredMode = Schema.RequiredMode.REQUIRED)
        String failureCode,
        String failureDetail,
        @Schema(requiredMode = Schema.RequiredMode.REQUIRED)
        OfflineSyncConflictStatus status,
        Long resolvedBy,
        Instant resolvedAt,
        String resolutionNote,
        @Schema(requiredMode = Schema.RequiredMode.REQUIRED)
        Instant createdAt
) {

    public OfflineSyncConflictResponse(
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
            Instant createdAt) {
        this(
                id,
                kioskId,
                localRecordId,
                userId,
                employeeCode,
                fullName,
                punchTimestamp,
                KioskCaptureSource.fromCaptureSource(captureSource),
                failureCode,
                failureDetail,
                status,
                resolvedBy,
                resolvedAt,
                resolutionNote,
                createdAt
        );
    }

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
                KioskCaptureSource.fromCaptureSource(entity.getCaptureSource()),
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
