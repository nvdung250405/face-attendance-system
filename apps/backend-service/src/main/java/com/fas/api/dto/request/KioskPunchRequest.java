package com.fas.api.dto.request;

import com.fasterxml.jackson.annotation.JsonAlias;
import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Positive;

import java.math.BigDecimal;
import java.time.OffsetDateTime;

/**
 * Request payload for recording an online kiosk attendance punch ({@code POST /api/v1/kiosk/punch}).
 */
public record KioskPunchRequest(
        @JsonAlias("userId")
        @NotNull(message = "employeeId không được để trống")
        @Positive(message = "employeeId phải là số nguyên dương")
        Long employeeId,

        @NotNull(message = "punchTimestamp không được để trống")
        OffsetDateTime punchTimestamp,

        @JsonAlias("captureSource")
        @NotBlank(message = "verificationMethod không được để trống")
        @Pattern(
                regexp = "VERIFICATION_FACE|VERIFICATION_PIN|KIOSK_FACE|KIOSK_PIN",
                message = "verificationMethod chỉ chấp nhận VERIFICATION_FACE, VERIFICATION_PIN, KIOSK_FACE hoặc KIOSK_PIN")
        String verificationMethod,

        @JsonAlias("similarityScore")
        @DecimalMin(value = "0.0", message = "confidenceScore phải nằm trong khoảng 0.0 đến 1.0")
        @DecimalMax(value = "1.0", message = "confidenceScore phải nằm trong khoảng 0.0 đến 1.0")
        BigDecimal confidenceScore,

        @DecimalMin(value = "0.0", message = "livenessScore phải nằm trong khoảng 0.0 đến 1.0")
        @DecimalMax(value = "1.0", message = "livenessScore phải nằm trong khoảng 0.0 đến 1.0")
        BigDecimal livenessScore,

        String siteTimezone) {

    public KioskPunchRequest(
            Long employeeId,
            OffsetDateTime punchTimestamp,
            String verificationMethod,
            BigDecimal confidenceScore) {
        this(employeeId, punchTimestamp, verificationMethod, confidenceScore, null, null);
    }
}
