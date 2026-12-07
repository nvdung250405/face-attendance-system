package com.fas.integration;

import com.fas.common.error.ApiErrorCode;
import com.fas.data.entity.PasswordResetToken;
import com.fas.data.entity.Site;
import com.fas.data.entity.User;
import com.fas.data.enums.EmployeeStatus;
import com.fas.data.enums.EmploymentStatus;
import com.fas.data.enums.Role;
import com.fas.data.repository.PasswordResetTokenRepository;
import com.fas.data.repository.SiteRepository;
import com.fas.data.repository.UserRepository;
import org.flywaydb.core.Flyway;
import org.flywaydb.core.api.MigrationVersion;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.support.TransactionTemplate;

import javax.sql.DataSource;
import java.sql.Connection;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * Verifies Flyway V14 schema migration on PostgreSQL 16, nullable password_hash,
 * password_reset_tokens constraints/repository, and V1 sync error codes.
 */
class V14MigrationIT extends AbstractPostgresIT {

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
    private UserRepository userRepository;

    @Autowired
    private PasswordResetTokenRepository passwordResetTokenRepository;

    @Test
    @DisplayName("V14: Flyway migrated cleanly through V14 on PostgreSQL 16")
    void v14MigrationIsApplied() {
        assertThat(flyway.info().current()).isNotNull();
        assertThat(flyway.info().current().getVersion())
                .isGreaterThanOrEqualTo(MigrationVersion.fromVersion("14"));
    }

    @Test
    @DisplayName("V14: Standalone migration allows NULL password_hash and enforces token constraints")
    void standaloneV14SchemaAndConstraintsWork() throws SQLException {
        String schema = "mig_v14_standalone";
        jdbcTemplate.execute("DROP SCHEMA IF EXISTS " + schema + " CASCADE");
        jdbcTemplate.execute("CREATE SCHEMA " + schema);
        try {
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
            assertThat(tables).contains("password_reset_tokens");

            try (Connection conn = dataSource.getConnection();
                 Statement stmt = conn.createStatement()) {
                stmt.execute("SET search_path TO " + schema + ", public");

                long siteId;
                try (ResultSet rs = stmt.executeQuery("SELECT id FROM sites WHERE site_code = 'SITE-HQ'")) {
                    assertThat(rs.next()).isTrue();
                    siteId = rs.getLong("id");
                }

                // Bulk-imported user without password_hash must succeed
                stmt.execute("INSERT INTO users (employee_code, full_name, email, password_hash, site_id, role, status) "
                        + "VALUES ('EMP-BULK-1', 'Bulk User', 'bulk1@fas.com', NULL, " + siteId
                        + ", 'EMPLOYEE', 'PENDING_CONSENT')");

                long userId;
                try (ResultSet rs = stmt.executeQuery(
                        "SELECT id, password_hash FROM users WHERE employee_code = 'EMP-BULK-1'")) {
                    assertThat(rs.next()).isTrue();
                    userId = rs.getLong("id");
                    assertThat(rs.getString("password_hash")).isNull();
                }

                // Valid password_reset_tokens insert
                stmt.execute("INSERT INTO password_reset_tokens (user_id, token_hash, expires_at, requested_ip) "
                        + "VALUES (" + userId + ", 'hash-unique-001', CURRENT_TIMESTAMP + INTERVAL '15 minutes', "
                        + "'127.0.0.1')");

                // Duplicate token_hash must fail unique constraint
                assertThatThrownBy(() -> stmt.execute(
                        "INSERT INTO password_reset_tokens (user_id, token_hash, expires_at) "
                                + "VALUES (" + userId
                                + ", 'hash-unique-001', CURRENT_TIMESTAMP + INTERVAL '15 minutes')"))
                        .isInstanceOf(SQLException.class);

                // expires_at <= created_at must fail check constraint
                assertThatThrownBy(() -> stmt.execute(
                        "INSERT INTO password_reset_tokens (user_id, token_hash, expires_at, created_at) "
                                + "VALUES (" + userId + ", 'hash-expired-chk', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)"))
                        .isInstanceOf(SQLException.class);
            }
        } finally {
            jdbcTemplate.execute("DROP SCHEMA IF EXISTS " + schema + " CASCADE");
        }
    }

    @Test
    @DisplayName("V14: User entity accepts null passwordHash and PasswordResetTokenRepository locks & cleans up")
    void entityAndRepositoryOperationsWork() {
        Site site = siteRepository.save(Site.builder()
                .siteCode("SITE-V14")
                .siteName("V14 Test Site")
                .timezone("Asia/Ho_Chi_Minh")
                .build());

        User bulkUser = userRepository.saveAndFlush(User.builder()
                .employeeCode("V14-BULK-01")
                .fullName("Imported Employee")
                .email("v14.bulk01@fas.com")
                .passwordHash(null)
                .role(Role.EMPLOYEE)
                .status(EmployeeStatus.PENDING_CONSENT)
                .employmentStatus(EmploymentStatus.ACTIVE)
                .site(site)
                .build());
        assertThat(bulkUser.getId()).isPositive();
        assertThat(bulkUser.getPasswordHash()).isNull();

        Instant now = Instant.now();
        PasswordResetToken activeToken = passwordResetTokenRepository.saveAndFlush(PasswordResetToken.builder()
                .user(bulkUser)
                .tokenHash("sha256-active-token-hash-001")
                .createdAt(now)
                .expiresAt(now.plus(15, ChronoUnit.MINUTES))
                .requestedIp("10.0.0.1")
                .build());

        Optional<PasswordResetToken> locked = transactionTemplate.execute(status ->
                passwordResetTokenRepository.findByTokenHashForUpdate("sha256-active-token-hash-001"));
        assertThat(locked).isPresent();
        assertThat(locked.get().getId()).isEqualTo(activeToken.getId());
        assertThat(locked.get().getUsedAt()).isNull();

        // Duplicate tokenHash violates unique constraint
        assertThatThrownBy(() -> passwordResetTokenRepository.saveAndFlush(PasswordResetToken.builder()
                .user(bulkUser)
                .tokenHash("sha256-active-token-hash-001")
                .createdAt(now)
                .expiresAt(now.plus(15, ChronoUnit.MINUTES))
                .build()))
                .isInstanceOf(DataIntegrityViolationException.class);
    }

    @Test
    @DisplayName("V14: deleteByExpiresAtBefore removes only expired tokens")
    void deleteExpiredTokensWorks() {
        Site site = siteRepository.save(Site.builder()
                .siteCode("SITE-V14-DEL")
                .siteName("V14 Cleanup Site")
                .timezone("Asia/Ho_Chi_Minh")
                .build());

        User user = userRepository.saveAndFlush(User.builder()
                .employeeCode("V14-DEL-01")
                .fullName("Cleanup User")
                .email("v14.del01@fas.com")
                .passwordHash(null)
                .role(Role.EMPLOYEE)
                .status(EmployeeStatus.ACTIVE)
                .employmentStatus(EmploymentStatus.ACTIVE)
                .site(site)
                .build());

        Instant now = Instant.now();
        PasswordResetToken expiredToken = passwordResetTokenRepository.saveAndFlush(PasswordResetToken.builder()
                .user(user)
                .tokenHash("sha256-expired-token-hash")
                .createdAt(now.minus(30, ChronoUnit.MINUTES))
                .expiresAt(now.minus(15, ChronoUnit.MINUTES))
                .build());
        PasswordResetToken futureToken = passwordResetTokenRepository.saveAndFlush(PasswordResetToken.builder()
                .user(user)
                .tokenHash("sha256-future-token-hash")
                .createdAt(now)
                .expiresAt(now.plus(15, ChronoUnit.MINUTES))
                .build());

        Integer deleted = transactionTemplate.execute(status ->
                passwordResetTokenRepository.deleteByExpiresAtBefore(now));
        assertThat(deleted).isEqualTo(1);
        assertThat(passwordResetTokenRepository.findById(expiredToken.getId())).isEmpty();
        assertThat(passwordResetTokenRepository.findById(futureToken.getId())).isPresent();
    }

    @Test
    @DisplayName("V14: New V1 sync ApiErrorCode values have expected HTTP statuses")
    void apiErrorCodesConfigured() {
        assertThat(ApiErrorCode.PAYROLL_PERIOD_UNRESOLVED_ITEMS.status()).isEqualTo(HttpStatus.CONFLICT);
        assertThat(ApiErrorCode.RATE_LIMITED.status()).isEqualTo(HttpStatus.TOO_MANY_REQUESTS);
        assertThat(ApiErrorCode.RESET_TOKEN_INVALID_OR_EXPIRED.status()).isEqualTo(HttpStatus.BAD_REQUEST);
    }
}
