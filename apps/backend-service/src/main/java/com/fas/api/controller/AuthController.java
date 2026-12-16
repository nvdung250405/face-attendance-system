package com.fas.api.controller;

import com.fas.api.dto.auth.UserProfile;
import com.fas.api.dto.request.ChangePasswordRequest;
import com.fas.api.dto.request.ForgotPasswordRequest;
import com.fas.api.dto.request.LoginRequest;
import com.fas.api.dto.request.LogoutRequest;
import com.fas.api.dto.request.RefreshTokenRequest;
import com.fas.api.dto.request.ResetPasswordRequest;
import com.fas.api.dto.response.ForgotPasswordResponse;
import com.fas.api.dto.response.LoginResponse;
import com.fas.api.dto.response.TokenResponse;
import com.fas.common.error.ApiErrorCode;
import com.fas.common.error.ApiException;
import com.fas.security.CurrentUserService;
import com.fas.service.AccountManagementService;
import com.fas.service.AuthService;
import com.fas.service.PasswordResetService;
import com.fas.service.SessionService;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseCookie;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.util.StringUtils;
import org.springframework.web.bind.annotation.CookieValue;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import java.security.Principal;
import java.time.Duration;

/**
 * REST Controller Xác thực & Quản lý Phiên làm việc Cổng Web Portal
 * (APD-BE-002, APD-BE-010, API-BE-001, API-BE-002, API-BE-020, API-BE-038,
 *  FR-BE-001, FR-BE-011, BLD-BE-007, BLD-BE-022, TASK-BE-020, TASK-BE-027).
 */
@RestController
@RequestMapping("/api/v1/auth")
public class AuthController {

    public static final String REFRESH_TOKEN_COOKIE_NAME = "fas_refresh_token";
    public static final String REFRESH_TOKEN_COOKIE_PATH = "/api/v1/auth";
    public static final String FORGOT_PASSWORD_NEUTRAL_MESSAGE =
            "Nếu email hợp lệ và tài khoản đang hoạt động, liên kết đặt lại mật khẩu đã được gửi.";
    private static final Duration REFRESH_TOKEN_COOKIE_MAX_AGE =
            Duration.ofDays(AuthService.REFRESH_TOKEN_VALIDITY_DAYS);

    private final AuthService authService;
    private final AccountManagementService accountManagementService;
    private final CurrentUserService currentUserService;
    private final SessionService sessionService;
    private final PasswordResetService passwordResetService;
    private final boolean refreshCookieSecure;

    @Autowired
    public AuthController(
            AuthService authService,
            AccountManagementService accountManagementService,
            CurrentUserService currentUserService,
            SessionService sessionService,
            @Autowired(required = false) PasswordResetService passwordResetService,
            @Value("${fas.security.cookie.secure:true}") boolean refreshCookieSecure
    ) {
        this.authService = authService;
        this.accountManagementService = accountManagementService;
        this.currentUserService = currentUserService;
        this.sessionService = sessionService;
        this.passwordResetService = passwordResetService;
        this.refreshCookieSecure = refreshCookieSecure;
    }

    public AuthController(
            AuthService authService,
            AccountManagementService accountManagementService,
            CurrentUserService currentUserService,
            SessionService sessionService,
            boolean refreshCookieSecure
    ) {
        this(authService, accountManagementService, currentUserService, sessionService, null, refreshCookieSecure);
    }

    public AuthController(
            AuthService authService,
            AccountManagementService accountManagementService,
            CurrentUserService currentUserService,
            SessionService sessionService
    ) {
        this(authService, accountManagementService, currentUserService, sessionService, null, true);
    }

    /**
     * Xác thực tài khoản người dùng và cấp phát cặp token (POST /api/v1/auth/login - API-BE-001).
     *
     * @param request thông tin đăng nhập (email hoặc mã nhân viên) và mật khẩu
     * @return kết quả đăng nhập kèm Access Token và Refresh Token với mã HTTP 200 OK
     */
    @PostMapping("/login")
    @ResponseStatus(HttpStatus.OK)
    public LoginResponse login(@Valid @RequestBody LoginRequest request, HttpServletResponse httpResponse) {
        LoginResponse response = authService.login(request);
        if (response != null && StringUtils.hasText(response.refreshToken())) {
            httpResponse.addHeader(HttpHeaders.SET_COOKIE,
                    buildRefreshTokenCookie(response.refreshToken(), REFRESH_TOKEN_COOKIE_MAX_AGE).toString());
        }
        return response;
    }

    /**
     * Làm mới Access Token từ Refresh Token hợp lệ (POST /api/v1/auth/refresh - API-BE-002).
     * Ưu tiên đọc Refresh Token từ cookie {@code fas_refresh_token}, fallback về JSON body nếu cookie vắng mặt.
     *
     * @param refreshTokenCookie Refresh Token từ HttpOnly cookie (nếu có)
     * @param request            chuỗi Refresh Token hiện tại trong JSON body (fallback)
     * @param httpResponse       HTTP servlet response để ghi cookie xoay vòng
     * @return cặp Access Token mới, Refresh Token được luân chuyển và hồ sơ người dùng với mã HTTP 200 OK
     */
    @PostMapping("/refresh")
    @ResponseStatus(HttpStatus.OK)
    public TokenResponse refreshToken(
            @CookieValue(name = REFRESH_TOKEN_COOKIE_NAME, required = false) String refreshTokenCookie,
            @RequestBody(required = false) RefreshTokenRequest request,
            HttpServletResponse httpResponse) {
        String effectiveRefreshToken = resolveRefreshToken(
                refreshTokenCookie, request != null ? request.refreshToken() : null);
        if (!StringUtils.hasText(effectiveRefreshToken)) {
            throw new ApiException(ApiErrorCode.VALIDATION_FAILED, "Refresh Token không được để trống");
        }

        TokenResponse response = authService.refreshToken(new RefreshTokenRequest(effectiveRefreshToken));
        if (response != null && StringUtils.hasText(response.refreshToken())) {
            httpResponse.addHeader(HttpHeaders.SET_COOKIE,
                    buildRefreshTokenCookie(response.refreshToken(), REFRESH_TOKEN_COOKIE_MAX_AGE).toString());
        }
        return response;
    }

    /**
     * Lấy thông tin tài khoản và trạng thái hồ sơ người dùng đang đăng nhập (GET /api/v1/auth/me).
     *
     * @param principal thông tin xác thực của người dùng
     * @return hồ sơ người dùng chuẩn hóa kèm trạng thái nhân sự và sinh trắc học
     */
    @GetMapping("/me")
    @ResponseStatus(HttpStatus.OK)
    @PreAuthorize("isAuthenticated()")
    public UserProfile getCurrentUser(Principal principal) {
        Long userId = currentUserService.getCurrentUserId(principal);
        return authService.getUserProfile(userId);
    }

    /**
     * Đổi mật khẩu tự nguyện của chính người dùng đang đăng nhập
     * (POST /api/v1/auth/change-password - API-BE-020, APD-BE-010, FR-BE-011).
     *
     * @param request   dữ liệu gồm mật khẩu hiện tại và mật khẩu mới
     * @param principal thông tin người dùng đang đăng nhập
     */
    @PostMapping("/change-password")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @PreAuthorize("isAuthenticated()")
    public void changePassword(
            @Valid @RequestBody ChangePasswordRequest request,
            Principal principal
    ) {
        Long userId = currentUserService.getCurrentUserId(principal);
        accountManagementService.changePassword(userId, request);
    }

    /**
     * Đăng xuất tài khoản và thu hồi Refresh Token hiện tại
     * (POST /api/v1/auth/logout - API-BE-038, SEC-005).
     *
     * @param request dữ liệu yêu cầu chứa chuỗi refresh token
     */
    @PostMapping("/logout")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @PreAuthorize("isAuthenticated()")
    public void logout(
            @CookieValue(name = REFRESH_TOKEN_COOKIE_NAME, required = false) String refreshTokenCookie,
            @Valid @RequestBody(required = false) LogoutRequest request,
            HttpServletResponse httpResponse) {
        String effectiveRefreshToken = resolveRefreshToken(
                refreshTokenCookie, request != null ? request.refreshToken() : null);
        if (StringUtils.hasText(effectiveRefreshToken)) {
            sessionService.logout(effectiveRefreshToken);
        }
        httpResponse.addHeader(HttpHeaders.SET_COOKIE,
                buildRefreshTokenCookie("", Duration.ZERO).toString());
    }

    /**
     * Yêu cầu gửi liên kết tự đặt lại mật khẩu hoặc kích hoạt tài khoản qua email nội bộ
     * (POST /api/v1/auth/forgot-password - FR-23, ADR-0008).
     *
     * @param request     yêu cầu chứa địa chỉ email
     * @param httpRequest yêu cầu HTTP để trích xuất địa chỉ IP nguồn phục vụ rate limit
     * @return phản hồi 202 Accepted trung tính không tiết lộ sự tồn tại của email
     */
    @PostMapping("/forgot-password")
    @ResponseStatus(HttpStatus.ACCEPTED)
    public ForgotPasswordResponse forgotPassword(
            @Valid @RequestBody ForgotPasswordRequest request,
            HttpServletRequest httpRequest) {
        if (passwordResetService != null) {
            passwordResetService.forgotPassword(request.email(), resolveClientIp(httpRequest));
        }
        return new ForgotPasswordResponse(FORGOT_PASSWORD_NEUTRAL_MESSAGE);
    }

    /**
     * Xác nhận token một lần (TTL 15 phút) để đặt mật khẩu mới và thu hồi toàn bộ phiên
     * (POST /api/v1/auth/reset-password - FR-23, ADR-0008).
     *
     * @param request dữ liệu gồm token thô và mật khẩu mới
     */
    @PostMapping("/reset-password")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void resetPassword(@Valid @RequestBody ResetPasswordRequest request) {
        if (passwordResetService != null) {
            passwordResetService.resetPassword(request.token(), request.newPassword());
        }
    }

    private String resolveClientIp(HttpServletRequest request) {
        if (request == null) {
            return "127.0.0.1";
        }
        String xForwardedFor = request.getHeader("X-Forwarded-For");
        if (StringUtils.hasText(xForwardedFor)) {
            String firstIp = xForwardedFor.split(",")[0].trim();
            if (StringUtils.hasText(firstIp)) {
                return firstIp;
            }
        }
        String xRealIp = request.getHeader("X-Real-IP");
        if (StringUtils.hasText(xRealIp)) {
            return xRealIp.trim();
        }
        String remoteAddr = request.getRemoteAddr();
        return StringUtils.hasText(remoteAddr) ? remoteAddr : "127.0.0.1";
    }

    private String resolveRefreshToken(String cookieToken, String bodyToken) {
        if (StringUtils.hasText(cookieToken)) {
            return cookieToken.trim();
        }
        if (StringUtils.hasText(bodyToken)) {
            return bodyToken.trim();
        }
        return null;
    }

    private ResponseCookie buildRefreshTokenCookie(String refreshToken, Duration maxAge) {
        return ResponseCookie.from(REFRESH_TOKEN_COOKIE_NAME, refreshToken)
                .httpOnly(true)
                .secure(refreshCookieSecure)
                .sameSite("Strict")
                .path(REFRESH_TOKEN_COOKIE_PATH)
                .maxAge(maxAge)
                .build();
    }
}
