package com.fas.service;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fas.data.entity.AuditLog;
import com.fas.data.entity.BiometricTemplate;
import com.fas.data.entity.ConsentWithdrawal;
import com.fas.data.entity.User;
import com.fas.data.enums.EmploymentStatus;
import com.fas.data.repository.AuditLogRepository;
import com.fas.data.repository.BiometricTemplateRepository;
import com.fas.data.repository.ConsentWithdrawalRepository;
import com.fas.data.repository.UserRepository;
import com.fas.service.metrics.FasMetrics;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.annotation.Lazy;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;

/**
 * Bộ thực thi tiêu hủy dữ liệu sinh trắc học (SOL-BE-008, BLD-BE-017, TASK-BE-018, SEC-009).
 *
 * <p>Được tách khỏi {@link BiometricCleanupService} để các phương thức {@code @Transactional}
 * được Spring AOP proxy áp dụng đúng (tránh lỗi self-invocation khiến bulk delete
 * {@code @Modifying} ném {@code TransactionRequiredException} trong luồng {@code @Scheduled}).</p>
 */
@Service
@Slf4j
@RequiredArgsConstructor
public class BiometricCleanupExecutor {

    private static final int PAGE_SIZE = 100;

    private final UserRepository userRepository;
    private final BiometricTemplateRepository biometricTemplateRepository;
    private final ConsentWithdrawalRepository consentWithdrawalRepository;
    private final AuditLogRepository auditLogRepository;
    private final ObjectMapper objectMapper;

    @Lazy
    @Autowired(required = false)
    private BiometricCleanupExecutor self;

    @Autowired(required = false)
    private FasMetrics fasMetrics;

    private BiometricCleanupExecutor getSelf() {
        return self != null ? self : this;
    }

    /**
     * Tiêu hủy vĩnh viễn vector mẫu của nhân sự thôi việc quá thời hạn lưu trữ quy định
     * theo từng trang 100 bản ghi để tối ưu bộ nhớ heap (SEC-009).
     *
     * @param asOfDate      mốc ngày tính toán
     * @param retentionDays số ngày lưu trữ tối đa
     * @return số lượng nhân sự đã được xóa sạch dữ liệu mẫu sinh trắc
     */
    @Transactional(rollbackFor = Exception.class)
    public int cleanupTerminatedEmployees(LocalDate asOfDate, int retentionDays) {
        LocalDate thresholdDate = asOfDate.minusDays(retentionDays);
        log.info("Quét danh sách nhân viên thôi việc có terminated_date <= {} (hạn lưu trữ {} ngày)...",
                thresholdDate, retentionDays);

        int cleanedUserCount = 0;
        int pageNumber = 0;
        Page<User> userPage;

        do {
            Pageable pageable = PageRequest.of(pageNumber, PAGE_SIZE, Sort.by(Sort.Direction.ASC, "id"));
            userPage = userRepository.findByEmploymentStatusAndTerminatedDateLessThanEqual(
                    EmploymentStatus.TERMINATED, thresholdDate, pageable);

            if (userPage.isEmpty()) {
                break;
            }

            for (User user : userPage.getContent()) {
                List<BiometricTemplate> templates = biometricTemplateRepository.findByUserId(user.getId());
                if (templates.isEmpty()) {
                    continue;
                }

                List<Long> templateIds = templates.stream().map(BiometricTemplate::getId).toList();
                biometricTemplateRepository.deleteByUserId(user.getId());

                String statusName = user.getEmploymentStatus() != null
                        ? user.getEmploymentStatus().name()
                        : EmploymentStatus.TERMINATED.name();
                Map<String, Object> beforeState = Map.of(
                        "userId", user.getId(),
                        "employeeCode", user.getEmployeeCode(),
                        "fullName", user.getFullName(),
                        "employmentStatus", statusName,
                        "terminatedDate", user.getTerminatedDate() != null
                                ? user.getTerminatedDate().toString() : "UNKNOWN",
                        "retentionDays", retentionDays,
                        "deletedTemplatesCount", templates.size(),
                        "deletedTemplateIds", templateIds,
                        "reason", "TERMINATED_OVER_20_DAYS"
                );

                recordAuditLog(user.getId(), beforeState);
                if (fasMetrics != null) {
                    fasMetrics.recordBiometricCleanupDeleted("TERMINATED_OVER_20_DAYS", templates.size());
                }
                cleanedUserCount++;
                log.info("Đã xóa vĩnh viễn {} mẫu sinh trắc của nhân viên ID={} ({}) thôi việc ngày {}.",
                        templates.size(), user.getId(), user.getEmployeeCode(), user.getTerminatedDate());
            }

            pageNumber++;
        } while (userPage.hasNext());

        return cleanedUserCount;
    }

    /**
     * Tiêu hủy vĩnh viễn vector mẫu của các nhân sự đã rút Informed Consent và đã quá hạn hủy (FINDING-BE-TX-001).
     *
     * @param asOfInstant mốc thời gian kiểm tra
     * @return số lượng hồ sơ rút consent đã được tiêu hủy
     */
    @Transactional(rollbackFor = Exception.class)
    public int cleanupWithdrawnConsents(Instant asOfInstant) {
        int processedCount = 0;
        Page<ConsentWithdrawal> withdrawalPage;

        do {
            Pageable pageable = PageRequest.of(0, PAGE_SIZE, Sort.by(Sort.Direction.ASC, "id"));
            withdrawalPage = consentWithdrawalRepository
                    .findByProcessedAtIsNullAndBiometricDisposalDueAtLessThanEqual(asOfInstant, pageable);

            if (withdrawalPage == null || withdrawalPage.isEmpty()) {
                if (processedCount == 0) {
                    log.debug("Không có yêu cầu rút consent đến hạn tiêu hủy sinh trắc học.");
                }
                break;
            }

            for (ConsentWithdrawal withdrawal : withdrawalPage.getContent()) {
                User user = withdrawal.getUser();
                if (user != null) {
                    Long userId = user.getId();
                    String employeeCode = user.getEmployeeCode();
                    int deletedCount = biometricTemplateRepository
                            .deleteByUserIdAndIsActiveFalseAndCreatedAtLessThanEqual(
                                    userId, withdrawal.getWithdrawnAt());
                    if (deletedCount > 0) {
                        Map<String, Object> beforeState = Map.of(
                                "userId", userId,
                                "employeeCode", employeeCode,
                                "withdrawalId", withdrawal.getId(),
                                "withdrawnAt", withdrawal.getWithdrawnAt().toString(),
                                "biometricDisposalDueAt", withdrawal.getBiometricDisposalDueAt().toString(),
                                "deletedTemplatesCount", deletedCount,
                                "reason", "CONSENT_WITHDRAWAL_DUE"
                        );

                        recordAuditLog(userId, beforeState);
                        if (fasMetrics != null) {
                            fasMetrics.recordBiometricCleanupDeleted("CONSENT_WITHDRAWAL_DUE", deletedCount);
                        }
                        log.info("Đã xóa vĩnh viễn {} mẫu sinh trắc cũ cho yêu cầu rút consent ID={}, user ID={}.",
                                deletedCount, withdrawal.getId(), userId);
                    }
                }

                withdrawal.setProcessedAt(asOfInstant);
                consentWithdrawalRepository.save(withdrawal);
                processedCount++;
            }
        } while (withdrawalPage.hasNext());

        return processedCount;
    }

    /**
     * Thực thi tiêu hủy consent withdrawal qua Spring transactional proxy để tránh self-invocation (FINDING-BE-TX-001).
     *
     * @param asOfInstant mốc thời gian kiểm tra
     * @return số lượng hồ sơ đã xử lý
     */
    public int executeConsentWithdrawalCleanup(Instant asOfInstant) {
        return getSelf().cleanupWithdrawnConsents(asOfInstant);
    }

    private void recordAuditLog(Long userId, Map<String, Object> beforeState) {
        String beforeStateJson;
        try {
            beforeStateJson = objectMapper.writeValueAsString(beforeState);
        } catch (JsonProcessingException e) {
            log.warn("Không thể tuần tự hóa before_state sang JSON cho user ID={}: {}", userId, e.getMessage());
            beforeStateJson = String.format("{\"userId\":%d,\"error\":\"SerializationFailed\"}", userId);
        }

        AuditLog auditLog = AuditLog.builder()
                .actor(null)
                .actorEmail("SYSTEM")
                .action("DELETE_BIOMETRIC_DATA")
                .entityType("biometric_templates")
                .entityId(String.valueOf(userId))
                .beforeState(beforeStateJson)
                .afterState(null)
                .ipAddress("SYSTEM")
                .createdAt(Instant.now())
                .build();

        auditLogRepository.save(auditLog);
    }
}
