package com.fas.integration;

import com.fas.api.dto.request.ConsentRequest;
import com.fas.api.dto.request.CreateDataSubjectRequest;
import com.fas.api.dto.request.KioskEnrollFaceRequest;
import com.fas.api.dto.request.KioskVerifyOtpRequest;
import com.fas.api.dto.request.LoginRequest;
import com.fas.api.dto.request.PoseTemplateDto;
import com.fas.api.dto.request.RegisterKioskRequest;
import com.fas.api.dto.request.UpdateDataSubjectRequest;
import com.fas.data.entity.BiometricTemplate;
import com.fas.data.entity.Site;
import com.fas.data.entity.User;
import com.fas.data.enums.DataSubjectRequestStatus;
import com.fas.data.enums.DataSubjectRequestType;
import com.fas.data.enums.EmployeeStatus;
import com.fas.data.enums.EmploymentStatus;
import com.fas.data.enums.EnrollmentPurpose;
import com.fas.data.enums.Role;
import com.fas.data.repository.BiometricTemplateRepository;
import com.fas.data.repository.SiteRepository;
import com.fas.data.repository.UserRepository;
import com.fas.service.BiometricCleanupService;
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
import java.time.DayOfWeek;
import java.time.Duration;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.util.ArrayList;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * ATDD suite verifying consent withdrawal (template deactivation), DSR {@code ERASURE}
 * workflow (non-DPO {@code 403}, 72h {@code dueAt} SLA, atomic biometric erasure),
 * {@code GET /api/v1/dpo/audit-logs}, and 20-day terminated employee retention cleanup
 * via {@link BiometricCleanupService}.
 */
class DpoComplianceAndRetentionIT extends AbstractPostgresIT {

    private static final String RAW_PASSWORD = "Password@123";

    @LocalServerPort
    private int port;

    @Autowired
    private SiteRepository siteRepository;

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private BiometricTemplateRepository biometricTemplateRepository;

    @Autowired
    private BiometricCleanupService biometricCleanupService;

    @Autowired
    private PasswordEncoder passwordEncoder;

    private final HttpClient httpClient = HttpClient.newHttpClient();
    private final ObjectMapper objectMapper = new ObjectMapper().findAndRegisterModules();

    @Test
    void consentWithdrawalDsrErasureDpoAuditLogsAnd20DayRetentionPurge() throws Exception {
        Site hqSite = siteRepository.findBySiteCode("SITE-HQ").orElseThrow();
        User admin = createUser("ADM-DPO-01", "admin.dpo@fas.com", Role.ADMIN, hqSite);
        User dpo = createUser("DPO-DPO-01", "dpo.dpo@fas.com", Role.DPO, hqSite);
        User empConsent = createUser("EMP-DPO-01", "emp1.dpo@fas.com", Role.EMPLOYEE, hqSite);
        User empTerminated = createUser("EMP-DPO-02", "emp2.dpo@fas.com", Role.EMPLOYEE, hqSite);
        User empActive = createUser("EMP-DPO-03", "emp3.dpo@fas.com", Role.EMPLOYEE, hqSite);

        String adminJwt = login(admin.getEmployeeCode());
        String dpoJwt = login(dpo.getEmployeeCode());
        String empConsentJwt = login(empConsent.getEmployeeCode());
        String empTerminatedJwt = login(empTerminated.getEmployeeCode());
        String empActiveJwt = login(empActive.getEmployeeCode());

        // Provision kiosk and enroll all 3 employees
        String kioskId = "KSK-HQ-DPO01";
        HttpResponse<String> kioskResp = postJson("/api/v1/admin/kiosks",
                new RegisterKioskRequest(kioskId, hqSite.getId(), "Compliance Gate", 24),
                adminJwt);
        assertThat(kioskResp.statusCode()).isEqualTo(201);
        String kioskSecret = objectMapper.readTree(kioskResp.body()).get("kioskSecret").asText();

        enrollEmployee(empConsentJwt, kioskId, kioskSecret, 0);
        enrollEmployee(empTerminatedJwt, kioskId, kioskSecret, 1);
        enrollEmployee(empActiveJwt, kioskId, kioskSecret, 2);

        assertThat(biometricTemplateRepository.findByUserId(empConsent.getId())).hasSize(3);
        assertThat(biometricTemplateRepository.findByUserId(empTerminated.getId())).hasSize(3);
        assertThat(biometricTemplateRepository.findByUserId(empActive.getId())).hasSize(3);

        // 1. Employee withdraws consent -> templates deactivated immediately
        HttpResponse<String> withdrawResp = postJson(
                "/api/v1/employee/consent/withdraw", null, empConsentJwt);
        assertThat(withdrawResp.statusCode()).isEqualTo(200);

        List<BiometricTemplate> deactivated = biometricTemplateRepository.findByUserId(empConsent.getId());
        assertThat(deactivated).hasSize(3);
        assertThat(deactivated).allSatisfy(t -> assertThat(t.getIsActive()).isFalse());

        // 2. Employee submits DSR ERASURE -> verifies 72h dueAt SLA
        HttpResponse<String> dsrResp = postJson("/api/v1/employee/data-requests",
                new CreateDataSubjectRequest(DataSubjectRequestType.ERASURE, "Erase my biometric data"),
                empConsentJwt);
        assertThat(dsrResp.statusCode()).isEqualTo(201);
        JsonNode dsrJson = objectMapper.readTree(dsrResp.body());
        long dsrId = dsrJson.get("id").asLong();
        OffsetDateTime createdAt = OffsetDateTime.parse(dsrJson.get("createdAt").asText());
        OffsetDateTime dueAt = OffsetDateTime.parse(dsrJson.get("dueAt").asText());
        assertThat(dueAt.toInstant()).isEqualTo(computeWorkingDueAt(createdAt, 72L).toInstant());

        // 3. Non-DPO (ADMIN) rejected with 403 on DPO DSR resolution
        HttpResponse<String> adminResolveAttempt = patchJson(
                "/api/v1/dpo/data-requests/" + dsrId,
                new UpdateDataSubjectRequest(DataSubjectRequestStatus.FULFILLED, "Admin override"),
                adminJwt);
        assertThat(adminResolveAttempt.statusCode()).isEqualTo(403);

        // 4. DPO resolves ERASURE -> atomic biometric template erasure
        HttpResponse<String> dpoResolveResp = patchJson(
                "/api/v1/dpo/data-requests/" + dsrId,
                new UpdateDataSubjectRequest(DataSubjectRequestStatus.FULFILLED, "Approved by DPO"),
                dpoJwt);
        assertThat(dpoResolveResp.statusCode()).isEqualTo(200);
        assertThat(objectMapper.readTree(dpoResolveResp.body()).get("status").asText())
                .isEqualTo("FULFILLED");
        assertThat(biometricTemplateRepository.findByUserId(empConsent.getId())).isEmpty();

        // 5. GET /api/v1/dpo/audit-logs returns compliance audit trail
        HttpResponse<String> auditResp = get("/api/v1/dpo/audit-logs", dpoJwt);
        assertThat(auditResp.statusCode()).isEqualTo(200);
        JsonNode auditJson = objectMapper.readTree(auditResp.body());
        assertThat(auditJson.get("content").isArray()).isTrue();
        assertThat(auditJson.get("content").size()).isGreaterThan(0);

        // 6. Terminate empTerminated > 20 days ago -> BiometricCleanupService purges expired templates
        //    while preserving active empActive templates
        User terminatedReloaded = userRepository.findById(empTerminated.getId()).orElseThrow();
        terminatedReloaded.setEmploymentStatus(EmploymentStatus.TERMINATED);
        terminatedReloaded.setStatus(EmployeeStatus.TERMINATED);
        terminatedReloaded.setTerminatedDate(LocalDate.now().minusDays(25));
        userRepository.saveAndFlush(terminatedReloaded);

        int cleanedCount = biometricCleanupService.cleanupTerminatedEmployees(LocalDate.now());
        assertThat(cleanedCount).isEqualTo(1);
        assertThat(biometricTemplateRepository.findByUserId(empTerminated.getId())).isEmpty();
        assertThat(biometricTemplateRepository.findByUserId(empActive.getId())).hasSize(3);
    }

    private void enrollEmployee(String empJwt, String kioskId, String kioskSecret, int basisIndex)
            throws Exception {
        HttpResponse<String> consentResp = postJson("/api/v1/employee/consent",
                new ConsentRequest(true, "v2.0", EnrollmentPurpose.INITIAL_ENROLL, true),
                empJwt);
        assertThat(consentResp.statusCode()).isEqualTo(201);
        String otp = objectMapper.readTree(consentResp.body()).get("otp").asText();

        HttpResponse<String> verifyResp = postKioskJson("/api/v1/kiosk/verify-otp",
                new KioskVerifyOtpRequest(otp), kioskId, kioskSecret);
        assertThat(verifyResp.statusCode()).isEqualTo(200);
        String sessionToken = objectMapper.readTree(verifyResp.body()).get("sessionToken").asText();

        List<Float> unitVec = unitVector(basisIndex);
        List<PoseTemplateDto> templates = List.of(
                new PoseTemplateDto("FRONTAL", unitVec),
                new PoseTemplateDto("LEFT_TILT", unitVec),
                new PoseTemplateDto("RIGHT_TILT", unitVec));

        HttpResponse<String> enrollResp = postKioskJson("/api/v1/kiosk/enroll-face",
                new KioskEnrollFaceRequest(otp, sessionToken, templates, null),
                kioskId, kioskSecret);
        assertThat(enrollResp.statusCode()).isEqualTo(200);
    }

    private List<Float> unitVector(int activeIndex) {
        List<Float> vec = new ArrayList<>(512);
        for (int i = 0; i < 512; i++) {
            vec.add(i == activeIndex ? 1.0f : 0.0f);
        }
        return vec;
    }

    private User createUser(String code, String email, Role role, Site site) {
        return userRepository.saveAndFlush(User.builder()
                .employeeCode(code)
                .fullName("User " + code)
                .email(email)
                .passwordHash(passwordEncoder.encode(RAW_PASSWORD))
                .site(site)
                .role(role)
                .status(EmployeeStatus.ACTIVE)
                .employmentStatus(EmploymentStatus.ACTIVE)
                .tokenVersion(1)
                .build());
    }

    private String login(String identifier) throws Exception {
        HttpResponse<String> resp = postJson("/api/v1/auth/login",
                new LoginRequest(identifier, RAW_PASSWORD), null);
        assertThat(resp.statusCode()).isEqualTo(200);
        return objectMapper.readTree(resp.body()).get("accessToken").asText();
    }

    private HttpResponse<String> get(String path, String bearerToken) throws Exception {
        HttpRequest req = HttpRequest.newBuilder()
                .uri(URI.create("http://localhost:" + port + path))
                .header("Authorization", "Bearer " + bearerToken)
                .GET()
                .build();
        return httpClient.send(req, HttpResponse.BodyHandlers.ofString());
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

    private HttpResponse<String> postKioskJson(
            String path, Object body, String kioskId, String kioskSecret) throws Exception {
        String json = objectMapper.writeValueAsString(body);
        HttpRequest req = HttpRequest.newBuilder()
                .uri(URI.create("http://localhost:" + port + path))
                .header("Content-Type", "application/json")
                .header("X-Kiosk-Id", kioskId)
                .header("X-Kiosk-Secret", kioskSecret)
                .POST(HttpRequest.BodyPublishers.ofString(json))
                .build();
        return httpClient.send(req, HttpResponse.BodyHandlers.ofString());
    }

    private static OffsetDateTime computeWorkingDueAt(OffsetDateTime start, long workingHours) {
        ZoneId zone = ZoneId.of("Asia/Ho_Chi_Minh");
        ZonedDateTime cursor = start.atZoneSameInstant(zone);
        Duration remaining = Duration.ofHours(workingHours);
        while (remaining.isPositive()) {
            LocalDate date = cursor.toLocalDate();
            ZonedDateTime nextDay = date.plusDays(1).atStartOfDay(zone);
            DayOfWeek dow = date.getDayOfWeek();
            if (dow == DayOfWeek.SATURDAY || dow == DayOfWeek.SUNDAY) {
                cursor = nextDay;
                continue;
            }
            Duration available = Duration.between(cursor, nextDay);
            if (remaining.compareTo(available) <= 0) {
                cursor = cursor.plus(remaining);
                remaining = Duration.ZERO;
            } else {
                remaining = remaining.minus(available);
                cursor = nextDay;
            }
        }
        return cursor.toOffsetDateTime();
    }
}
