package com.fas.api.dto.request;

import com.fasterxml.jackson.annotation.JsonAlias;
import jakarta.validation.constraints.AssertTrue;
import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

import java.math.BigDecimal;
import java.time.OffsetDateTime;

/**
 * Offline punch item in {@code POST /api/v1/kiosk/sync-batch}.
 * Supports both V2 OpenAPI fields and legacy V1 field names via {@code @JsonAlias}.
 */
public record OfflinePunchRecord(
        @Size(max = 64, message = "localRecordId không được vượt quá 64 ký tự")
        String localRecordId,

        Long localQueueId,

        @Size(max = 64, message = "idempotencyKey không được vượt quá 64 ký tự")
        String idempotencyKey,

        @JsonAlias("employeeId")
        @NotNull(message = "userId không được để trống")
        Long userId,

        @NotNull(message = "punchTimestamp không được để trống")
        OffsetDateTime punchTimestamp,

        @JsonAlias("verificationMethod")
        @NotBlank(message = "captureSource không được để trống")
        @Pattern(
                regexp = "KIOSK_FACE|KIOSK_PIN|VERIFICATION_FACE|VERIFICATION_PIN",
                message = "captureSource chỉ chấp nhận KIOSK_FACE, KIOSK_PIN, VERIFICATION_FACE hoặc VERIFICATION_PIN")
        String captureSource,

        @Size(max = 64, message = "siteTimezone không được vượt quá 64 ký tự")
        String siteTimezone,

        Boolean offlinePinVerified,

        OffsetDateTime verifierPinUpdatedAt,

        Long clockSkewMs,

        @DecimalMin(value = "0.0", message = "confidenceScore phải nằm trong khoảng 0.0 đến 1.0")
        @DecimalMax(value = "1.0", message = "confidenceScore phải nằm trong khoảng 0.0 đến 1.0")
        BigDecimal confidenceScore) {

    public OfflinePunchRecord(
            Long localQueueId,
            Long employeeId,
            OffsetDateTime punchTimestamp,
            String verificationMethod,
            BigDecimal confidenceScore) {
        this(
                localQueueId != null ? String.valueOf(localQueueId) : null,
                localQueueId,
                null,
                employeeId,
                punchTimestamp,
                verificationMethod,
                null,
                false,
                null,
                null,
                confidenceScore);
    }

    /**
     * Validates that either {@code localRecordId} or legacy {@code localQueueId} is provided.
     */
    @AssertTrue(message = "localRecordId không được để trống")
    public boolean hasLocalIdentifier() {
        return (localRecordId != null && !localRecordId.isBlank()) || (localQueueId != null && localQueueId > 0);
    }

    /**
     * Returns the canonical string local record identifier.
     */
    public String effectiveLocalRecordId() {
        if (localRecordId != null && !localRecordId.isBlank()) {
            return localRecordId.trim();
        }
        return localQueueId != null ? String.valueOf(localQueueId) : null;
    }

    public Long employeeId() {
        return userId;
    }

    public String verificationMethod() {
        return captureSource;
    }
}
