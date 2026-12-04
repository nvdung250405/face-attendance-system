package com.fas.service;

import com.fas.api.dto.recovery.ResetCredentialsRequest;
import com.fas.api.dto.request.PinResetRequest;
import com.fas.api.dto.response.PinOperationResult;
import com.fas.api.dto.response.ResetCredentialsResponse;
import com.fas.common.error.ApiErrorCode;
import com.fas.common.error.ApiException;
import com.fas.data.crypto.BiometricCryptoService;
import com.fas.data.entity.User;
import com.fas.data.enums.EmployeeStatus;
import com.fas.data.enums.EmploymentStatus;
import com.fas.data.enums.Role;
import com.fas.data.repository.UserRepository;
import com.fas.security.jwt.JwtAuthenticationFilter;
import com.fas.service.audit.AuditService;
import com.fas.service.audit.Auditable;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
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
    private final SecureRandom secureRandom = new SecureRandom();

    @Autowired
    public CredentialRecoveryService(
            UserRepository userRepository,
            SessionService sessionService,
            PinService pinService,
            PasswordEncoder passwordEncoder,
            JwtAuthenticationFilter jwtAuthenticationFilter,
            BiometricCryptoService biometricCryptoService,
            AuditService auditService) {
        this.userRepository = userRepository;
        this.sessionService = sessionService;
        this.pinService = pinService;
        this.passwordEncoder = passwordEncoder;
        this.jwtAuthenticationFilter = jwtAuthenticationFilter;
        this.biometricCryptoService = biometricCryptoService;
        this.auditService = auditService;
    }

    public CredentialRecoveryService(
            UserRepository userRepository,
            SessionService sessionService,
            PinService pinService,
            PasswordEncoder passwordEncoder) {
        this(userRepository, sessionService, pinService, passwordEncoder, null, null, null);
    }

    /**
     * Đặt lại thông tin xác thực (mật khẩu, PIN, hoặc cả hai) theo vai trò quản trị
     * kèm kiểm tra No Self-Approval, SoD cho HR_MANAGER, tăng {@code token_version}
     * và thu hồi toàn bộ phiên cũ.
     */
    @Transactional(noRollbackFor = ApiException.class)
    public ResetCredentialsResponse resetCredentials(
            Long employeeId,
            ResetCredentialsRequest request,
            Long actorUserId) {
        if (employeeId == null) {
            throw new ApiException(ApiErrorCode.VALIDATION_FAILED, "Định danh nhân viên không được để trống");
        }

        ResetCredentialsRequest effectiveRequest = request != null
                ? request
                : new ResetCredentialsRequest(ResetCredentialsRequest.ResetType.PASSWORD, null, null);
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

        ResetCredentialsRequest.ResetType resetType = effectiveRequest.resetType();
        String temporaryPassword = null;

        if (resetType == ResetCredentialsRequest.ResetType.PASSWORD
                || resetType == ResetCredentialsRequest.ResetType.BOTH) {
            if (StringUtils.hasText(effectiveRequest.newPassword())) {
                if (effectiveRequest.newPassword().length() < 8) {
                    throw new ApiException(
                            ApiErrorCode.VALIDATION_FAILED, "Mật khẩu mới phải có tối thiểu 8 ký tự");
                }
                targetUser.setPasswordHash(passwordEncoder.encode(effectiveRequest.newPassword()));
            } else {
                temporaryPassword = generateTemporaryPassword();
                targetUser.setPasswordHash(passwordEncoder.encode(temporaryPassword));
            }
        }

        if (resetType == ResetCredentialsRequest.ResetType.PIN
                || resetType == ResetCredentialsRequest.ResetType.BOTH) {
            if (StringUtils.hasText(effectiveRequest.newPin())) {
                if (!PIN_PATTERN.matcher(effectiveRequest.newPin()).matches()) {
                    throw new ApiException(
                            ApiErrorCode.VALIDATION_FAILED, "Mã PIN mới phải gồm đúng 6 chữ số");
                }
                applyNewPin(targetUser, effectiveRequest.newPin());
            } else {
                clearPin(targetUser);
            }
        }

        // Tăng token_version, thu hồi toàn bộ phiên và xóa cache JWT
        int currentVersion = targetUser.getTokenVersion() != null ? targetUser.getTokenVersion() : 1;
        targetUser.setTokenVersion(currentVersion + 1);
        User saved = userRepository.save(targetUser);

        sessionService.revokeAllSessionsForUser(employeeId);
        evictTokenVersionCache(saved);

        Map<String, Object> auditState = new LinkedHashMap<>();
        auditState.put("userId", saved.getId());
        auditState.put("resetType", resetType.name());
        auditState.put("sessionsRevoked", true);
        auditState.put("tokenVersion", saved.getTokenVersion());
        recordAudit("RESET_CREDENTIALS", employeeId, auditState, isFallbackOverride);

        log.info("Đặt lại thông tin xác thực ({}) thành công cho nhân viên ID={}, thu hồi toàn bộ phiên cũ",
                resetType, employeeId);

        return new ResetCredentialsResponse(
                saved.getId(),
                resetType.name(),
                true,
                temporaryPassword
        );
    }

    /**
     * Cấp lại mật khẩu tạm mới cho nhân sự (tương thích ngược).
     *
     * @param employeeId định danh nhân viên
     * @return kết quả cấp lại mật khẩu
     */
    @Transactional(noRollbackFor = ApiException.class)
    public ResetCredentialsResponse resetPassword(Long employeeId) {
        return resetCredentials(
                employeeId,
                new ResetCredentialsRequest(ResetCredentialsRequest.ResetType.PASSWORD, null, null),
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

    private void applyNewPin(User user, String newPin) {
        user.setPinHash(passwordEncoder.encode(newPin));
        user.setPinLockedUntil(null);
        user.setPinLockedAt(null);
        user.setPinFailedAttempts(0);
        user.setPinUpdatedAt(Instant.now());

        if (biometricCryptoService != null) {
            byte[] salt = biometricCryptoService.generateRandomBytes(16);
            byte[] baseKdf = biometricCryptoService.derivePinBaseKdf(newPin.toCharArray(), salt);
            BiometricCryptoService.EncryptedPayload encrypted = biometricCryptoService.encryptPinKdf(
                    baseKdf, user.getId());
            user.setUserPinSalt(salt);
            user.setEncryptedPinKdf(encrypted.cipherText());
            user.setPinKdfNonce(encrypted.nonce());
            user.setPinKeyVersion(encrypted.keyVersion());
        }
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
