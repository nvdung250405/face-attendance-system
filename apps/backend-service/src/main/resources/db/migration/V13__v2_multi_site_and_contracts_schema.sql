-- ==============================================================================
-- Migration Script: V13__v2_multi_site_and_contracts_schema.sql
-- Multi-site partitioning, decoupled lifecycles, offline PIN vault, DLQ,
-- holidays/leave calendar, and contract hardening (H2 2.3.232 + PostgreSQL 16).
-- ==============================================================================

-- 0. Persistent monotonic revocation watermark sequence
CREATE SEQUENCE IF NOT EXISTS kiosk_sync_watermark_seq START WITH 1 INCREMENT BY 1;

-- 1. Physical Sites
CREATE TABLE IF NOT EXISTS sites (
    id BIGSERIAL PRIMARY KEY,
    site_code VARCHAR(32) NOT NULL UNIQUE,
    site_name VARCHAR(128) NOT NULL,
    timezone VARCHAR(64) NOT NULL DEFAULT 'Asia/Ho_Chi_Minh',
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_sites_active ON sites(is_active);

INSERT INTO sites (site_code, site_name, timezone, is_active)
SELECT 'SITE-HQ', 'Trụ sở chính', 'Asia/Ho_Chi_Minh', TRUE
WHERE NOT EXISTS (SELECT 1 FROM sites WHERE site_code = 'SITE-HQ');

-- 2. Organizational Departments
CREATE TABLE IF NOT EXISTS departments (
    id BIGSERIAL PRIMARY KEY,
    department_code VARCHAR(32) NOT NULL UNIQUE,
    department_name VARCHAR(128) NOT NULL,
    site_id BIGINT REFERENCES sites(id) ON DELETE RESTRICT,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_departments_site ON departments(site_id);
CREATE INDEX IF NOT EXISTS idx_departments_active ON departments(is_active);

-- 3. Additional Allowed Sites per User
CREATE TABLE IF NOT EXISTS user_allowed_sites (
    user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    site_id BIGINT NOT NULL REFERENCES sites(id) ON DELETE RESTRICT,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (user_id, site_id)
);

CREATE INDEX IF NOT EXISTS idx_user_allowed_sites_site ON user_allowed_sites(site_id);

-- 4. Company-Wide and Per-Site Holidays
CREATE TABLE IF NOT EXISTS holidays (
    id BIGSERIAL PRIMARY KEY,
    site_id BIGINT REFERENCES sites(id) ON DELETE RESTRICT,
    holiday_date DATE NOT NULL,
    name VARCHAR(128) NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_holidays_site_date ON holidays(site_id, holiday_date);
CREATE INDEX IF NOT EXISTS idx_holidays_date_active ON holidays(holiday_date, is_active);

-- 5. Approved Employee Leave Records (No Self-Approval Enforced)
CREATE TABLE IF NOT EXISTS leave_records (
    id BIGSERIAL PRIMARY KEY,
    user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    leave_type VARCHAR(32) NOT NULL,
    start_date DATE NOT NULL,
    end_date DATE NOT NULL,
    status VARCHAR(16) NOT NULL DEFAULT 'ACTIVE',
    note TEXT,
    recorded_by BIGINT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT chk_leave_records_status CHECK (status IN ('ACTIVE', 'CANCELLED')),
    CONSTRAINT chk_leave_records_date_range CHECK (start_date <= end_date),
    CONSTRAINT chk_leave_records_no_self_approval CHECK (recorded_by <> user_id)
);

CREATE INDEX IF NOT EXISTS idx_leave_records_user_dates ON leave_records(user_id, status, start_date, end_date);
CREATE INDEX IF NOT EXISTS idx_leave_records_recorded_by ON leave_records(recorded_by);

-- 6. Offline Sync Conflicts (DLQ Quarantine & Audited Resolution)
CREATE TABLE IF NOT EXISTS offline_sync_conflicts (
    id BIGSERIAL PRIMARY KEY,
    kiosk_id VARCHAR(64) NOT NULL REFERENCES kiosks(id) ON DELETE RESTRICT,
    local_record_id VARCHAR(64) NOT NULL,
    user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    punch_timestamp TIMESTAMP WITH TIME ZONE NOT NULL,
    capture_source VARCHAR(32) NOT NULL,
    failure_code VARCHAR(64) NOT NULL,
    failure_detail TEXT,
    status VARCHAR(32) NOT NULL DEFAULT 'OPEN',
    resolved_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
    resolved_at TIMESTAMP WITH TIME ZONE,
    resolution_note TEXT,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_offline_conflict_kiosk_local UNIQUE (kiosk_id, local_record_id),
    CONSTRAINT chk_offline_conflict_capture_source CHECK (capture_source IN ('KIOSK_FACE', 'KIOSK_PIN')),
    CONSTRAINT chk_offline_conflict_status CHECK (status IN ('OPEN', 'RESOLVED_MANUAL', 'DISMISSED')),
    CONSTRAINT chk_offline_conflict_no_self_approval CHECK (resolved_by IS NULL OR resolved_by <> user_id)
);

CREATE INDEX IF NOT EXISTS idx_offline_conflicts_status_created ON offline_sync_conflicts(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_offline_conflicts_kiosk_status ON offline_sync_conflicts(kiosk_id, status, resolved_at);
CREATE INDEX IF NOT EXISTS idx_offline_conflicts_user ON offline_sync_conflicts(user_id, created_at DESC);

-- 7. Evolve users
ALTER TABLE users ADD COLUMN IF NOT EXISTS site_id BIGINT REFERENCES sites(id) ON DELETE RESTRICT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS department_id BIGINT REFERENCES departments(id) ON DELETE SET NULL;
ALTER TABLE users ADD COLUMN IF NOT EXISTS employment_status VARCHAR(32) DEFAULT 'ACTIVE' NOT NULL;
ALTER TABLE users ADD COLUMN IF NOT EXISTS biometric_status VARCHAR(32) DEFAULT 'NOT_CONSENTED' NOT NULL;
ALTER TABLE users ADD COLUMN IF NOT EXISTS token_version INT DEFAULT 1 NOT NULL;
ALTER TABLE users ADD COLUMN IF NOT EXISTS user_pin_salt BYTEA;
ALTER TABLE users ADD COLUMN IF NOT EXISTS pin_verifier_hash BYTEA;
ALTER TABLE users ADD COLUMN IF NOT EXISTS encrypted_pin_kdf BYTEA;
ALTER TABLE users ADD COLUMN IF NOT EXISTS pin_kdf_nonce BYTEA;
ALTER TABLE users ADD COLUMN IF NOT EXISTS pin_key_version SMALLINT DEFAULT 1 NOT NULL;
ALTER TABLE users ADD COLUMN IF NOT EXISTS pin_updated_at TIMESTAMP WITH TIME ZONE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS pin_locked_at TIMESTAMP WITH TIME ZONE;

UPDATE users
SET site_id = (SELECT id FROM sites WHERE site_code = 'SITE-HQ')
WHERE site_id IS NULL;

UPDATE users
SET employment_status = CASE
    WHEN status IN ('SUSPENDED', 'TERMINATED') THEN status
    ELSE 'ACTIVE'
END;

UPDATE users
SET biometric_status = 'NOT_CONSENTED'
WHERE status = 'PENDING_CONSENT';

CREATE INDEX IF NOT EXISTS idx_users_site ON users(site_id);
CREATE INDEX IF NOT EXISTS idx_users_department_id ON users(department_id);
CREATE INDEX IF NOT EXISTS idx_users_employment_status ON users(employment_status);
CREATE INDEX IF NOT EXISTS idx_users_biometric_status ON users(biometric_status);
CREATE INDEX IF NOT EXISTS idx_users_role_active ON users(role, employment_status);

-- 8. Evolve shifts
ALTER TABLE shifts ADD COLUMN IF NOT EXISTS working_days VARCHAR(64) DEFAULT 'MON,TUE,WED,THU,FRI' NOT NULL;
ALTER TABLE shifts ADD COLUMN IF NOT EXISTS max_pairing_window_hours INT DEFAULT 16 NOT NULL;
ALTER TABLE shifts ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP NOT NULL;

CREATE INDEX IF NOT EXISTS idx_shifts_active ON shifts(is_active);

-- 9. Evolve employee_shifts
ALTER TABLE employee_shifts ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP NOT NULL;

-- 10. Evolve kiosks
ALTER TABLE kiosks ADD COLUMN IF NOT EXISTS site_id BIGINT REFERENCES sites(id) ON DELETE RESTRICT;
ALTER TABLE kiosks ADD COLUMN IF NOT EXISTS offline_cache_ttl_hours INT DEFAULT 24 NOT NULL;
ALTER TABLE kiosks ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP NOT NULL;

UPDATE kiosks
SET site_id = (SELECT id FROM sites WHERE site_code = 'SITE-HQ')
WHERE site_id IS NULL;

CREATE INDEX IF NOT EXISTS idx_kiosks_site ON kiosks(site_id);

-- 11. Evolve biometric_templates
ALTER TABLE biometric_templates ADD COLUMN IF NOT EXISTS encryption_nonce BYTEA;
ALTER TABLE biometric_templates ADD COLUMN IF NOT EXISTS key_version SMALLINT DEFAULT 1 NOT NULL;
ALTER TABLE biometric_templates ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP NOT NULL;

UPDATE biometric_templates
SET encryption_nonce = encryption_iv
WHERE encryption_nonce IS NULL;

CREATE INDEX IF NOT EXISTS idx_biometric_disposal_scope ON biometric_templates(user_id, is_active, created_at);

-- 12. Evolve enrollment_sessions
ALTER TABLE enrollment_sessions ADD COLUMN IF NOT EXISTS session_purpose VARCHAR(32) DEFAULT 'INITIAL_ENROLL' NOT NULL;
ALTER TABLE enrollment_sessions ADD COLUMN IF NOT EXISTS otp_lookup_hash VARCHAR(128);

DROP INDEX IF EXISTS idx_enrollment_otp_lookup;
CREATE INDEX IF NOT EXISTS idx_enrollment_otp_lookup ON enrollment_sessions(otp_lookup_hash, is_used, expires_at);

-- 13. Evolve attendance_logs
ALTER TABLE attendance_logs ADD COLUMN IF NOT EXISTS capture_source VARCHAR(32) DEFAULT 'KIOSK_FACE' NOT NULL;
ALTER TABLE attendance_logs ADD COLUMN IF NOT EXISTS site_timezone VARCHAR(64) DEFAULT 'Asia/Ho_Chi_Minh' NOT NULL;
ALTER TABLE attendance_logs ADD COLUMN IF NOT EXISTS work_date DATE;
ALTER TABLE attendance_logs ADD COLUMN IF NOT EXISTS offline_pin_verified BOOLEAN DEFAULT FALSE NOT NULL;
ALTER TABLE attendance_logs ADD COLUMN IF NOT EXISTS verifier_pin_updated_at TIMESTAMP WITH TIME ZONE;
ALTER TABLE attendance_logs ADD COLUMN IF NOT EXISTS idempotency_key VARCHAR(64);

ALTER TABLE attendance_logs ALTER COLUMN kiosk_id DROP NOT NULL;
ALTER TABLE attendance_logs ALTER COLUMN verification_method DROP NOT NULL;

ALTER TABLE attendance_logs DROP CONSTRAINT IF EXISTS chk_attendance_status;
ALTER TABLE attendance_logs ADD CONSTRAINT chk_attendance_status
    CHECK (status IN ('ON_TIME', 'LATE', 'EARLY_LEAVE', 'OVERTIME', 'ABSENT', 'ANOMALOUS', 'INCOMPLETE'));

CREATE INDEX IF NOT EXISTS idx_attendance_user_work_date ON attendance_logs(user_id, work_date DESC, punch_timestamp ASC);
CREATE INDEX IF NOT EXISTS idx_attendance_work_date_status ON attendance_logs(work_date, status);
CREATE INDEX IF NOT EXISTS idx_attendance_idempotency_key ON attendance_logs(idempotency_key);

-- 14. Evolve attendance_modification_history
ALTER TABLE attendance_modification_history ADD COLUMN IF NOT EXISTS modified_by_user_id BIGINT REFERENCES users(id);
ALTER TABLE attendance_modification_history ALTER COLUMN modified_by DROP NOT NULL;

CREATE INDEX IF NOT EXISTS idx_att_mod_history_modified_by_user ON attendance_modification_history(modified_by_user_id);

-- 15. Evolve excuse_requests
ALTER TABLE excuse_requests ADD COLUMN IF NOT EXISTS excuse_type VARCHAR(32) DEFAULT 'ADJUST_PUNCH' NOT NULL;
ALTER TABLE excuse_requests ADD COLUMN IF NOT EXISTS target_date DATE;
ALTER TABLE excuse_requests ADD COLUMN IF NOT EXISTS punch_type VARCHAR(16) DEFAULT 'CHECK_IN' NOT NULL;

CREATE INDEX IF NOT EXISTS idx_excuse_target_date ON excuse_requests(user_id, target_date);

-- 16. Evolve data_subject_requests
ALTER TABLE data_subject_requests ADD COLUMN IF NOT EXISTS due_at TIMESTAMP WITH TIME ZONE;
ALTER TABLE data_subject_requests ADD COLUMN IF NOT EXISTS description TEXT;
ALTER TABLE data_subject_requests ADD COLUMN IF NOT EXISTS review_note TEXT;

UPDATE data_subject_requests
SET description = detail
WHERE description IS NULL AND detail IS NOT NULL;

UPDATE data_subject_requests
SET review_note = response
WHERE review_note IS NULL AND response IS NOT NULL;

ALTER TABLE data_subject_requests DROP CONSTRAINT IF EXISTS chk_data_subject_requests_type;
ALTER TABLE data_subject_requests ADD CONSTRAINT chk_data_subject_requests_type
    CHECK (request_type IN ('ACCESS', 'CORRECTION', 'DELETION', 'ERASURE', 'OBJECTION'));

CREATE INDEX IF NOT EXISTS idx_data_requests_status_due ON data_subject_requests(status, due_at ASC);

-- 17. Evolve audit_logs
ALTER TABLE audit_logs ADD COLUMN IF NOT EXISTS is_fallback_override BOOLEAN DEFAULT FALSE NOT NULL;

CREATE INDEX IF NOT EXISTS idx_audit_fallback_override ON audit_logs(is_fallback_override, created_at DESC);

-- 18. Evolve refresh_tokens
CREATE INDEX IF NOT EXISTS idx_refresh_tokens_expires ON refresh_tokens(expires_at);
