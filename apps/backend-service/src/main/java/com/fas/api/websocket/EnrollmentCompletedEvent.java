package com.fas.api.websocket;

import com.fasterxml.jackson.annotation.JsonGetter;
import com.fasterxml.jackson.annotation.JsonInclude;

import java.time.OffsetDateTime;
import java.util.List;

/**
 * User-scoped enrollment completion notification sent to {@code /user/queue/enrollment}
 * matching {@code stomp-websocket.yaml} ({@code EnrollmentSuccessEvent}).
 *
 * <p>Never includes raw OTP codes, face vectors, or raw photos.
 */
@JsonInclude(JsonInclude.Include.NON_NULL)
public record EnrollmentCompletedEvent(
        String status,
        Long enrollmentSessionId,
        String sessionPurpose,
        Long employeeId,
        String employeeCode,
        String fullName,
        Integer templateCount,
        List<String> poses,
        String message,
        OffsetDateTime activatedAt) {

    public static final String STATUS_ENROLLMENT_SUCCESS = "ENROLLMENT_SUCCESS";

    /**
     * STOMP v1.0 alias for {@code employeeId}.
     */
    @JsonGetter("userId")
    public Long userId() {
        return employeeId;
    }
}
