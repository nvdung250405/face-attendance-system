-- ==============================================================================
-- Rollback Script: U15__rollback_pg_gist_partial_indexes.sql
-- Reverses V15__pg_gist_partial_indexes_and_strict_constraints.sql.
-- Note: Extension btree_gist is intentionally retained because it is shared
-- at the database level and may be referenced by other schemas/objects.
-- ==============================================================================

-- 1. Drop strict CHECK constraints
ALTER TABLE payroll_periods
    DROP CONSTRAINT IF EXISTS chk_payroll_period_month;

ALTER TABLE excuse_requests
    DROP CONSTRAINT IF EXISTS chk_excuse_no_self_approval,
    DROP CONSTRAINT IF EXISTS chk_excuse_punch_type,
    DROP CONSTRAINT IF EXISTS chk_excuse_type;

ALTER TABLE attendance_logs
    DROP CONSTRAINT IF EXISTS chk_attendance_overtime_15m,
    DROP CONSTRAINT IF EXISTS chk_attendance_minutes_nonneg,
    DROP CONSTRAINT IF EXISTS chk_attendance_capture_source;

ALTER TABLE enrollment_sessions
    DROP CONSTRAINT IF EXISTS chk_enrollment_purpose;

ALTER TABLE biometric_templates
    DROP CONSTRAINT IF EXISTS chk_biometric_key_version;

ALTER TABLE kiosks
    DROP CONSTRAINT IF EXISTS chk_kiosks_offline_ttl;

ALTER TABLE employee_shifts
    DROP CONSTRAINT IF EXISTS chk_emp_shifts_date_range;

ALTER TABLE shifts
    DROP CONSTRAINT IF EXISTS chk_shifts_pairing_window,
    DROP CONSTRAINT IF EXISTS chk_shifts_grace_period,
    DROP CONSTRAINT IF EXISTS chk_shifts_working_days_nonempty;

ALTER TABLE users
    DROP CONSTRAINT IF EXISTS chk_users_pin_lock_window,
    DROP CONSTRAINT IF EXISTS chk_users_pin_failed_attempts,
    DROP CONSTRAINT IF EXISTS chk_users_pin_key_version,
    DROP CONSTRAINT IF EXISTS chk_users_token_version,
    DROP CONSTRAINT IF EXISTS chk_users_biometric_status,
    DROP CONSTRAINT IF EXISTS chk_users_employment_status;

-- 2. Drop partial unique indexes & partial query indexes
DROP INDEX IF EXISTS idx_password_reset_user_active;
DROP INDEX IF EXISTS idx_notifications_user_unread;
DROP INDEX IF EXISTS idx_offline_conflicts_open_punch_time;
DROP INDEX IF EXISTS idx_excuse_pending_target_date;
DROP INDEX IF EXISTS idx_users_terminated_date;
DROP INDEX IF EXISTS uq_excuse_pending_missing;
DROP INDEX IF EXISTS uq_excuse_pending_adjust;
DROP INDEX IF EXISTS uq_biometric_user_pose_active;
DROP INDEX IF EXISTS uq_holidays_site_date;
DROP INDEX IF EXISTS uq_holidays_global_date;

-- 3. Drop GiST exclusion constraints
ALTER TABLE leave_records
    DROP CONSTRAINT IF EXISTS excl_leave_records_no_overlap;

ALTER TABLE employee_shifts
    DROP CONSTRAINT IF EXISTS excl_emp_shifts_no_overlap;
