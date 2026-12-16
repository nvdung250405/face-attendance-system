package com.fas.service;

import com.fas.api.dto.recovery.ResetCredentialsRequest;
import com.fas.api.dto.request.PinResetRequest;
import com.fas.api.dto.response.PinOperationResult;
import com.fas.api.dto.response.ResetCredentialsResponse;
import com.fas.api.websocket.StompErrorPayload;
import com.fas.common.error.ApiErrorCode;
import com.fas.common.error.ApiException;
import com.fas.data.crypto.BiometricCryptoService;
import com.fas.data.entity.User;
import com.fas.data.enums.EmployeeStatus;
import com.fas.data.enums.EmploymentStatus;
import com.fas.data.enums.Role;
import com.fas.data.repository.UserRepository;
import com.fas.security.jwt.JwtAuthenticationFilter;
import com.fas.security.websocket.StompSessionRegistry;
import com.fas.service.audit.AuditService;
import com.fas.service.audit.Auditable;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.util.StringUtils;

import java.security.SecureRandom;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.regex.Pattern;

/**
 * Dịch vụ Khôi phục Thông tin Xác thực & Đặt lại PIN Dự phòng
 * (SOL-BE-022, FR-BE-019, DD-BE-022, API-BE-036, API-BE-037, ADR-0007).
 */
@Slf4j
@Service
public class CredentialRecoveryService {

    private static final int TEMP_PASSWORD_LENGTH = 12;
    private static final String UPPER = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
    private static final String LOWER = "abcdefghijklmnopqrstuvwxyz";
    private static final String DIGITS = "0123456789";
    private static final String SPECIAL = "@$!%*?&#";
    private static final String ALL_CHARS = UPPER + LOWER + DIGITS + SPECIAL;
    private static final Pattern PIN_PATTERN = Pattern.compile("^\\d{6}$");

    private final UserRepository userRepository;
    private final SessionService sessionService;
    private final PinService pinService;
    private final PasswordEncoder passwordEncoder;
    private final JwtAuthenticationFilter jwtAuthenticationFilter;
    private final BiometricCryptoService biometricCryptoService;
    private final AuditService auditService;
    private final StompSessionRegistry stompSessionRegistry;
    private final TransactionTemplate transactionTemplate;
    private final PasswordResetService passwordResetService;
    private final SecureRandom secureRandom = new SecureRandom();

    @Autowired
    public CredentialRecoveryService(
            UserRepository userRepository,
            SessionService sessionService,
            PinService pinService,
            PasswordEncoder passwordEncoder,
            JwtAuthenticationFilter jwtAuthenticationFilter,
            BiometricCryptoService biometricCryptoService,
            AuditService auditService,
            @Autowired(required = false) StompSessionRegistry stompSessionRegistry,
            @Autowired(required = false) PlatformTransactionManager transactionManager,
            @Autowired(required = false) PasswordResetService passwordResetService) {
        this.userRepository = userRepository;
        this.sessionService = sessionService;
        this.pinService = pinService;
        this.passwordEncoder = passwordEncoder;
        this.jwtAuthenticationFilter = jwtAuthenticationFilter;
        this.biometricCryptoService = biometricCryptoService;
        this.auditService = auditService;
        this.stompSessionRegistry = stompSessionRegistry;
        this.transactionTemplate = transactionManager != null
                ? new TransactionTemplate(transactionManager)
                : null;
        this.passwordResetService = passwordResetService;
    }

    public CredentialRecoveryService(
            UserRepository userRepository,
            SessionService sessionService,
            PinService pinService,
            PasswordEncoder passwordEncoder,
            JwtAuthenticationFilter jwtAuthenticationFilter,
            BiometricCryptoService biometricCryptoService,
            AuditService auditService,
            StompSessionRegistry stompSessionRegistry,
            PlatformTransactionManager transactionManager) {
        this(userRepository, sessionService, pinService, passwordEncoder,
                jwtAuthenticationFilter, biometricCryptoService, auditService,
                stompSessionRegistry, transactionManager, null);
    }

    public CredentialRecoveryService(
            UserRepository userRepository,
            SessionService sessionService,
            PinService pinService,
            PasswordEncoder passwordEncoder,
            JwtAuthenticationFilter jwtAuthenticationFilter,
            BiometricCryptoService biometricCryptoService,
            AuditService auditService) {
        this(userRepository, sessionService, pinService, passwordEncoder,
                jwtAuthenticationFilter, biometricCryptoService, auditService, null, null);
    }

    public CredentialRecoveryService(
            UserRepository userRepository,
            SessionService sessionService,
            PinService pinService,
            PasswordEncoder passwordEncoder) {
        this(userRepository, sessionService, pinService, passwordEncoder, null, null, null, null, null);
    }

    /**
     * Đặt lại thông tin xác thực (mật khẩu, PIN, hoặc cả hai) theo vai trò quản trị
     * kèm kiểm tra No Self-Approval, SoD cho HR_MANAGER, tăng {@code token_version},
     * thu hồi toàn bộ phiên cũ và ngắt kết nối STOMP.
     *
     * <p>BCrypt và Argon2id ({@code derivePinBaseKdf}) luôn chạy ngoài giao dịch DB (ADR-0005);
     * chỉ mở giao dịch ngắn qua {@link TransactionTemplate} cho pha ghi dữ liệu.</p>
     */
    public ResetCredentialsResponse resetCredentials(
            Long employeeId,
            ResetCredentialsRequest request,
            Long actorUserId) {
        if (employeeId == null) {
            throw new ApiException(ApiErrorCode.VALIDATION_FAILED, "Định danh nhân viên không được để trống");
        }

        ResetCredentialsRequest effectiveRequest = request != null
                ? request
                : new ResetCredentialsRequest(ResetCredentialsRequest.ResetType.PASSWORD, null);
        if (effectiveRequest.resetType() == null) {
            throw new ApiException(ApiErrorCode.VALIDATION_FAILED, "Loại đặt lại thông tin xác thực không được để trống");
        }

        User targetUser = userRepository.findById(employeeId)
                .orElseThrow(() -> new ApiException(
                        ApiErrorCode.EMPLOYEE_NOT_FOUND, "Không tìm thấy hồ sơ nhân sự với ID=" + employeeId));

        User actor = actorUserId != null
                ? userRepository.findById(actorUserId)
                .orElseThrow(() -> new ApiException(
                        ApiErrorCode.EMPLOYEE_NOT_FOUND, "Không tìm thấy người thao tác ID=" + actorUserId))
                : null;

        boolean isFallbackOverride = actor != null && actor.getRole() == Role.ADMIN;

        // 1. No Self-Approval (ADR-0007)
        if (actor != null && actor.getId().equals(targetUser.getId())) {
            recordAudit("SELF_APPROVAL_BLOCKED", employeeId,
                    Map.of("actorId", actor.getId(), "targetUserId", targetUser.getId(),
                            "operation", "RESET_CREDENTIALS"),
                    isFallbackOverride);
            throw new ApiException(ApiErrorCode.SELF_APPROVAL_FORBIDDEN,
                    "Không được tự đặt lại thông tin xác thực của chính mình");
        }

        // 2. HR_MANAGER SoD boundary (ADR-0007)
        if (actor != null && actor.getRole() == Role.HR_MANAGER && targetUser.getRole() != Role.EMPLOYEE) {
            recordAudit("SOD_VIOLATION_BLOCKED", employeeId,
                    Map.of("actorId", actor.getId(), "actorRole", actor.getRole().name(),
                            "targetUserId", targetUser.getId(), "targetRole", targetUser.getRole().name(),
                            "operation", "RESET_CREDENTIALS"),
                    false);
            throw new ApiException(ApiErrorCode.SOD_VIOLATION,
                    "HR_MANAGER chỉ được phép đặt lại thông tin xác thực cho tài khoản EMPLOYEE");
        }

        if (targetUser.getEmploymentStatus() == EmploymentStatus.TERMINATED
                || targetUser.getStatus() == EmployeeStatus.TERMINATED) {
            log.warn("Từ chối đặt lại thông tin xác thực: Nhân viên ID={} đã thôi việc (TERMINATED)", employeeId);
            throw new ApiException(ApiErrorCode.ACCESS_DENIED,
                    "Không thể đặt lại thông tin xác thực cho nhân sự đã thôi việc");
        }

        // 3. Pha tính toán mật mã (BCrypt & Argon2id) NGOÀI giao dịch cơ sở dữ liệu (ADR-0005)
        ResetCredentialsRequest.ResetType resetType = effectiveRequest.resetType();
        boolean resetPassword = resetType == ResetCredentialsRequest.ResetType.PASSWORD
                || resetType == ResetCredentialsRequest.ResetType.BOTH;
        String encodedNewPassword = null;
        DerivedPinMaterial derivedPinMaterial = null;
        boolean shouldClearPin = false;

        if (resetPassword) {
            // FR-23: vô hiệu hóa mật khẩu cũ và xếp hàng email đặt lại mật khẩu một lần
            encodedNewPassword = passwordEncoder.encode(generateTemporaryPassword());
        }

        if (resetType == ResetCredentialsRequest.ResetType.PIN
                || resetType == ResetCredentialsRequest.ResetType.BOTH) {
            if (StringUtils.hasText(effectiveRequest.newPin())) {
                if (!PIN_PATTERN.matcher(effectiveRequest.newPin()).matches()) {
                    throw new ApiException(
                            ApiErrorCode.VALIDATION_FAILED, "Mã PIN mới phải gồm đúng 6 chữ số");
                }
                derivedPinMaterial = derivePinMaterialOutsideTx(targetUser.getId(), effectiveRequest.newPin());
            } else {
                shouldClearPin = true;
            }
        }

        // 4. Pha ghi DB ngắn gọn qua TransactionTemplate
        final String finalEncodedPassword = encodedNewPassword;
        final DerivedPinMaterial finalPinMaterial = derivedPinMaterial;
        final boolean finalClearPin = shouldClearPin;

        User saved = executeInTransaction(() -> {
            if (finalEncodedPassword != null) {
                targetUser.setPasswordHash(finalEncodedPassword);
            }
            if (finalPinMaterial != null) {
                applyDerivedPinMaterial(targetUser, finalPinMaterial);
            } else if (finalClearPin) {
                clearPin(targetUser);
            }

            int currentVersion = targetUser.getTokenVersion() != null ? targetUser.getTokenVersion() : 1;
            targetUser.setTokenVersion(currentVersion + 1);
            User persisted = userRepository.save(targetUser);

            sessionService.revokeAllSessionsForUser(employeeId);

            Map<String, Object> auditState = new LinkedHashMap<>();
            auditState.put("userId", persisted.getId());
            auditState.put("resetType", resetType.name());
            auditState.put("sessionsRevoked", true);
            auditState.put("tokenVersion", persisted.getTokenVersion());
            recordAudit("RESET_CREDENTIALS", employeeId, auditState, isFallbackOverride);
            return persisted;
        });

        evictTokenVersionCache(saved);
        disconnectStompSessions(
                saved.getId(),
                StompErrorPayload.CODE_SESSION_REVOKED,
                "Thông tin xác thực tài khoản đã được đặt lại bởi quản trị viên");

        if (resetPassword && passwordResetService != null && StringUtils.hasText(saved.getEmail())) {
            passwordResetService.issueResetEmailForUser(saved);
        }

        log.info("Đặt lại thông tin xác thực ({}) thành công cho nhân viên ID={}, thu hồi toàn bộ phiên cũ",
                resetType, employeeId);

        return new ResetCredentialsResponse(
                saved.getId(),
                resetType.name(),
                true,
                resetPassword
        );
    }

    /**
     * Cấp lại mật khẩu tạm mới cho nhân sự (tương thích ngược).
     *
     * @param employeeId định danh nhân viên
     * @return kết quả cấp lại mật khẩu
     */
    public ResetCredentialsResponse resetPassword(Long employeeId) {
        return resetCredentials(
                employeeId,
                new ResetCredentialsRequest(ResetCredentialsRequest.ResetType.PASSWORD, null),
                null);
    }

    /**
     * Đặt lại mã PIN dự phòng bằng mật khẩu tài khoản (POST /api/v1/employee/pin/reset - API-BE-037).
     *
     * @param userId  định danh nhân viên
     * @param request dữ liệu gồm mật khẩu hiện tại, mã PIN mới và xác nhận PIN
     * @return kết quả thao tác chứa cờ hasPin = true
     */
    @Auditable(action = "RESET_PIN", entityType = "USER", entityId = "#userId", includeState = false)
    @Transactional
    public PinOperationResult resetPin(Long userId, PinResetRequest request) {
        if (request == null) {
            throw new ApiException(ApiErrorCode.VALIDATION_FAILED, "Yêu cầu đặt lại PIN không được để trống");
        }

        return pinService.resetPinWithPassword(userId, request);
    }

    private DerivedPinMaterial derivePinMaterialOutsideTx(Long userId, String newPin) {
        String encodedPinHash = passwordEncoder.encode(newPin);
        if (biometricCryptoService == null) {
            return new DerivedPinMaterial(encodedPinHash, null, null, null, (short) 1);
        }
        byte[] salt = biometricCryptoService.generateRandomBytes(16);
        byte[] baseKdf = biometricCryptoService.derivePinBaseKdf(newPin.toCharArray(), salt);
        BiometricCryptoService.EncryptedPayload encrypted = biometricCryptoService.encryptPinKdf(
                baseKdf, userId);
        return new DerivedPinMaterial(
                encodedPinHash,
                salt,
                encrypted.cipherText(),
                encrypted.nonce(),
                encrypted.keyVersion());
    }

    private void applyDerivedPinMaterial(User user, DerivedPinMaterial material) {
        user.setPinHash(material.pinHash());
        user.setPinLockedUntil(null);
        user.setPinLockedAt(null);
        user.setPinFailedAttempts(0);
        user.setPinUpdatedAt(Instant.now());

        if (material.userPinSalt() != null) {
            user.setUserPinSalt(material.userPinSalt());
            user.setEncryptedPinKdf(material.encryptedPinKdf());
            user.setPinKdfNonce(material.pinKdfNonce());
            user.setPinKeyVersion(material.pinKeyVersion());
        }
    }

    private void disconnectStompSessions(Long userId, String reasonCode, String description) {
        if (stompSessionRegistry != null && userId != null) {
            stompSessionRegistry.disconnectUserSessions(userId, reasonCode, description);
        }
    }

    private <T> T executeInTransaction(java.util.function.Supplier<T> action) {
        if (transactionTemplate != null) {
            return transactionTemplate.execute(status -> action.get());
        }
        return action.get();
    }

    private record DerivedPinMaterial(
            String pinHash,
            byte[] userPinSalt,
            byte[] encryptedPinKdf,
            byte[] pinKdfNonce,
            short pinKeyVersion) {
    }

    private void clearPin(User user) {
        user.setPinHash(null);
        user.setUserPinSalt(null);
        user.setPinVerifierHash(null);
        user.setEncryptedPinKdf(null);
        user.setPinKdfNonce(null);
        user.setPinLockedUntil(null);
        user.setPinLockedAt(null);
        user.setPinFailedAttempts(0);
        user.setPinUpdatedAt(Instant.now());
    }

    private void evictTokenVersionCache(User user) {
        if (jwtAuthenticationFilter == null || user == null) {
            return;
        }
        if (StringUtils.hasText(user.getEmail())) {
            jwtAuthenticationFilter.evictTokenVersionCache(user.getEmail());
        }
        if (StringUtils.hasText(user.getEmployeeCode())) {
            jwtAuthenticationFilter.evictTokenVersionCache(user.getEmployeeCode());
        }
    }

    private void recordAudit(String action, Long employeeId, Object afterState, boolean isFallbackOverride) {
        if (auditService != null) {
            auditService.logAudit(
                    action, "USER", String.valueOf(employeeId), null, afterState, isFallbackOverride);
        }
    }

    private String generateTemporaryPassword() {
        StringBuilder password = new StringBuilder(TEMP_PASSWORD_LENGTH);
        password.append(UPPER.charAt(secureRandom.nextInt(UPPER.length())));
        password.append(LOWER.charAt(secureRandom.nextInt(LOWER.length())));
        password.append(DIGITS.charAt(secureRandom.nextInt(DIGITS.length())));
        password.append(SPECIAL.charAt(secureRandom.nextInt(SPECIAL.length())));

        for (int i = 4; i < TEMP_PASSWORD_LENGTH; i++) {
            password.append(ALL_CHARS.charAt(secureRandom.nextInt(ALL_CHARS.length())));
        }

        char[] chars = password.toString().toCharArray();
        for (int i = chars.length - 1; i > 0; i--) {
            int j = secureRandom.nextInt(i + 1);
            char temp = chars[i];
            chars[i] = chars[j];
            chars[j] = temp;
        }
        return new String(chars);
    }
}
