package com.fas.integration;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;

import java.util.List;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Verifies that Flyway migrations {@code V1..V13} and Hibernate {@code ddl-auto=validate}
 * produce the expected PostgreSQL 16 schema, constraints, indexes, and sequences.
 */
class FlywaySchemaContractIT extends AbstractPostgresIT {

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @Test
    void flywayV1ToV13AppliedCleanly() {
        Integer failedCount = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM flyway_schema_history WHERE success = FALSE",
                Integer.class);
        assertThat(failedCount).isZero();

        List<String> versions = jdbcTemplate.queryForList(
                "SELECT version FROM flyway_schema_history WHERE success = TRUE AND version IS NOT NULL ORDER BY installed_rank",
                String.class);
        assertThat(versions).contains(
                "1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12", "13");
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
                "audit_logs");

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
        List<String> checkConstraints = jdbcTemplate.queryForList(
                "SELECT conname FROM pg_constraint c "
                        + "JOIN pg_namespace n ON n.oid = c.connamespace "
                        + "WHERE n.nspname = 'public' AND c.contype = 'c'",
                String.class);
        assertThat(checkConstraints).contains(
                "chk_leave_records_no_self_approval",
                "chk_offline_conflict_no_self_approval",
                "chk_attendance_status",
                "chk_users_role");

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
                "idx_offline_conflicts_status_created");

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
}
