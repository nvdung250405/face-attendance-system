package com.fas.data.entity;

import com.fas.data.enums.AttendanceStatus;
import com.fas.data.enums.CaptureSource;
import com.fas.data.enums.PunchType;
import com.fas.data.enums.VerificationMethod;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.PrePersist;
import jakarta.persistence.Table;
import jakarta.persistence.UniqueConstraint;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;

/**
 * Thực thể Nhật ký Điểm danh (DATA-BE-004 - attendance_logs).
 */
@Entity
@Table(
        name = "attendance_logs",
        uniqueConstraints = {
                @UniqueConstraint(
                        name = "uq_punch_user_time_type",
                        columnNames = {"user_id", "punch_timestamp", "punch_type"}
                ),
                @UniqueConstraint(
                        name = "idx_attendance_unique_punch",
                        columnNames = {"user_id", "punch_timestamp"}
                )
        }
)
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class AttendanceLog {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "user_id", nullable = false)
    private User user;

    @Column(name = "punch_timestamp", nullable = false)
    private Instant punchTimestamp;

    @Enumerated(EnumType.STRING)
    @Column(name = "punch_type", nullable = false, length = 16)
    private PunchType punchType;

    @Enumerated(EnumType.STRING)
    @Column(name = "capture_source", nullable = false, length = 32)
    @Builder.Default
    private CaptureSource captureSource = CaptureSource.KIOSK_FACE;

    @Enumerated(EnumType.STRING)
    @Column(name = "verification_method", length = 32)
    private VerificationMethod verificationMethod;

    @Column(name = "confidence_score", precision = 5, scale = 4)
    private BigDecimal confidenceScore;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "kiosk_id")
    private Kiosk kiosk;

    @Column(name = "site_timezone", nullable = false, length = 64)
    @Builder.Default
    private String siteTimezone = "Asia/Ho_Chi_Minh";

    @Column(name = "work_date")
    private LocalDate workDate;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 32)
    @Builder.Default
    private AttendanceStatus status = AttendanceStatus.ON_TIME;

    @Column(name = "late_minutes", nullable = false)
    @Builder.Default
    private Integer lateMinutes = 0;

    @Column(name = "overtime_minutes", nullable = false)
    @Builder.Default
    private Integer overtimeMinutes = 0;

    @Column(name = "is_offline_sync", nullable = false)
    @Builder.Default
    private Boolean isOfflineSync = false;

    @Column(name = "offline_pin_verified", nullable = false)
    @Builder.Default
    private Boolean offlinePinVerified = false;

    @Column(name = "verifier_pin_updated_at")
    private Instant verifierPinUpdatedAt;

    @Column(name = "idempotency_key", length = 64)
    private String idempotencyKey;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    @PrePersist
    protected void onCreate() {
        if (createdAt == null) {
            createdAt = Instant.now();
        }
        if (siteTimezone == null || siteTimezone.isBlank()) {
            siteTimezone = "Asia/Ho_Chi_Minh";
        }
        if (workDate == null && punchTimestamp != null) {
            workDate = punchTimestamp.atZone(ZoneId.of(siteTimezone)).toLocalDate();
        }
        if (captureSource == null) {
            captureSource = deriveCaptureSource(verificationMethod);
        }
        if (offlinePinVerified == null) {
            offlinePinVerified = false;
        }
    }

    private static CaptureSource deriveCaptureSource(VerificationMethod method) {
        if (method == VerificationMethod.VERIFICATION_PIN || method == VerificationMethod.FALLBACK_PIN) {
            return CaptureSource.KIOSK_PIN;
        }
        if (method == VerificationMethod.MANUAL_HR || method == VerificationMethod.HR_OVERRIDE) {
            return CaptureSource.HR_MANUAL;
        }
        return CaptureSource.KIOSK_FACE;
    }
}
