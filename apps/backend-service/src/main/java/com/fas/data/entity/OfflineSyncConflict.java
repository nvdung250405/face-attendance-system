package com.fas.data.entity;

import com.fas.data.enums.CaptureSource;
import com.fas.data.enums.OfflineSyncConflictStatus;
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

import java.time.Instant;

/**
 * Dead-letter queue entity for permanent offline kiosk sync failures.
 */
@Entity
@Table(
        name = "offline_sync_conflicts",
        uniqueConstraints = {
                @UniqueConstraint(
                        name = "uq_offline_conflict_kiosk_local",
                        columnNames = {"kiosk_id", "local_record_id"}
                )
        }
)
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class OfflineSyncConflict {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "kiosk_id", nullable = false)
    private Kiosk kiosk;

    @Column(name = "local_record_id", nullable = false, length = 64)
    private String localRecordId;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "user_id", nullable = false)
    private User user;

    @Column(name = "punch_timestamp", nullable = false)
    private Instant punchTimestamp;

    @Enumerated(EnumType.STRING)
    @Column(name = "capture_source", nullable = false, length = 32)
    private CaptureSource captureSource;

    @Column(name = "failure_code", nullable = false, length = 64)
    private String failureCode;

    @Column(name = "failure_detail", columnDefinition = "TEXT")
    private String failureDetail;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 32)
    @Builder.Default
    private OfflineSyncConflictStatus status = OfflineSyncConflictStatus.OPEN;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "resolved_by")
    private User resolvedBy;

    @Column(name = "resolved_at")
    private Instant resolvedAt;

    @Column(name = "resolution_note", columnDefinition = "TEXT")
    private String resolutionNote;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    @PrePersist
    protected void onCreate() {
        if (createdAt == null) {
            createdAt = Instant.now();
        }
        if (status == null) {
            status = OfflineSyncConflictStatus.OPEN;
        }
    }
}
