package com.fas.data.entity;

import com.fas.data.enums.BiometricStatus;
import com.fas.data.enums.EmployeeStatus;
import com.fas.data.enums.EmploymentStatus;
import com.fas.data.enums.Role;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.JoinTable;
import jakarta.persistence.ManyToMany;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.PrePersist;
import jakarta.persistence.PreUpdate;
import jakarta.persistence.Table;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.time.Instant;
import java.time.LocalDate;
import java.util.LinkedHashSet;
import java.util.Set;

/**
 * Thực thể Người dùng & Nhân sự (DATA-BE-001 - users).
 */
@Entity
@Table(name = "users")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class User {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "employee_code", nullable = false, unique = true, length = 32)
    private String employeeCode;

    @Column(name = "full_name", nullable = false, length = 128)
    private String fullName;

    @Column(nullable = false, unique = true, length = 128)
    private String email;

    @Column(name = "password_hash", nullable = false, length = 255)
    private String passwordHash;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "site_id")
    private Site site;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "department_id")
    private Department departmentRef;

    @ManyToMany
    @JoinTable(
            name = "user_allowed_sites",
            joinColumns = @JoinColumn(name = "user_id"),
            inverseJoinColumns = @JoinColumn(name = "site_id")
    )
    @Builder.Default
    private Set<Site> allowedSites = new LinkedHashSet<>();

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 32)
    @Builder.Default
    private Role role = Role.EMPLOYEE;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 32)
    @Builder.Default
    private EmployeeStatus status = EmployeeStatus.PENDING_CONSENT;

    @Enumerated(EnumType.STRING)
    @Column(name = "employment_status", nullable = false, length = 32)
    @Builder.Default
    private EmploymentStatus employmentStatus = EmploymentStatus.ACTIVE;

    @Enumerated(EnumType.STRING)
    @Column(name = "biometric_status", nullable = false, length = 32)
    @Builder.Default
    private BiometricStatus biometricStatus = BiometricStatus.NOT_CONSENTED;

    @Column(name = "token_version", nullable = false)
    @Builder.Default
    private Integer tokenVersion = 1;

    @Column(length = 64)
    private String department;

    @Column(name = "pin_hash", length = 255)
    private String pinHash;

    @Column(name = "user_pin_salt", columnDefinition = "BYTEA")
    private byte[] userPinSalt;

    @Column(name = "pin_verifier_hash", columnDefinition = "BYTEA")
    private byte[] pinVerifierHash;

    @Column(name = "encrypted_pin_kdf", columnDefinition = "BYTEA")
    private byte[] encryptedPinKdf;

    @Column(name = "pin_kdf_nonce", columnDefinition = "BYTEA")
    private byte[] pinKdfNonce;

    @Column(name = "pin_key_version", nullable = false)
    @Builder.Default
    private Short pinKeyVersion = 1;

    @Column(name = "pin_updated_at")
    private Instant pinUpdatedAt;

    @Column(name = "pin_locked_at")
    private Instant pinLockedAt;

    @Column(name = "pin_locked_until")
    private Instant pinLockedUntil;

    @Column(name = "pin_failed_attempts", nullable = false)
    @Builder.Default
    private Integer pinFailedAttempts = 0;

    @Column(name = "terminated_date")
    private LocalDate terminatedDate;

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
        if (employmentStatus == null) {
            if (status == EmployeeStatus.SUSPENDED) {
                employmentStatus = EmploymentStatus.SUSPENDED;
            } else if (status == EmployeeStatus.TERMINATED) {
                employmentStatus = EmploymentStatus.TERMINATED;
            } else {
                employmentStatus = EmploymentStatus.ACTIVE;
            }
        }
        if (biometricStatus == null) {
            biometricStatus = BiometricStatus.NOT_CONSENTED;
        }
        if (tokenVersion == null) {
            tokenVersion = 1;
        }
        if (pinKeyVersion == null) {
            pinKeyVersion = 1;
        }
        if (allowedSites == null) {
            allowedSites = new LinkedHashSet<>();
        }
    }

    @PreUpdate
    protected void onUpdate() {
        updatedAt = Instant.now();
    }
}
