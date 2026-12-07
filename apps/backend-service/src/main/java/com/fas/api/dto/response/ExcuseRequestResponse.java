package com.fas.api.dto.response;

import com.fas.data.entity.ExcuseRequest;
import com.fas.data.enums.ExcuseRequestStatus;
import com.fas.data.enums.ExcuseType;
import com.fas.data.enums.PunchType;
import com.fasterxml.jackson.annotation.JsonGetter;

import java.time.Instant;
import java.time.LocalDate;

/**
 * Response DTO for an employee attendance excuse request.
 */
public record ExcuseRequestResponse(
        Long id,
        Long userId,
        String employeeCode,
        String fullName,
        ExcuseType excuseType,
        Long attendanceLogId,
        LocalDate targetDate,
        PunchType punchType,
        Instant originalPunchTimestamp,
        Instant requestedPunchTimestamp,
        String reason,
        ExcuseRequestStatus status,
        Long decidedById,
        String decidedByName,
        Instant decidedAt,
        String rejectionReason,
        Instant createdAt,
        Instant updatedAt
) {

    /**
     * OpenAPI {@code ExcuseRequest.decidedBy} alias.
     */
    @JsonGetter("decidedBy")
    public Long decidedBy() {
        return decidedById;
    }

    public ExcuseRequestResponse(
            Long id,
            Long userId,
            String employeeCode,
            String fullName,
            Long attendanceLogId,
            Instant originalPunchTimestamp,
            Instant requestedPunchTimestamp,
            String reason,
            ExcuseRequestStatus status,
            Long decidedById,
            String decidedByName,
            Instant decidedAt,
            String rejectionReason,
            Instant createdAt,
            Instant updatedAt) {
        this(
                id,
                userId,
                employeeCode,
                fullName,
                ExcuseType.ADJUST_PUNCH,
                attendanceLogId,
                null,
                PunchType.CHECK_IN,
                originalPunchTimestamp,
                requestedPunchTimestamp,
                reason,
                status,
                decidedById,
                decidedByName,
                decidedAt,
                rejectionReason,
                createdAt,
                updatedAt
        );
    }

    public static ExcuseRequestResponse fromEntity(ExcuseRequest entity) {
        Long attendanceLogId = entity.getAttendanceLog() != null ? entity.getAttendanceLog().getId() : null;
        Instant originalPunchTime = entity.getAttendanceLog() != null ? entity.getAttendanceLog().getPunchTimestamp() : null;

        Long decidedById = entity.getDecidedBy() != null ? entity.getDecidedBy().getId() : null;
        String decidedByName = entity.getDecidedBy() != null ? entity.getDecidedBy().getFullName() : null;

        return new ExcuseRequestResponse(
                entity.getId(),
                entity.getUser() != null ? entity.getUser().getId() : null,
                entity.getUser() != null ? entity.getUser().getEmployeeCode() : null,
                entity.getUser() != null ? entity.getUser().getFullName() : null,
                entity.getExcuseType() != null ? entity.getExcuseType() : ExcuseType.ADJUST_PUNCH,
                attendanceLogId,
                entity.getTargetDate(),
                entity.getPunchType() != null ? entity.getPunchType() : PunchType.CHECK_IN,
                originalPunchTime,
                entity.getRequestedPunchTimestamp(),
                entity.getReason(),
                entity.getStatus(),
                decidedById,
                decidedByName,
                entity.getDecidedAt(),
                entity.getRejectionReason(),
                entity.getCreatedAt(),
                entity.getUpdatedAt()
        );
    }
}
