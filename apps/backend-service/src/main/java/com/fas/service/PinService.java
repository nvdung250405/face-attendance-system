package com.fas.service;

import com.fas.common.util.TimeConstants;
import com.fas.api.dto.request.KioskVerifyPinRequest;
import com.fas.api.dto.request.PinChangeRequest;
import com.fas.api.dto.request.PinResetRequest;
import com.fas.api.dto.request.PinSetupRequest;
import com.fas.api.dto.response.KioskPinVerifierEntry;
import com.fas.api.dto.response.KioskPinVerifiersResponse;
import com.fas.api.dto.response.PinOperationResult;
import com.fas.api.dto.response.PinVerificationResult;
import com.fas.common.error.ApiErrorCode;
import com.fas.common.error.ApiException;
import com.fas.data.crypto.BiometricCryptoService;
import com.fas.data.entity.Kiosk;
import com.fas.data.entity.Site;
import com.fas.data.entity.User;
import com.fas.data.enums.EmployeeStatus;
import com.fas.data.enums.EmploymentStatus;
import com.fas.data.enums.NotificationEventType;
import com.fas.data.repository.BiometricTemplateRepository;
import com.fas.data.repository.UserRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Base64;
import java.util.HexFormat;
import java.util.List;
import java.util.regex.Pattern;

/**
 * Dịch vụ Quản lý Mã PIN & Thẩm định PIN cho Trạm Kiosk
 * (SOL-BE-016, FR-BE-012, DATA-BE-012, BLD-BE-020, TASK-BE-025, ADR-0005).
 *
 * <p>Argon2id base KDF derivation ({@code m=19 MiB, t=2, p=1, 32 bytes}) luôn được thực thi
 * ngoài giao dịch cơ sở dữ liệu; chỉ mở giao dịch ngắn khi ghi kết quả xuống PostgreSQL.</p>
 */
@Service
public class PinService {

    private static final Logger logger = LoggerFactory.getLogger(PinService.class);

    public static final int PIN_LENGTH = 6;
    public static final int MAX_FAILED_ATTEMPTS = 5;
    public static final int LOCKOUT_DURATION_MINUTES = 15;
    private static final int PIN_SALT_LENGTH_BYTES = 16;
    private static final String DEFAULT_PIN_PEPPER = "dev-pin-pepper-change-in-prod";
    private static final Pattern PIN_PATTERN = Pattern.compile("^\\d{6}$");

    private final UserRepository userRepository;
    private final PasswordEncoder passwordEncoder;
    private final NotificationService notificationService;
    private final BiometricCryptoService biometricCryptoService;
    private final BiometricTemplateRepository biometricTemplateRepository;
    private final TransactionTemplate transactionTemplate;
    private final byte[] pinPepperBytes;

    @Autowired
    public PinService(
            UserRepository userRepository,
            PasswordEncoder passwordEncoder,
            NotificationService notificationService,
            BiometricCryptoService biometricCryptoService,
            BiometricTemplateRepository biometricTemplateRepository,
            PlatformTransactionManager transactionManager,
            @Value("${fas.security.pin-pepper:dev-pin-pepper-change-in-prod}") String pinPepper) {
        this.userRepository = userRepository;
        this.passwordEncoder = passwordEncoder;
        this.notificationService = notificationService;
        this.biometricCryptoService = biometricCryptoService;
        this.biometricTemplateRepository = biometricTemplateRepository;
        this.transactionTemplate = transactionManager != null ? new TransactionTemplate(transactionManager) : null;
        String effectivePepper = (pinPepper != null && !pinPepper.isBlank()) ? pinPepper : DEFAULT_PIN_PEPPER;
        this.pinPepperBytes = effectivePepper.getBytes(StandardCharsets.UTF_8);
    }

    public PinService(
            UserRepository userRepository,
            PasswordEncoder passwordEncoder,
            NotificationService notificationService) {
        this(userRepository, passwordEncoder, notificationService, null, null, null, DEFAULT_PIN_PEPPER);
    }

    public PinService(UserRepository userRepository, PasswordEncoder passwordEncoder) {
        this(userRepository, passwordEncoder, null, null, null, null, DEFAULT_PIN_PEPPER);
    }

    /**
     * Thiết lập mã PIN dự phòng lần đầu cho nhân viên (không giữ DB transaction khi chạy Argon2id).
     */
    public PinOperationResult setupPin(Long userId, PinSetupRequest request) {
        return setupPin(userId, request.pin(), request.confirmPin());
    }

    /**
     * Thiết lập mã PIN dự phòng lần đầu cho nhân viên (không giữ DB transaction khi chạy Argon2id).
     */
    public PinOperationResult setupPin(Long userId, String pin, String confirmPin) {
        User user = findUserById(userId);

        if (hasPinConfigured(user)) {
            throw new ApiException(ApiErrorCode.DATA_INTEGRITY_VIOLATION,
                    "Nhân viên đã thiết lập mã PIN. Vui lòng sử dụng tính năng đổi mã PIN.");
        }

        validatePinFormat(pin);
        if (confirmPin != null && !pin.equals(confirmPin)) {
            throw new ApiException(ApiErrorCode.VALIDATION_FAILED, "Mã PIN xác nhận không khớp.");
        }

        DerivedPinMaterial material = derivePinMaterialOutsideTx(pin, user.getId());
        Instant now = Instant.now();

        runInTransaction(() -> {
            applyNewPinMaterial(user, material, now);
            userRepository.save(user);
        });

        logger.info("Thiết lập mã PIN dự phòng thành công cho nhân viên ID={}", userId);
        return buildSuccessOperationResult(user, "Thiết lập mã PIN dự phòng thành công");
    }

    /**
     * Đổi mã PIN dự phòng cho nhân viên đã có mã PIN (không giữ DB transaction khi chạy Argon2id).
     */
    public PinOperationResult changePin(Long userId, PinChangeRequest request) {
        return changePin(userId, request.currentPin(), request.newPin(), request.confirmPin());
    }

    /**
     * Đổi mã PIN dự phòng cho nhân viên đã có mã PIN (không giữ DB transaction khi chạy Argon2id).
     */
    public PinOperationResult changePin(Long userId, String currentPin, String newPin, String confirmPin) {
        User user = findUserById(userId);

        if (!hasPinConfigured(user)) {
            throw new ApiException(ApiErrorCode.VALIDATION_FAILED,
                    "Nhân viên chưa thiết lập mã PIN dự phòng. Vui lòng thiết lập mã PIN trước.");
        }

        if (currentPin == null || !matchesPinOutsideTx(user, currentPin)) {
            throw new ApiException(ApiErrorCode.PIN_INVALID, "Mã PIN hiện tại không chính xác.");
        }

        validatePinFormat(newPin);
        if (confirmPin != null && !newPin.equals(confirmPin)) {
            throw new ApiException(ApiErrorCode.VALIDATION_FAILED, "Mã PIN xác nhận không khớp.");
        }

        if (currentPin.equals(newPin)) {
            throw new ApiException(ApiErrorCode.VALIDATION_FAILED,
                    "Mã PIN mới không được trùng với mã PIN hiện tại.");
        }

        DerivedPinMaterial material = derivePinMaterialOutsideTx(newPin, user.getId());
        Instant now = Instant.now();

        runInTransaction(() -> {
            applyNewPinMaterial(user, material, now);
            userRepository.save(user);
        });

        logger.info("Đổi mã PIN dự phòng thành công cho nhân viên ID={}", userId);
        return buildSuccessOperationResult(user, "Đổi mã PIN dự phòng thành công");
    }

    /**
     * Đặt lại mã PIN dự phòng bằng mật khẩu tài khoản khi nhân viên quên PIN.
     */
    public PinOperationResult resetPinWithPassword(Long userId, PinResetRequest request) {
        return resetPinWithPassword(userId, request.currentPassword(), request.newPin());
    }

    /**
     * Đặt lại mã PIN dự phòng bằng mật khẩu tài khoản khi nhân viên quên PIN.
     */
    public PinOperationResult resetPinWithPassword(Long userId, String currentPassword, String newPin) {
        User user = findUserById(userId);

        if (currentPassword == null || !passwordEncoder.matches(currentPassword, user.getPasswordHash())) {
            throw new ApiException(ApiErrorCode.AUTH_INVALID_CREDENTIALS, "Mật khẩu xác thực không chính xác.");
        }

        validatePinFormat(newPin);

        DerivedPinMaterial material = derivePinMaterialOutsideTx(newPin, user.getId());
        Instant now = Instant.now();

        runInTransaction(() -> {
            applyNewPinMaterial(user, material, now);
            userRepository.save(user);
        });

        logger.info("Đặt lại mã PIN dự phòng bằng mật khẩu thành công cho nhân viên ID={}", userId);
        return buildSuccessOperationResult(user, "Đặt lại mã PIN thành công");
    }

    /**
     * Thẩm định mã PIN dự phòng gửi từ trạm Kiosk ({@code POST /api/v1/kiosk/verify-pin}).
     */
    public PinVerificationResult verifyPin(KioskVerifyPinRequest request) {
        return verifyPin(request.employeeCode(), request.pin());
    }

    /**
     * Thẩm định mã PIN dự phòng gửi từ trạm Kiosk (chạy Argon2id ngoài DB transaction).
     */
    public PinVerificationResult verifyPin(String employeeCode, String pin) {
        if (employeeCode == null || employeeCode.isBlank()) {
            throw new ApiException(ApiErrorCode.VALIDATION_FAILED, "Mã nhân viên không được để trống.");
        }
        validatePinFormat(pin);

        User user = userRepository.findByEmployeeCode(employeeCode.trim())
                .orElseThrow(() -> new ApiException(ApiErrorCode.EMPLOYEE_NOT_FOUND,
                        "Không tìm thấy nhân sự với mã: " + employeeCode));

        if (!isUserAccountActive(user)) {
            throw new ApiException(ApiErrorCode.ACCESS_DENIED,
                    "Tài khoản nhân viên không ở trạng thái hoạt động.");
        }

        if (!hasPinConfigured(user)) {
            throw new ApiException(ApiErrorCode.PIN_INVALID,
                    "Nhân viên chưa thiết lập mã PIN dự phòng.");
        }

        Instant now = Instant.now();

        // 1. Kiểm tra trạng thái khóa brute-force
        if (user.getPinLockedUntil() != null) {
            if (user.getPinLockedUntil().isAfter(now)) {
                long remainingSeconds = Duration.between(now, user.getPinLockedUntil()).getSeconds();
                long remainingMinutes = Math.max(1, (remainingSeconds + 59) / 60);
                logger.warn("Nhân viên {} cố gắng nhập PIN trong khi đang bị khóa đến {}",
                        employeeCode, user.getPinLockedUntil());
                throw new ApiException(ApiErrorCode.PIN_LOCKED,
                        "Mã PIN đang bị khóa do nhập sai quá 5 lần liên tiếp. Vui lòng thử lại sau "
                                + remainingMinutes + " phút.");
            } else {
                // Khóa đã hết hạn: tự động mở khóa và reset lượt sai
                runInTransaction(() -> {
                    user.setPinLockedAt(null);
                    user.setPinLockedUntil(null);
                    user.setPinFailedAttempts(0);
                    userRepository.save(user);
                });
            }
        }

        // 2. Thẩm định mã PIN ngoài transaction
        if (!matchesPinOutsideTx(user, pin)) {
            int attempts = (user.getPinFailedAttempts() != null ? user.getPinFailedAttempts() : 0) + 1;

            if (attempts >= MAX_FAILED_ATTEMPTS) {
                Instant lockedUntil = now.plus(LOCKOUT_DURATION_MINUTES, ChronoUnit.MINUTES);
                runInTransaction(() -> {
                    user.setPinFailedAttempts(0);
                    user.setPinLockedAt(now);
                    user.setPinLockedUntil(lockedUntil);
                    userRepository.save(user);

                    if (notificationService != null) {
                        notificationService.createNotification(
                                user.getId(),
                                NotificationEventType.PIN_LOCKED,
                                "Mã PIN dự phòng bị tạm khóa",
                                "Mã PIN điểm danh của bạn đã bị tạm khóa 15 phút do nhập sai 5 lần liên tiếp.",
                                "USER",
                                String.valueOf(user.getId()));
                    }
                });

                logger.warn("Nhân viên {} (ID={}) nhập sai mã PIN 5 lần liên tiếp. Khóa tài khoản 15 phút đến {}",
                        employeeCode, user.getId(), lockedUntil);
                throw new ApiException(ApiErrorCode.PIN_LOCKED,
                        "Mã PIN đã bị khóa 15 phút do nhập sai 5 lần liên tiếp.");
            } else {
                runInTransaction(() -> {
                    user.setPinFailedAttempts(attempts);
                    userRepository.save(user);
                });
                int remaining = MAX_FAILED_ATTEMPTS - attempts;
                logger.warn("Nhân viên {} (ID={}) nhập sai mã PIN (lần {}/{}).",
                        employeeCode, user.getId(), attempts, MAX_FAILED_ATTEMPTS);
                throw new ApiException(ApiErrorCode.PIN_INVALID,
                        "Mã PIN không chính xác. Bạn còn " + remaining + " lần thử trước khi bị khóa.");
            }
        }

        // 3. Xác thực thành công: xóa bộ đếm sai và xóa mốc khóa nếu có
        if (user.getPinLockedUntil() != null
                || user.getPinLockedAt() != null
                || (user.getPinFailedAttempts() != null && user.getPinFailedAttempts() != 0)) {
            runInTransaction(() -> {
                user.setPinLockedAt(null);
                user.setPinLockedUntil(null);
                user.setPinFailedAttempts(0);
                userRepository.save(user);
            });
        }

        logger.info("Thẩm định mã PIN thành công cho nhân viên {} (ID={})", employeeCode, user.getId());
        return new PinVerificationResult(
                user.getId(),
                user.getEmployeeCode(),
                user.getFullName(),
                user.getDepartment());
    }

    /**
     * Lấy trạng thái cấu hình và khóa mã PIN chi tiết cho {@code GET /api/v1/employee/pin}.
     */
    @Transactional(readOnly = true)
    public PinOperationResult getPinStatus(Long userId) {
        User user = findUserById(userId);
        boolean configured = hasPinConfigured(user);
        Instant now = Instant.now();
        boolean locked = user.getPinLockedUntil() != null && user.getPinLockedUntil().isAfter(now);
        OffsetDateTime lockedUntil = locked
                ? OffsetDateTime.ofInstant(user.getPinLockedUntil(), TimeConstants.VIETNAM_ZONE)
                : null;
        OffsetDateTime updatedAt = user.getPinUpdatedAt() != null
                ? OffsetDateTime.ofInstant(user.getPinUpdatedAt(), TimeConstants.VIETNAM_ZONE)
                : null;
        String message = configured
                ? "Tài khoản đã thiết lập mã PIN dự phòng"
                : "Tài khoản chưa thiết lập mã PIN dự phòng";
        return new PinOperationResult(configured, configured, locked, lockedUntil, updatedAt, message);
    }

    /**
     * Dẫn xuất danh sách bộ xác thực PIN ngoại tuyến gắn riêng với thiết bị Kiosk (ADR-0005).
     */
    @Transactional
    public KioskPinVerifiersResponse getKioskPinVerifiers(Kiosk kiosk, String kioskSecret) {
        if (kiosk == null || kioskSecret == null || kioskSecret.isBlank()) {
            throw new ApiException(ApiErrorCode.KIOSK_UNAUTHORIZED, "Thiếu thông tin xác thực trạm Kiosk");
        }
        if (biometricCryptoService == null) {
            throw new IllegalStateException("BiometricCryptoService is required for offline PIN verifiers");
        }

        byte[] kioskDeviceKey = biometricCryptoService.deriveOfflinePinDeviceKey(kioskSecret, kiosk.getId());
        Long siteId = kiosk.getSite() != null ? kiosk.getSite().getId() : null;
        Instant now = Instant.now();

        List<User> allUsers = userRepository.findAll();
        List<KioskPinVerifierEntry> entries = new ArrayList<>();

        for (User user : allUsers) {
            if (!isUserAccountActive(user)) {
                continue;
            }
            if (user.getEncryptedPinKdf() == null || user.getPinKdfNonce() == null || user.getUserPinSalt() == null) {
                continue;
            }
            if (!isUserAssignedToSite(user, siteId)) {
                continue;
            }

            try {
                short keyVersion = user.getPinKeyVersion() != null
                        ? user.getPinKeyVersion()
                        : BiometricCryptoService.CURRENT_KEY_VERSION;
                byte[] baseKdf = biometricCryptoService.decryptPinKdf(
                        user.getEncryptedPinKdf(),
                        user.getPinKdfNonce(),
                        user.getId(),
                        keyVersion);
                byte[] verifierBytes = biometricCryptoService.hmacSha256(kioskDeviceKey, baseKdf);
                String verifierHex = HexFormat.of().formatHex(verifierBytes);
                String saltBase64 = Base64.getEncoder().encodeToString(user.getUserPinSalt());
                Instant updatedInstant = user.getPinUpdatedAt() != null ? user.getPinUpdatedAt() : user.getUpdatedAt();
                OffsetDateTime updatedAt = updatedInstant != null
                        ? OffsetDateTime.ofInstant(updatedInstant, TimeConstants.VIETNAM_ZONE)
                        : OffsetDateTime.now(TimeConstants.VIETNAM_ZONE);
                OffsetDateTime lockedUntil = (user.getPinLockedUntil() != null && user.getPinLockedUntil().isAfter(now))
                        ? OffsetDateTime.ofInstant(user.getPinLockedUntil(), TimeConstants.VIETNAM_ZONE)
                        : null;

                entries.add(new KioskPinVerifierEntry(
                        user.getId(),
                        user.getEmployeeCode(),
                        user.getFullName(),
                        saltBase64,
                        verifierHex,
                        verifierHex,
                        updatedAt,
                        updatedAt,
                        lockedUntil));
            } catch (Exception ex) {
                logger.error("Không thể dẫn xuất offline PIN verifier cho userId={}: {}", user.getId(), ex.getMessage());
            }
        }

        Long watermark = biometricTemplateRepository != null ? biometricTemplateRepository.nextSyncWatermark() : 0L;
        Integer ttlHours = kiosk.getOfflineCacheTtlHours() != null ? kiosk.getOfflineCacheTtlHours() : 24;
        return new KioskPinVerifiersResponse(siteId, watermark, ttlHours, entries);
    }

    /**
     * Kiểm tra nhân viên đã thiết lập mã PIN dự phòng hay chưa.
     */
    @Transactional(readOnly = true)
    public boolean hasPin(Long userId) {
        User user = findUserById(userId);
        return hasPinConfigured(user);
    }

    /**
     * Kiểm tra mã PIN của nhân viên có đang bị khóa hay không.
     */
    @Transactional(readOnly = true)
    public boolean isPinLocked(Long userId) {
        User user = findUserById(userId);
        return user.getPinLockedUntil() != null && user.getPinLockedUntil().isAfter(Instant.now());
    }

    /**
     * Lấy số lần nhập sai còn lại trước khi bị khóa.
     */
    @Transactional(readOnly = true)
    public int getRemainingAttempts(Long userId) {
        User user = findUserById(userId);
        if (user.getPinLockedUntil() != null && user.getPinLockedUntil().isAfter(Instant.now())) {
            return 0;
        }
        int attempts = user.getPinFailedAttempts() != null ? user.getPinFailedAttempts() : 0;
        return Math.max(0, MAX_FAILED_ATTEMPTS - attempts);
    }

    private DerivedPinMaterial derivePinMaterialOutsideTx(String rawPin, Long userId) {
        String bcryptHash = passwordEncoder != null ? passwordEncoder.encode(rawPin) : null;
        if (biometricCryptoService == null) {
            return new DerivedPinMaterial(bcryptHash, null, null, null, null, BiometricCryptoService.CURRENT_KEY_VERSION);
        }
        byte[] salt = biometricCryptoService.generateRandomBytes(PIN_SALT_LENGTH_BYTES);
        byte[] baseKdf = biometricCryptoService.derivePinBaseKdf(rawPin.toCharArray(), salt);
        byte[] verifierHash = biometricCryptoService.hmacSha256(pinPepperBytes, baseKdf);
        BiometricCryptoService.EncryptedPayload encryptedKdf = biometricCryptoService.encryptPinKdf(baseKdf, userId);
        return new DerivedPinMaterial(
                bcryptHash,
                salt,
                verifierHash,
                encryptedKdf.cipherText(),
                encryptedKdf.nonce(),
                encryptedKdf.keyVersion());
    }

    private boolean matchesPinOutsideTx(User user, String candidatePin) {
        if (biometricCryptoService != null
                && user.getUserPinSalt() != null
                && user.getPinVerifierHash() != null) {
            byte[] candidateKdf = biometricCryptoService.derivePinBaseKdf(
                    candidatePin.toCharArray(), user.getUserPinSalt());
            byte[] candidateVerifier = biometricCryptoService.hmacSha256(pinPepperBytes, candidateKdf);
            return biometricCryptoService.constantTimeEquals(user.getPinVerifierHash(), candidateVerifier);
        }
        return passwordEncoder != null
                && user.getPinHash() != null
                && passwordEncoder.matches(candidatePin, user.getPinHash());
    }

    private void applyNewPinMaterial(User user, DerivedPinMaterial material, Instant now) {
        if (material.bcryptHash() != null) {
            user.setPinHash(material.bcryptHash());
        }
        if (material.userPinSalt() != null) {
            user.setUserPinSalt(material.userPinSalt());
            user.setPinVerifierHash(material.pinVerifierHash());
            user.setEncryptedPinKdf(material.encryptedPinKdf());
            user.setPinKdfNonce(material.pinKdfNonce());
            user.setPinKeyVersion(material.pinKeyVersion());
        }
        user.setPinUpdatedAt(now);
        user.setPinLockedAt(null);
        user.setPinLockedUntil(null);
        user.setPinFailedAttempts(0);
    }

    private PinOperationResult buildSuccessOperationResult(User user, String message) {
        OffsetDateTime updatedAt = user.getPinUpdatedAt() != null
                ? OffsetDateTime.ofInstant(user.getPinUpdatedAt(), TimeConstants.VIETNAM_ZONE)
                : OffsetDateTime.now(TimeConstants.VIETNAM_ZONE);
        return new PinOperationResult(true, true, false, null, updatedAt, message);
    }

    private boolean hasPinConfigured(User user) {
        return (user.getPinVerifierHash() != null && user.getUserPinSalt() != null)
                || (user.getPinHash() != null && !user.getPinHash().isBlank());
    }

    private boolean isUserAccountActive(User user) {
        if (user.getEmploymentStatus() != null && user.getEmploymentStatus() != EmploymentStatus.ACTIVE) {
            return false;
        }
        return user.getStatus() != EmployeeStatus.TERMINATED && user.getStatus() != EmployeeStatus.SUSPENDED;
    }

    private boolean isUserAssignedToSite(User user, Long siteId) {
        if (siteId == null) {
            return true;
        }
        if (user.getSite() != null && siteId.equals(user.getSite().getId())) {
            return true;
        }
        if (user.getAllowedSites() != null) {
            for (Site allowed : user.getAllowedSites()) {
                if (allowed != null && siteId.equals(allowed.getId())) {
                    return true;
                }
            }
        }
        return false;
    }

    private void runInTransaction(Runnable action) {
        if (transactionTemplate != null) {
            transactionTemplate.executeWithoutResult(status -> action.run());
        } else {
            action.run();
        }
    }

    private User findUserById(Long userId) {
        return userRepository.findById(userId)
                .orElseThrow(() -> new ApiException(ApiErrorCode.EMPLOYEE_NOT_FOUND,
                        "Không tìm thấy nhân sự với ID: " + userId));
    }

    private void validatePinFormat(String pin) {
        if (pin == null || !PIN_PATTERN.matcher(pin).matches()) {
            throw new ApiException(ApiErrorCode.VALIDATION_FAILED,
                    "Mã PIN phải gồm đúng " + PIN_LENGTH + " chữ số.");
        }
    }

    private record DerivedPinMaterial(
            String bcryptHash,
            byte[] userPinSalt,
            byte[] pinVerifierHash,
            byte[] encryptedPinKdf,
            byte[] pinKdfNonce,
            short pinKeyVersion) {
    }
}
