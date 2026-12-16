package com.fas.service;

import com.fas.api.websocket.StompErrorPayload;
import com.fas.common.error.ApiErrorCode;
import com.fas.common.error.ApiException;
import com.fas.data.crypto.BiometricCryptoService;
import com.fas.data.entity.PasswordResetToken;
import com.fas.data.entity.User;
import com.fas.data.enums.EmployeeStatus;
import com.fas.data.enums.EmploymentStatus;
import com.fas.data.repository.PasswordResetTokenRepository;
import com.fas.data.repository.UserRepository;
import com.fas.security.SecurityConfig;
import com.fas.security.jwt.JwtAuthenticationFilter;
import com.fas.security.websocket.StompSessionRegistry;
import com.fas.service.audit.AuditService;
import com.github.benmanes.caffeine.cache.Cache;
import com.github.benmanes.caffeine.cache.Caffeine;
import jakarta.persistence.EntityManager;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.util.StringUtils;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.SecureRandom;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Base64;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Dịch vụ Tự Đặt lại Mật khẩu & Kích hoạt Tài khoản qua Email Nội bộ
 * (FR-23, PR-14, ADR-0008).
 *
 * <p>Thiết kế bảo mật cốt lõi:
 * <ul>
 *   <li>Giới hạn tần suất {@code 5 yêu cầu/giờ} theo email chuẩn hóa và theo IP nguồn (Caffeine).</li>
 *   <li>Phản hồi hằng số thời gian: gửi SMTP bất đồng bộ trên Java 21 Virtual Thread để chống
 *       dò tài khoản và timing side-channel; tuyệt đối không ghi log raw token.</li>
 *   <li>Chạy BCrypt ngoài giao dịch cơ sở dữ liệu; chỉ mở giao dịch ngắn kèm {@code FOR UPDATE}
 *       khi tiêu thụ token, tăng {@code token_version}, thu hồi phiên và ghi {@code AuditLog}.</li>
 * </ul>
 */
@Slf4j
@Service
public class PasswordResetService {

    public static final int MAX_REQUESTS_PER_HOUR = 5;
    public static final Duration TOKEN_TTL = Duration.ofMinutes(15);
    private static final int RAW_TOKEN_BYTES = 32;
    private static final int MAX_IP_LENGTH = 45;
    private static final String HMAC_SHA256_ALGORITHM = "HmacSHA256";
    private static final String INVALID_TOKEN_MESSAGE =
            "Token đặt lại mật khẩu không hợp lệ, đã được sử dụng hoặc đã hết hạn";

    private final UserRepository userRepository;
    private final PasswordResetTokenRepository passwordResetTokenRepository;
    private final PasswordEncoder passwordEncoder;
    private final SessionService sessionService;
    private final JwtAuthenticationFilter jwtAuthenticationFilter;
    private final StompSessionRegistry stompSessionRegistry;
    private final AuditService auditService;
    private final BiometricCryptoService biometricCryptoService;
    private final JavaMailSender mailSender;
    private final EntityManager entityManager;
    private final TransactionTemplate transactionTemplate;
    private final Clock clock;
    private final byte[] pepperBytes;
    private final String mailHost;
    private final String mailFrom;
    private final String resetUrlBase;
    private final SecureRandom secureRandom = new SecureRandom();

    private final Cache<String, AtomicInteger> emailRateLimitCache = Caffeine.newBuilder()
            .expireAfterWrite(Duration.ofHours(1))
            .maximumSize(100_000)
            .build();

    private final Cache<String, AtomicInteger> ipRateLimitCache = Caffeine.newBuilder()
            .expireAfterWrite(Duration.ofHours(1))
            .maximumSize(100_000)
            .build();

    @Autowired
    public PasswordResetService(
            UserRepository userRepository,
            PasswordResetTokenRepository passwordResetTokenRepository,
            PasswordEncoder passwordEncoder,
            SessionService sessionService,
            JwtAuthenticationFilter jwtAuthenticationFilter,
            @Autowired(required = false) StompSessionRegistry stompSessionRegistry,
            @Autowired(required = false) AuditService auditService,
            @Autowired(required = false) BiometricCryptoService biometricCryptoService,
            @Autowired(required = false) JavaMailSender mailSender,
            @Autowired(required = false) EntityManager entityManager,
            @Autowired(required = false) PlatformTransactionManager transactionManager,
            @Value("${fas.security.pin-pepper:" + SecurityConfig.DEFAULT_DEV_PIN_PEPPER + "}")
            String pinPepper,
            @Value("${spring.mail.host:}") String mailHost,
            @Value("${fas.mail.from:no-reply@fas.company.com}") String mailFrom,
            @Value("${fas.mail.reset-url-base:http://localhost:5173/reset-password}")
            String resetUrlBase) {
        this(userRepository, passwordResetTokenRepository, passwordEncoder, sessionService,
                jwtAuthenticationFilter, stompSessionRegistry, auditService, biometricCryptoService,
                mailSender, entityManager, transactionManager, Clock.systemUTC(),
                pinPepper, mailHost, mailFrom, resetUrlBase);
    }

    public PasswordResetService(
            UserRepository userRepository,
            PasswordResetTokenRepository passwordResetTokenRepository,
            PasswordEncoder passwordEncoder,
            SessionService sessionService,
            JwtAuthenticationFilter jwtAuthenticationFilter,
            StompSessionRegistry stompSessionRegistry,
            AuditService auditService,
            BiometricCryptoService biometricCryptoService,
            JavaMailSender mailSender,
            EntityManager entityManager,
            PlatformTransactionManager transactionManager,
            Clock clock,
            String pinPepper,
            String mailHost,
            String mailFrom,
            String resetUrlBase) {
        this.userRepository = userRepository;
        this.passwordResetTokenRepository = passwordResetTokenRepository;
        this.passwordEncoder = passwordEncoder;
        this.sessionService = sessionService;
        this.jwtAuthenticationFilter = jwtAuthenticationFilter;
        this.stompSessionRegistry = stompSessionRegistry;
        this.auditService = auditService;
        this.biometricCryptoService = biometricCryptoService;
        this.mailSender = mailSender;
        this.entityManager = entityManager;
        this.transactionTemplate = transactionManager != null
                ? new TransactionTemplate(transactionManager)
                : null;
        this.clock = clock != null ? clock : Clock.systemUTC();
        String effectivePepper = StringUtils.hasText(pinPepper)
                ? pinPepper
                : SecurityConfig.DEFAULT_DEV_PIN_PEPPER;
        this.pepperBytes = effectivePepper.getBytes(StandardCharsets.UTF_8);
        this.mailHost = mailHost != null ? mailHost.trim() : "";
        this.mailFrom = StringUtils.hasText(mailFrom) ? mailFrom.trim() : "no-reply@fas.company.com";
        this.resetUrlBase = StringUtils.hasText(resetUrlBase)
                ? resetUrlBase.trim()
                : "http://localhost:5173/reset-password";
    }

    /**
     * Tiếp nhận yêu cầu đặt lại mật khẩu hoặc kích hoạt tài khoản lần đầu.
     * Luôn kết thúc bình thường (không tiết lộ sự tồn tại tài khoản) trừ khi vượt giới hạn tần suất (429).
     *
     * @param email    địa chỉ email người dùng cung cấp
     * @param clientIp địa chỉ IP máy khách gửi yêu cầu
     */
    public void forgotPassword(String email, String clientIp) {
        if (!StringUtils.hasText(email)) {
            throw new ApiException(ApiErrorCode.VALIDATION_FAILED, "Email không được để trống");
        }

        String normalizedEmail = email.trim().toLowerCase(Locale.ROOT);
        String normalizedIp = normalizeIp(clientIp);
        enforceRateLimit(normalizedEmail, normalizedIp);

        Optional<User> userOpt = userRepository.findByEmail(normalizedEmail);
        if (userOpt.isEmpty() || !isUserActive(userOpt.get())) {
            // Phản hồi trung tính để tránh dò sự tồn tại tài khoản
            return;
        }

        User user = userOpt.get();
        issueResetEmailForUser(user, normalizedIp);
    }

    /**
     * Cấp phát token đặt lại mật khẩu một lần (TTL 15 phút) và xếp hàng gửi email
     * cho nhân sự (dùng cho luồng admin/HR đặt lại thông tin xác thực FR-23).
     *
     * @param user tài khoản mục tiêu
     */
    public void issueResetEmailForUser(User user) {
        issueResetEmailForUser(user, "127.0.0.1");
    }

    private void issueResetEmailForUser(User user, String normalizedIp) {
        if (user == null || !isUserActive(user) || !StringUtils.hasText(user.getEmail())) {
            return;
        }
        String rawToken = generateRawToken();
        String tokenHash = computeTokenHash(rawToken);
        Instant now = clock.instant();
        Instant expiresAt = now.plus(TOKEN_TTL);

        runInTransaction(() -> {
            invalidatePreviousUnusedTokens(user.getId(), now);
            PasswordResetToken resetToken = PasswordResetToken.builder()
                    .user(user)
                    .tokenHash(tokenHash)
                    .expiresAt(expiresAt)
                    .requestedIp(truncateIp(normalizedIp))
                    .createdAt(now)
                    .build();
            passwordResetTokenRepository.save(resetToken);
        });

        String recipientEmail = user.getEmail();
        String recipientName = user.getFullName();
        Thread.ofVirtual()
                .name("password-reset-mail")
                .start(() -> sendResetEmailSafely(recipientEmail, recipientName, rawToken));
    }

    /**
     * Xác nhận token một lần và cập nhật mật khẩu mới cho tài khoản.
     * Chạy BCrypt ngoài giao dịch DB, tiêu thụ token dưới khóa {@code FOR UPDATE},
     * tăng {@code token_version}, thu hồi mọi phiên và ngắt kết nối STOMP.
     *
     * @param token       chuỗi token thô một lần
     * @param newPassword mật khẩu mới đáp ứng chính sách bảo mật
     */
    public void resetPassword(String token, String newPassword) {
        if (!StringUtils.hasText(token)) {
            throw new ApiException(ApiErrorCode.RESET_TOKEN_INVALID_OR_EXPIRED, INVALID_TOKEN_MESSAGE);
        }
        validatePasswordStrength(newPassword);

        String tokenHash = computeTokenHash(token.trim());
        // Băm mật khẩu bằng BCrypt NGOÀI giao dịch DB (ADR-0008)
        String encodedPassword = passwordEncoder.encode(newPassword);

        User updatedUser = executeInTransaction(() -> {
            PasswordResetToken resetToken = passwordResetTokenRepository.findByTokenHashForUpdate(tokenHash)
                    .orElseThrow(() -> new ApiException(
                            ApiErrorCode.RESET_TOKEN_INVALID_OR_EXPIRED, INVALID_TOKEN_MESSAGE));

            Instant now = clock.instant();
            if (resetToken.getUsedAt() != null
                    || resetToken.getExpiresAt() == null
                    || !resetToken.getExpiresAt().isAfter(now)) {
                throw new ApiException(
                        ApiErrorCode.RESET_TOKEN_INVALID_OR_EXPIRED, INVALID_TOKEN_MESSAGE);
            }

            User user = resetToken.getUser();
            if (user == null || !isUserActive(user)) {
                throw new ApiException(
                        ApiErrorCode.RESET_TOKEN_INVALID_OR_EXPIRED, INVALID_TOKEN_MESSAGE);
            }

            resetToken.setUsedAt(now);
            passwordResetTokenRepository.save(resetToken);

            user.setPasswordHash(encodedPassword);
            int currentVersion = user.getTokenVersion() != null ? user.getTokenVersion() : 1;
            user.setTokenVersion(currentVersion + 1);
            User savedUser = userRepository.save(user);

            sessionService.revokeAllSessionsForUser(savedUser.getId());

            Map<String, Object> auditState = new LinkedHashMap<>();
            auditState.put("userId", savedUser.getId());
            auditState.put("tokenVersion", savedUser.getTokenVersion());
            auditState.put("sessionsRevoked", true);
            recordAudit("PASSWORD_RESET_COMPLETED", savedUser.getId(), auditState);

            return savedUser;
        });

        evictTokenVersionCache(updatedUser);
        disconnectStompSessions(
                updatedUser.getId(),
                StompErrorPayload.CODE_SESSION_REVOKED,
                "Mật khẩu tài khoản đã được đặt lại");
        log.info("Hoàn tất đặt lại mật khẩu tự phục vụ cho user ID={}, đã tăng tokenVersion và thu hồi toàn bộ phiên",
                updatedUser.getId());
    }

    /**
     * Tính mã băm HMAC-SHA256 dạng hex cho chuỗi token thô bằng {@code SERVER_PIN_PEPPER}.
     */
    public String computeTokenHash(String rawToken) {
        byte[] data = rawToken.getBytes(StandardCharsets.UTF_8);
        byte[] hmac;
        if (biometricCryptoService != null) {
            hmac = biometricCryptoService.hmacSha256(pepperBytes, data);
        } else {
            hmac = computeHmacSha256Fallback(pepperBytes, data);
        }
        return HexFormat.of().formatHex(hmac);
    }

    /**
     * Xóa bộ đếm giới hạn tần suất (phục vụ kiểm thử tự động).
     */
    public void clearRateLimitCaches() {
        emailRateLimitCache.invalidateAll();
        ipRateLimitCache.invalidateAll();
    }

    private void enforceRateLimit(String normalizedEmail, String normalizedIp) {
        int emailCount = emailRateLimitCache.get(normalizedEmail, ignored -> new AtomicInteger(0))
                .incrementAndGet();
        int ipCount = ipRateLimitCache.get(normalizedIp, ignored -> new AtomicInteger(0))
                .incrementAndGet();
        if (emailCount > MAX_REQUESTS_PER_HOUR || ipCount > MAX_REQUESTS_PER_HOUR) {
            log.warn("Từ chối yêu cầu forgot-password do vượt giới hạn 5 yêu cầu/giờ (ip={})", normalizedIp);
            throw new ApiException(
                    ApiErrorCode.RATE_LIMITED,
                    "Bạn đã vượt quá giới hạn 5 yêu cầu đặt lại mật khẩu mỗi giờ. Vui lòng thử lại sau.");
        }
    }

    private void validatePasswordStrength(String newPassword) {
        if (!StringUtils.hasText(newPassword) || newPassword.length() < 8 || newPassword.length() > 128) {
            throw new ApiException(
                    ApiErrorCode.VALIDATION_FAILED,
                    "Mật khẩu mới phải có từ 8 đến 128 ký tự");
        }
        boolean hasUpper = false;
        boolean hasLower = false;
        boolean hasDigit = false;
        for (int i = 0; i < newPassword.length(); i++) {
            char ch = newPassword.charAt(i);
            if (Character.isUpperCase(ch)) {
                hasUpper = true;
            } else if (Character.isLowerCase(ch)) {
                hasLower = true;
            } else if (Character.isDigit(ch)) {
                hasDigit = true;
            }
        }
        if (!hasUpper || !hasLower || !hasDigit) {
            throw new ApiException(
                    ApiErrorCode.VALIDATION_FAILED,
                    "Mật khẩu mới phải bao gồm ít nhất một chữ hoa, một chữ thường và một chữ số");
        }
    }

    private void invalidatePreviousUnusedTokens(Long userId, Instant now) {
        if (entityManager == null || userId == null) {
            return;
        }
        entityManager.createQuery(
                        "UPDATE PasswordResetToken t SET t.usedAt = :now "
                                + "WHERE t.user.id = :userId AND t.usedAt IS NULL")
                .setParameter("now", now)
                .setParameter("userId", userId)
                .executeUpdate();
    }

    private void sendResetEmailSafely(String recipientEmail, String recipientName, String rawToken) {
        if (mailSender == null || !StringUtils.hasText(mailHost)) {
            log.info("Bỏ qua gửi email đặt lại mật khẩu cho {} do chưa cấu hình máy chủ SMTP (spring.mail.host)",
                    recipientEmail);
            return;
        }
        try {
            SimpleMailMessage message = new SimpleMailMessage();
            message.setFrom(mailFrom);
            message.setTo(recipientEmail);
            message.setSubject("[FAS] Yêu cầu đặt lại mật khẩu tài khoản");
            String greetingName = StringUtils.hasText(recipientName) ? recipientName : recipientEmail;
            String resetLink = resetUrlBase + "?token=" + rawToken;
            message.setText("Xin chào " + greetingName + ",\n\n"
                    + "Vui lòng truy cập liên kết sau để đặt lại mật khẩu tài khoản của bạn "
                    + "(có hiệu lực trong 15 phút và chỉ sử dụng một lần):\n"
                    + resetLink + "\n\n"
                    + "Nếu bạn không thực hiện yêu cầu này, vui lòng bỏ qua email này.");
            mailSender.send(message);
            log.info("Đã gửi email đặt lại mật khẩu thành công tới {}", recipientEmail);
        } catch (Exception ex) {
            log.warn("Không thể gửi email đặt lại mật khẩu tới {}: {}", recipientEmail, ex.getMessage());
        }
    }

    private String generateRawToken() {
        byte[] bytes = new byte[RAW_TOKEN_BYTES];
        secureRandom.nextBytes(bytes);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }

    private boolean isUserActive(User user) {
        if (user.getEmploymentStatus() != null && user.getEmploymentStatus() != EmploymentStatus.ACTIVE) {
            return false;
        }
        return user.getStatus() != EmployeeStatus.TERMINATED && user.getStatus() != EmployeeStatus.SUSPENDED;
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

    private void disconnectStompSessions(Long userId, String reasonCode, String description) {
        if (stompSessionRegistry != null && userId != null) {
            stompSessionRegistry.disconnectUserSessions(userId, reasonCode, description);
        }
    }

    private void recordAudit(String action, Long userId, Object afterState) {
        if (auditService != null) {
            auditService.logAudit(action, "USER", String.valueOf(userId), null, afterState, false);
        }
    }

    private void runInTransaction(Runnable action) {
        if (transactionTemplate != null) {
            transactionTemplate.executeWithoutResult(status -> action.run());
        } else {
            action.run();
        }
    }

    private <T> T executeInTransaction(java.util.function.Supplier<T> action) {
        if (transactionTemplate != null) {
            return transactionTemplate.execute(status -> action.get());
        }
        return action.get();
    }

    private static String normalizeIp(String clientIp) {
        return StringUtils.hasText(clientIp) ? clientIp.trim() : "127.0.0.1";
    }

    private static String truncateIp(String ip) {
        return ip.length() <= MAX_IP_LENGTH ? ip : ip.substring(0, MAX_IP_LENGTH);
    }

    private static byte[] computeHmacSha256Fallback(byte[] key, byte[] data) {
        try {
            Mac mac = Mac.getInstance(HMAC_SHA256_ALGORITHM);
            mac.init(new SecretKeySpec(key, HMAC_SHA256_ALGORITHM));
            return mac.doFinal(data);
        } catch (GeneralSecurityException ex) {
            throw new IllegalStateException("Không thể tính HMAC-SHA256 cho token đặt lại mật khẩu", ex);
        }
    }
}
