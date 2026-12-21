package com.fas.integration;

import com.fas.api.dto.request.ForgotPasswordRequest;
import com.fas.api.dto.request.LoginRequest;
import com.fas.api.dto.request.ResetPasswordRequest;
import com.fas.data.entity.AuditLog;
import com.fas.data.entity.PasswordResetToken;
import com.fas.data.entity.Site;
import com.fas.data.entity.User;
import com.fas.data.enums.EmployeeStatus;
import com.fas.data.enums.EmploymentStatus;
import com.fas.data.enums.Role;
import com.fas.data.repository.AuditLogRepository;
import com.fas.data.repository.PasswordResetTokenRepository;
import com.fas.data.repository.SiteRepository;
import com.fas.data.repository.UserRepository;
import com.fas.service.PasswordResetService;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.security.crypto.password.PasswordEncoder;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.time.Instant;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Integration test xác minh luồng tự đặt lại mật khẩu / kích hoạt tài khoản
 * ({@code POST /api/v1/auth/forgot-password}, {@code POST /api/v1/auth/reset-password})
 * trên PostgreSQL 16 thực và Spring Security.
 */
class PasswordResetIT extends AbstractPostgresIT {

    @LocalServerPort
    private int port;

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private SiteRepository siteRepository;

    @Autowired
    private PasswordResetTokenRepository passwordResetTokenRepository;

    @Autowired
    private AuditLogRepository auditLogRepository;

    @Autowired
    private PasswordResetService passwordResetService;

    @Autowired
    private PasswordEncoder passwordEncoder;

    private final HttpClient httpClient = HttpClient.newHttpClient();
    private final ObjectMapper objectMapper = new ObjectMapper().findAndRegisterModules();

    @BeforeEach
    void resetRateLimiter() {
        passwordResetService.clearRateLimitCaches();
    }

    @Test
    void forgotPasswordReturnsNeutral202AndRateLimitsAtSixthRequest() throws Exception {
        createUser("EMP-RST-01", "emp.reset@fas.com", null);

        // 1. Tài khoản hợp lệ (imported, passwordHash == null) -> 202
        HttpResponse<String> existingResp = postJson(
                "/api/v1/auth/forgot-password",
                new ForgotPasswordRequest("emp.reset@fas.com"),
                "203.0.113.10");
        assertThat(existingResp.statusCode()).isEqualTo(202);
        assertThat(objectMapper.readTree(existingResp.body()).get("message").asText()).isNotBlank();
        assertThat(passwordResetTokenRepository.count()).isEqualTo(1L);

        // 2. Email không tồn tại -> vẫn trả 202 trung tính (không dò tài khoản)
        HttpResponse<String> missingResp = postJson(
                "/api/v1/auth/forgot-password",
                new ForgotPasswordRequest("nobody@fas.com"),
                "203.0.113.11");
        assertThat(missingResp.statusCode()).isEqualTo(202);
        assertThat(passwordResetTokenRepository.count()).isEqualTo(1L);

        // 3. Gửi thêm 4 lần cho cùng email (tổng 5 lần) -> 202; lần thứ 6 -> 429 RATE_LIMITED
        for (int i = 0; i < 4; i++) {
            HttpResponse<String> resp = postJson(
                    "/api/v1/auth/forgot-password",
                    new ForgotPasswordRequest("emp.reset@fas.com"),
                    "203.0.113." + (20 + i));
            assertThat(resp.statusCode()).isEqualTo(202);
        }

        HttpResponse<String> throttled = postJson(
                "/api/v1/auth/forgot-password",
                new ForgotPasswordRequest("emp.reset@fas.com"),
                "203.0.113.99");
        assertThat(throttled.statusCode()).isEqualTo(429);
        assertThat(objectMapper.readTree(throttled.body()).get("code").asText()).isEqualTo("RATE_LIMITED");
    }

    @Test
    void resetPasswordConsumesSingleUseTokenInvalidatesOldJwtAndLogsAudit() throws Exception {
        User employee = createUser("EMP-RST-02", "emp.reset2@fas.com", passwordEncoder.encode("OldPass@123"));

        // Đăng nhập lấy JWT cũ
        HttpResponse<String> oldLogin = postJson(
                "/api/v1/auth/login", new LoginRequest("emp.reset2@fas.com", "OldPass@123"), null);
        assertThat(oldLogin.statusCode()).isEqualTo(200);
        String oldJwt = objectMapper.readTree(oldLogin.body()).get("accessToken").asText();

        // Lưu token đặt lại mật khẩu với HMAC-SHA256
        String rawToken = "integration-test-single-use-reset-token-0123456789";
        Instant now = Instant.now();
        passwordResetTokenRepository.save(PasswordResetToken.builder()
                .user(employee)
                .tokenHash(passwordResetService.computeTokenHash(rawToken))
                .expiresAt(now.plus(Duration.ofMinutes(15)))
                .requestedIp("127.0.0.1")
                .createdAt(now)
                .build());

        // Thực hiện đặt lại mật khẩu
        HttpResponse<String> resetResp = postJson(
                "/api/v1/auth/reset-password",
                new ResetPasswordRequest(rawToken, "NewPass@456"),
                null);
        assertThat(resetResp.statusCode()).isEqualTo(204);

        // Dùng lại cùng token -> 400 RESET_TOKEN_INVALID_OR_EXPIRED
        HttpResponse<String> replayResp = postJson(
                "/api/v1/auth/reset-password",
                new ResetPasswordRequest(rawToken, "AnotherPass@789"),
                null);
        assertThat(replayResp.statusCode()).isEqualTo(400);
        assertThat(objectMapper.readTree(replayResp.body()).get("code").asText())
                .isEqualTo("RESET_TOKEN_INVALID_OR_EXPIRED");

        // JWT cũ bị vô hiệu hóa do tokenVersion tăng
        HttpRequest meRequest = HttpRequest.newBuilder()
                .uri(URI.create("http://localhost:" + port + "/api/v1/auth/me"))
                .header("Authorization", "Bearer " + oldJwt)
                .GET()
                .build();
        HttpResponse<String> meResp = httpClient.send(meRequest, HttpResponse.BodyHandlers.ofString());
        assertThat(meResp.statusCode()).isEqualTo(401);

        // Mật khẩu mới đăng nhập thành công
        HttpResponse<String> newLogin = postJson(
                "/api/v1/auth/login", new LoginRequest("emp.reset2@fas.com", "NewPass@456"), null);
        assertThat(newLogin.statusCode()).isEqualTo(200);
        JsonNode newLoginBody = objectMapper.readTree(newLogin.body());
        assertThat(newLoginBody.get("accessToken").asText()).isNotBlank();

        // AuditLog PASSWORD_RESET_COMPLETED được ghi nhận
        List<AuditLog> logs = auditLogRepository.findAll();
        assertThat(logs).anySatisfy(entry -> {
            assertThat(entry.getAction()).isEqualTo("PASSWORD_RESET_COMPLETED");
            assertThat(entry.getEntityType()).isEqualTo("USER");
            assertThat(entry.getEntityId()).isEqualTo(String.valueOf(employee.getId()));
        });
    }

    private User createUser(String employeeCode, String email, String passwordHash) {
        Site site = siteRepository.findBySiteCode("SITE-HQ").orElseThrow();
        return userRepository.save(User.builder()
                .employeeCode(employeeCode)
                .fullName("Test Employee " + employeeCode)
                .email(email)
                .passwordHash(passwordHash)
                .site(site)
                .role(Role.EMPLOYEE)
                .status(EmployeeStatus.ACTIVE)
                .employmentStatus(EmploymentStatus.ACTIVE)
                .tokenVersion(1)
                .build());
    }

    private HttpResponse<String> postJson(String path, Object body, String forwardedIp) throws Exception {
        HttpRequest.Builder builder = HttpRequest.newBuilder()
                .uri(URI.create("http://localhost:" + port + path))
                .header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(objectMapper.writeValueAsString(body)));
        if (forwardedIp != null) {
            builder.header("X-Forwarded-For", forwardedIp);
        }
        return httpClient.send(builder.build(), HttpResponse.BodyHandlers.ofString());
    }
}
