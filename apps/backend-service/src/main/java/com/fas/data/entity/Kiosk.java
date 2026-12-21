package com.fas.data.entity;

import jakarta.persistence.*;
import lombok.*;

import java.time.Instant;

/**
 * Thực thể Trạm Kiosk (DATA-BE-007 - kiosks).
 */
@Entity
@Table(name = "kiosks")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class Kiosk {

    @Id
    @Column(length = 64)
    private String id;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "site_id")
    private Site site;

    @Column(name = "location_name", nullable = false, length = 128)
    private String locationName;

    @Column(name = "secret_token_hash", nullable = false, length = 255)
    private String secretTokenHash;

    @Column(name = "is_active", nullable = false)
    @Builder.Default
    private Boolean isActive = true;

    @Column(name = "offline_cache_ttl_hours", nullable = false)
    @Builder.Default
    private Integer offlineCacheTtlHours = 24;

    @Column(name = "last_ping_at")
    private Instant lastPingAt;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;

    @PrePersist
    protected void onCreate() {
        Instant now = Instant.now();
        if (createdAt == null) {
            createdAt = now;
        }
        if (updatedAt == null) {
            updatedAt = now;
        }
        if (offlineCacheTtlHours == null) {
            offlineCacheTtlHours = 24;
        }
    }

    @PreUpdate
    protected void onUpdate() {
        updatedAt = Instant.now();
    }
}
