package com.fas.integration;

import com.fas.data.entity.AttendanceLog;
import com.fas.data.entity.ExcuseRequest;
import com.fas.data.entity.Kiosk;
import com.fas.data.entity.User;
import com.fas.data.enums.AttendanceStatus;
import com.fas.data.enums.EmployeeStatus;
import com.fas.data.enums.ExcuseRequestStatus;
import com.fas.data.enums.PunchType;
import com.fas.data.enums.Role;
import com.fas.data.enums.VerificationMethod;
import com.fas.data.repository.AttendanceLogRepository;
import com.fas.data.repository.ExcuseRequestRepository;
import com.fas.data.repository.KioskRepository;
import com.fas.data.repository.UserRepository;
import org.flywaydb.core.Flyway;
import org.flywaydb.core.api.MigrationVersion;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.data.domain.PageRequest;
import org.springframework.jdbc.core.JdbcTemplate;

import javax.sql.DataSource;
import java.sql.Connection;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * TST-BE-024: Kiểm thử Migration V3 & Chỉ mục Tra cứu trên PostgreSQL 16.
 * Covers: DATA-BE-017, DATA-BE-018, DATA-BE-019, DATA-BE-020.
 * Realizes: DTD-BE-008, DTD-BE-009, DTD-BE-010, DTD-BE-011.
 */
class ExcuseRequestMigrationIT extends AbstractPostgresIT {

    private static final String[] MIGRATION_LOCATIONS = {
            "classpath:db/migration",
            "classpath:db/postgresql"
    };
    private static final List<String> EXPECTED_INDEXES = List.of(
            "idx_excuse_user_status",
            "idx_excuse_status_created",
            "idx_audit_actor",
            "idx_audit_action",
            "idx_enrollment_consent",
            "idx_kiosks_active_ping"
    );

    @Autowired
    private Flyway flyway;

    @Autowired
    private DataSource dataSource;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private KioskRepository kioskRepository;

    @Autowired
    private AttendanceLogRepository attendanceLogRepository;

    @Autowired
    private ExcuseRequestRepository excuseRequestRepository;

    @Test
    @DisplayName("TST-BE-024: Flyway áp dụng V3 trên PostgreSQL 16")
    void v3MigrationIsApplied() {
        assertThat(flyway.info().current()).isNotNull();
        assertThat(flyway.info().current().getVersion())
                .isGreaterThanOrEqualTo(MigrationVersion.fromVersion("3"));
    }

    @Test
    @DisplayName("TST-BE-024: Bảng excuse_requests có đủ cột theo DTD-BE-009")
    void excuseRequestTableHasExpectedColumns() {
        List<String> columns = jdbcTemplate.queryForList(
                "SELECT column_name FROM information_schema.columns "
                        + "WHERE table_schema = 'public' AND table_name = 'excuse_requests'",
                String.class);

        assertThat(columns).contains(
                "id", "user_id", "attendance_log_id", "reason", "requested_punch_timestamp", "status",
                "decided_by", "decided_at", "rejection_reason", "created_at", "updated_at");
    }

    @Test
    @DisplayName("TST-BE-024: Sáu chỉ mục tra cứu mới tồn tại sau migration")
    void lookupIndexesExist() {
        List<String> indexes = jdbcTemplate.queryForList(
                "SELECT indexname FROM pg_indexes WHERE schemaname = 'public'",
                String.class);

        assertThat(indexes).containsAll(EXPECTED_INDEXES);
    }

    @Test
    @DisplayName("TST-BE-024: Bảng kiosks không lưu Secret Token dạng văn bản rõ")
    void kioskTableStoresOnlyHashedSecret() {
        List<String> columns = jdbcTemplate.queryForList(
                "SELECT column_name FROM information_schema.columns "
                        + "WHERE table_schema = 'public' AND table_name = 'kiosks'",
                String.class);

        assertThat(columns).contains("secret_token_hash", "is_active", "last_ping_at");
        assertThat(columns).doesNotContain("secret_token", "token", "secret_token_plain");
    }

    @Test
    @DisplayName("TST-BE-024: Khoá ngoại tới users được thực thi và bản ghi hợp lệ được chấp nhận")
    void foreignKeyIsEnforcedAndValidRowsAccepted() {
        jdbcTemplate.execute("INSERT INTO users (id, employee_code, full_name, email, password_hash) "
                + "VALUES (1, 'EMP-C-01', 'Nhân sự C', 'c@fas.local', 'hash')");

        assertThatThrownBy(() -> jdbcTemplate.execute(
                "INSERT INTO excuse_requests (user_id, reason) VALUES (999, 'Lý do')"))
                .isInstanceOf(DataIntegrityViolationException.class)
                .hasMessageContaining("foreign key constraint");

        jdbcTemplate.execute("INSERT INTO excuse_requests (user_id, reason) VALUES (1, 'Quên chấm công')");
        jdbcTemplate.execute("INSERT INTO excuse_requests (user_id, reason, status) "
                + "VALUES (1, 'Đi muộn do kẹt xe', 'APPROVED')");
        Long count = jdbcTemplate.queryForObject("SELECT COUNT(*) FROM excuse_requests", Long.class);
        assertThat(count).isEqualTo(2L);

        String defaultVal = jdbcTemplate.queryForObject(
                "SELECT column_default FROM information_schema.columns "
                        + "WHERE table_schema = 'public' AND table_name = 'excuse_requests' "
                        + "AND column_name = 'status'",
                String.class);
        assertThat(defaultVal).containsIgnoringCase("PENDING");
    }

    @Test
    @DisplayName("TST-BE-024: Bản ghi cũ được bảo toàn khi nâng cấp lên V3..V15")
    void existingDataSurvivesUpgrade() throws SQLException {
        String schema = "mig_v3_upgrade";
        jdbcTemplate.execute("DROP SCHEMA IF EXISTS " + schema + " CASCADE");
        jdbcTemplate.execute("CREATE SCHEMA " + schema);
        try {
            migrateSchemaTo(schema, "2");

            executeInSchema(schema,
                    "INSERT INTO users (id, employee_code, full_name, email, password_hash) "
                            + "VALUES (10, 'EMP-UP-10', 'Nhân sự nâng cấp', 'upgrade@fas.local', 'hash')");
            executeInSchema(schema,
                    "INSERT INTO kiosks (id, location_name, secret_token_hash) "
                            + "VALUES ('KIOSK-UP-01', 'Sảnh A', 'bcrypt-hash')");
            executeInSchema(schema,
                    "INSERT INTO attendance_logs (user_id, punch_timestamp, punch_type, verification_method, kiosk_id) "
                            + "VALUES (10, CURRENT_TIMESTAMP, 'CHECK_IN', 'VERIFICATION_FACE', 'KIOSK-UP-01')");

            migrateSchemaTo(schema, null);

            assertThat(queryLongInSchema(schema, "SELECT COUNT(*) FROM users")).isEqualTo(1L);
            assertThat(queryLongInSchema(schema, "SELECT COUNT(*) FROM attendance_logs")).isEqualTo(1L);
            assertThat(queryLongInSchema(schema, "SELECT COUNT(*) FROM excuse_requests")).isEqualTo(0L);
        } finally {
            jdbcTemplate.execute("DROP SCHEMA IF EXISTS " + schema + " CASCADE");
        }
    }

    @Test
    @DisplayName("TST-BE-024: Thực thể ExcuseRequest lưu, mặc định PENDING và tra cứu được")
    void entityRoundTripDefaultsToPending() {
        User employee = userRepository.saveAndFlush(User.builder()
                .employeeCode("EMP-EXC-01")
                .fullName("Nhân sự đơn")
                .email("excuse@fas.local")
                .passwordHash("$2a$12$hash")
                .role(Role.EMPLOYEE)
                .status(EmployeeStatus.ACTIVE)
                .build());

        Kiosk kiosk = kioskRepository.saveAndFlush(Kiosk.builder()
                .id("KIOSK-T3-01")
                .locationName("Sảnh kiểm thử")
                .secretTokenHash("bcrypt-hash")
                .build());

        AttendanceLog log = attendanceLogRepository.saveAndFlush(AttendanceLog.builder()
                .user(employee)
                .punchTimestamp(Instant.now())
                .punchType(PunchType.CHECK_IN)
                .verificationMethod(VerificationMethod.VERIFICATION_FACE)
                .kiosk(kiosk)
                .status(AttendanceStatus.ON_TIME)
                .build());

        ExcuseRequest saved = excuseRequestRepository.saveAndFlush(ExcuseRequest.builder()
                .user(employee)
                .attendanceLog(log)
                .reason("Máy quét lỗi, đã chấm nhưng không ghi nhận")
                .requestedPunchTimestamp(Timestamp.from(Instant.now()).toInstant())
                .build());

        assertThat(saved.getStatus()).isEqualTo(ExcuseRequestStatus.PENDING);
        assertThat(saved.getDecidedAt()).isNull();
        assertThat(saved.getCreatedAt()).isNotNull();

        assertThat(excuseRequestRepository.findByUserId(employee.getId(), PageRequest.of(0, 10)).getTotalElements())
                .isEqualTo(1);
        assertThat(excuseRequestRepository.findByStatus(ExcuseRequestStatus.PENDING, PageRequest.of(0, 10))
                .getTotalElements()).isEqualTo(1);
        assertThat(excuseRequestRepository
                .findByAttendanceLogIdAndStatus(log.getId(), ExcuseRequestStatus.PENDING)).isPresent();
    }

    private void migrateSchemaTo(String schema, String targetVersion) {
        var configuration = Flyway.configure()
                .dataSource(dataSource)
                .defaultSchema(schema)
                .schemas(schema)
                .initSql("SET search_path TO " + schema + ", public")
                .locations(MIGRATION_LOCATIONS);
        if (targetVersion != null) {
            configuration.target(MigrationVersion.fromVersion(targetVersion));
        }
        configuration.load().migrate();
    }

    private void executeInSchema(String schema, String sql) throws SQLException {
        try (Connection connection = dataSource.getConnection();
             Statement statement = connection.createStatement()) {
            statement.execute("SET search_path TO " + schema + ", public");
            statement.execute(sql);
        }
    }

    private long queryLongInSchema(String schema, String sql) throws SQLException {
        try (Connection connection = dataSource.getConnection();
             Statement statement = connection.createStatement()) {
            statement.execute("SET search_path TO " + schema + ", public");
            try (ResultSet resultSet = statement.executeQuery(sql)) {
                assertThat(resultSet.next()).isTrue();
                return resultSet.getLong(1);
            }
        }
    }
}
