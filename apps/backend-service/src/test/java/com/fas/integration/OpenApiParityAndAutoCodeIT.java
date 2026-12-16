package com.fas.integration;

import com.fas.api.dto.request.LoginRequest;
import com.fas.data.entity.Shift;
import com.fas.data.entity.Site;
import com.fas.data.entity.User;
import com.fas.data.enums.BiometricStatus;
import com.fas.data.enums.EmployeeStatus;
import com.fas.data.enums.EmploymentStatus;
import com.fas.data.enums.Role;
import com.fas.data.repository.ShiftRepository;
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
import java.time.LocalTime;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Integration tests on PostgreSQL 16 verifying auto-generated Site/Department codes
 * and OpenAPI contract parity for {@code PATCH /api/v1/admin/employee-shifts/{id}}.
 */
class OpenApiParityAndAutoCodeIT extends AbstractPostgresIT {

    private static final String RAW_PASSWORD = "ParityPassword@2026!";

    @LocalServerPort
    private int port;

    @Autowired
    private SiteRepository siteRepository;

    @Autowired
    private ShiftRepository shiftRepository;

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private PasswordEncoder passwordEncoder;

    private final HttpClient httpClient = HttpClient.newHttpClient();
    private final ObjectMapper objectMapper = new ObjectMapper().findAndRegisterModules();

    @Test
    void siteAndDepartmentAutoCodesAndUpdateEmployeeShiftWorkEndToEnd() throws Exception {
        Site hq = siteRepository.findBySiteCode("SITE-HQ").orElseThrow();
        User admin = userRepository.save(User.builder()
                .employeeCode("ADM-PARITY-01")
                .fullName("Parity Admin")
                .email("parity.admin@fas.com")
                .passwordHash(passwordEncoder.encode(RAW_PASSWORD))
                .role(Role.ADMIN)
                .status(EmployeeStatus.ACTIVE)
                .employmentStatus(EmploymentStatus.ACTIVE)
                .biometricStatus(BiometricStatus.NOT_CONSENTED)
                .site(hq)
                .tokenVersion(1)
                .build());
        User emp = userRepository.save(User.builder()
                .employeeCode("EMP-PARITY-01")
                .fullName("Parity Employee")
                .email("parity.emp@fas.com")
                .passwordHash(passwordEncoder.encode(RAW_PASSWORD))
                .role(Role.EMPLOYEE)
                .status(EmployeeStatus.ACTIVE)
                .employmentStatus(EmploymentStatus.ACTIVE)
                .biometricStatus(BiometricStatus.NOT_CONSENTED)
                .site(hq)
                .tokenVersion(1)
                .build());
        Shift shift = shiftRepository.save(Shift.builder()
                .shiftCode("SHF-PARITY-0817")
                .shiftName("Ca Parity")
                .startTime(LocalTime.of(8, 0))
                .endTime(LocalTime.of(17, 0))
                .gracePeriodMinutes(15)
                .maxPairingWindowHours(16)
                .workingDays("MON,TUE,WED,THU,FRI")
                .isOvernight(false)
                .isActive(true)
                .build());

        String adminJwt = loginAndGetAccessToken(admin.getEmployeeCode());

        // 1. POST /api/v1/admin/sites without siteCode -> 201 + SITE-DN-01, second -> SITE-DN-02
        HttpResponse<String> site1Resp = send(
                "POST",
                "/api/v1/admin/sites",
                "{\"siteName\":\"Chi nhánh Đà Nẵng\",\"timezone\":\"Asia/Ho_Chi_Minh\"}",
                adminJwt);
        assertThat(site1Resp.statusCode()).isEqualTo(201);
        JsonNode site1Json = objectMapper.readTree(site1Resp.body());
        assertThat(site1Json.get("siteCode").asText()).isEqualTo("SITE-DN-01");

        HttpResponse<String> site2Resp = send(
                "POST",
                "/api/v1/admin/sites",
                "{\"siteName\":\"Đà Nẵng Campus\",\"timezone\":\"Asia/Ho_Chi_Minh\"}",
                adminJwt);
        assertThat(site2Resp.statusCode()).isEqualTo(201);
        assertThat(objectMapper.readTree(site2Resp.body()).get("siteCode").asText()).isEqualTo("SITE-DN-02");

        // 2. PUT /api/v1/admin/sites/{id} with null siteCode retains SITE-DN-01
        long site1Id = site1Json.get("id").asLong();
        HttpResponse<String> sitePutResp = send(
                "PUT",
                "/api/v1/admin/sites/" + site1Id,
                "{\"siteCode\":null,\"siteName\":\"Đà Nẵng Cập nhật\",\"timezone\":\"Asia/Ho_Chi_Minh\"}",
                adminJwt);
        assertThat(sitePutResp.statusCode()).isEqualTo(200);
        JsonNode sitePutJson = objectMapper.readTree(sitePutResp.body());
        assertThat(sitePutJson.get("siteCode").asText()).isEqualTo("SITE-DN-01");
        assertThat(sitePutJson.get("siteName").asText()).isEqualTo("Đà Nẵng Cập nhật");

        // 3. POST /api/v1/admin/departments without departmentCode -> 201 + DEPT-ENG-01
        HttpResponse<String> deptResp = send(
                "POST",
                "/api/v1/admin/departments",
                "{\"departmentName\":\"Phòng Kỹ thuật\",\"siteId\":" + site1Id + "}",
                adminJwt);
        assertThat(deptResp.statusCode()).isEqualTo(201);
        JsonNode deptJson = objectMapper.readTree(deptResp.body());
        assertThat(deptJson.get("departmentCode").asText()).isEqualTo("DEPT-ENG-01");

        // 4. PUT /api/v1/admin/departments/{id} with null departmentCode retains DEPT-ENG-01
        long deptId = deptJson.get("id").asLong();
        HttpResponse<String> deptPutResp = send(
                "PUT",
                "/api/v1/admin/departments/" + deptId,
                "{\"departmentName\":\"Kỹ thuật Nền tảng\",\"siteId\":" + site1Id + "}",
                adminJwt);
        assertThat(deptPutResp.statusCode()).isEqualTo(200);
        assertThat(objectMapper.readTree(deptPutResp.body()).get("departmentCode").asText())
                .isEqualTo("DEPT-ENG-01");

        // 5. Assign employee shift then PATCH /api/v1/admin/employee-shifts/{id}
        HttpResponse<String> assignResp = send(
                "POST",
                "/api/v1/admin/employee-shifts",
                "{\"userId\":" + emp.getId() + ",\"shiftId\":" + shift.getId()
                        + ",\"effectiveFrom\":\"2026-12-01\",\"effectiveTo\":\"2026-12-20\"}",
                adminJwt);
        assertThat(assignResp.statusCode()).isEqualTo(201);
        long assignmentId = objectMapper.readTree(assignResp.body()).get("id").asLong();

        HttpResponse<String> patchEndResp = send(
                "PATCH",
                "/api/v1/admin/employee-shifts/" + assignmentId,
                "{\"effectiveTo\":\"2026-12-31\"}",
                adminJwt);
        assertThat(patchEndResp.statusCode()).isEqualTo(200);
        assertThat(objectMapper.readTree(patchEndResp.body()).get("effectiveTo").asText())
                .isEqualTo("2026-12-31");

        HttpResponse<String> patchOpenResp = send(
                "PATCH",
                "/api/v1/admin/employee-shifts/" + assignmentId,
                "{\"effectiveTo\":null}",
                adminJwt);
        assertThat(patchOpenResp.statusCode()).isEqualTo(200);
        assertThat(objectMapper.readTree(patchOpenResp.body()).get("effectiveTo").isNull()).isTrue();
    }

    private String loginAndGetAccessToken(String identifier) throws Exception {
        String json = objectMapper.writeValueAsString(new LoginRequest(identifier, RAW_PASSWORD));
        HttpResponse<String> resp = send("POST", "/api/v1/auth/login", json, null);
        assertThat(resp.statusCode()).isEqualTo(200);
        return objectMapper.readTree(resp.body()).get("accessToken").asText();
    }

    private HttpResponse<String> send(String method, String path, String body, String jwt) throws Exception {
        HttpRequest.Builder builder = HttpRequest.newBuilder(URI.create("http://localhost:" + port + path))
                .header("Content-Type", "application/json")
                .method(method, HttpRequest.BodyPublishers.ofString(body));
        if (jwt != null) {
            builder.header("Authorization", "Bearer " + jwt);
        }
        return httpClient.send(builder.build(), HttpResponse.BodyHandlers.ofString());
    }
}
