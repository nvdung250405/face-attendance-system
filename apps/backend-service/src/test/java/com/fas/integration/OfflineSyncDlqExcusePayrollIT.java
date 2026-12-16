package com.fas.integration;

import com.fas.api.dto.conflict.ResolveConflictRequest;
import com.fas.api.dto.holiday.HolidayRequest;
import com.fas.api.dto.request.KioskPunchRequest;
import com.fas.api.dto.request.KioskSyncBatchRequest;
import com.fas.api.dto.request.LoginRequest;
import com.fas.api.dto.request.OfflinePunchRecord;
import com.fas.api.dto.request.RegisterKioskRequest;
import com.fas.api.dto.request.SubmitExcuseRequest;
import com.fas.data.entity.OfflineSyncConflict;
import com.fas.data.entity.Site;
import com.fas.data.entity.User;
import com.fas.data.enums.ConflictResolution;
import com.fas.data.enums.EmployeeStatus;
import com.fas.data.enums.EmploymentStatus;
import com.fas.data.enums.ExcuseType;
import com.fas.data.enums.NotificationEventType;
import com.fas.data.enums.OfflineSyncConflictStatus;
import com.fas.data.enums.PunchType;
import com.fas.data.enums.Role;
import com.fas.data.repository.NotificationRepository;
import com.fas.data.repository.OfflineSyncConflictRepository;
import com.fas.data.repository.SiteRepository;
import com.fas.data.repository.UserRepository;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.security.crypto.password.PasswordEncoder;

import java.math.BigDecimal;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * ATDD suite verifying offline batch sync DLQ conflict creation and resolution
 * ({@code GET /api/v1/kiosk/dlq-resolutions}), {@code MISSING_PUNCH} excuse approval,
 * and {@code PayrollPeriod} lock returning {@code 409 PERIOD_LOCKED} on attendance,
 * excuse, and holiday mutations.
 */
class OfflineSyncDlqExcusePayrollIT extends AbstractPostgresIT {

    private static final String RAW_PASSWORD = "Password@123";
    private static final ZoneId VN_ZONE = ZoneId.of("Asia/Ho_Chi_Minh");

    @LocalServerPort
    private int port;

    @Autowired
    private SiteRepository siteRepository;

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private OfflineSyncConflictRepository conflictRepository;

    @Autowired
    private NotificationRepository notificationRepository;

    @Autowired
    private PasswordEncoder passwordEncoder;

    private final HttpClient httpClient = HttpClient.newHttpClient();
    private final ObjectMapper objectMapper = new ObjectMapper().findAndRegisterModules();

    @Test
    void offlineSyncDlqResolutionAndExcuseApprovalAndLockedPayrollPeriod409() throws Exception {
        Site hqSite = siteRepository.findBySiteCode("SITE-HQ").orElseThrow();
        User admin = createUser("ADM-DLQ-01", "admin.dlq@fas.com", Role.ADMIN, hqSite);
        User hr = createUser("HR-DLQ-01", "hr.dlq@fas.com", Role.HR_MANAGER, hqSite);
        User employee = createUser("EMP-DLQ-01", "emp.dlq@fas.com", Role.EMPLOYEE, hqSite);

        String adminJwt = login(admin.getEmployeeCode());
        String hrJwt = login(hr.getEmployeeCode());
        String empJwt = login(employee.getEmployeeCode());

        // Provision kiosk
        String kioskId = "KSK-HQ-DLQ01";
        HttpResponse<String> kioskResp = postJson("/api/v1/admin/kiosks",
                new RegisterKioskRequest(kioskId, hqSite.getId(), "DLQ Gate", 24),
                adminJwt);
        assertThat(kioskResp.statusCode()).isEqualTo(201);
        String kioskSecret = objectMapper.readTree(kioskResp.body()).get("kioskSecret").asText();

        // 1. Offline sync-batch with future timestamp -> produces OPEN conflict in offline_sync_conflicts
        String localRecordId = "loc-" + UUID.randomUUID();
        OffsetDateTime futurePunch = OffsetDateTime.now(VN_ZONE).plusMinutes(10);
        OfflinePunchRecord offlineRec = new OfflinePunchRecord(
                localRecordId,
                null,
                "idem-" + localRecordId,
                employee.getId(),
                futurePunch,
                "KIOSK_FACE",
                "Asia/Ho_Chi_Minh",
                false,
                null,
                0L,
                new BigDecimal("0.92"));

        HttpResponse<String> syncResp = postKioskJson("/api/v1/kiosk/sync-batch",
                new KioskSyncBatchRequest(List.of(offlineRec)), kioskId, kioskSecret);
        assertThat(syncResp.statusCode()).isEqualTo(200);
        JsonNode syncJson = objectMapper.readTree(syncResp.body());
        assertThat(syncJson.get("failedLocalIds").size()).isEqualTo(1);

        List<OfflineSyncConflict> conflicts = conflictRepository.findAll();
        assertThat(conflicts).hasSize(1);
        OfflineSyncConflict conflict = conflicts.getFirst();
        assertThat(conflict.getStatus()).isEqualTo(OfflineSyncConflictStatus.OPEN);
        assertThat(conflict.getLocalRecordId()).isEqualTo(localRecordId);

        // 1b. Attempting to lock period while OPEN DLQ conflict exists -> 409 PAYROLL_PERIOD_UNRESOLVED_ITEMS
        LocalDate today = LocalDate.now(VN_ZONE);
        String periodStr = today.format(DateTimeFormatter.ofPattern("yyyy-MM"));
        HttpResponse<String> blockedByConflict = postJson(
                "/api/v1/admin/payroll-periods/" + periodStr + "/lock", null, hrJwt);
        assertThat(blockedByConflict.statusCode()).isEqualTo(409);
        JsonNode conflictProblem = objectMapper.readTree(blockedByConflict.body());
        assertThat(conflictProblem.get("code").asText()).isEqualTo("PAYROLL_PERIOD_UNRESOLVED_ITEMS");
        assertThat(conflictProblem.get("openConflicts").asLong()).isGreaterThanOrEqualTo(1L);

        // 2. Admin resolves DLQ conflict -> GET /api/v1/kiosk/dlq-resolutions returns resolved localRecordId
        OffsetDateTime correctedTime = OffsetDateTime.now(VN_ZONE).minusHours(2);
        HttpResponse<String> resolveResp = postJson(
                "/api/v1/admin/offline-sync-conflicts/" + conflict.getId() + "/resolve",
                new ResolveConflictRequest(
                        ConflictResolution.RESOLVED_MANUAL,
                        "Corrected clock skew manually",
                        correctedTime),
                adminJwt);
        assertThat(resolveResp.statusCode()).isEqualTo(200);

        HttpRequest dlqReq = HttpRequest.newBuilder()
                .uri(URI.create("http://localhost:" + port + "/api/v1/kiosk/dlq-resolutions"))
                .header("X-Kiosk-Id", kioskId)
                .header("X-Kiosk-Secret", kioskSecret)
                .GET()
                .build();
        HttpResponse<String> dlqResp = httpClient.send(dlqReq, HttpResponse.BodyHandlers.ofString());
        assertThat(dlqResp.statusCode()).isEqualTo(200);
        assertThat(dlqResp.body()).contains(localRecordId);

        // 3. Employee submits MISSING_PUNCH excuse -> lock blocked while PENDING -> HR approves
        HttpResponse<String> excuseResp = postJson("/api/v1/employee/excuse-requests",
                new SubmitExcuseRequest(
                        ExcuseType.MISSING_PUNCH,
                        null,
                        today,
                        PunchType.CHECK_OUT,
                        "Missed evening punch",
                        Instant.now().minusSeconds(1800)),
                empJwt);
        assertThat(excuseResp.statusCode()).isEqualTo(201);
        long excuseId = objectMapper.readTree(excuseResp.body()).get("id").asLong();

        HttpResponse<String> blockedByExcuse = postJson(
                "/api/v1/admin/payroll-periods/" + periodStr + "/lock", null, hrJwt);
        assertThat(blockedByExcuse.statusCode()).isEqualTo(409);
        JsonNode excuseProblem = objectMapper.readTree(blockedByExcuse.body());
        assertThat(excuseProblem.get("code").asText()).isEqualTo("PAYROLL_PERIOD_UNRESOLVED_ITEMS");
        assertThat(excuseProblem.get("pendingExcuses").asLong()).isGreaterThanOrEqualTo(1L);

        HttpResponse<String> approveResp = postJson(
                "/api/v1/admin/excuse-requests/" + excuseId + "/approve", null, hrJwt);
        assertThat(approveResp.statusCode()).isEqualTo(200);
        assertThat(objectMapper.readTree(approveResp.body()).get("status").asText())
                .isEqualTo("APPROVED");

        // 4. Lock current payroll period -> succeeds once all unresolved items are cleared, emits PAYROLL_PERIOD_LOCKED
        HttpResponse<String> lockResp = postJson(
                "/api/v1/admin/payroll-periods/" + periodStr + "/lock", null, hrJwt);
        assertThat(lockResp.statusCode()).isEqualTo(200);
        assertThat(objectMapper.readTree(lockResp.body()).get("status").asText())
                .isEqualTo("LOCKED");
        assertThat(notificationRepository.findAll())
                .anyMatch(n -> n.getEventType() == NotificationEventType.PAYROLL_PERIOD_LOCKED);

        // 4a. Kiosk punch in locked period -> 409 PERIOD_LOCKED
        HttpResponse<String> lockedPunch = postKioskJson("/api/v1/kiosk/punch",
                new KioskPunchRequest(
                        employee.getId(),
                        OffsetDateTime.now(VN_ZONE).minusSeconds(10),
                        "KIOSK_FACE",
                        new BigDecimal("0.95")),
                kioskId, kioskSecret);
        assertThat(lockedPunch.statusCode()).isEqualTo(409);
        assertThat(objectMapper.readTree(lockedPunch.body()).get("code").asText())
                .isEqualTo("PERIOD_LOCKED");

        // 4b. Excuse submission in locked period -> 409 PERIOD_LOCKED
        HttpResponse<String> lockedExcuse = postJson("/api/v1/employee/excuse-requests",
                new SubmitExcuseRequest(
                        ExcuseType.MISSING_PUNCH,
                        null,
                        today,
                        PunchType.CHECK_IN,
                        "Late excuse in locked period",
                        Instant.now().minusSeconds(3600)),
                empJwt);
        assertThat(lockedExcuse.statusCode()).isEqualTo(409);
        assertThat(objectMapper.readTree(lockedExcuse.body()).get("code").asText())
                .isEqualTo("PERIOD_LOCKED");

        // 4c. Holiday creation in locked period -> 409 PERIOD_LOCKED
        HttpResponse<String> lockedHoliday = postJson("/api/v1/admin/holidays",
                new HolidayRequest(hqSite.getId(), today, "Locked Period Holiday", true),
                hrJwt);
        assertThat(lockedHoliday.statusCode()).isEqualTo(409);
        assertThat(objectMapper.readTree(lockedHoliday.body()).get("code").asText())
                .isEqualTo("PERIOD_LOCKED");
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
}
