package com.fas.service;

import com.fas.api.dto.auth.UserProfile;
import com.fas.api.dto.request.LoginRequest;
import com.fas.api.dto.request.RefreshTokenRequest;
import com.fas.api.dto.response.LoginResponse;
import com.fas.api.dto.response.TokenResponse;
import com.fas.common.error.ApiErrorCode;
import com.fas.common.error.ApiException;
import com.fas.data.entity.RefreshToken;
import com.fas.data.entity.User;
import com.fas.data.enums.EmployeeStatus;
import com.fas.data.enums.EmploymentStatus;
import com.fas.data.repository.BiometricTemplateRepository;
import com.fas.data.repository.RefreshTokenRepository;
import com.fas.data.repository.UserRepository;
import com.fas.security.jwt.JwtTokenProvider;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Clock;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.HexFormat;
import java.util.Locale;
import java.util.Optional;
import java.util.UUID;

/**
 * Dịch vụ Xác thực & Quản lý Phiên làm việc Web Portal
 * (API-BE-001, API-BE-002, APD-BE-002, FR-BE-001, FR-BE-020, DD-BE-023).
 *
 * <p>Cung cấp nghiệp vụ:
 * <ul>
 *   <li>Đăng nhập tài khoản bằng email hoặc mã nhân viên & mật khẩu, cấp phát Access Token (15 phút) và Refresh Token (7 ngày).</li>
 *   <li>Làm mới Access Token và luân chuyển Refresh Token (Token Rotation) an toàn kèm {@code token_version}.</li>
 * </ul>
 */
@Slf4j
@Service
public class AuthService {

    private static final long ACCESS_TOKEN_EXPIRATION_SECONDS = 900L;
    private static final int REFRESH_TOKEN_VALIDITY_DAYS = 7;
    private static final String TOKEN_TYPE_BEARER = "Bearer";

    private final UserRepository userRepository;
    private final RefreshTokenRepository refreshTokenRepository;
    private final JwtTokenProvider jwtTokenProvider;
    private final PasswordEncoder passwordEncoder;
    private final Clock clock;

    @Autowired
    public AuthService(
            UserRepository userRepository,
            RefreshTokenRepository refreshTokenRepository,
            JwtTokenProvider jwtTokenProvider,
            PasswordEncoder passwordEncoder,
            BiometricTemplateRepository biometricTemplateRepository) {
        this(userRepository, refreshTokenRepository, jwtTokenProvider, passwordEncoder,
                Clock.systemDefaultZone(), biometricTemplateRepository);
    }

    public AuthService(
            UserRepository userRepository,
            RefreshTokenRepository refreshTokenRepository,
            JwtTokenProvider jwtTokenProvider,
            PasswordEncoder passwordEncoder,
            Clock clock) {
        this(userRepository, refreshTokenRepository, jwtTokenProvider, passwordEncoder, clock, null);
    }

    public AuthService(
            UserRepository userRepository,
            RefreshTokenRepository refreshTokenRepository,
            JwtTokenProvider jwtTokenProvider,
            PasswordEncoder passwordEncoder,
            Clock clock,
            BiometricTemplateRepository biometricTemplateRepository) {
        this.userRepository = userRepository;
        this.refreshTokenRepository = refreshTokenRepository;
        this.jwtTokenProvider = jwtTokenProvider;
        this.passwordEncoder = passwordEncoder;
        this.clock = clock;
    }

    /**
     * Xác thực tài khoản người dùng (email hoặc mã nhân viên) và cấp cặp token truy cập (API-BE-001).
     *
     * @param request thông tin đăng nhập gồm identifier và mật khẩu
     * @return thông tin đăng nhập thành công kèm Access Token (15m) và Refresh Token (7d)
     */
    @Transactional
    public LoginResponse login(LoginRequest request) {
        if (request == null || !StringUtils.hasText(request.identifier())) {
            throw new ApiException(ApiErrorCode.VALIDATION_FAILED, "Thông tin đăng nhập không được để trống");
        }

        String rawIdentifier = request.identifier().trim();
        User user = findUserByIdentifier(rawIdentifier)
                .orElseThrow(() -> {
                    log.warn("Đăng nhập thất bại: Không tìm thấy tài khoản '{}'", rawIdentifier);
                    return new ApiException(
                            ApiErrorCode.AUTH_INVALID_CREDENTIALS, "Email/mã nhân viên hoặc mật khẩu không chính xác");
                });

        if (!passwordEncoder.matches(request.password(), user.getPasswordHash())) {
            log.warn("Đăng nhập thất bại: Sai mật khẩu cho tài khoản '{}'", rawIdentifier);
            throw new ApiException(
                    ApiErrorCode.AUTH_INVALID_CREDENTIALS, "Email/mã nhân viên hoặc mật khẩu không chính xác");
        }

        if (isAccountInactive(user)) {
            log.warn("Đăng nhập thất bại: Tài khoản '{}' đang ở trạng thái không hoạt động", rawIdentifier);
            throw new ApiException(ApiErrorCode.AUTH_INVALID_CREDENTIALS, "Tài khoản đã bị khóa hoặc ngừng hoạt động");
        }

        Instant now = clock.instant();
        int tokenVersion = user.getTokenVersion() != null ? user.getTokenVersion() : 1;

        // 1. Sinh Access Token JWT kèm token_version
        String accessToken = jwtTokenProvider.generateToken(user.getEmail(), user.getRole().name(), tokenVersion);

        // 2. Sinh Refresh Token ngẫu nhiên và lưu bản ghi băm một chiều
        String rawRefreshToken = UUID.randomUUID().toString();
        String tokenHash = hashToken(rawRefreshToken);

        RefreshToken refreshToken = RefreshToken.builder()
                .user(user)
                .tokenHash(tokenHash)
                .expiresAt(now.plus(REFRESH_TOKEN_VALIDITY_DAYS, ChronoUnit.DAYS))
                .createdAt(now)
                .build();
        refreshTokenRepository.save(refreshToken);

        log.info("Người dùng '{}' (ID={}, Role={}) đăng nhập thành công",
                user.getEmail(), user.getId(), user.getRole());

        return new LoginResponse(
                accessToken,
                rawRefreshToken,
                TOKEN_TYPE_BEARER,
                ACCESS_TOKEN_EXPIRATION_SECONDS,
                UserProfile.fromEntity(user)
        );
    }

    /**
     * Lấy thông tin hồ sơ người dùng hiện tại.
     *
     * @param userId mã định danh người dùng
     * @return hồ sơ người dùng chuẩn hóa
     */
    @Transactional(readOnly = true)
    public UserProfile getUserProfile(Long userId) {
        User user = userRepository.findById(userId)
                .orElseThrow(() -> new ApiException(
                        ApiErrorCode.EMPLOYEE_NOT_FOUND, "Không tìm thấy thông tin tài khoản"));
        return UserProfile.fromEntity(user);
    }

    /**
     * Làm mới Access Token và luân chuyển Refresh Token (API-BE-002, FR-BE-020).
     *
     * @param request yêu cầu làm mới chứa Refresh Token hiện tại
     * @return cặp Access Token mới, Refresh Token được luân chuyển và UserProfile
     */
    @Transactional
    public TokenResponse refreshToken(RefreshTokenRequest request) {
        if (request == null || request.refreshToken() == null || request.refreshToken().isBlank()) {
            throw new ApiException(ApiErrorCode.VALIDATION_FAILED, "Refresh Token không được để trống");
        }

        String rawToken = request.refreshToken().trim();
        String tokenHash = hashToken(rawToken);

        RefreshToken token = refreshTokenRepository.findByTokenHash(tokenHash)
                .orElseThrow(() -> {
                    log.warn("Làm mới token thất bại: Không tìm thấy Refresh Token khớp hash");
                    return new ApiException(
                            ApiErrorCode.AUTH_INVALID_CREDENTIALS, "Refresh Token không hợp lệ hoặc đã hết hạn");
                });

        Instant now = clock.instant();
        if (!token.isUsable(now)) {
            log.warn("Làm mới token thất bại: Refresh Token ID={} đã bị thu hồi hoặc hết hạn (Expires={}, Revoked={})",
                    token.getId(), token.getExpiresAt(), token.getRevokedAt());
            throw new ApiException(
                    ApiErrorCode.AUTH_INVALID_CREDENTIALS, "Refresh Token không hợp lệ hoặc đã hết hạn");
        }

        User user = token.getUser();
        if (user == null || isAccountInactive(user)) {
            log.warn("Làm mới token thất bại: Tài khoản người dùng không còn hoạt động hợp lệ");
            throw new ApiException(ApiErrorCode.AUTH_INVALID_CREDENTIALS, "Tài khoản không hoạt động");
        }

        // 1. Thu hồi Refresh Token cũ (Token Rotation)
        token.setRevokedAt(now);
        refreshTokenRepository.save(token);

        // 2. Cấp phát Refresh Token mới
        String newRawToken = UUID.randomUUID().toString();
        String newHash = hashToken(newRawToken);

        RefreshToken newToken = RefreshToken.builder()
                .user(user)
                .tokenHash(newHash)
                .expiresAt(now.plus(REFRESH_TOKEN_VALIDITY_DAYS, ChronoUnit.DAYS))
                .createdAt(now)
                .build();
        refreshTokenRepository.save(newToken);

        // 3. Sinh Access Token mới kèm token_version
        int tokenVersion = user.getTokenVersion() != null ? user.getTokenVersion() : 1;
        String newAccessToken = jwtTokenProvider.generateToken(user.getEmail(), user.getRole().name(), tokenVersion);
        log.info("Đã làm mới token thành công cho tài khoản '{}' (ID={})", user.getEmail(), user.getId());

        return new TokenResponse(
                newAccessToken,
                newRawToken,
                TOKEN_TYPE_BEARER,
                ACCESS_TOKEN_EXPIRATION_SECONDS,
                UserProfile.fromEntity(user)
        );
    }

    private Optional<User> findUserByIdentifier(String rawIdentifier) {
        String normalizedEmail = rawIdentifier.toLowerCase(Locale.ROOT);
        Optional<User> byEmail = userRepository.findByEmail(normalizedEmail);
        if (byEmail.isPresent()) {
            return byEmail;
        }
        Optional<User> byExactCode = userRepository.findByEmployeeCode(rawIdentifier);
        if (byExactCode.isPresent()) {
            return byExactCode;
        }
        String upperCode = rawIdentifier.toUpperCase(Locale.ROOT);
        if (!upperCode.equals(rawIdentifier)) {
            return userRepository.findByEmployeeCode(upperCode);
        }
        return Optional.empty();
    }

    private static boolean isAccountInactive(User user) {
        EmploymentStatus employmentStatus = user.getEmploymentStatus();
        if (employmentStatus == EmploymentStatus.TERMINATED || employmentStatus == EmploymentStatus.SUSPENDED) {
            return true;
        }
        EmployeeStatus legacyStatus = user.getStatus();
        return legacyStatus == EmployeeStatus.TERMINATED || legacyStatus == EmployeeStatus.SUSPENDED;
    }

    /**
     * Băm chuỗi token bằng SHA-256 phục vụ lưu trữ an toàn (DATA-BE-022, DTD-BE-013).
     */
    public static String hashToken(String rawToken) {
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            byte[] hash = digest.digest(rawToken.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(hash);
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 algorithm not available", e);
        }
    }
}
