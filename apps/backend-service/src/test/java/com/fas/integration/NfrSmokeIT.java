package com.fas.integration;

import com.fas.BackendServiceApplication;
import com.fas.api.dto.request.KioskPunchRequest;
import com.fas.data.crypto.BiometricCryptoService;
import com.fas.data.entity.AttendanceLog;
import com.fas.data.entity.AuditLog;
import com.fas.data.entity.BiometricTemplate;
import com.fas.data.entity.Kiosk;
import com.fas.data.entity.Site;
import com.fas.data.entity.User;
import com.fas.data.enums.AttendanceStatus;
import com.fas.data.enums.EmployeeStatus;
import com.fas.data.enums.PoseType;
import com.fas.data.enums.PunchType;
import com.fas.data.enums.Role;
import com.fas.data.enums.VerificationMethod;
import com.fas.data.repository.AttendanceLogRepository;
import com.fas.data.repository.AuditLogRepository;
import com.fas.data.repository.BiometricTemplateRepository;
import com.fas.data.repository.KioskRepository;
import com.fas.data.repository.SiteRepository;
import com.fas.data.repository.UserRepository;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.testcontainers.containers.Container.ExecResult;

import java.math.BigDecimal;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.Statement;
import java.time.Duration;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.within;

/**
 * NFR smoke integration tests against PostgreSQL 16:
 * NFR-13 (50 concurrent kiosk punches without pool exhaustion or deadlock)
 * and NFR-14 (pg_dump / psql restore preserving encrypted biometric templates and audit logs).
 */
@SpringBootTest(
        classes = BackendServiceApplication.class,
        webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class NfrSmokeIT extends AbstractPostgresIT {

    private static final String KIOSK_ID = "KSK-NFR-01";
    private static final String KIOSK_SECRET = "nfr-smoke-kiosk-secret";
    private static final String BACKUP_FILE = "/tmp/fas_backup.sql";
    private static final String RESTORE_DB = "fas_restore_test";

    @LocalServerPort
    private int port;

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private SiteRepository siteRepository;

    @Autowired
    private KioskRepository kioskRepository;

    @Autowired
    private AttendanceLogRepository attendanceLogRepository;

    @Autowired
    private BiometricTemplateRepository biometricTemplateRepository;

    @Autowired
    private AuditLogRepository auditLogRepository;

    @Autowired
    private BiometricCryptoService biometricCryptoService;

    @Autowired
    private PasswordEncoder passwordEncoder;

    @Autowired
    private ObjectMapper objectMapper;

    private final HttpClient httpClient = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(10))
            .build();

    @Test
    @DisplayName("NFR-13: 50 concurrent kiosk punches succeed without pool exhaustion or deadlock")
    void nfr13_fiftyConcurrentKioskPunches_succeedWithoutPoolExhaustionOrDeadlock() throws Exception {
        Site hqSite = siteRepository.findBySiteCode("SITE-HQ").orElseThrow();
        kioskRepository.save(Kiosk.builder()
                .id(KIOSK_ID)
                .site(hqSite)
                .locationName("NFR Smoke Kiosk HQ")
                .secretTokenHash(passwordEncoder.encode(KIOSK_SECRET))
                .isActive(true)
                .build());

        int employeeCount = 50;
        List<User> employees = new ArrayList<>(employeeCount);
        for (int i = 1; i <= employeeCount; i++) {
            String code = String.format("EMP-NFR-%02d", i);
            employees.add(userRepository.save(User.builder()
                    .employeeCode(code)
                    .fullName("NFR Employee " + i)
                    .email(String.format("nfr.%02d@company.vn", i))
                    .passwordHash("$2a$10$abcdefghijklmnopqrstuvwxyz1234567890")
                    .role(Role.EMPLOYEE)
                    .status(EmployeeStatus.ACTIVE)
                    .department("Engineering")
                    .build()));
        }

        OffsetDateTime punchTime = OffsetDateTime.parse("2026-10-12T08:05:00+07:00");
        URI punchUri = URI.create("http://localhost:" + port + "/api/v1/kiosk/punch");

        ExecutorService executor = Executors.newFixedThreadPool(employeeCount);
        CountDownLatch readyLatch = new CountDownLatch(employeeCount);
        CountDownLatch startLatch = new CountDownLatch(1);
        List<Future<Integer>> futures = new ArrayList<>(employeeCount);

        try {
            for (User employee : employees) {
                KioskPunchRequest payload = new KioskPunchRequest(
                        employee.getId(),
                        punchTime,
                        "VERIFICATION_FACE",
                        BigDecimal.valueOf(0.95));
                String jsonBody = objectMapper.writeValueAsString(payload);

                futures.add(executor.submit(() -> {
                    HttpRequest request = HttpRequest.newBuilder()
                            .uri(punchUri)
                            .timeout(Duration.ofSeconds(15))
                            .header("Content-Type", "application/json")
                            .header("X-Kiosk-Id", KIOSK_ID)
                            .header("X-Kiosk-Secret", KIOSK_SECRET)
                            .POST(HttpRequest.BodyPublishers.ofString(jsonBody))
                            .build();
                    readyLatch.countDown();
                    startLatch.await(15, TimeUnit.SECONDS);
                    HttpResponse<String> response = httpClient.send(request, HttpResponse.BodyHandlers.ofString());
                    if (response.statusCode() != 200) {
                        throw new AssertionError("Unexpected status " + response.statusCode()
                                + " for user " + employee.getEmployeeCode() + ": " + response.body());
                    }
                    return response.statusCode();
                }));
            }

            assertThat(readyLatch.await(15, TimeUnit.SECONDS)).isTrue();
            startLatch.countDown();

            List<Integer> statuses = new ArrayList<>(employeeCount);
            for (Future<Integer> future : futures) {
                statuses.add(future.get(30, TimeUnit.SECONDS));
            }

            assertThat(statuses).hasSize(employeeCount).containsOnly(200);
            assertThat(attendanceLogRepository.count()).isEqualTo(employeeCount);
        } finally {
            executor.shutdownNow();
        }
    }

    @Test
    @DisplayName("NFR-14: pg_dump and psql restore preserve encrypted biometric templates and audit logs")
    void nfr14_postgresDumpAndRestore_preservesEncryptedBiometricTemplatesAndAuditLogs() throws Exception {
        User employee = userRepository.save(User.builder()
                .employeeCode("EMP-NFR-BACKUP-01")
                .fullName("NFR Backup Employee")
                .email("nfr.backup@company.vn")
                .passwordHash("$2a$10$abcdefghijklmnopqrstuvwxyz1234567890")
                .role(Role.EMPLOYEE)
                .status(EmployeeStatus.ACTIVE)
                .department("Engineering")
                .build());

        float[] originalVector = new float[BiometricCryptoService.VECTOR_DIMENSION];
        for (int i = 0; i < originalVector.length; i++) {
            originalVector[i] = (i - 256) * 0.001f;
        }

        BiometricCryptoService.EncryptedVector encrypted = biometricCryptoService.encryptVector(
                originalVector, employee.getId(), PoseType.FRONTAL);

        BiometricTemplate template = biometricTemplateRepository.save(BiometricTemplate.builder()
                .user(employee)
                .encryptedVector(encrypted.cipherText())
                .encryptionIv(encrypted.iv())
                .encryptionNonce(encrypted.iv())
                .keyVersion(encrypted.keyVersion())
                .poseType(PoseType.FRONTAL)
                .algorithm("ARCFACE_512D")
                .isActive(true)
                .build());

        attendanceLogRepository.save(AttendanceLog.builder()
                .user(employee)
                .punchTimestamp(Instant.parse("2026-10-12T01:00:00Z"))
                .punchType(PunchType.CHECK_IN)
                .verificationMethod(VerificationMethod.VERIFICATION_FACE)
                .confidenceScore(BigDecimal.valueOf(0.95))
                .status(AttendanceStatus.ON_TIME)
                .build());

        auditLogRepository.save(AuditLog.builder()
                .actor(employee)
                .actorEmail(employee.getEmail())
                .action("BIOMETRIC_ENROLLED")
                .entityType("BIOMETRIC_TEMPLATE")
                .entityId(String.valueOf(template.getId()))
                .afterState("{\"pose\":\"FRONTAL\"}")
                .build());

        String dbUser = POSTGRES.getUsername();
        String dbPass = POSTGRES.getPassword();
        String dbName = POSTGRES.getDatabaseName();

        try {
            ExecResult dumpResult = POSTGRES.execInContainer(
                    "pg_dump", "-U", dbUser, "-d", dbName, "-f", BACKUP_FILE);
            assertThat(dumpResult.getExitCode())
                    .withFailMessage("pg_dump failed: %s", dumpResult.getStderr())
                    .isZero();

            ExecResult dropDbResult = POSTGRES.execInContainer(
                    "psql", "-U", dbUser, "-d", "postgres", "-c",
                    "DROP DATABASE IF EXISTS " + RESTORE_DB + ";");
            assertThat(dropDbResult.getExitCode())
                    .withFailMessage("DROP DATABASE failed: %s", dropDbResult.getStderr())
                    .isZero();

            ExecResult createDbResult = POSTGRES.execInContainer(
                    "psql", "-U", dbUser, "-d", "postgres", "-c",
                    "CREATE DATABASE " + RESTORE_DB + ";");
            assertThat(createDbResult.getExitCode())
                    .withFailMessage("CREATE DATABASE failed: %s", createDbResult.getStderr())
                    .isZero();

            ExecResult restoreResult = POSTGRES.execInContainer(
                    "psql", "-U", dbUser, "-d", RESTORE_DB, "-f", BACKUP_FILE);
            assertThat(restoreResult.getExitCode())
                    .withFailMessage("psql restore failed: %s", restoreResult.getStderr())
                    .isZero();

            String restoreJdbcUrl = POSTGRES.getJdbcUrl().replace("/" + dbName, "/" + RESTORE_DB);
            try (Connection conn = DriverManager.getConnection(restoreJdbcUrl, dbUser, dbPass)) {
                assertThat(queryCount(conn, "biometric_templates")).isEqualTo(1L);
                assertThat(queryCount(conn, "attendance_logs")).isEqualTo(1L);
                assertThat(queryCount(conn, "audit_logs")).isEqualTo(1L);

                try (PreparedStatement ps = conn.prepareStatement(
                        "SELECT user_id, encrypted_vector, encryption_nonce, key_version, pose_type "
                                + "FROM biometric_templates");
                     ResultSet rs = ps.executeQuery()) {
                    assertThat(rs.next()).isTrue();
                    long restoredUserId = rs.getLong("user_id");
                    byte[] restoredCipherText = rs.getBytes("encrypted_vector");
                    byte[] restoredNonce = rs.getBytes("encryption_nonce");
                    short restoredKeyVersion = rs.getShort("key_version");
                    PoseType restoredPoseType = PoseType.valueOf(rs.getString("pose_type"));

                    float[] restoredVector = biometricCryptoService.decryptVector(
                            restoredCipherText,
                            restoredNonce,
                            restoredUserId,
                            restoredPoseType,
                            restoredKeyVersion);

                    assertThat(restoredVector).hasSize(BiometricCryptoService.VECTOR_DIMENSION);
                    for (int i = 0; i < originalVector.length; i++) {
                        assertThat(restoredVector[i]).isCloseTo(originalVector[i], within(1e-5f));
                    }
                }
            }
        } finally {
            POSTGRES.execInContainer(
                    "psql", "-U", dbUser, "-d", "postgres", "-c",
                    "DROP DATABASE IF EXISTS " + RESTORE_DB + ";");
            POSTGRES.execInContainer("rm", "-f", BACKUP_FILE);
        }
    }

    private static long queryCount(Connection conn, String tableName) throws Exception {
        try (Statement stmt = conn.createStatement();
             ResultSet rs = stmt.executeQuery("SELECT COUNT(*) FROM " + tableName)) {
            assertThat(rs.next()).isTrue();
            return rs.getLong(1);
        }
    }
}
