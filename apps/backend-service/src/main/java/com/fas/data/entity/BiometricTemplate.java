package com.fas.data.entity;

import com.fas.data.enums.PoseType;
import jakarta.persistence.*;
import lombok.*;

import java.time.Instant;

/**
 * Thực thể Mẫu Sinh trắc học Mã hóa (DATA-BE-005 - biometric_templates).
 */
@Entity
@Table(name = "biometric_templates")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class BiometricTemplate {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "user_id", nullable = false)
    private User user;

    @Column(name = "encrypted_vector", nullable = false, columnDefinition = "BYTEA")
    private byte[] encryptedVector;

    @Column(name = "encryption_iv", nullable = false, columnDefinition = "BYTEA")
    private byte[] encryptionIv;

    @Column(name = "encryption_nonce", columnDefinition = "BYTEA")
    private byte[] encryptionNonce;

    @Column(name = "key_version", nullable = false)
    @Builder.Default
    private Short keyVersion = 1;

    @Enumerated(EnumType.STRING)
    @Column(name = "pose_type", nullable = false, length = 20)
    @Builder.Default
    private PoseType poseType = PoseType.FRONTAL;

    @Column(nullable = false, length = 32)
    @Builder.Default
    private String algorithm = "ARCFACE_512D";

    @Column(nullable = false)
    @Builder.Default
    private Integer version = 1;

    @Column(name = "is_active", nullable = false)
    @Builder.Default
    private Boolean isActive = true;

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
        if (encryptionNonce == null && encryptionIv != null) {
            encryptionNonce = encryptionIv;
        }
        if (encryptionIv == null && encryptionNonce != null) {
            encryptionIv = encryptionNonce;
        }
        if (keyVersion == null) {
            keyVersion = 1;
        }
    }

    @PreUpdate
    protected void onUpdate() {
        updatedAt = Instant.now();
    }
}
