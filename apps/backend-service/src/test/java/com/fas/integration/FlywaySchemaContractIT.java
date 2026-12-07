package com.fas.integration;

import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.core.io.FileSystemResource;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.init.ScriptUtils;

import javax.sql.DataSource;
import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.Connection;
import java.sql.Statement;
import java.util.List;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Verifies that Flyway migrations {@code V1..V15} and Hibernate {@code ddl-auto=validate}
 * produce the expected PostgreSQL 16 schema, GiST exclusion constraints, partial unique indexes,
 * query plans, and clean {@code U15}/{@code U14} rollback scripts.
 */
class FlywaySchemaContractIT extends AbstractPostgresIT {

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @Autowired
    private DataSource dataSource;

    @Test
    void flywayV1ToV15AppliedCleanly() {
        Integer failedCount = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM flyway_schema_history WHERE success = FALSE",
                Integer.class);
        assertThat(failedCount).isZero();

        List<String> versions = jdbcTemplate.queryForList(
                "SELECT version FROM flyway_schema_history WHERE success = TRUE AND version IS NOT NULL ORDER BY installed_rank",
                String.class);
        assertThat(versions).contains(
                "1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12", "13", "14", "15");
    }

    @Test
    void allExpectedTablesAndSequenceExist() {
        List<String> tables = jdbcTemplate.queryForList(
                "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'",
                String.class);
        Set<String> tableSet = Set.copyOf(tables);

        assertThat(tableSet).contains(
                "sites",
                "departments",
                "users",
                "user_allowed_sites",
                "shifts",
                "employee_shifts",
                "holidays",
                "leave_records",
                "kiosks",
                "biometric_templates",
                "enrollment_sessions",
                "attendance_logs",
                "attendance_modification_history",
                "excuse_requests",
                "offline_sync_conflicts",
                "payroll_periods",
                "refresh_tokens",
                "notifications",
                "consent_withdrawals",
                "data_subject_requests",
                "audit_logs",
                "password_reset_tokens");

        Integer seqCount = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM information_schema.sequences "
                        + "WHERE sequence_schema = 'public' AND sequence_name = 'kiosk_sync_watermark_seq'",
                Integer.class);
        assertThat(seqCount).isEqualTo(1);

        Long firstVal = jdbcTemplate.queryForObject("SELECT nextval('kiosk_sync_watermark_seq')", Long.class);
        Long secondVal = jdbcTemplate.queryForObject("SELECT nextval('kiosk_sync_watermark_seq')", Long.class);
        assertThat(firstVal).isNotNull().isPositive();
        assertThat(secondVal).isGreaterThan(firstVal);
    }

    @Test
    void keyConstraintsIndexesForeignKeysAndHqSeedExist() {
        Integer btreeGistCount = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM pg_extension WHERE extname = 'btree_gist'",
                Integer.class);
        assertThat(btreeGistCount).isEqualTo(1);

        List<String> exclusionConstraints = jdbcTemplate.queryForList(
                "SELECT conname FROM pg_constraint c "
                        + "JOIN pg_namespace n ON n.oid = c.connamespace "
                        + "WHERE n.nspname = 'public' AND c.contype = 'x'",
                String.class);
        assertThat(exclusionConstraints).contains(
                "excl_emp_shifts_no_overlap",
                "excl_leave_records_no_overlap");

        List<String> checkConstraints = jdbcTemplate.queryForList(
                "SELECT conname FROM pg_constraint c "
                        + "JOIN pg_namespace n ON n.oid = c.connamespace "
                        + "WHERE n.nspname = 'public' AND c.contype = 'c'",
                String.class);
        assertThat(checkConstraints).contains(
                "chk_leave_records_no_self_approval",
                "chk_offline_conflict_no_self_approval",
                "chk_attendance_status",
                "chk_attendance_capture_source",
                "chk_users_role",
                "chk_users_employment_status",
                "chk_excuse_no_self_approval",
                "chk_password_reset_expires");

        List<String> uniqueConstraints = jdbcTemplate.queryForList(
                "SELECT conname FROM pg_constraint c "
                        + "JOIN pg_namespace n ON n.oid = c.connamespace "
                        + "WHERE n.nspname = 'public' AND c.contype = 'u'",
                String.class);
        assertThat(uniqueConstraints).contains("uq_offline_conflict_kiosk_local");

        List<String> indexes = jdbcTemplate.queryForList(
                "SELECT indexname FROM pg_indexes WHERE schemaname = 'public'",
                String.class);
        assertThat(indexes).contains(
                "idx_attendance_user_work_date",
                "idx_enrollment_otp_lookup",
                "idx_offline_conflicts_status_created",
                "uq_holidays_global_date",
                "uq_holidays_site_date",
                "uq_biometric_user_pose_active",
                "uq_excuse_pending_adjust",
                "uq_excuse_pending_missing",
                "idx_users_terminated_date",
                "idx_excuse_pending_target_date",
                "idx_offline_conflicts_open_punch_time");

        Integer fkCount = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM pg_constraint c "
                        + "JOIN pg_namespace n ON n.oid = c.connamespace "
                        + "WHERE n.nspname = 'public' AND c.contype = 'f'",
                Integer.class);
        assertThat(fkCount).isNotNull().isGreaterThanOrEqualTo(15);

        String hqTimezone = jdbcTemplate.queryForObject(
                "SELECT timezone FROM sites WHERE site_code = 'SITE-HQ'",
                String.class);
        assertThat(hqTimezone).isEqualTo("Asia/Ho_Chi_Minh");
    }

    @Test
    void explainQueryPlansExecuteCleanlyOnHotTables() {
        List<String> attendancePlan = jdbcTemplate.queryForList(
                "EXPLAIN SELECT id, punch_timestamp FROM attendance_logs "
                        + "WHERE user_id = 1 AND work_date >= CURRENT_DATE - 30 ORDER BY punch_timestamp ASC",
                String.class);
        assertThat(attendancePlan).isNotEmpty();

        List<String> excusePlan = jdbcTemplate.queryForList(
                "EXPLAIN SELECT id FROM excuse_requests "
                        + "WHERE status = 'PENDING' AND target_date BETWEEN DATE '2026-01-01' AND DATE '2026-01-31'",
                String.class);
        assertThat(excusePlan).isNotEmpty();

        List<String> conflictPlan = jdbcTemplate.queryForList(
                "EXPLAIN SELECT id FROM offline_sync_conflicts "
                        + "WHERE status = 'OPEN' AND punch_timestamp >= NOW() - INTERVAL '30 days'",
                String.class);
        assertThat(conflictPlan).isNotEmpty();
    }

    @Test
    void downScriptsU15AndU14ExecuteCleanlyOnIsolatedSchema() throws Exception {
        String scratchSchema = "flyway_rollback_scratch";
        Path downDir = resolveMigrationsDownDir();
        Path u15Script = downDir.resolve("U15__rollback_pg_gist_partial_indexes.sql");
        Path u14Script = downDir.resolve("U14__rollback_v1_sync_schema.sql");
        assertThat(u15Script).exists();
        assertThat(u14Script).exists();

        jdbcTemplate.execute("DROP SCHEMA IF EXISTS " + scratchSchema + " CASCADE");
        jdbcTemplate.execute("CREATE SCHEMA " + scratchSchema);
        try {
            Flyway scratchFlyway = Flyway.configure()
                    .dataSource(dataSource)
                    .defaultSchema(scratchSchema)
                    .schemas(scratchSchema)
                    .initSql("SET search_path TO " + scratchSchema + ", public")
                    .locations("classpath:db/migration", "classpath:db/postgresql")
                    .load();
            scratchFlyway.migrate();

            try (Connection conn = dataSource.getConnection()) {
                try (Statement stmt = conn.createStatement()) {
                    stmt.execute("SET search_path TO " + scratchSchema + ", public");
                }
                ScriptUtils.executeSqlScript(conn, new FileSystemResource(u15Script));
                ScriptUtils.executeSqlScript(conn, new FileSystemResource(u14Script));
            }

            Integer remainingExcl = jdbcTemplate.queryForObject(
                    "SELECT COUNT(*) FROM pg_constraint c "
                            + "JOIN pg_namespace n ON n.oid = c.connamespace "
                            + "WHERE n.nspname = ? AND c.contype = 'x'",
                    Integer.class,
                    scratchSchema);
            assertThat(remainingExcl).isZero();

            Integer remainingPartialIdx = jdbcTemplate.queryForObject(
                    "SELECT COUNT(*) FROM pg_indexes "
                            + "WHERE schemaname = ? AND indexname IN ("
                            + "'uq_holidays_global_date', 'uq_holidays_site_date', "
                            + "'uq_biometric_user_pose_active', 'uq_excuse_pending_adjust', "
                            + "'uq_excuse_pending_missing', 'idx_users_terminated_date', "
                            + "'idx_excuse_pending_target_date', 'idx_offline_conflicts_open_punch_time')",
                    Integer.class,
                    scratchSchema);
            assertThat(remainingPartialIdx).isZero();

            Integer remainingResetTable = jdbcTemplate.queryForObject(
                    "SELECT COUNT(*) FROM information_schema.tables "
                            + "WHERE table_schema = ? AND table_name = 'password_reset_tokens'",
                    Integer.class,
                    scratchSchema);
            assertThat(remainingResetTable).isZero();

            String passwordHashNullable = jdbcTemplate.queryForObject(
                    "SELECT is_nullable FROM information_schema.columns "
                            + "WHERE table_schema = ? AND table_name = 'users' AND column_name = 'password_hash'",
                    String.class,
                    scratchSchema);
            assertThat(passwordHashNullable).isEqualTo("NO");
        } finally {
            jdbcTemplate.execute("DROP SCHEMA IF EXISTS " + scratchSchema + " CASCADE");
        }
    }

    private static Path resolveMigrationsDownDir() {
        Path fromBackendDir = Path.of("../../.agents/storage/migrations-down").toAbsolutePath().normalize();
        if (Files.isDirectory(fromBackendDir)) {
            return fromBackendDir;
        }
        return Path.of(".agents/storage/migrations-down").toAbsolutePath().normalize();
    }
}
