package com.fas.api.dto.request;

import com.fasterxml.jackson.annotation.JsonAlias;
import com.fasterxml.jackson.annotation.JsonIgnore;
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
        @JsonAlias("employeeId")
        @NotNull(message = "userId không được để trống")
        @Positive(message = "userId phải là số nguyên dương")
        Long userId,

        @NotNull(message = "punchTimestamp không được để trống")
        OffsetDateTime punchTimestamp,

        @JsonAlias("verificationMethod")
        @NotBlank(message = "captureSource không được để trống")
        @Pattern(
                regexp = "VERIFICATION_FACE|VERIFICATION_PIN|KIOSK_FACE|KIOSK_PIN",
                message = "captureSource chỉ chấp nhận KIOSK_FACE, KIOSK_PIN, VERIFICATION_FACE hoặc VERIFICATION_PIN")
        String captureSource,

        @JsonAlias("confidenceScore")
        @DecimalMin(value = "0.0", message = "similarityScore phải nằm trong khoảng 0.0 đến 1.0")
        @DecimalMax(value = "1.0", message = "similarityScore phải nằm trong khoảng 0.0 đến 1.0")
        BigDecimal similarityScore,

        @DecimalMin(value = "0.0", message = "livenessScore phải nằm trong khoảng 0.0 đến 1.0")
        @DecimalMax(value = "1.0", message = "livenessScore phải nằm trong khoảng 0.0 đến 1.0")
        BigDecimal livenessScore,

        String siteTimezone) {

    public KioskPunchRequest(
            Long userId,
            OffsetDateTime punchTimestamp,
            String captureSource,
            BigDecimal similarityScore) {
        this(userId, punchTimestamp, captureSource, similarityScore, null, null);
    }

    @JsonIgnore
    public Long employeeId() {
        return userId;
    }

    @JsonIgnore
    public String verificationMethod() {
        return captureSource;
    }

    @JsonIgnore
    public BigDecimal confidenceScore() {
        return similarityScore;
    }
}
