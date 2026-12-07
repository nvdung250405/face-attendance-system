package com.fas.integration;

import com.fas.api.dto.request.ChangePasswordRequest;
import com.fas.api.dto.request.CreateDataSubjectRequest;
import com.fas.api.dto.request.LoginRequest;
import com.fas.api.dto.request.SubmitExcuseRequest;
import com.fas.api.dto.request.UpdateDataSubjectRequest;
import com.fas.api.dto.request.UpdateEmployeeStatusRequest;
import com.fas.data.entity.Site;
import com.fas.data.entity.User;
import com.fas.data.enums.DataSubjectRequestStatus;
import com.fas.data.enums.DataSubjectRequestType;
import com.fas.data.enums.EmployeeStatus;
import com.fas.data.enums.EmploymentStatus;
import com.fas.data.enums.ExcuseType;
import com.fas.data.enums.PunchType;
import com.fas.data.enums.Role;
import com.fas.data.repository.SiteRepository;
import com.fas.data.repository.UserRepository;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.security.crypto.password.PasswordEncoder;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.LocalDate;
import java.util.Base64;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * ATDD suite verifying authentication via identifier (employeeCode/email), 15m JWT TTL,
 * password change token_version invalidation, RBAC, and Separation of Duties (SoD) /
 * No Self-Approval against real HTTP and PostgreSQL 16.
 */
class AuthRbacSodIT extends AbstractPostgresIT {

    private static final String RAW_PASSWORD = "Password@123";
    private static final String NEW_PASSWORD = "NewPassword@456";

    @LocalServerPort
    private int port;

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private SiteRepository siteRepository;

    @Autowired
    private PasswordEncoder passwordEncoder;

    private final HttpClient httpClient = HttpClient.newHttpClient();
    private final ObjectMapper objectMapper = new ObjectMapper().findAndRegisterModules();

    @Test
    void loginViaIdentifierIssues15mJwtAndChangePasswordInvalidatesOldToken() throws Exception {
        User employee = createUser("EMP-AUTH-01", "emp.auth@fas.com", Role.EMPLOYEE);

        // Login with employeeCode
        HttpResponse<String> codeLogin = postJson("/api/v1/auth/login",
                new LoginRequest("EMP-AUTH-01", RAW_PASSWORD), null);
        assertThat(codeLogin.statusCode()).isEqualTo(200);
        JsonNode codeBody = objectMapper.readTree(codeLogin.body());
        String jwtFromCode = codeBody.get("accessToken").asText();
        assertThat(codeBody.get("expiresInSeconds").asLong()).isEqualTo(900L);

        // Verify JWT exp - iat == 900s (15 minutes)
        JsonNode claims = decodeJwtPayload(jwtFromCode);
        assertThat(claims.get("exp").asLong() - claims.get("iat").asLong()).isEqualTo(900L);

        // Login with email
        HttpResponse<String> emailLogin = postJson("/api/v1/auth/login",
                new LoginRequest("emp.auth@fas.com", RAW_PASSWORD), null);
        assertThat(emailLogin.statusCode()).isEqualTo(200);
        String oldJwt = objectMapper.readTree(emailLogin.body()).get("accessToken").asText();

        // /api/v1/auth/me works with oldJwt
        HttpResponse<String> meBefore = get("/api/v1/auth/me", oldJwt);
        assertThat(meBefore.statusCode()).isEqualTo(200);

        // Change password -> 204 No Content & increments token_version
        HttpResponse<String> changeResp = postJson("/api/v1/auth/change-password",
                new ChangePasswordRequest(RAW_PASSWORD, NEW_PASSWORD), oldJwt);
        assertThat(changeResp.statusCode()).isEqualTo(204);

        User reloaded = userRepository.findById(employee.getId()).orElseThrow();
        assertThat(reloaded.getTokenVersion()).isGreaterThan(employee.getTokenVersion());

        // Old JWT is immediately invalidated -> 401
        HttpResponse<String> meAfter = get("/api/v1/auth/me", oldJwt);
        assertThat(meAfter.statusCode()).isEqualTo(401);

        // New password login succeeds
        HttpResponse<String> newLogin = postJson("/api/v1/auth/login",
                new LoginRequest("EMP-AUTH-01", NEW_PASSWORD), null);
        assertThat(newLogin.statusCode()).isEqualTo(200);
    }

    @Test
    void hrManagerBlockedWithSodViolationOnAdminAndSecurityTargets() throws Exception {
        User hrManager = createUser("HR-SOD-01", "hr.sod@fas.com", Role.HR_MANAGER);
        User admin = createUser("ADM-SOD-01", "admin.sod@fas.com", Role.ADMIN);
        User dpo = createUser("DPO-SOD-01", "dpo.sod@fas.com", Role.DPO);

        String hrJwt = loginAndGetAccessToken(hrManager.getEmployeeCode());

        // HR_MANAGER cannot suspend ADMIN
        HttpResponse<String> suspendAdmin = patchJson(
                "/api/v1/admin/employees/" + admin.getId() + "/status",
                new UpdateEmployeeStatusRequest(
                        EmploymentStatus.SUSPENDED, null, null, "Attempted SoD breach"),
                hrJwt);
        assertThat(suspendAdmin.statusCode()).isEqualTo(403);
        assertThat(objectMapper.readTree(suspendAdmin.body()).get("code").asText())
                .isEqualTo("SOD_VIOLATION");

        // HR_MANAGER cannot reset DPO credentials
        HttpResponse<String> resetDpo = postJson(
                "/api/v1/admin/employees/" + dpo.getId() + "/credentials/reset",
                null,
                hrJwt);
        assertThat(resetDpo.statusCode()).isEqualTo(403);
        assertThat(objectMapper.readTree(resetDpo.body()).get("code").asText())
                .isEqualTo("SOD_VIOLATION");
    }

    @Test
    void noSelfApprovalBlocksExcuseAndDsrSelfApproval() throws Exception {
        User hrManager = createUser("HR-SELF-01", "hr.self@fas.com", Role.HR_MANAGER);
        User dpo = createUser("DPO-SELF-01", "dpo.self@fas.com", Role.DPO);

        String hrJwt = loginAndGetAccessToken(hrManager.getEmployeeCode());
        String dpoJwt = loginAndGetAccessToken(dpo.getEmployeeCode());

        // HR submits an excuse for themselves, then tries to approve it -> 403 SELF_APPROVAL_FORBIDDEN
        HttpResponse<String> excuseResp = postJson("/api/v1/employee/excuse-requests",
                new SubmitExcuseRequest(
                        ExcuseType.MISSING_PUNCH,
                        null,
                        LocalDate.now(),
                        PunchType.CHECK_IN,
                        "Forgot morning punch",
                        Instant.now().minusSeconds(3600)),
                hrJwt);
        assertThat(excuseResp.statusCode()).isEqualTo(201);
        long excuseId = objectMapper.readTree(excuseResp.body()).get("id").asLong();

        HttpResponse<String> selfApproveExcuse = postJson(
                "/api/v1/admin/excuse-requests/" + excuseId + "/approve",
                null,
                hrJwt);
        assertThat(selfApproveExcuse.statusCode()).isEqualTo(403);
        assertThat(objectMapper.readTree(selfApproveExcuse.body()).get("code").asText())
                .isEqualTo("SELF_APPROVAL_FORBIDDEN");

        // DPO submits a DSR for themselves, then tries to resolve it -> 403 SELF_APPROVAL_FORBIDDEN
        HttpResponse<String> dsrResp = postJson("/api/v1/employee/data-requests",
                new CreateDataSubjectRequest(DataSubjectRequestType.ACCESS, "Self DSR request"),
                dpoJwt);
        assertThat(dsrResp.statusCode()).isEqualTo(201);
        long dsrId = objectMapper.readTree(dsrResp.body()).get("id").asLong();

        HttpResponse<String> selfApproveDsr = patchJson(
                "/api/v1/dpo/data-requests/" + dsrId,
                new UpdateDataSubjectRequest(DataSubjectRequestStatus.FULFILLED, "Self resolved"),
                dpoJwt);
        assertThat(selfApproveDsr.statusCode()).isEqualTo(403);
        assertThat(objectMapper.readTree(selfApproveDsr.body()).get("code").asText())
                .isEqualTo("SELF_APPROVAL_FORBIDDEN");
    }

    private User createUser(String code, String email, Role role) {
        Site hq = siteRepository.findBySiteCode("SITE-HQ").orElseThrow();
        return userRepository.saveAndFlush(User.builder()
                .employeeCode(code)
                .fullName("User " + code)
                .email(email)
                .passwordHash(passwordEncoder.encode(RAW_PASSWORD))
                .site(hq)
                .role(role)
                .status(EmployeeStatus.ACTIVE)
                .employmentStatus(EmploymentStatus.ACTIVE)
                .tokenVersion(1)
                .build());
    }

    private String loginAndGetAccessToken(String identifier) throws Exception {
        HttpResponse<String> resp = postJson("/api/v1/auth/login",
                new LoginRequest(identifier, RAW_PASSWORD), null);
        assertThat(resp.statusCode()).isEqualTo(200);
        return objectMapper.readTree(resp.body()).get("accessToken").asText();
    }

    private JsonNode decodeJwtPayload(String jwt) throws Exception {
        String[] parts = jwt.split("\\.");
        byte[] decoded = Base64.getUrlDecoder().decode(parts[1]);
        return objectMapper.readTree(new String(decoded, StandardCharsets.UTF_8));
    }

    private HttpResponse<String> get(String path, String bearerToken) throws Exception {
        HttpRequest.Builder builder = HttpRequest.newBuilder()
                .uri(URI.create("http://localhost:" + port + path))
                .GET();
        if (bearerToken != null) {
            builder.header("Authorization", "Bearer " + bearerToken);
        }
        return httpClient.send(builder.build(), HttpResponse.BodyHandlers.ofString());
    }

    private HttpResponse<String> postJson(String path, Object body, String bearerToken) throws Exception {
        String json = body != null ? objectMapper.writeValueAsString(body) : "";
        HttpRequest.Builder builder = HttpRequest.newBuilder()
                .uri(URI.create("http://localhost:" + port + path))
                .header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(json));
        if (bearerToken != null) {
            builder.header("Authorization", "Bearer " + bearerToken);
        }
        return httpClient.send(builder.build(), HttpResponse.BodyHandlers.ofString());
    }

    private HttpResponse<String> patchJson(String path, Object body, String bearerToken) throws Exception {
        String json = body != null ? objectMapper.writeValueAsString(body) : "";
        HttpRequest.Builder builder = HttpRequest.newBuilder()
                .uri(URI.create("http://localhost:" + port + path))
                .header("Content-Type", "application/json")
                .method("PATCH", HttpRequest.BodyPublishers.ofString(json));
        if (bearerToken != null) {
            builder.header("Authorization", "Bearer " + bearerToken);
        }
        return httpClient.send(builder.build(), HttpResponse.BodyHandlers.ofString());
    }
}
