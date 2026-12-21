package com.fas.integration;

import com.fas.data.entity.User;
import com.fas.data.enums.EmployeeStatus;
import com.fas.data.enums.Role;
import com.fas.data.repository.UserRepository;
import org.flywaydb.core.Flyway;
import org.flywaydb.core.api.MigrationVersion;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;

import javax.sql.DataSource;
import java.sql.Connection;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * TST-BE-022: Kiểm thử Migration V2 & Trạng thái Xác thực trên PostgreSQL 16.
 * TST-BE-039: Kiểm thử Migration V5 Gỡ bỏ Cờ Buộc đổi Mật khẩu.
 * Covers: DATA-BE-016, DATA-BE-012. Realizes: DTD-BE-007, DATA-SYS-016.
 */
class CredentialStateMigrationIT extends AbstractPostgresIT {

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
    private UserRepository userRepository;

    @Test
    @DisplayName("TST-BE-022: Chuỗi migration đã áp dụng V2 và V5 trên PostgreSQL 16")
    void credentialMigrationsAreApplied() {
        List<String> applied = Arrays.stream(flyway.info().applied())
                .map(info -> info.getVersion().getVersion())
                .toList();

        assertThat(applied).contains("1", "2", "5");
        assertThat(flyway.info().current()).isNotNull();
        assertThat(flyway.info().current().getVersion()).isGreaterThanOrEqualTo(MigrationVersion.fromVersion("5"));
    }

    @Test
    @DisplayName("TST-BE-039: Migration V5 gỡ cột must_change_password và bảo toàn bản ghi cũ")
    void v5RemovesForcedPasswordChangeColumn() throws SQLException {
        String schema = "mig_v5_drop";
        recreateSchema(schema);
        try {
            migrateSchemaTo(schema, "4");
            executeInSchema(schema,
                    "INSERT INTO users (id, employee_code, full_name, email, password_hash, pin_hash) "
                            + "VALUES (30, 'EMP-V5-30', 'Nhân sự V5', 'v5@fas.local', 'hash-mat-khau', 'hash-pin')");

            assertThat(userColumns(schema))
                    .as("Trước V5, cột cờ buộc đổi mật khẩu vẫn tồn tại do V2 tạo")
                    .contains("must_change_password");

            migrateSchemaTo(schema, null);

            assertThat(userColumns(schema))
                    .as("Lược đồ sau cùng không còn cờ buộc đổi mật khẩu")
                    .doesNotContain("must_change_password");
            assertThat(queryLongInSchema(schema, "SELECT COUNT(*) FROM users")).isEqualTo(1L);
            assertThat(queryStringInSchema(schema,
                    "SELECT password_hash FROM users WHERE employee_code = 'EMP-V5-30'"))
                    .isEqualTo("hash-mat-khau");
            assertThat(queryStringInSchema(schema,
                    "SELECT pin_hash FROM users WHERE employee_code = 'EMP-V5-30'"))
                    .isEqualTo("hash-pin");
        } finally {
            dropSchema(schema);
        }
    }

    @Test
    @DisplayName("TST-BE-022: Bản ghi cũ được bảo toàn khi nâng cấp từ V1 lên lược đồ hiện hành")
    void legacyRowsSurviveFullUpgrade() throws SQLException {
        String schema = "mig_credential_upgrade";
        recreateSchema(schema);
        try {
            migrateSchemaTo(schema, "1");
            executeInSchema(schema,
                    "INSERT INTO users (id, employee_code, full_name, email, password_hash, pin_hash) "
                            + "VALUES (31, 'EMP-CU-31', 'Nhân sự cũ', 'cu@fas.local', 'hash-cu', 'pin-cu')");

            migrateSchemaTo(schema, null);

            assertThat(queryLongInSchema(schema, "SELECT COUNT(*) FROM users")).isEqualTo(1L);
            assertThat(queryStringInSchema(schema,
                    "SELECT password_hash FROM users WHERE employee_code = 'EMP-CU-31'"))
                    .isEqualTo("hash-cu");
            assertThat(queryStringInSchema(schema,
                    "SELECT email FROM users WHERE employee_code = 'EMP-CU-31'"))
                    .isEqualTo("cu@fas.local");
        } finally {
            dropSchema(schema);
        }
    }

    @Test
    @DisplayName("TST-BE-022: Thực thể User lưu mật khẩu băm, PIN băm và mốc khóa PIN")
    void entityPersistsCredentialState() {
        Instant lockedUntil = Instant.now().plus(15, ChronoUnit.MINUTES).truncatedTo(ChronoUnit.MICROS);

        User created = userRepository.saveAndFlush(User.builder()
                .employeeCode("EMP-CRED-01")
                .fullName("Nhân sự xác thực")
                .email("credential@fas.local")
                .passwordHash("$2a$12$matkhau")
                .pinHash("$2a$12$pin")
                .pinLockedUntil(lockedUntil)
                .role(Role.EMPLOYEE)
                .status(EmployeeStatus.ACTIVE)
                .build());

        assertThat(userRepository.findById(created.getId()))
                .get()
                .satisfies(stored -> {
                    assertThat(stored.getPasswordHash()).isEqualTo("$2a$12$matkhau");
                    assertThat(stored.getPinHash()).isEqualTo("$2a$12$pin");
                    assertThat(stored.getPinLockedUntil()).isEqualTo(lockedUntil);
                });
    }

    private void recreateSchema(String schema) {
        jdbcTemplate.execute("DROP SCHEMA IF EXISTS " + schema + " CASCADE");
        jdbcTemplate.execute("CREATE SCHEMA " + schema);
    }

    private void dropSchema(String schema) {
        jdbcTemplate.execute("DROP SCHEMA IF EXISTS " + schema + " CASCADE");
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

    private List<String> userColumns(String schema) throws SQLException {
        return queryStringsInSchema(schema,
                "SELECT column_name FROM information_schema.columns "
                        + "WHERE table_schema = '" + schema + "' AND table_name = 'users'");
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

    private String queryStringInSchema(String schema, String sql) throws SQLException {
        try (Connection connection = dataSource.getConnection();
             Statement statement = connection.createStatement()) {
            statement.execute("SET search_path TO " + schema + ", public");
            try (ResultSet resultSet = statement.executeQuery(sql)) {
                assertThat(resultSet.next()).isTrue();
                return resultSet.getString(1);
            }
        }
    }

    private List<String> queryStringsInSchema(String schema, String sql) throws SQLException {
        List<String> values = new ArrayList<>();
        try (Connection connection = dataSource.getConnection();
             Statement statement = connection.createStatement()) {
            statement.execute("SET search_path TO " + schema + ", public");
            try (ResultSet resultSet = statement.executeQuery(sql)) {
                while (resultSet.next()) {
                    values.add(resultSet.getString(1).toLowerCase());
                }
            }
        }
        return values;
    }
}
