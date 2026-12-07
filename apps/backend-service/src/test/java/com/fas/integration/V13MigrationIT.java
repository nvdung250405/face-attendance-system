package com.fas.integration;

import com.fas.data.entity.BiometricTemplate;
import com.fas.data.entity.DataSubjectRequest;
import com.fas.data.entity.Department;
import com.fas.data.entity.EnrollmentSession;
import com.fas.data.entity.Holiday;
import com.fas.data.entity.Kiosk;
import com.fas.data.entity.LeaveRecord;
import com.fas.data.entity.OfflineSyncConflict;
import com.fas.data.entity.PayrollPeriod;
import com.fas.data.entity.Site;
import com.fas.data.entity.User;
import com.fas.data.enums.CaptureSource;
import com.fas.data.enums.DataSubjectRequestStatus;
import com.fas.data.enums.DataSubjectRequestType;
import com.fas.data.enums.EmployeeStatus;
import com.fas.data.enums.EmploymentStatus;
import com.fas.data.enums.LeaveStatus;
import com.fas.data.enums.OfflineSyncConflictStatus;
import com.fas.data.enums.PoseType;
import com.fas.data.enums.Role;
import com.fas.data.repository.BiometricTemplateRepository;
import com.fas.data.repository.DataSubjectRequestRepository;
import com.fas.data.repository.DepartmentRepository;
import com.fas.data.repository.EnrollmentSessionRepository;
import com.fas.data.repository.HolidayRepository;
import com.fas.data.repository.KioskRepository;
import com.fas.data.repository.LeaveRecordRepository;
import com.fas.data.repository.OfflineSyncConflictRepository;
import com.fas.data.repository.PayrollPeriodRepository;
import com.fas.data.repository.SiteRepository;
import com.fas.data.repository.UserRepository;
import org.flywaydb.core.Flyway;
import org.flywaydb.core.api.MigrationVersion;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.support.TransactionTemplate;

import javax.sql.DataSource;
import java.sql.Connection;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.time.Instant;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * Verifies Flyway V13 schema migration on PostgreSQL 16 and Wave 1 entity/repository contracts.
 */
class V13MigrationIT extends AbstractPostgresIT {

    private static final String[] MIGRATION_LOCATIONS = {
            "classpath:db/migration",
            "classpath:db/postgresql"
    };

    @Autowired
    private Flyway flyway;

    @Autowired
    private DataSource dataSource;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @Autowired
    private TransactionTemplate transactionTemplate;

    @Autowired
    private SiteRepository siteRepository;

    @Autowired
    private DepartmentRepository departmentRepository;

    @Autowired
    private HolidayRepository holidayRepository;

    @Autowired
    private LeaveRecordRepository leaveRecordRepository;

    @Autowired
    private OfflineSyncConflictRepository offlineSyncConflictRepository;

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private KioskRepository kioskRepository;

    @Autowired
    private BiometricTemplateRepository biometricTemplateRepository;

    @Autowired
    private EnrollmentSessionRepository enrollmentSessionRepository;

    @Autowired
    private PayrollPeriodRepository payrollPeriodRepository;

    @Autowired
    private DataSubjectRequestRepository dataSubjectRequestRepository;

    @Test
    @DisplayName("Wave1: Flyway migrated cleanly through V13 on PostgreSQL 16")
    void v13MigrationIsApplied() {
        assertThat(flyway.info().current()).isNotNull();
        assertThat(flyway.info().current().getVersion())
                .isGreaterThanOrEqualTo(MigrationVersion.fromVersion("13"));
    }

    @Test
    @DisplayName("Wave1: Standalone V1..V15 migration seeds SITE-HQ, backfills data, and enforces constraints")
    void standaloneMigrationBackfillsAndEnforcesConstraints() throws SQLException {
        String schema = "mig_v13_standalone";
        jdbcTemplate.execute("DROP SCHEMA IF EXISTS " + schema + " CASCADE");
        jdbcTemplate.execute("CREATE SCHEMA " + schema);
        try {
            Flyway.configure()
                    .dataSource(dataSource)
                    .defaultSchema(schema)
                    .schemas(schema)
                    .initSql("SET search_path TO " + schema + ", public")
                    .locations(MIGRATION_LOCATIONS)
                    .target(MigrationVersion.fromVersion("12"))
                    .load()
                    .migrate();

            try (Connection conn = dataSource.getConnection();
                 Statement stmt = conn.createStatement()) {
                stmt.execute("SET search_path TO " + schema + ", public");
                stmt.execute("INSERT INTO users (employee_code, full_name, email, password_hash, role, status) "
                        + "VALUES ('EMP-PRE', 'Pre User', 'pre@fas.com', 'hash', 'EMPLOYEE', 'PENDING_CONSENT')");
                stmt.execute("INSERT INTO users (employee_code, full_name, email, password_hash, role, status) "
                        + "VALUES ('EMP-TERM', 'Term User', 'term@fas.com', 'hash', 'EMPLOYEE', 'TERMINATED')");
                stmt.execute("INSERT INTO kiosks (id, location_name, secret_token_hash) "
                        + "VALUES ('KIOSK-PRE', 'Gate 1', 'secret')");
                stmt.execute("INSERT INTO biometric_templates (user_id, encrypted_vector, encryption_iv, pose_type) "
                        + "VALUES (1, decode('0102', 'hex'), decode('0102030405060708090A0B0C', 'hex'), 'FRONTAL')");
                stmt.execute("INSERT INTO data_subject_requests (user_id, request_type, detail, response) "
                        + "VALUES (1, 'ACCESS', 'Need export', 'Approved')");
            }

            Flyway.configure()
                    .dataSource(dataSource)
                    .defaultSchema(schema)
                    .schemas(schema)
                    .initSql("SET search_path TO " + schema + ", public")
                    .locations(MIGRATION_LOCATIONS)
                    .load()
                    .migrate();

            List<String> tables = jdbcTemplate.queryForList(
                    "SELECT table_name FROM information_schema.tables WHERE table_schema = ?",
                    String.class,
                    schema);
            assertThat(tables).contains(
                    "sites",
                    "departments",
                    "user_allowed_sites",
                    "holidays",
                    "leave_records",
                    "offline_sync_conflicts");

            try (Connection conn = dataSource.getConnection();
                 Statement stmt = conn.createStatement()) {
                stmt.execute("SET search_path TO " + schema + ", public");

                try (ResultSet rs = stmt.executeQuery(
                        "SELECT site_code, timezone FROM sites WHERE site_code = 'SITE-HQ'")) {
                    assertThat(rs.next()).isTrue();
                    assertThat(rs.getString("timezone")).isEqualTo("Asia/Ho_Chi_Minh");
                }

                try (ResultSet rs = stmt.executeQuery(
                        "SELECT employment_status, biometric_status, site_id "
                                + "FROM users WHERE employee_code = 'EMP-PRE'")) {
                    assertThat(rs.next()).isTrue();
                    assertThat(rs.getString("employment_status")).isEqualTo("ACTIVE");
                    assertThat(rs.getString("biometric_status")).isEqualTo("NOT_CONSENTED");
                    assertThat(rs.getLong("site_id")).isPositive();
                }

                try (ResultSet rs = stmt.executeQuery(
                        "SELECT employment_status FROM users WHERE employee_code = 'EMP-TERM'")) {
                    assertThat(rs.next()).isTrue();
                    assertThat(rs.getString("employment_status")).isEqualTo("TERMINATED");
                }

                try (ResultSet rs = stmt.executeQuery("SELECT NEXTVAL('kiosk_sync_watermark_seq')")) {
                    assertThat(rs.next()).isTrue();
                    assertThat(rs.getLong(1)).isGreaterThanOrEqualTo(1L);
                }

                assertThatThrownBy(() -> stmt.execute(
                        "INSERT INTO leave_records (user_id, leave_type, start_date, end_date, recorded_by) "
                                + "VALUES (1, 'ANNUAL', '2026-06-01', '2026-06-02', 1)"))
                        .isInstanceOf(SQLException.class);

                assertThatThrownBy(() -> stmt.execute(
                        "INSERT INTO leave_records (user_id, leave_type, start_date, end_date, recorded_by) "
                                + "VALUES (1, 'ANNUAL', '2026-06-05', '2026-06-02', 2)"))
                        .isInstanceOf(SQLException.class);

                stmt.execute("INSERT INTO offline_sync_conflicts "
                        + "(kiosk_id, local_record_id, user_id, punch_timestamp, capture_source, failure_code) "
                        + "VALUES ('KIOSK-PRE', 'LOC-1', 1, CURRENT_TIMESTAMP, 'KIOSK_FACE', 'PERIOD_LOCKED')");

                assertThatThrownBy(() -> stmt.execute("INSERT INTO offline_sync_conflicts "
                        + "(kiosk_id, local_record_id, user_id, punch_timestamp, capture_source, failure_code) "
                        + "VALUES ('KIOSK-PRE', 'LOC-1', 1, CURRENT_TIMESTAMP, 'KIOSK_PIN', 'PERIOD_LOCKED')"))
                        .isInstanceOf(SQLException.class);
            }
        } finally {
            jdbcTemplate.execute("DROP SCHEMA IF EXISTS " + schema + " CASCADE");
        }
    }

    @Test
    @DisplayName("Wave1: New repositories, sequence watermark, locks, and scoped deletes work")
    void newEntitiesAndRepositoryQueriesWork() {
        Site site = siteRepository.save(Site.builder()
                .siteCode("SITE-HCM")
                .siteName("Ho Chi Minh Branch")
                .timezone("Asia/Ho_Chi_Minh")
                .build());
        Department dept = departmentRepository.save(Department.builder()
                .departmentCode("DEPT-ENG")
                .departmentName("Engineering")
                .site(site)
                .build());

        User emp = userRepository.save(User.builder()
                .employeeCode("W1-EMP-1")
                .fullName("Employee One")
                .email("w1.emp1@fas.com")
                .passwordHash("hash")
                .role(Role.EMPLOYEE)
                .status(EmployeeStatus.ACTIVE)
                .employmentStatus(EmploymentStatus.ACTIVE)
                .site(site)
                .departmentRef(dept)
                .build());
        User hr = userRepository.save(User.builder()
                .employeeCode("W1-HR-1")
                .fullName("HR Manager")
                .email("w1.hr1@fas.com")
                .passwordHash("hash")
                .role(Role.HR_MANAGER)
                .status(EmployeeStatus.ACTIVE)
                .employmentStatus(EmploymentStatus.ACTIVE)
                .site(site)
                .build());
        Kiosk kiosk = kioskRepository.save(Kiosk.builder()
                .id("KIOSK-W1-01")
                .site(site)
                .locationName("Main Lobby")
                .secretTokenHash("hash")
                .build());

        holidayRepository.save(Holiday.builder()
                .site(null)
                .holidayDate(LocalDate.of(2026, 9, 2))
                .name("National Day")
                .build());
        assertThat(holidayRepository.findActiveForSiteInRange(
                site.getId(), LocalDate.of(2026, 9, 1), LocalDate.of(2026, 9, 3))).hasSize(1);

        leaveRecordRepository.save(LeaveRecord.builder()
                .user(emp)
                .leaveType("ANNUAL")
                .startDate(LocalDate.of(2026, 7, 10))
                .endDate(LocalDate.of(2026, 7, 12))
                .status(LeaveStatus.ACTIVE)
                .recordedBy(hr)
                .build());
        assertThat(leaveRecordRepository.findOverlappingLeaves(
                emp.getId(), LeaveStatus.ACTIVE, LocalDate.of(2026, 7, 11), LocalDate.of(2026, 7, 15))).hasSize(1);

        offlineSyncConflictRepository.save(OfflineSyncConflict.builder()
                .kiosk(kiosk)
                .localRecordId("LOCAL-99")
                .user(emp)
                .punchTimestamp(Instant.now())
                .captureSource(CaptureSource.KIOSK_PIN)
                .failureCode("PIN_LOCKED")
                .status(OfflineSyncConflictStatus.OPEN)
                .build());
        assertThat(offlineSyncConflictRepository.findByKioskIdAndLocalRecordId("KIOSK-W1-01", "LOCAL-99"))
                .isPresent();

        Instant now = Instant.now();
        BiometricTemplate oldInactive = biometricTemplateRepository.save(BiometricTemplate.builder()
                .user(emp)
                .encryptedVector(new byte[]{1, 2, 3})
                .encryptionIv(new byte[]{1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12})
                .poseType(PoseType.FRONTAL)
                .isActive(false)
                .createdAt(now.minus(10, ChronoUnit.DAYS))
                .build());
        BiometricTemplate newerInactive = biometricTemplateRepository.save(BiometricTemplate.builder()
                .user(emp)
                .encryptedVector(new byte[]{4, 5, 6})
                .encryptionIv(new byte[]{1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12})
                .poseType(PoseType.LEFT_TILT)
                .isActive(false)
                .createdAt(now.minus(1, ChronoUnit.DAYS))
                .build());
        Integer deleted = transactionTemplate.execute(status ->
                biometricTemplateRepository.deleteByUserIdAndIsActiveFalseAndCreatedAtLessThanEqual(
                        emp.getId(), now.minus(5, ChronoUnit.DAYS)));
        assertThat(deleted).isEqualTo(1);
        assertThat(biometricTemplateRepository.findById(oldInactive.getId())).isEmpty();
        assertThat(biometricTemplateRepository.findById(newerInactive.getId())).isPresent();

        Long wm1 = biometricTemplateRepository.nextSyncWatermark();
        Long wm2 = biometricTemplateRepository.nextSyncWatermark();
        assertThat(wm2).isGreaterThan(wm1);

        payrollPeriodRepository.save(PayrollPeriod.builder()
                .periodYear(2026)
                .periodMonth(11)
                .build());
        transactionTemplate.executeWithoutResult(status -> {
            assertThat(payrollPeriodRepository.findForShareByPeriodYearAndPeriodMonth(2026, 11)).isPresent();
            assertThat(payrollPeriodRepository.findForUpdateByPeriodYearAndPeriodMonth(2026, 11)).isPresent();
        });

        enrollmentSessionRepository.save(EnrollmentSession.builder()
                .user(emp)
                .otpHash("$2a$12$dummy")
                .otpLookupHash("hmac-lookup-123")
                .consentVersion("v2")
                .consentSignedAt(now)
                .clientIp("127.0.0.1")
                .expiresAt(now.plus(1, ChronoUnit.HOURS))
                .build());
        assertThat(enrollmentSessionRepository.findByOtpLookupHashAndIsUsedFalseAndExpiresAtAfter(
                "hmac-lookup-123", now)).isPresent();

        dataSubjectRequestRepository.save(DataSubjectRequest.builder()
                .user(emp)
                .requestType(DataSubjectRequestType.ERASURE)
                .status(DataSubjectRequestStatus.RECEIVED)
                .description("Erase biometrics")
                .dueAt(now.plus(2, ChronoUnit.HOURS))
                .build());
        assertThat(dataSubjectRequestRepository.findPendingApproachingSla(now.plus(6, ChronoUnit.HOURS)))
                .isNotEmpty();
    }
}
