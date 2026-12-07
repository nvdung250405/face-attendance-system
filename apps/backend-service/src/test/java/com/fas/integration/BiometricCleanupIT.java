package com.fas.integration;

import com.fas.data.entity.AuditLog;
import com.fas.data.entity.BiometricTemplate;
import com.fas.data.entity.ConsentWithdrawal;
import com.fas.data.entity.User;
import com.fas.data.enums.EmployeeStatus;
import com.fas.data.enums.EmploymentStatus;
import com.fas.data.enums.PoseType;
import com.fas.data.enums.Role;
import com.fas.data.repository.AuditLogRepository;
import com.fas.data.repository.BiometricTemplateRepository;
import com.fas.data.repository.ConsentWithdrawalRepository;
import com.fas.data.repository.UserRepository;
import com.fas.service.BiometricCleanupService;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;

import java.time.Instant;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * PostgreSQL 16 integration tests for {@link BiometricCleanupService}
 * (Decree 356/2025/ND-CP 20-day terminated retention and consent withdrawal disposal).
 */
class BiometricCleanupIT extends AbstractPostgresIT {

    @Autowired
    private BiometricCleanupService cleanupService;

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private BiometricTemplateRepository biometricTemplateRepository;

    @Autowired
    private ConsentWithdrawalRepository consentWithdrawalRepository;

    @Autowired
    private AuditLogRepository auditLogRepository;

    @Test
    @DisplayName("TST-BE-017-IT: Kiểm thử toàn trình tiêu hủy dữ liệu sinh trắc học và bảo vệ nhân sự hợp lệ")
    void testEndToEndBiometricCleanup() {
        LocalDate today = LocalDate.of(2026, 10, 9);
        Instant now = Instant.parse("2026-10-09T01:00:00Z");

        User activeUser = userRepository.save(User.builder()
                .employeeCode("EMP-ACT-01")
                .fullName("Nhân Viên Đang Làm")
                .email("active@company.vn")
                .passwordHash("pwd")
                .role(Role.EMPLOYEE)
                .status(EmployeeStatus.ACTIVE)
                .build());

        BiometricTemplate activeTemplate = biometricTemplateRepository.save(BiometricTemplate.builder()
                .user(activeUser)
                .encryptedVector(new byte[]{1, 2, 3})
                .encryptionIv(new byte[]{4, 5, 6})
                .build());

        User recentTerminatedUser = userRepository.save(User.builder()
                .employeeCode("EMP-TERM-10")
                .fullName("Nhân Viên Thôi Việc 10 Ngày")
                .email("term10@company.vn")
                .passwordHash("pwd")
                .role(Role.EMPLOYEE)
                .status(EmployeeStatus.TERMINATED)
                .employmentStatus(EmploymentStatus.TERMINATED)
                .terminatedDate(today.minusDays(10))
                .build());

        BiometricTemplate recentTemplate = biometricTemplateRepository.save(BiometricTemplate.builder()
                .user(recentTerminatedUser)
                .encryptedVector(new byte[]{7, 8, 9})
                .encryptionIv(new byte[]{10, 11, 12})
                .build());

        User expiredTerminatedUser = userRepository.save(User.builder()
                .employeeCode("EMP-TERM-25")
                .fullName("Nhân Viên Thôi Việc 25 Ngày")
                .email("term25@company.vn")
                .passwordHash("pwd")
                .role(Role.EMPLOYEE)
                .status(EmployeeStatus.TERMINATED)
                .employmentStatus(EmploymentStatus.TERMINATED)
                .terminatedDate(today.minusDays(25))
                .build());

        BiometricTemplate expiredTemplate = biometricTemplateRepository.save(BiometricTemplate.builder()
                .user(expiredTerminatedUser)
                .encryptedVector(new byte[]{13, 14, 15})
                .encryptionIv(new byte[]{16, 17, 18})
                .build());

        User consentDueUser = userRepository.save(User.builder()
                .employeeCode("EMP-WITHDRAW-DUE")
                .fullName("Nhân Viên Rút Consent Quá Hạn")
                .email("withdrawdue@company.vn")
                .passwordHash("pwd")
                .role(Role.EMPLOYEE)
                .status(EmployeeStatus.ACTIVE)
                .build());

        BiometricTemplate consentDueTemplate = biometricTemplateRepository.save(BiometricTemplate.builder()
                .user(consentDueUser)
                .encryptedVector(new byte[]{19, 20, 21})
                .encryptionIv(new byte[]{22, 23, 24})
                .isActive(false)
                .createdAt(now.minus(9, ChronoUnit.DAYS))
                .build());

        BiometricTemplate reEnrolledTemplate = biometricTemplateRepository.save(BiometricTemplate.builder()
                .user(consentDueUser)
                .poseType(PoseType.LEFT_TILT)
                .encryptedVector(new byte[]{31, 32, 33})
                .encryptionIv(new byte[]{34, 35, 36})
                .isActive(true)
                .createdAt(now.minus(3, ChronoUnit.DAYS))
                .build());

        ConsentWithdrawal dueWithdrawal = consentWithdrawalRepository.save(ConsentWithdrawal.builder()
                .user(consentDueUser)
                .clientIp("10.0.0.1")
                .withdrawnAt(now.minus(8, ChronoUnit.DAYS))
                .biometricDisposalDueAt(now.minus(1, ChronoUnit.DAYS))
                .processedAt(null)
                .build());

        User consentDueUserTwo = userRepository.save(User.builder()
                .employeeCode("EMP-WITHDRAW-DUE-2")
                .fullName("Nhân Viên Rút Consent Quá Hạn 2")
                .email("withdrawdue2@company.vn")
                .passwordHash("pwd")
                .role(Role.EMPLOYEE)
                .status(EmployeeStatus.ACTIVE)
                .build());

        BiometricTemplate consentDueTemplateTwo = biometricTemplateRepository.save(BiometricTemplate.builder()
                .user(consentDueUserTwo)
                .encryptedVector(new byte[]{37, 38, 39})
                .encryptionIv(new byte[]{40, 41, 42})
                .isActive(false)
                .createdAt(now.minus(9, ChronoUnit.DAYS))
                .build());

        ConsentWithdrawal dueWithdrawalTwo = consentWithdrawalRepository.save(ConsentWithdrawal.builder()
                .user(consentDueUserTwo)
                .clientIp("10.0.0.3")
                .withdrawnAt(now.minus(8, ChronoUnit.DAYS))
                .biometricDisposalDueAt(now.minus(1, ChronoUnit.DAYS))
                .processedAt(null)
                .build());

        User consentPendingUser = userRepository.save(User.builder()
                .employeeCode("EMP-WITHDRAW-PENDING")
                .fullName("Nhân Viên Mới Rút Consent")
                .email("withdrawpending@company.vn")
                .passwordHash("pwd")
                .role(Role.EMPLOYEE)
                .status(EmployeeStatus.ACTIVE)
                .build());

        BiometricTemplate consentPendingTemplate = biometricTemplateRepository.save(BiometricTemplate.builder()
                .user(consentPendingUser)
                .encryptedVector(new byte[]{25, 26, 27})
                .encryptionIv(new byte[]{28, 29, 30})
                .build());

        ConsentWithdrawal pendingWithdrawal = consentWithdrawalRepository.save(ConsentWithdrawal.builder()
                .user(consentPendingUser)
                .clientIp("10.0.0.2")
                .withdrawnAt(now.minus(2, ChronoUnit.DAYS))
                .biometricDisposalDueAt(now.plus(5, ChronoUnit.DAYS))
                .processedAt(null)
                .build());

        long initialAuditCount = auditLogRepository.count();

        BiometricCleanupService.CleanupReport report = cleanupService.cleanupAll(today, now);

        assertThat(report.terminatedUsersCleaned()).isEqualTo(1);
        assertThat(report.consentWithdrawalsCleaned()).isEqualTo(2);

        assertThat(biometricTemplateRepository.existsById(activeTemplate.getId())).isTrue();
        assertThat(biometricTemplateRepository.existsById(recentTemplate.getId())).isTrue();
        assertThat(biometricTemplateRepository.existsById(consentPendingTemplate.getId())).isTrue();
        assertThat(biometricTemplateRepository.existsById(reEnrolledTemplate.getId())).isTrue();

        assertThat(biometricTemplateRepository.existsById(expiredTemplate.getId())).isFalse();
        assertThat(biometricTemplateRepository.existsById(consentDueTemplate.getId())).isFalse();
        assertThat(biometricTemplateRepository.existsById(consentDueTemplateTwo.getId())).isFalse();

        ConsentWithdrawal updatedDueWithdrawal = consentWithdrawalRepository.findById(dueWithdrawal.getId())
                .orElseThrow();
        assertThat(updatedDueWithdrawal.getProcessedAt()).isEqualTo(now);
        assertThat(consentWithdrawalRepository.findById(dueWithdrawalTwo.getId()).orElseThrow().getProcessedAt())
                .isEqualTo(now);

        ConsentWithdrawal updatedPendingWithdrawal = consentWithdrawalRepository.findById(pendingWithdrawal.getId())
                .orElseThrow();
        assertThat(updatedPendingWithdrawal.getProcessedAt()).isNull();

        assertThat(auditLogRepository.count()).isEqualTo(initialAuditCount + 3);

        List<AuditLog> auditLogs = auditLogRepository.findAll();
        boolean hasTerminatedAudit = auditLogs.stream().anyMatch(l ->
                "DELETE_BIOMETRIC_DATA".equals(l.getAction())
                        && String.valueOf(expiredTerminatedUser.getId()).equals(l.getEntityId())
                        && l.getBeforeState().contains("TERMINATED_OVER_20_DAYS"));
        boolean hasWithdrawalAudit = auditLogs.stream().anyMatch(l ->
                "DELETE_BIOMETRIC_DATA".equals(l.getAction())
                        && String.valueOf(consentDueUser.getId()).equals(l.getEntityId())
                        && l.getBeforeState().contains("CONSENT_WITHDRAWAL_DUE"));

        assertThat(hasTerminatedAudit).isTrue();
        assertThat(hasWithdrawalAudit).isTrue();
    }
}
