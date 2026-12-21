package com.fas.service;

import com.fas.api.dto.PageResponse;
import com.fas.api.dto.request.AuditLogFilterCriteria;
import com.fas.api.dto.response.AuditLogItemResponse;
import com.fas.api.dto.response.ConsentRecordItem;
import com.fas.api.dto.response.RetentionScheduleItem;
import com.fas.common.error.ApiErrorCode;
import com.fas.common.error.ApiException;
import com.fas.data.entity.AuditLog;
import com.fas.data.entity.BiometricTemplate;
import com.fas.data.entity.ConsentWithdrawal;
import com.fas.data.entity.EnrollmentSession;
import com.fas.data.entity.User;
import com.fas.data.enums.EmploymentStatus;
import com.fas.data.enums.EnrollmentPurpose;
import com.fas.data.repository.AuditLogRepository;
import com.fas.data.repository.BiometricTemplateRepository;
import com.fas.data.repository.ConsentWithdrawalRepository;
import com.fas.data.repository.EnrollmentSessionRepository;
import com.fas.data.repository.UserRepository;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.persistence.criteria.Predicate;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.time.Clock;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * Dịch vụ Tra cứu Nhật ký Kiểm toán & Tuân thủ Dữ liệu Cá nhân
 * (TASK-BE-031, BLD-BE-026, SOL-BE-019, FR-BE-016, DATA-BE-020, DD-BE-019, ADR-0007).
 */
@Slf4j
@Service
@Transactional(readOnly = true)
public class AuditQueryService {

    private static final TypeReference<Map<String, Object>> MAP_TYPE_REF = new TypeReference<>() {};

    private final AuditLogRepository auditLogRepository;
    private final EnrollmentSessionRepository enrollmentSessionRepository;
    private final ConsentWithdrawalRepository consentWithdrawalRepository;
    private final UserRepository userRepository;
    private final BiometricTemplateRepository biometricTemplateRepository;
    private final ObjectMapper objectMapper;
    private final Clock clock;

    @Autowired
    public AuditQueryService(
            AuditLogRepository auditLogRepository,
            EnrollmentSessionRepository enrollmentSessionRepository,
            ConsentWithdrawalRepository consentWithdrawalRepository,
            UserRepository userRepository,
            BiometricTemplateRepository biometricTemplateRepository,
            ObjectMapper objectMapper
    ) {
        this(auditLogRepository, enrollmentSessionRepository, consentWithdrawalRepository,
                userRepository, biometricTemplateRepository, objectMapper, Clock.systemDefaultZone());
    }

    public AuditQueryService(
            AuditLogRepository auditLogRepository,
            EnrollmentSessionRepository enrollmentSessionRepository,
            ConsentWithdrawalRepository consentWithdrawalRepository,
            UserRepository userRepository,
            BiometricTemplateRepository biometricTemplateRepository
    ) {
        this(auditLogRepository, enrollmentSessionRepository, consentWithdrawalRepository,
                userRepository, biometricTemplateRepository, new ObjectMapper(), Clock.systemDefaultZone());
    }

    public AuditQueryService(
            AuditLogRepository auditLogRepository,
            EnrollmentSessionRepository enrollmentSessionRepository,
            ConsentWithdrawalRepository consentWithdrawalRepository,
            UserRepository userRepository,
            BiometricTemplateRepository biometricTemplateRepository,
            Clock clock
    ) {
        this(auditLogRepository, enrollmentSessionRepository, consentWithdrawalRepository,
                userRepository, biometricTemplateRepository, new ObjectMapper(), clock);
    }

    public AuditQueryService(
            AuditLogRepository auditLogRepository,
            EnrollmentSessionRepository enrollmentSessionRepository,
            ConsentWithdrawalRepository consentWithdrawalRepository,
            UserRepository userRepository,
            BiometricTemplateRepository biometricTemplateRepository,
            ObjectMapper objectMapper,
            Clock clock
    ) {
        this.auditLogRepository = auditLogRepository;
        this.enrollmentSessionRepository = enrollmentSessionRepository;
        this.consentWithdrawalRepository = consentWithdrawalRepository;
        this.userRepository = userRepository;
        this.biometricTemplateRepository = biometricTemplateRepository;
        this.objectMapper = objectMapper != null ? objectMapper : new ObjectMapper();
        this.clock = clock;
    }

    /**
     * Tra cứu nhật ký kiểm toán bất biến có lọc và phân trang dành cho ADMIN.
     */
    public PageResponse<AuditLogItemResponse> queryAuditLogs(AuditLogFilterCriteria criteria, Pageable pageable) {
        Specification<AuditLog> spec = buildBaseAuditSpec(criteria, false);
        Page<AuditLog> page = auditLogRepository.findAll(spec, pageable);
        return PageResponse.map(page, this::toAuditLogItem);
    }

    /**
     * Tra cứu lát cắt nhật ký kiểm toán tuân thủ chỉ đọc dành cho DPO
     * ({@code CONSENT_*}, {@code DELETE_BIOMETRIC_DATA}, {@code DSR_*}, {@code BIOMETRIC_*}).
     */
    public PageResponse<AuditLogItemResponse> queryComplianceAuditLogs(
            AuditLogFilterCriteria criteria,
            Pageable pageable) {
        if (criteria != null && StringUtils.hasText(criteria.action())) {
            String requestedAction = criteria.action().trim().toUpperCase(Locale.ROOT);
            if (!isComplianceScopedAction(requestedAction)) {
                throw new ApiException(ApiErrorCode.ACCESS_DENIED,
                        "Hành vi kiểm toán nằm ngoài phạm vi tuân thủ của DPO: " + requestedAction);
            }
        }

        Specification<AuditLog> spec = buildBaseAuditSpec(criteria, true);
        Page<AuditLog> page = auditLogRepository.findAll(spec, pageable);
        return PageResponse.map(page, this::toAuditLogItem);
    }

    /**
     * Tra cứu lịch sử thỏa thuận Informed Consent phục vụ Cán bộ Bảo vệ Dữ liệu DPO.
     */
    public PageResponse<ConsentRecordItem> queryConsents(Pageable pageable) {
        return queryConsents(null, null, pageable);
    }

    /**
     * Tra cứu lịch sử thỏa thuận Informed Consent có lọc theo userId và consentVersion.
     */
    public PageResponse<ConsentRecordItem> queryConsents(
            Long userId,
            String consentVersion,
            Pageable pageable) {
        Page<EnrollmentSession> page;
        if (userId == null && !StringUtils.hasText(consentVersion)) {
            page = enrollmentSessionRepository.findAllByOrderByConsentSignedAtDesc(pageable);
        } else {
            Specification<EnrollmentSession> spec = (root, query, cb) -> {
                List<Predicate> predicates = new ArrayList<>();
                if (userId != null) {
                    predicates.add(cb.equal(root.get("user").get("id"), userId));
                }
                if (StringUtils.hasText(consentVersion)) {
                    predicates.add(cb.equal(root.get("consentVersion"), consentVersion.trim()));
                }
                return cb.and(predicates.toArray(new Predicate[0]));
            };
            page = enrollmentSessionRepository.findAll(spec, pageable);
        }
        return PageResponse.map(page, this::toConsentRecordItem);
    }

    /**
     * Tra cứu lịch trình tiêu hủy dữ liệu sinh trắc học của nhân sự thôi việc (mốc 20 ngày).
     */
    public PageResponse<RetentionScheduleItem> queryRetentionSchedule(Pageable pageable) {
        Page<User> terminatedUsers = userRepository.findByEmploymentStatusOrderByTerminatedDateDesc(
                EmploymentStatus.TERMINATED, pageable);

        LocalDate today = LocalDate.now(clock);

        return PageResponse.map(terminatedUsers, user -> {
            LocalDate termDate = user.getTerminatedDate();
            String termDateStr = termDate != null ? termDate.toString() : "N/A";
            String scheduledDateStr = termDate != null ? termDate.plusDays(20).toString() : "N/A";

            boolean hasActiveTemplates = biometricTemplateRepository.existsByUserIdAndIsActiveTrue(user.getId());
            List<BiometricTemplate> allTemplates = biometricTemplateRepository.findByUserId(user.getId());
            boolean hasTemplates = hasActiveTemplates || !allTemplates.isEmpty();
            boolean isDisposed = !hasTemplates;
            int activeTemplatesCount = (int) allTemplates.stream()
                    .filter(t -> Boolean.TRUE.equals(t.getIsActive()))
                    .count();
            if (activeTemplatesCount == 0 && hasActiveTemplates) {
                activeTemplatesCount = 1;
            }
            int pendingPurgeTemplatesCount = !allTemplates.isEmpty()
                    ? allTemplates.size()
                    : (hasActiveTemplates ? 1 : 0);

            return new RetentionScheduleItem(
                    user.getId(),
                    user.getId(),
                    user.getEmployeeCode(),
                    user.getFullName(),
                    user.getEmail(),
                    termDateStr,
                    termDateStr,
                    scheduledDateStr,
                    scheduledDateStr,
                    activeTemplatesCount,
                    pendingPurgeTemplatesCount,
                    isDisposed,
                    isDisposed && termDate != null && !termDate.plusDays(20).isAfter(today) ? user.getUpdatedAt() : null,
                    "EMPLOYEE_TERMINATION"
            );
        });
    }

    /**
     * Tra cứu lịch trình tiêu hủy dữ liệu của các yêu cầu rút Informed Consent (mốc 7 ngày).
     */
    public PageResponse<RetentionScheduleItem> queryConsentWithdrawals(Pageable pageable) {
        return queryConsentWithdrawals(null, pageable);
    }

    /**
     * Tra cứu lịch trình tiêu hủy dữ liệu của các yêu cầu rút Informed Consent có lọc trạng thái xử lý.
     */
    public PageResponse<RetentionScheduleItem> queryConsentWithdrawals(String status, Pageable pageable) {
        Page<ConsentWithdrawal> withdrawals;
        if (!StringUtils.hasText(status)) {
            withdrawals = consentWithdrawalRepository.findAllByOrderByWithdrawnAtDesc(pageable);
        } else {
            String normalized = status.trim().toUpperCase(Locale.ROOT);
            if ("PENDING".equals(normalized)) {
                withdrawals = consentWithdrawalRepository.findByProcessedAtIsNullOrderByWithdrawnAtDesc(pageable);
            } else if ("PROCESSED".equals(normalized)
                    || "DISPOSED".equals(normalized)
                    || "COMPLETED".equals(normalized)) {
                withdrawals = consentWithdrawalRepository.findByProcessedAtIsNotNullOrderByWithdrawnAtDesc(pageable);
            } else {
                throw new ApiException(ApiErrorCode.VALIDATION_FAILED,
                        "Trạng thái lọc rút chấp thuận không hợp lệ: " + status);
            }
        }

        return PageResponse.map(withdrawals, w -> {
            User user = w.getUser();
            Long userId = user != null ? user.getId() : null;
            String employeeCode = user != null ? user.getEmployeeCode() : "N/A";
            String fullName = user != null ? user.getFullName() : "N/A";
            String email = user != null ? user.getEmail() : "N/A";
            boolean disposed = w.getProcessedAt() != null;

            return new RetentionScheduleItem(
                    w.getId(),
                    userId,
                    employeeCode,
                    fullName,
                    email,
                    w.getWithdrawnAt().toString(),
                    w.getWithdrawnAt().toString(),
                    w.getBiometricDisposalDueAt().toString(),
                    w.getBiometricDisposalDueAt().toString(),
                    disposed ? 0 : 1,
                    disposed,
                    w.getProcessedAt(),
                    "CONSENT_WITHDRAWAL"
            );
        });
    }

    private Specification<AuditLog> buildBaseAuditSpec(AuditLogFilterCriteria criteria, boolean complianceScoped) {
        return (root, query, cb) -> {
            List<Predicate> predicates = new ArrayList<>();

            if (criteria != null) {
                if (criteria.from() != null) {
                    predicates.add(cb.greaterThanOrEqualTo(root.get("createdAt"), criteria.from()));
                }
                if (criteria.to() != null) {
                    predicates.add(cb.lessThanOrEqualTo(root.get("createdAt"), criteria.to()));
                }
                if (criteria.actorId() != null) {
                    predicates.add(cb.equal(root.get("actor").get("id"), criteria.actorId()));
                }
                if (StringUtils.hasText(criteria.action())) {
                    predicates.add(cb.equal(root.get("action"), criteria.action().trim()));
                }
                if (StringUtils.hasText(criteria.entityType())) {
                    predicates.add(cb.equal(root.get("entityType"), criteria.entityType().trim()));
                }
                if (StringUtils.hasText(criteria.entityId())) {
                    predicates.add(cb.equal(root.get("entityId"), criteria.entityId().trim()));
                }
            }

            if (complianceScoped) {
                predicates.add(cb.or(
                        cb.like(root.get("action"), "CONSENT_%"),
                        cb.equal(root.get("action"), "DELETE_BIOMETRIC_DATA"),
                        cb.like(root.get("action"), "DSR_%"),
                        cb.like(root.get("action"), "BIOMETRIC_%")
                ));
            }

            return cb.and(predicates.toArray(new Predicate[0]));
        };
    }

    private boolean isComplianceScopedAction(String action) {
        return action.startsWith("CONSENT_")
                || "DELETE_BIOMETRIC_DATA".equals(action)
                || action.startsWith("DSR_")
                || action.startsWith("BIOMETRIC_");
    }

    private AuditLogItemResponse toAuditLogItem(AuditLog auditLog) {
        return new AuditLogItemResponse(
                auditLog.getId(),
                auditLog.getActor() != null ? auditLog.getActor().getId() : null,
                auditLog.getActorEmail(),
                auditLog.getAction(),
                auditLog.getEntityType(),
                auditLog.getEntityId(),
                parseJsonState(auditLog.getBeforeState()),
                parseJsonState(auditLog.getAfterState()),
                auditLog.getIpAddress(),
                Boolean.TRUE.equals(auditLog.getIsFallbackOverride()),
                auditLog.getCreatedAt()
        );
    }

    private Object parseJsonState(String rawJson) {
        if (!StringUtils.hasText(rawJson)) {
            return null;
        }
        try {
            return objectMapper.readValue(rawJson, MAP_TYPE_REF);
        } catch (Exception ex) {
            try {
                return objectMapper.readValue(rawJson, Object.class);
            } catch (Exception fallbackEx) {
                return rawJson;
            }
        }
    }

    private ConsentRecordItem toConsentRecordItem(EnrollmentSession s) {
        User u = s.getUser();
        EnrollmentPurpose purpose = s.getSessionPurpose() != null
                ? s.getSessionPurpose()
                : EnrollmentPurpose.INITIAL_ENROLL;
        return new ConsentRecordItem(
                s.getId(),
                s.getId(),
                u != null ? u.getId() : null,
                u != null ? u.getEmployeeCode() : null,
                u != null ? u.getFullName() : null,
                u != null ? u.getEmail() : null,
                purpose,
                s.getConsentVersion(),
                s.getConsentSignedAt(),
                s.getClientIp(),
                s.getIsUsed()
        );
    }
}
