package com.fas.integration;

import com.fas.security.jwt.JwtAuthenticationFilter;
import org.springframework.cache.Cache;
import org.springframework.cache.CacheManager;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Resets PostgreSQL business tables (excluding {@code flyway_schema_history}),
 * re-seeds the default {@code SITE-HQ} row from V13, and clears in-memory Caffeine caches
 * between integration tests.
 */
@Component
public class PostgresTestCleaner {

    private static final String TRUNCATE_SQL = """
            TRUNCATE TABLE
                attendance_modification_history,
                attendance_logs,
                excuse_requests,
                offline_sync_conflicts,
                biometric_templates,
                enrollment_sessions,
                consent_withdrawals,
                data_subject_requests,
                notifications,
                audit_logs,
                employee_shifts,
                leave_records,
                holidays,
                payroll_periods,
                password_reset_tokens,
                refresh_tokens,
                user_allowed_sites,
                kiosks,
                users,
                departments,
                shifts,
                sites
            RESTART IDENTITY CASCADE
            """;

    private static final String RESEED_HQ_SITE_SQL = """
            INSERT INTO sites (site_code, site_name, timezone, is_active)
            SELECT 'SITE-HQ', 'Trụ sở chính', 'Asia/Ho_Chi_Minh', TRUE
            WHERE NOT EXISTS (SELECT 1 FROM sites WHERE site_code = 'SITE-HQ')
            """;

    private final JdbcTemplate jdbcTemplate;
    private final TransactionTemplate transactionTemplate;
    private final CacheManager cacheManager;
    private final JwtAuthenticationFilter jwtAuthenticationFilter;

    public PostgresTestCleaner(
            JdbcTemplate jdbcTemplate,
            TransactionTemplate transactionTemplate,
            CacheManager cacheManager,
            JwtAuthenticationFilter jwtAuthenticationFilter) {
        this.jdbcTemplate = jdbcTemplate;
        this.transactionTemplate = transactionTemplate;
        this.cacheManager = cacheManager;
        this.jwtAuthenticationFilter = jwtAuthenticationFilter;
    }

    /**
     * Truncates all business tables, re-seeds {@code SITE-HQ}, and clears Caffeine caches.
     */
    public void clean() {
        transactionTemplate.executeWithoutResult(status -> {
            jdbcTemplate.execute(TRUNCATE_SQL);
            jdbcTemplate.update(RESEED_HQ_SITE_SQL);
        });
        for (String cacheName : cacheManager.getCacheNames()) {
            Cache cache = cacheManager.getCache(cacheName);
            if (cache != null) {
                cache.clear();
            }
        }
        jwtAuthenticationFilter.evictAllTokenVersionCache();
    }
}
