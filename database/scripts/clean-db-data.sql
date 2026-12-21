-- DEV / STAGING / TEST ONLY — NEVER RUN IN PRODUCTION.
-- Truncates all operational and session tables while preserving ADMIN users and
-- base master catalogs (sites, departments, shifts, kiosks).

BEGIN;

DO $$
BEGIN
    IF current_database() ~* 'prod' THEN
        RAISE EXCEPTION 'Refusing to run clean-db-data.sql on database "%": forbidden in production.', current_database();
    END IF;
END $$;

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
    user_allowed_sites
RESTART IDENTITY CASCADE;

DELETE FROM users WHERE role != 'ADMIN';

SELECT setval(
    pg_get_serial_sequence('users', 'id'),
    COALESCE((SELECT MAX(id) FROM users), 1),
    (SELECT COUNT(*) > 0 FROM users)
);

COMMIT;
