package com.fas.integration;

import com.fas.api.dto.request.LoginRequest;
import com.fas.bootstrap.BootstrapInitializer;
import com.fas.data.entity.Department;
import com.fas.data.entity.Site;
import com.fas.data.entity.User;
import com.fas.data.enums.BiometricStatus;
import com.fas.data.enums.EmployeeStatus;
import com.fas.data.enums.EmploymentStatus;
import com.fas.data.enums.Role;
import com.fas.data.repository.AuditLogRepository;
import com.fas.data.repository.DepartmentRepository;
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
import java.util.Optional;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Integration tests on PostgreSQL 16 for ADR-0008 BootstrapInitializer, 2-phase Bulk Employee Import,
 * Template download, and EmployeeSearchCriteria filtering.
 */
class BulkImportAndBootstrapIT extends AbstractPostgresIT {

    private static final String RAW_PASSWORD = "BootstrapAdmin@2026!";

    @LocalServerPort
    private int port;

    @Autowired
    private BootstrapInitializer bootstrapInitializer;

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private SiteRepository siteRepository;

    @Autowired
    private DepartmentRepository departmentRepository;

    @Autowired
    private AuditLogRepository auditLogRepository;

    @Autowired
    private PasswordEncoder passwordEncoder;

    private final HttpClient httpClient = HttpClient.newHttpClient();
    private final ObjectMapper objectMapper = new ObjectMapper().findAndRegisterModules();

    @Test
    void bootstrapCreatesFirstAdminUnderAdvisoryLockAndIsIdempotent() {
        assertThat(userRepository.count()).isZero();
        bootstrapInitializer.setEnabled(true);
        bootstrapInitializer.setConfiguredAdminEmail("bootstrap.admin@fas.com");
        bootstrapInitializer.setConfiguredAdminPassword(RAW_PASSWORD);
        bootstrapInitializer.setConfiguredAdminCode("ADMIN-001");
        bootstrapInitializer.setConfiguredAdminFullName("Bootstrap Root");

        try {
            Optional<User> first = bootstrapInitializer.initializeAdmin();
            assertThat(first).isPresent();
            assertThat(userRepository.count()).isEqualTo(1L);
            assertThat(first.get().getSite()).isNotNull();
            assertThat(first.get().getSite().getSiteCode()).isEqualTo("SITE-HQ");
            assertThat(first.get().getEmploymentStatus()).isEqualTo(EmploymentStatus.ACTIVE);
            assertThat(first.get().getBiometricStatus()).isEqualTo(BiometricStatus.NOT_CONSENTED);
            assertThat(auditLogRepository.findAll())
                    .anyMatch(a -> "BOOTSTRAP_ADMIN_CREATED".equals(a.getAction()));

            // Second run must be idempotent
            Optional<User> second = bootstrapInitializer.initializeAdmin();
            assertThat(second).isEmpty();
            assertThat(userRepository.count()).isEqualTo(1L);
        } finally {
            bootstrapInitializer.setEnabled(false);
        }
    }

    @Test
    void bulkImportAllOrNothingAndSodAndEmployeeFilterWorkAgainstPostgres() throws Exception {
        Site hq = siteRepository.findBySiteCode("SITE-HQ").orElseThrow();
        Department eng = departmentRepository.save(Department.builder()
                .departmentCode("DEPT-ENG-IT")
                .departmentName("Engineering IT")
                .site(hq)
                .isActive(true)
                .build());

        User admin = createUser("ADM-IMP-01", "admin.imp@fas.com", Role.ADMIN, hq, null);
        User hr = createUser("HR-IMP-01", "hr.imp@fas.com", Role.HR_MANAGER, hq, null);
        String adminJwt = loginAndGetAccessToken(admin.getEmployeeCode());
        String hrJwt = loginAndGetAccessToken(hr.getEmployeeCode());

        // 1. Download CSV & XLSX templates
        HttpResponse<byte[]> csvTpl = getBytes("/api/v1/admin/employees/import/template?format=csv", hrJwt);
        assertThat(csvTpl.statusCode()).isEqualTo(200);
        assertThat(new String(csvTpl.body(), StandardCharsets.UTF_8))
                .contains("employeeCode,fullName,email,siteCode,departmentCode,role");

        HttpResponse<byte[]> xlsxTpl = getBytes("/api/v1/admin/employees/import/template?format=xlsx", hrJwt);
        assertThat(xlsxTpl.statusCode()).isEqualTo(200);
        assertThat(xlsxTpl.body().length).isGreaterThan(100);

        // 2. Invalid CSV -> 400 BulkImportValidationProblem with rowErrors[] and 0 rows persisted
        long countBefore = userRepository.count();
        String badCsv = "employeeCode,fullName,email,siteCode,departmentCode,role\n"
                + "IMP-OK-1,Valid Person,ok1@fas.com,SITE-HQ,DEPT-ENG-IT,EMPLOYEE\n"
                + "IMP-BAD-2,Bad Person,not-an-email,SITE-NOPE,,EMPLOYEE\n";
        HttpResponse<String> badResp = postMultipart("/api/v1/admin/employees/import", "bad.csv", badCsv, adminJwt);
        assertThat(badResp.statusCode()).isEqualTo(400);
        JsonNode badBody = objectMapper.readTree(badResp.body());
        assertThat(badBody.get("code").asText()).isEqualTo("VALIDATION_FAILED");
        assertThat(badBody.get("rowErrors").size()).isGreaterThanOrEqualTo(2);
        assertThat(userRepository.count()).isEqualTo(countBefore);

        // 3. HR_MANAGER importing ADMIN role -> 403 SOD_VIOLATION and 0 rows persisted
        String sodCsv = "employeeCode,fullName,email,siteCode,departmentCode,role\n"
                + "IMP-SOD-1,Elevated User,elev@fas.com,SITE-HQ,,ADMIN\n";
        HttpResponse<String> sodResp = postMultipart("/api/v1/admin/employees/import", "sod.csv", sodCsv, hrJwt);
        assertThat(sodResp.statusCode()).isEqualTo(403);
        assertThat(objectMapper.readTree(sodResp.body()).get("code").asText()).isEqualTo("SOD_VIOLATION");
        assertThat(userRepository.count()).isEqualTo(countBefore);

        // 4. Valid CSV import by HR_MANAGER -> 201 Created, passwordHash = null, AuditLog written
        String goodCsv = "employeeCode,fullName,email,siteCode,departmentCode,role\n"
                + "IMP-001,Nguyen Imported One,imp1@fas.com,SITE-HQ,DEPT-ENG-IT,EMPLOYEE\n"
                + "IMP-002,Tran Imported Two,imp2@fas.com,SITE-HQ,DEPT-ENG-IT,\n";
        HttpResponse<String> okResp = postMultipart("/api/v1/admin/employees/import", "good.csv", goodCsv, hrJwt);
        assertThat(okResp.statusCode()).isEqualTo(201);
        JsonNode okBody = objectMapper.readTree(okResp.body());
        assertThat(okBody.get("importedCount").asInt()).isEqualTo(2);

        User imported1 = userRepository.findByEmployeeCode("IMP-001").orElseThrow();
        assertThat(imported1.getPasswordHash()).isNull();
        assertThat(imported1.getEmploymentStatus()).isEqualTo(EmploymentStatus.ACTIVE);
        assertThat(imported1.getBiometricStatus()).isEqualTo(BiometricStatus.NOT_CONSENTED);
        assertThat(auditLogRepository.findAll())
                .anyMatch(a -> "BULK_IMPORT_EMPLOYEES".equals(a.getAction()));

        // 5. Filter employees via new EmployeeSearchCriteria query params
        HttpResponse<String> filtered = get(
                "/api/v1/admin/employees?siteId=" + hq.getId()
                        + "&departmentId=" + eng.getId()
                        + "&employmentStatus=ACTIVE&biometricStatus=NOT_CONSENTED&role=EMPLOYEE&search=IMP-001",
                adminJwt);
        assertThat(filtered.statusCode()).isEqualTo(200);
        JsonNode content = objectMapper.readTree(filtered.body()).get("content");
        assertThat(content.size()).isEqualTo(1);
        assertThat(content.get(0).get("employeeCode").asText()).isEqualTo("IMP-001");
    }

    private User createUser(String code, String email, Role role, Site site, Department dept) {
        return userRepository.save(User.builder()
                .employeeCode(code)
                .fullName(code + " Name")
                .email(email)
                .passwordHash(passwordEncoder.encode(RAW_PASSWORD))
                .role(role)
                .status(EmployeeStatus.ACTIVE)
                .employmentStatus(EmploymentStatus.ACTIVE)
                .biometricStatus(BiometricStatus.NOT_CONSENTED)
                .site(site)
                .departmentRef(dept)
                .tokenVersion(1)
                .build());
    }

    private String loginAndGetAccessToken(String identifier) throws Exception {
        String json = objectMapper.writeValueAsString(new LoginRequest(identifier, RAW_PASSWORD));
        HttpRequest req = HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/api/v1/auth/login"))
                .header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(json))
                .build();
        HttpResponse<String> resp = httpClient.send(req, HttpResponse.BodyHandlers.ofString());
        assertThat(resp.statusCode()).isEqualTo(200);
        return objectMapper.readTree(resp.body()).get("accessToken").asText();
    }

    private HttpResponse<String> get(String path, String jwt) throws Exception {
        HttpRequest req = HttpRequest.newBuilder(URI.create("http://localhost:" + port + path))
                .header("Authorization", "Bearer " + jwt)
                .GET()
                .build();
        return httpClient.send(req, HttpResponse.BodyHandlers.ofString());
    }

    private HttpResponse<byte[]> getBytes(String path, String jwt) throws Exception {
        HttpRequest req = HttpRequest.newBuilder(URI.create("http://localhost:" + port + path))
                .header("Authorization", "Bearer " + jwt)
                .GET()
                .build();
        return httpClient.send(req, HttpResponse.BodyHandlers.ofByteArray());
    }

    private HttpResponse<String> postMultipart(String path, String filename, String csvContent, String jwt)
            throws Exception {
        String boundary = "----FasImportBoundary" + UUID.randomUUID();
        String body = "--" + boundary + "\r\n"
                + "Content-Disposition: form-data; name=\"file\"; filename=\"" + filename + "\"\r\n"
                + "Content-Type: text/csv\r\n\r\n"
                + csvContent + "\r\n"
                + "--" + boundary + "--\r\n";

        HttpRequest req = HttpRequest.newBuilder(URI.create("http://localhost:" + port + path))
                .header("Authorization", "Bearer " + jwt)
                .header("Content-Type", "multipart/form-data; boundary=" + boundary)
                .POST(HttpRequest.BodyPublishers.ofString(body, StandardCharsets.UTF_8))
                .build();
        return httpClient.send(req, HttpResponse.BodyHandlers.ofString());
    }
}
