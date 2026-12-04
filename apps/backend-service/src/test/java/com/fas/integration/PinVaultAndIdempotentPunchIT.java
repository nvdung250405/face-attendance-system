package com.fas.integration;

import com.fas.api.dto.request.KioskVerifyPinRequest;
import com.fas.api.dto.request.LoginRequest;
import com.fas.api.dto.request.PinManagementRequest;
import com.fas.api.dto.request.RegisterKioskRequest;
import com.fas.data.entity.Site;
import com.fas.data.entity.User;
import com.fas.data.enums.EmployeeStatus;
import com.fas.data.enums.EmploymentStatus;
import com.fas.data.enums.Role;
import com.fas.data.repository.AttendanceLogRepository;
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
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * ATDD suite verifying employee 6-digit PIN setup (Argon2id), kiosk offline PIN vault
 * synchronization ({@code GET /api/v1/kiosk/pin-verifiers}), idempotent PIN attendance
 * punch ({@code Idempotency-Key}), and 120-second duplicate-punch cooldown ({@code 409}).
 */
class PinVaultAndIdempotentPunchIT extends AbstractPostgresIT {

    private static final String RAW_PASSWORD = "Password@123";
    private static final String PIN_CODE = "135792";

    @LocalServerPort
    private int port;

    @Autowired
    private SiteRepository siteRepository;

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private AttendanceLogRepository attendanceLogRepository;

    @Autowired
    private PasswordEncoder passwordEncoder;

    private final HttpClient httpClient = HttpClient.newHttpClient();
    private final ObjectMapper objectMapper = new ObjectMapper().findAndRegisterModules();

    @Test
    void pinSetupArgon2idVaultSyncIdempotentPunchAnd120sCooldown() throws Exception {
        Site hqSite = siteRepository.findBySiteCode("SITE-HQ").orElseThrow();
        User admin = createUser("ADM-PIN-01", "admin.pin@fas.com", Role.ADMIN, hqSite);
        User employee = createUser("EMP-PIN-01", "emp.pin@fas.com", Role.EMPLOYEE, hqSite);

        String adminJwt = login(admin.getEmployeeCode());
        String empJwt = login(employee.getEmployeeCode());

        // Provision Kiosk at SITE-HQ
        String kioskId = "KSK-HQ-PIN01";
        HttpResponse<String> kioskResp = postJson("/api/v1/admin/kiosks",
                new RegisterKioskRequest(kioskId, hqSite.getId(), "Lobby PIN Gate", 24),
                adminJwt);
        assertThat(kioskResp.statusCode()).isEqualTo(201);
        String kioskSecret = objectMapper.readTree(kioskResp.body()).get("kioskSecret").asText();

        // Employee sets 6-digit PIN -> Argon2id hash stored
        HttpResponse<String> pinSetupResp = postJson("/api/v1/employee/pin",
                new PinManagementRequest(null, PIN_CODE, null, PIN_CODE),
                empJwt);
        assertThat(pinSetupResp.statusCode()).isEqualTo(200);
        assertThat(objectMapper.readTree(pinSetupResp.body()).get("hasPin").asBoolean()).isTrue();

        User reloaded = userRepository.findById(employee.getId()).orElseThrow();
        assertThat(reloaded.getPinHash()).startsWith("$2");
        assertThat(reloaded.getPinVerifierHash()).isNotEmpty();
        assertThat(reloaded.getUserPinSalt()).isNotEmpty();

        // Kiosk fetches /api/v1/kiosk/pin-verifiers
        HttpRequest verifiersReq = HttpRequest.newBuilder()
                .uri(URI.create("http://localhost:" + port + "/api/v1/kiosk/pin-verifiers"))
                .header("X-Kiosk-Id", kioskId)
                .header("X-Kiosk-Secret", kioskSecret)
                .GET()
                .build();
        HttpResponse<String> verifiersResp = httpClient.send(
                verifiersReq, HttpResponse.BodyHandlers.ofString());
        assertThat(verifiersResp.statusCode()).isEqualTo(200);
        JsonNode verifiersJson = objectMapper.readTree(verifiersResp.body());
        assertThat(verifiersJson.get("siteId").asLong()).isEqualTo(hqSite.getId());
        assertThat(verifiersJson.get("verifiers").isArray()).isTrue();
        assertThat(verifiersJson.toString()).contains(employee.getEmployeeCode());

        // Kiosk POST /api/v1/kiosk/verify-pin with Idempotency-Key -> records attendance once
        String idempotencyKey = "pin-idem-" + UUID.randomUUID();
        OffsetDateTime punchTime = OffsetDateTime.now(ZoneOffset.ofHours(7)).minusSeconds(5);
        KioskVerifyPinRequest verifyReq = new KioskVerifyPinRequest(
                employee.getEmployeeCode(), PIN_CODE, punchTime);

        HttpResponse<String> firstPunch = postKioskPin(verifyReq, kioskId, kioskSecret, idempotencyKey);
        assertThat(firstPunch.statusCode()).isEqualTo(200);
        long firstRecordId = objectMapper.readTree(firstPunch.body()).get("attendanceLogId").asLong();
        assertThat(attendanceLogRepository.count()).isEqualTo(1L);

        // Repeat with SAME Idempotency-Key -> idempotent (200, same record, count still 1)
        HttpResponse<String> replayPunch = postKioskPin(verifyReq, kioskId, kioskSecret, idempotencyKey);
        assertThat(replayPunch.statusCode()).isEqualTo(200);
        long replayRecordId = objectMapper.readTree(replayPunch.body()).get("attendanceLogId").asLong();
        assertThat(replayRecordId).isEqualTo(firstRecordId);
        assertThat(attendanceLogRepository.count()).isEqualTo(1L);

        // Different Idempotency-Key within 120s -> 409 COOLDOWN_ACTIVE
        String differentKey = "pin-idem-" + UUID.randomUUID();
        HttpResponse<String> cooldownPunch = postKioskPin(
                new KioskVerifyPinRequest(employee.getEmployeeCode(), PIN_CODE, punchTime.plusSeconds(10)),
                kioskId, kioskSecret, differentKey);
        assertThat(cooldownPunch.statusCode()).isEqualTo(409);
        assertThat(objectMapper.readTree(cooldownPunch.body()).get("code").asText())
                .isEqualTo("COOLDOWN_ACTIVE");
        assertThat(attendanceLogRepository.count()).isEqualTo(1L);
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
        String json = objectMapper.writeValueAsString(body);
        HttpRequest.Builder builder = HttpRequest.newBuilder()
                .uri(URI.create("http://localhost:" + port + path))
                .header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(json));
        if (bearerToken != null) {
            builder.header("Authorization", "Bearer " + bearerToken);
        }
        return httpClient.send(builder.build(), HttpResponse.BodyHandlers.ofString());
    }

    private HttpResponse<String> postKioskPin(
            KioskVerifyPinRequest body, String kioskId, String kioskSecret, String idempotencyKey)
            throws Exception {
        String json = objectMapper.writeValueAsString(body);
        HttpRequest req = HttpRequest.newBuilder()
                .uri(URI.create("http://localhost:" + port + "/api/v1/kiosk/verify-pin"))
                .header("Content-Type", "application/json")
                .header("X-Kiosk-Id", kioskId)
                .header("X-Kiosk-Secret", kioskSecret)
                .header("Idempotency-Key", idempotencyKey)
                .POST(HttpRequest.BodyPublishers.ofString(json))
                .build();
        return httpClient.send(req, HttpResponse.BodyHandlers.ofString());
    }
}
