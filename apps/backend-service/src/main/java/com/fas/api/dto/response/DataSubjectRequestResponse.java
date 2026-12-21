package com.fas.api.dto.response;

import com.fas.data.entity.DataSubjectRequest;
import com.fas.data.enums.DataSubjectRequestStatus;
import com.fas.data.enums.DataSubjectRequestType;

import java.time.Instant;

/**
 * Phản hồi Yêu cầu Dữ liệu Cá nhân (DATA-BE-024, FR-BE-022, API-BE-042).
 */
public record DataSubjectRequestResponse(
        Long id,
        Long userId,
        String employeeCode,
        String fullName,
        DataSubjectRequestType requestType,
        String detail,
        String description,
        DataSubjectRequestStatus status,
        Instant dueAt,
        boolean isOverdue,
        Long handledBy,
        Long handledById,
        String handledByName,
        String response,
        String reviewNote,
        Instant respondedAt,
        Instant createdAt,
        Instant updatedAt
) {
    public DataSubjectRequestResponse(
            Long id,
            Long userId,
            String employeeCode,
            String fullName,
            DataSubjectRequestType requestType,
            String detail,
            DataSubjectRequestStatus status,
            Long handledById,
            String handledByName,
            String response,
            Instant respondedAt,
            Instant createdAt,
            Instant updatedAt) {
        this(id, userId, employeeCode, fullName, requestType, detail, detail,
                status, null, false, handledById, handledById, handledByName,
                response, response, respondedAt, createdAt, updatedAt);
    }

    public static DataSubjectRequestResponse fromEntity(DataSubjectRequest entity) {
        return fromEntity(entity, Instant.now());
    }

    public static DataSubjectRequestResponse fromEntity(DataSubjectRequest entity, Instant now) {
        Long handledById = entity.getHandledBy() != null ? entity.getHandledBy().getId() : null;
        String handledByName = entity.getHandledBy() != null ? entity.getHandledBy().getFullName() : null;
        String description = entity.getDescription() != null ? entity.getDescription() : entity.getDetail();
        String detail = entity.getDetail() != null ? entity.getDetail() : entity.getDescription();
        String reviewNote = entity.getReviewNote() != null ? entity.getReviewNote() : entity.getResponse();
        String response = entity.getResponse() != null ? entity.getResponse() : entity.getReviewNote();
        boolean overdue = entity.getDueAt() != null
                && entity.getStatus() != DataSubjectRequestStatus.FULFILLED
                && entity.getStatus() != DataSubjectRequestStatus.REJECTED
                && entity.getDueAt().isBefore(now);

        return new DataSubjectRequestResponse(
                entity.getId(),
                entity.getUser() != null ? entity.getUser().getId() : null,
                entity.getUser() != null ? entity.getUser().getEmployeeCode() : null,
                entity.getUser() != null ? entity.getUser().getFullName() : null,
                entity.getRequestType(),
                detail,
                description,
                entity.getStatus(),
                entity.getDueAt(),
                overdue,
                handledById,
                handledById,
                handledByName,
                response,
                reviewNote,
                entity.getRespondedAt(),
                entity.getCreatedAt(),
                entity.getUpdatedAt()
        );
    }
}
