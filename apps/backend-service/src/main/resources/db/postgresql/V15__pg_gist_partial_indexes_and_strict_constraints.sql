-- ==============================================================================
-- Migration Script: V15__pg_gist_partial_indexes_and_strict_constraints.sql
-- PostgreSQL 16-only migration (loaded via classpath:db/postgresql,
-- never executed by H2 unit/slice tests).
-- Brings PostgreSQL 16 schema into parity with docs/design/contracts/schema.sql:
--   1. btree_gist extension + GiST exclusion constraints
--   2. Partial unique indexes & partial query indexes
--   3. Strict CHECK constraints
-- ==============================================================================

-- 1. Extension for GiST range exclusion constraints
CREATE EXTENSION IF NOT EXISTS btree_gist;

-- 2. GiST Exclusion Constraints (non-overlapping shift assignments & active leave ranges)
ALTER TABLE employee_shifts
    ADD CONSTRAINT excl_emp_shifts_no_overlap EXCLUDE USING gist (
        user_id WITH =,
        daterange(effective_from, COALESCE(effective_to, 'infinity'::date), '[]') WITH &&
    );

ALTER TABLE leave_records
    ADD CONSTRAINT excl_leave_records_no_overlap EXCLUDE USING gist (
        user_id WITH =,
        daterange(start_date, end_date, '[]') WITH &&
    ) WHERE (status = 'ACTIVE');

-- 3. Partial Unique Indexes & Partial Query Indexes
CREATE UNIQUE INDEX IF NOT EXISTS uq_holidays_global_date
    ON holidays(holiday_date) WHERE site_id IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_holidays_site_date
    ON holidays(site_id, holiday_date) WHERE site_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_biometric_user_pose_active
    ON biometric_templates(user_id, pose_type) WHERE is_active = TRUE;

CREATE UNIQUE INDEX IF NOT EXISTS uq_excuse_pending_adjust
    ON excuse_requests(user_id, attendance_log_id)
    WHERE status = 'PENDING' AND excuse_type = 'ADJUST_PUNCH';

CREATE UNIQUE INDEX IF NOT EXISTS uq_excuse_pending_missing
    ON excuse_requests(user_id, target_date, punch_type)
    WHERE status = 'PENDING' AND excuse_type = 'MISSING_PUNCH';

CREATE INDEX IF NOT EXISTS idx_users_terminated_date
    ON users(terminated_date) WHERE employment_status = 'TERMINATED';

CREATE INDEX IF NOT EXISTS idx_excuse_pending_target_date
    ON excuse_requests(target_date) WHERE status = 'PENDING';

CREATE INDEX IF NOT EXISTS idx_offline_conflicts_open_punch_time
    ON offline_sync_conflicts(punch_timestamp) WHERE status = 'OPEN';

CREATE INDEX IF NOT EXISTS idx_notifications_user_unread
    ON notifications(user_id, created_at DESC) WHERE read_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_password_reset_user_active
    ON password_reset_tokens(user_id, created_at DESC) WHERE used_at IS NULL;

-- 4. Strict CHECK Constraints matching docs/design/contracts/schema.sql
ALTER TABLE users
    ADD CONSTRAINT chk_users_employment_status
        CHECK (employment_status IN ('ACTIVE', 'SUSPENDED', 'TERMINATED')),
    ADD CONSTRAINT chk_users_biometric_status
        CHECK (biometric_status IN ('NOT_CONSENTED', 'CONSENTED_PENDING_ENROLL', 'ENROLLED', 'WITHDRAWN')),
    ADD CONSTRAINT chk_users_token_version
        CHECK (token_version >= 1),
    ADD CONSTRAINT chk_users_pin_key_version
        CHECK (pin_key_version >= 1),
    ADD CONSTRAINT chk_users_pin_failed_attempts
        CHECK (pin_failed_attempts >= 0),
    ADD CONSTRAINT chk_users_pin_lock_window
        CHECK (pin_locked_at IS NULL OR pin_locked_until IS NULL OR pin_locked_at <= pin_locked_until);

ALTER TABLE shifts
    ADD CONSTRAINT chk_shifts_working_days_nonempty
        CHECK (LENGTH(TRIM(working_days)) > 0),
    ADD CONSTRAINT chk_shifts_grace_period
        CHECK (grace_period_minutes BETWEEN 0 AND 60),
    ADD CONSTRAINT chk_shifts_pairing_window
        CHECK (max_pairing_window_hours BETWEEN 8 AND 20);

ALTER TABLE employee_shifts
    ADD CONSTRAINT chk_emp_shifts_date_range
        CHECK (effective_to IS NULL OR effective_from <= effective_to);

ALTER TABLE kiosks
    ADD CONSTRAINT chk_kiosks_offline_ttl
        CHECK (offline_cache_ttl_hours BETWEEN 1 AND 168);

ALTER TABLE biometric_templates
    ADD CONSTRAINT chk_biometric_key_version
        CHECK (key_version >= 1);

ALTER TABLE enrollment_sessions
    ADD CONSTRAINT chk_enrollment_purpose
        CHECK (session_purpose IN ('INITIAL_ENROLL', 'RE_ENROLL'));

ALTER TABLE attendance_logs
    ADD CONSTRAINT chk_attendance_capture_source
        CHECK (capture_source IN ('KIOSK_FACE', 'KIOSK_PIN', 'EXCUSE_APPROVED', 'HR_MANUAL')),
    ADD CONSTRAINT chk_attendance_minutes_nonneg
        CHECK (late_minutes >= 0 AND overtime_minutes >= 0),
    ADD CONSTRAINT chk_attendance_overtime_15m
        CHECK (overtime_minutes % 15 = 0);

ALTER TABLE excuse_requests
    ADD CONSTRAINT chk_excuse_type
        CHECK (excuse_type IN ('ADJUST_PUNCH', 'MISSING_PUNCH')),
    ADD CONSTRAINT chk_excuse_punch_type
        CHECK (punch_type IN ('CHECK_IN', 'CHECK_OUT')),
    ADD CONSTRAINT chk_excuse_no_self_approval
        CHECK (decided_by IS NULL OR decided_by <> user_id);

ALTER TABLE payroll_periods
    ADD CONSTRAINT chk_payroll_period_month
        CHECK (period_month BETWEEN 1 AND 12);
