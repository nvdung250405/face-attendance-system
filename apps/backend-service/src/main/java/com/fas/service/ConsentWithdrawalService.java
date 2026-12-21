package com.fas.service;

import com.fas.common.util.TimeConstants;
import com.fas.api.dto.response.ConsentWithdrawalResponse;
import com.fas.api.websocket.StompEventBroadcaster;
import com.fas.common.error.ApiErrorCode;
import com.fas.common.error.ApiException;
import com.fas.data.entity.AuditLog;
import com.fas.data.entity.BiometricTemplate;
import com.fas.data.entity.ConsentWithdrawal;
import com.fas.data.entity.User;
import com.fas.data.enums.BiometricStatus;
import com.fas.data.enums.EmployeeStatus;
import com.fas.data.enums.EmploymentStatus;
import com.fas.data.enums.NotificationEventType;
import com.fas.data.repository.AuditLogRepository;
import com.fas.data.repository.BiometricTemplateRepository;
import com.fas.data.repository.ConsentWithdrawalRepository;
import com.fas.data.repository.UserRepository;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Locale;
import java.util.Optional;

/**
 * Dịch vụ Rút Informed Consent & Tiêu hủy Sinh trắc (SOL-BE-025, FR-BE-022, DATA-BE-023, ADR-0001).
 */
@Slf4j
@Service
public class ConsentWithdrawalService {

    public static final Duration BIOMETRIC_DISPOSAL_WINDOW = Duration.ofDays(7);

    private final ConsentWithdrawalRepository consentWithdrawalRepository;
    private final UserRepository userRepository;
    private final BiometricTemplateRepository biometricTemplateRepository;
    private final NotificationService notificationService;
    private final AuditLogRepository auditLogRepository;
    private final StompEventBroadcaster stompEventBroadcaster;
    private final Clock clock;

    @Autowired
    public ConsentWithdrawalService(
            ConsentWithdrawalRepository consentWithdrawalRepository,
            UserRepository userRepository,
            BiometricTemplateRepository biometricTemplateRepository,
            NotificationService notificationService,
            AuditLogRepository auditLogRepository,
            StompEventBroadcaster stompEventBroadcaster) {
        this(consentWithdrawalRepository, userRepository, biometricTemplateRepository, notificationService,
                auditLogRepository, stompEventBroadcaster, Clock.systemDefaultZone());
    }

    public ConsentWithdrawalService(
            ConsentWithdrawalRepository consentWithdrawalRepository,
            UserRepository userRepository,
            BiometricTemplateRepository biometricTemplateRepository,
            NotificationService notificationService,
            AuditLogRepository auditLogRepository,
            Clock clock) {
        this(consentWithdrawalRepository, userRepository, biometricTemplateRepository, notificationService,
                auditLogRepository, null, clock);
    }

    public ConsentWithdrawalService(
            ConsentWithdrawalRepository consentWithdrawalRepository,
            UserRepository userRepository,
            BiometricTemplateRepository biometricTemplateRepository,
            NotificationService notificationService,
            AuditLogRepository auditLogRepository,
            StompEventBroadcaster stompEventBroadcaster,
            Clock clock) {
        this.consentWithdrawalRepository = consentWithdrawalRepository;
        this.userRepository = userRepository;
        this.biometricTemplateRepository = biometricTemplateRepository;
        this.notificationService = notificationService;
        this.auditLogRepository = auditLogRepository;
        this.stompEventBroadcaster = stompEventBroadcaster;
        this.clock = clock;
    }

    /**
     * Nhân viên rút lại cam kết Informed Consent.
     */
    @Transactional
    public ConsentWithdrawalResponse withdrawConsent(Long userId, String clientIp) {
        return withdrawConsent(userId, clientIp, null);
    }

    /**
     * Nhân viên rút lại cam kết Informed Consent kèm lý do tùy chọn.
     */
    @Transactional
    public ConsentWithdrawalResponse withdrawConsent(Long userId, String clientIp, String reason) {
        User user = userRepository.findById(userId)
                .orElseThrow(() -> new ApiException(ApiErrorCode.EMPLOYEE_NOT_FOUND,
                        "Không tìm thấy nhân viên ID=" + userId));

        if (user.getEmploymentStatus() == EmploymentStatus.TERMINATED
                || user.getStatus() == EmployeeStatus.TERMINATED) {
            throw new ApiException(ApiErrorCode.ACCESS_DENIED,
                    "Tài khoản nhân viên đã thôi việc, không thể rút chấp thuận sinh trắc học.");
        }
        if (user.getEmploymentStatus() == EmploymentStatus.SUSPENDED
                || user.getStatus() == EmployeeStatus.SUSPENDED) {
            throw new ApiException(ApiErrorCode.ACCESS_DENIED,
                    "Tài khoản nhân viên đang bị tạm khóa, không thể rút chấp thuận sinh trắc học.");
        }
        if (user.getBiometricStatus() == BiometricStatus.NOT_CONSENTED) {
            throw new ApiException(ApiErrorCode.CONFLICT,
                    "Nhân viên chưa ký chấp thuận sinh trắc học để thực hiện rút chấp thuận.");
        }
        if (user.getBiometricStatus() == BiometricStatus.WITHDRAWN) {
            throw new ApiException(ApiErrorCode.CONFLICT,
                    "Nhân viên đã rút chấp thuận sinh trắc học trước đó.");
        }

        Instant now = clock.instant();
        Instant disposalDueAt = now.plus(BIOMETRIC_DISPOSAL_WINDOW);

        user.setBiometricStatus(BiometricStatus.WITHDRAWN);
        userRepository.save(user);

        List<BiometricTemplate> templates = biometricTemplateRepository.findByUserId(userId);
        if (!templates.isEmpty()) {
            templates.forEach(t -> t.setIsActive(false));
            biometricTemplateRepository.saveAll(templates);
            log.info("Đã vô hiệu hóa {} template sinh trắc học của nhân viên ID={}", templates.size(), userId);
        }
        if (stompEventBroadcaster != null) {
            try {
                stompEventBroadcaster.broadcastGalleryVectorDeleted(
                        userId,
                        "CONSENT_WITHDRAWN",
                        OffsetDateTime.ofInstant(now, TimeConstants.VIETNAM_ZONE));
            } catch (Exception e) {
                log.error("Không thể phát sóng gỡ vector sinh trắc qua STOMP khi rút consent cho userId={}: {}",
                        userId, e.getMessage());
            }
        }

        ConsentWithdrawal withdrawal = ConsentWithdrawal.builder()
                .user(user)
                .withdrawnAt(now)
                .clientIp(clientIp != null ? clientIp : "127.0.0.1")
                .biometricDisposalDueAt(disposalDueAt)
                .createdAt(now)
                .build();

        ConsentWithdrawal saved = consentWithdrawalRepository.save(withdrawal);

        notificationService.createNotification(
                userId,
                NotificationEventType.CONSENT_WITHDRAWN,
                "Rút Informed Consent thành công",
                "Bạn đã rút Informed Consent. Dữ liệu sinh trắc học khuôn mặt đã bị vô hiệu hóa và sẽ được tiêu hủy trong vòng 7 ngày.",
                "CONSENT_WITHDRAWAL",
                String.valueOf(saved.getId())
        );

        String trimmedReason = StringUtils.hasText(reason) ? reason.trim() : null;
        String safeReasonJson = trimmedReason != null
                ? ",\"reason\":\"" + escapeJson(trimmedReason) + "\""
                : "";

        AuditLog auditLog = AuditLog.builder()
                .actor(user)
                .actorEmail(user.getEmail())
                .action("WITHDRAW_CONSENT")
                .entityType("CONSENT_WITHDRAWAL")
                .entityId(String.valueOf(saved.getId()))
                .beforeState("{\"consentActive\":true}")
                .afterState("{\"consentActive\":false,\"biometricStatus\":\"WITHDRAWN\",\"disposalDueAt\":\""
                        + disposalDueAt + "\"" + safeReasonJson + "}")
                .build();
        auditLogRepository.save(auditLog);

        log.info("Nhân viên ID={} đã rút Consent thành công: ID={}, Hạn tiêu hủy={}", userId, saved.getId(), disposalDueAt);
        return ConsentWithdrawalResponse.fromEntity(saved);
    }

    private static String escapeJson(String value) {
        return value
                .replace("\\", "\\\\")
                .replace("\"", "\\\"")
                .replace("\n", "\\n")
                .replace("\r", "\\r")
                .replace("\t", "\\t");
    }

    /**
     * Kiểm tra trạng thái hiện tại xem nhân viên có đang ở trạng thái WITHDRAWN hay không.
     * Cho phép tái đồng thuận sau khi rút (ADR-0001).
     */
    @Transactional(readOnly = true)
    public boolean hasWithdrawnConsent(Long userId) {
        return userRepository.findById(userId)
                .map(user -> user.getBiometricStatus() == BiometricStatus.WITHDRAWN)
                .orElse(false);
    }

    /**
     * Chặn thao tác nếu nhân viên đang ở trạng thái rút Informed Consent.
     */
    @Transactional(readOnly = true)
    public void assertConsentActive(Long userId) {
        if (hasWithdrawnConsent(userId)) {
            throw new ApiException(ApiErrorCode.ACCESS_DENIED,
                    "Nhân viên đã rút Informed Consent. Không thể sinh mã OTP hoặc đăng ký khuôn mặt.");
        }
    }

    @Transactional(readOnly = true)
    public Optional<ConsentWithdrawalResponse> getLatestWithdrawal(Long userId) {
        return consentWithdrawalRepository.findFirstByUserIdOrderByWithdrawnAtDesc(userId)
                .map(ConsentWithdrawalResponse::fromEntity);
    }

    @Transactional(readOnly = true)
    public Page<ConsentWithdrawalResponse> getAllWithdrawals(Pageable pageable) {
        return getAllWithdrawals(null, pageable);
    }

    @Transactional(readOnly = true)
    public Page<ConsentWithdrawalResponse> getAllWithdrawals(String status, Pageable pageable) {
        Page<ConsentWithdrawal> page;
        if (!StringUtils.hasText(status)) {
            page = consentWithdrawalRepository.findAllByOrderByWithdrawnAtDesc(pageable);
        } else {
            String normalized = status.trim().toUpperCase(Locale.ROOT);
            if ("PENDING".equals(normalized)) {
                page = consentWithdrawalRepository.findByProcessedAtIsNullOrderByWithdrawnAtDesc(pageable);
            } else if ("PROCESSED".equals(normalized)
                    || "DISPOSED".equals(normalized)
                    || "COMPLETED".equals(normalized)) {
                page = consentWithdrawalRepository.findByProcessedAtIsNotNullOrderByWithdrawnAtDesc(pageable);
            } else {
                throw new ApiException(ApiErrorCode.VALIDATION_FAILED,
                        "Trạng thái lọc rút chấp thuận không hợp lệ: " + status);
            }
        }
        return page.map(ConsentWithdrawalResponse::fromEntity);
    }
}
