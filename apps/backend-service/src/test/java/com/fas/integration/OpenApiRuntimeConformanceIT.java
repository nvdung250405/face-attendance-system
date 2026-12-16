package com.fas.integration;

import com.fas.data.entity.Kiosk;
import com.fas.data.entity.Site;
import com.fas.data.entity.User;
import com.fas.data.enums.BiometricStatus;
import com.fas.data.enums.EmployeeStatus;
import com.fas.data.enums.EmploymentStatus;
import com.fas.data.enums.Role;
import com.fas.data.repository.KioskRepository;
import com.fas.data.repository.SiteRepository;
import com.fas.data.repository.UserRepository;
import com.fas.security.jwt.JwtTokenProvider;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;

import java.time.LocalDate;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.request;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * PostgreSQL 16 integration tests verifying OpenAPI runtime behavioral conformance,
 * boundary/malformed input safety (zero 5xx responses, RFC 9457 ProblemDetail on 4xx),
 * response payload schemas, auto-generated codes, and privilege-escalation prevention.
 */
@DisplayName("OpenAPI Runtime Behavioral & Boundary Conformance IT")
class OpenApiRuntimeConformanceIT extends AbstractPostgresIT {

    private static final String KIOSK_ID = "KIOSK-RUNTIME-01";
    private static final String KIOSK_SECRET = "runtime-secret-123";
    private static final String TIME_PATTERN = "^\\d{2}:\\d{2}(:\\d{2})?$";

    @Autowired
    private WebApplicationContext context;

    @Autowired
    private SiteRepository siteRepository;

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private KioskRepository kioskRepository;

    @Autowired
    private PasswordEncoder passwordEncoder;

    @Autowired
    private JwtTokenProvider jwtTokenProvider;

    @Autowired
    private ObjectMapper objectMapper;

    private MockMvc mockMvc;
    private Site hqSite;
    private String adminToken;
    private String dpoToken;

    @BeforeEach
    void setUp() {
        this.mockMvc = MockMvcBuilders
                .webAppContextSetup(this.context)
                .apply(SecurityMockMvcConfigurers.springSecurity())
                .build();

        hqSite = siteRepository.findBySiteCode("SITE-HQ").orElseThrow();

        kioskRepository.save(Kiosk.builder()
                .id(KIOSK_ID)
                .site(hqSite)
                .locationName("Runtime Gate")
                .isActive(true)
                .secretTokenHash(passwordEncoder.encode(KIOSK_SECRET))
                .build());

        User admin = userRepository.save(User.builder()
                .employeeCode("ADM-RUNTIME-01")
                .fullName("Runtime Admin")
                .email("admin.runtime@fas.com")
                .passwordHash(passwordEncoder.encode("Pass@2026!"))
                .role(Role.ADMIN)
                .status(EmployeeStatus.ACTIVE)
                .employmentStatus(EmploymentStatus.ACTIVE)
                .biometricStatus(BiometricStatus.NOT_CONSENTED)
                .site(hqSite)
                .tokenVersion(1)
                .build());

        User dpo = userRepository.save(User.builder()
                .employeeCode("DPO-RUNTIME-01")
                .fullName("Runtime DPO")
                .email("dpo.runtime@fas.com")
                .passwordHash(passwordEncoder.encode("Pass@2026!"))
                .role(Role.DPO)
                .status(EmployeeStatus.ACTIVE)
                .employmentStatus(EmploymentStatus.ACTIVE)
                .biometricStatus(BiometricStatus.NOT_CONSENTED)
                .site(hqSite)
                .tokenVersion(1)
                .build());

        adminToken = jwtTokenProvider.generateToken(admin.getEmail(), Role.ADMIN.name());
        dpoToken = jwtTokenProvider.generateToken(dpo.getEmail(), Role.DPO.name());
    }

    @Test
    @DisplayName("Malformed and boundary inputs across core resources return 4xx RFC 9457 ProblemDetail and never 5xx")
    void boundaryAndMalformedRequests_neverReturn5xxAndAlwaysEmitRfc9457ProblemDetail() throws Exception {
        List<BoundaryCase> cases = List.of(
                // Employees
                BoundaryCase.json(HttpMethod.POST, "/api/v1/admin/employees", adminToken, "{}"),
                BoundaryCase.json(HttpMethod.POST, "/api/v1/admin/employees", adminToken,
                        "{\"fullName\":123,\"email\":\"not-an-email\"}"),
                BoundaryCase.json(HttpMethod.POST, "/api/v1/admin/employees", adminToken, "{malformed-json"),
                BoundaryCase.get("/api/v1/admin/employees?page=-1&size=0", adminToken),
                BoundaryCase.get("/api/v1/admin/employees/999999", adminToken),
                BoundaryCase.get("/api/v1/admin/employees/not-a-number", adminToken),
                // Sites & Departments
                BoundaryCase.json(HttpMethod.POST, "/api/v1/admin/sites", adminToken, "{}"),
                BoundaryCase.get("/api/v1/admin/sites/999999", adminToken),
                BoundaryCase.json(HttpMethod.POST, "/api/v1/admin/departments", adminToken, "{}"),
                BoundaryCase.noBody(HttpMethod.DELETE, "/api/v1/admin/departments/999999", adminToken),
                // Shifts
                BoundaryCase.json(HttpMethod.POST, "/api/v1/admin/shifts", adminToken, "{}"),
                BoundaryCase.json(HttpMethod.PUT, "/api/v1/admin/shifts/999999", adminToken,
                        "{\"shiftName\":\"Ca\",\"startTime\":\"08:00:00\",\"endTime\":\"17:00:00\",\"workingDays\":[\"MON\"]}"),
                BoundaryCase.json(HttpMethod.PATCH, "/api/v1/admin/shifts/999999", adminToken, "{\"isActive\":false}"),
                // Kiosks
                BoundaryCase.json(HttpMethod.POST, "/api/v1/admin/kiosks", adminToken, "{}"),
                BoundaryCase.json(HttpMethod.PUT, "/api/v1/admin/kiosks/NONEXISTENT-KIOSK", adminToken,
                        "{\"siteId\":" + hqSite.getId() + ",\"locationName\":\"Gate\"}"),
                // Attendance & Excuses
                BoundaryCase.get("/api/v1/admin/attendance?page=-5&size=99999", adminToken),
                BoundaryCase.json(HttpMethod.POST, "/api/v1/admin/attendance", adminToken, "{}"),
                BoundaryCase.get("/api/v1/admin/excuse-requests?status=INVALID_ENUM", adminToken),
                // Payroll & Data Requests
                BoundaryCase.json(HttpMethod.POST, "/api/v1/admin/payroll-periods", adminToken, "{}"),
                BoundaryCase.get("/api/v1/admin/payroll-periods?year=not-a-year", adminToken),
                BoundaryCase.get("/api/v1/dpo/data-requests?status=NOT_AN_ENUM", dpoToken),
                BoundaryCase.json(HttpMethod.PATCH, "/api/v1/dpo/data-requests/999999", dpoToken,
                        "{\"status\":\"COMPLETED\"}"),
                // Offline Sync Conflicts
                BoundaryCase.json(HttpMethod.POST, "/api/v1/admin/offline-sync-conflicts/999999/resolve",
                        adminToken, "{\"resolution\":\"OPEN\",\"resolutionNote\":\"invalid\"}"),
                BoundaryCase.json(HttpMethod.POST, "/api/v1/admin/offline-sync-conflicts/999999/resolve",
                        adminToken, "{\"resolution\":\"DISMISSED\",\"resolutionNote\":\"not found\"}")
        );

        for (BoundaryCase testCase : cases) {
            MockHttpServletRequestBuilder reqBuilder = request(testCase.method(), testCase.uri())
                    .header("Authorization", "Bearer " + testCase.jwt())
                    .accept(MediaType.APPLICATION_JSON, MediaType.APPLICATION_PROBLEM_JSON);
            if (testCase.body() != null) {
                reqBuilder.contentType(MediaType.APPLICATION_JSON).content(testCase.body());
            }

            MvcResult result = mockMvc.perform(reqBuilder).andReturn();
            int httpStatus = result.getResponse().getStatus();
            assertThat(httpStatus)
                    .as("Expected 4xx client error (never 5xx) for %s %s (body=%s)",
                            testCase.method(), testCase.uri(), testCase.body())
                    .isBetween(400, 499);

            String contentType = result.getResponse().getContentType();
            assertThat(contentType)
                    .as("Expected application/problem+json for %s %s", testCase.method(), testCase.uri())
                    .contains("application/problem+json");

            JsonNode problem = objectMapper.readTree(result.getResponse().getContentAsString());
            assertThat(problem.path("type").asText()).isNotBlank();
            assertThat(problem.path("title").asText()).isNotBlank();
            assertThat(problem.path("status").asInt()).isEqualTo(httpStatus);
            assertThat(problem.path("code").asText()).isNotBlank();
            assertThat(problem.hasNonNull("detail") || problem.hasNonNull("message")).isTrue();
        }
    }

    @Test
    @DisplayName("Real JSON responses, auto-generated business codes, time formatting, and employee role lock")
    void contractResponsesAndAutoCodes_conformToOpenApiAndPreventPrivilegeEscalation() throws Exception {
        // 1. Auto-generated siteCode (SITE-*) and departmentCode (DEPT-*)
        MvcResult siteRes = mockMvc.perform(post("/api/v1/admin/sites")
                        .header("Authorization", "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"siteName\":\"Chi nhánh Cần Thơ\",\"timezone\":\"Asia/Ho_Chi_Minh\"}"))
                .andExpect(status().isCreated())
                .andReturn();
        JsonNode siteJson = objectMapper.readTree(siteRes.getResponse().getContentAsString());
        assertThat(siteJson.path("siteCode").asText()).startsWith("SITE-");
        long siteId = siteJson.get("id").asLong();

        MvcResult deptRes = mockMvc.perform(post("/api/v1/admin/departments")
                        .header("Authorization", "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"departmentName\":\"Kinh doanh Miền Tây\",\"siteId\":" + siteId + "}"))
                .andExpect(status().isCreated())
                .andReturn();
        JsonNode deptJson = objectMapper.readTree(deptRes.getResponse().getContentAsString());
        assertThat(deptJson.path("departmentCode").asText()).startsWith("DEPT-");
        long deptId = deptJson.get("id").asLong();

        // 2. Shift endpoints: auto SHF-* code + startTime/endTime serialized as HH:mm:ss string (never object)
        MvcResult shiftPostRes = mockMvc.perform(post("/api/v1/admin/shifts")
                        .header("Authorization", "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"shiftName\":\"Ca Chuẩn OpenAPI\",\"startTime\":\"08:00:00\","
                                + "\"endTime\":\"17:00:00\",\"workingDays\":[\"MON\",\"TUE\",\"WED\",\"THU\",\"FRI\"]}"))
                .andExpect(status().isCreated())
                .andReturn();
        JsonNode shiftJson = objectMapper.readTree(shiftPostRes.getResponse().getContentAsString());
        assertThat(shiftJson.path("shiftCode").asText()).startsWith("SHF-");
        assertThat(shiftJson.get("startTime").isTextual()).isTrue();
        assertThat(shiftJson.get("startTime").asText()).matches(TIME_PATTERN);
        assertThat(shiftJson.get("endTime").isTextual()).isTrue();
        assertThat(shiftJson.get("endTime").asText()).matches(TIME_PATTERN);
        long shiftId = shiftJson.get("id").asLong();

        MvcResult shiftGetRes = mockMvc.perform(get("/api/v1/admin/shifts")
                        .header("Authorization", "Bearer " + adminToken))
                .andExpect(status().isOk())
                .andReturn();
        JsonNode shiftList = objectMapper.readTree(shiftGetRes.getResponse().getContentAsString());
        assertThat(shiftList.isArray()).isTrue();
        assertThat(shiftList.size()).isGreaterThanOrEqualTo(1);
        assertThat(shiftList.get(0).get("startTime").isTextual()).isTrue();
        assertThat(shiftList.get(0).get("endTime").isTextual()).isTrue();

        MvcResult shiftPatchRes = mockMvc.perform(request(HttpMethod.PATCH, "/api/v1/admin/shifts/" + shiftId)
                        .header("Authorization", "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"isActive\":false}"))
                .andExpect(status().isOk())
                .andReturn();
        JsonNode patchedShift = objectMapper.readTree(shiftPatchRes.getResponse().getContentAsString());
        assertThat(patchedShift.get("startTime").isTextual()).isTrue();
        assertThat(patchedShift.get("endTime").isTextual()).isTrue();

        // 3. Kiosk provisioning & listing: auto KSK-* id + required dlqCount
        MvcResult kioskPostRes = mockMvc.perform(post("/api/v1/admin/kiosks")
                        .header("Authorization", "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"siteId\":" + siteId + ",\"locationName\":\"Sảnh Tây\"}"))
                .andExpect(status().isCreated())
                .andReturn();
        JsonNode kioskProvisionJson = objectMapper.readTree(kioskPostRes.getResponse().getContentAsString());
        JsonNode provisionedKiosk = kioskProvisionJson.get("kiosk");
        assertThat(provisionedKiosk.path("id").asText()).startsWith("KSK-");
        assertThat(provisionedKiosk.get("dlqCount").isInt()).isTrue();
        assertThat(provisionedKiosk.get("dlqCount").asInt()).isGreaterThanOrEqualTo(0);

        MvcResult kioskListRes = mockMvc.perform(get("/api/v1/admin/kiosks")
                        .header("Authorization", "Bearer " + adminToken))
                .andExpect(status().isOk())
                .andReturn();
        JsonNode kioskList = objectMapper.readTree(kioskListRes.getResponse().getContentAsString());
        assertThat(kioskList.isArray()).isTrue();
        assertThat(kioskList.get(0).get("dlqCount").isInt()).isTrue();

        // 4. Privilege escalation prevention + EMP-* auto code on POST /api/v1/admin/employees
        String empPayload = "{"
                + "\"fullName\":\"Runtime Employee\","
                + "\"email\":\"runtime.emp@fas.com\","
                + "\"siteId\":" + siteId + ","
                + "\"departmentId\":" + deptId + ","
                + "\"role\":\"ADMIN\""
                + "}";
        MvcResult empPostRes = mockMvc.perform(post("/api/v1/admin/employees")
                        .header("Authorization", "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(empPayload))
                .andExpect(status().isCreated())
                .andReturn();
        JsonNode empJson = objectMapper.readTree(empPostRes.getResponse().getContentAsString());
        long empId = empJson.get("employeeId").asLong();
        assertThat(empJson.path("employeeCode").asText()).startsWith("EMP-");
        assertThat(empJson.path("role").asText()).isEqualTo("EMPLOYEE");

        User persistedEmp = userRepository.findById(empId).orElseThrow();
        assertThat(persistedEmp.getRole()).isEqualTo(Role.EMPLOYEE);

        // 5. Credential reset returns passwordResetEmailQueued without leaking temporaryPassword
        MvcResult resetRes = mockMvc.perform(post("/api/v1/admin/employees/" + empId + "/credentials/reset")
                        .header("Authorization", "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"resetType\":\"PASSWORD\"}"))
                .andExpect(status().isOk())
                .andReturn();
        JsonNode resetJson = objectMapper.readTree(resetRes.getResponse().getContentAsString());
        assertThat(resetJson.get("passwordResetEmailQueued").asBoolean()).isTrue();
        assertThat(resetJson.has("temporaryPassword")).isFalse();

        // 6. DPO retention-schedule includes pendingPurgeTemplatesCount
        persistedEmp.setEmploymentStatus(EmploymentStatus.TERMINATED);
        persistedEmp.setTerminatedDate(LocalDate.now().minusDays(2));
        userRepository.saveAndFlush(persistedEmp);

        MvcResult retentionRes = mockMvc.perform(get("/api/v1/dpo/retention-schedule")
                        .header("Authorization", "Bearer " + dpoToken))
                .andExpect(status().isOk())
                .andReturn();
        JsonNode retentionJson = objectMapper.readTree(retentionRes.getResponse().getContentAsString());
        assertThat(retentionJson.path("content").isArray()).isTrue();
        assertThat(retentionJson.path("content").size()).isGreaterThanOrEqualTo(1);
        JsonNode firstRetention = retentionJson.path("content").get(0);
        assertThat(firstRetention.get("pendingPurgeTemplatesCount").isInt()).isTrue();
        assertThat(firstRetention.get("pendingPurgeTemplatesCount").asInt()).isGreaterThanOrEqualTo(0);

        // 7. Kiosk health, unread notification count, and forgot-password 202 JSON payloads
        MvcResult healthRes = mockMvc.perform(get("/api/v1/kiosk/health")
                        .header("X-Kiosk-Id", KIOSK_ID)
                        .header("X-Kiosk-Secret", KIOSK_SECRET))
                .andExpect(status().isOk())
                .andReturn();
        JsonNode healthJson = objectMapper.readTree(healthRes.getResponse().getContentAsString());
        assertThat(healthJson.path("status").asText()).isEqualTo("UP");
        assertThat(healthJson.path("serverTime").asText()).isNotBlank();

        MvcResult unreadRes = mockMvc.perform(get("/api/v1/notifications/unread-count")
                        .header("Authorization", "Bearer " + adminToken))
                .andExpect(status().isOk())
                .andReturn();
        JsonNode unreadJson = objectMapper.readTree(unreadRes.getResponse().getContentAsString());
        assertThat(unreadJson.get("unreadCount").isInt()).isTrue();
        assertThat(unreadJson.get("unreadCount").asInt()).isGreaterThanOrEqualTo(0);

        MvcResult forgotRes = mockMvc.perform(post("/api/v1/auth/forgot-password")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"admin.runtime@fas.com\"}"))
                .andExpect(status().isAccepted())
                .andReturn();
        JsonNode forgotJson = objectMapper.readTree(forgotRes.getResponse().getContentAsString());
        assertThat(forgotJson.path("message").asText()).isNotBlank();
    }

    private record BoundaryCase(HttpMethod method, String uri, String jwt, String body) {
        static BoundaryCase get(String uri, String jwt) {
            return new BoundaryCase(HttpMethod.GET, uri, jwt, null);
        }

        static BoundaryCase noBody(HttpMethod method, String uri, String jwt) {
            return new BoundaryCase(method, uri, jwt, null);
        }

        static BoundaryCase json(HttpMethod method, String uri, String jwt, String body) {
            return new BoundaryCase(method, uri, jwt, body);
        }
    }
}
