-- ==============================================================================
-- Overview: Hợp đồng Dữ liệu Vật lý Chuẩn (PostgreSQL 16+)
--   Lược đồ DDL hợp nhất cho Hệ thống Điểm danh Khuôn mặt Doanh nghiệp (FAS),
--   bao gồm cơ cấu tổ chức đa cơ sở (Site, Department), nhân sự & PIN ngoại tuyến
--   gắn thiết bị, ca làm việc, ngày lễ, nghỉ phép, cụm Kiosk, mẫu sinh trắc học
--   mã hóa AES-256-GCM, nhật ký điểm danh cố định múi giờ, lịch sử chỉnh sửa công,
--   đơn giải trình, hàng đợi lỗi đồng bộ (DLQ), kỳ lương, thông báo, nhật ký kiểm
--   toán bất biến và các bảng tuân thủ Luật 91/2025/QH15 & Nghị định 356/2025/NĐ-CP.
-- inputs: [srs, architecture]
-- Traces: [FR-02][FR-03][FR-04][FR-05][FR-06][FR-07][FR-08][FR-09][FR-10][FR-11][FR-12][FR-13][FR-14][FR-15][FR-16][FR-17][FR-18][FR-19][FR-20][FR-21][FR-22][FR-23]
-- ==============================================================================

-- 0. Extensions & Persistent Monotonic Revocation Watermark Sequence [FR-07][FR-11][FR-12][FR-19][FR-20]
CREATE EXTENSION IF NOT EXISTS btree_gist;
CREATE SEQUENCE IF NOT EXISTS kiosk_sync_watermark_seq START 1;

-- 1. Physical Sites (Multi-Site Partitioning & Timezone Boundary) [FR-11][FR-13][FR-20]
CREATE TABLE IF NOT EXISTS sites (
    id BIGSERIAL PRIMARY KEY,
    site_code VARCHAR(32) NOT NULL UNIQUE,
    site_name VARCHAR(128) NOT NULL,
    timezone VARCHAR(64) NOT NULL DEFAULT 'Asia/Ho_Chi_Minh',
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_sites_active ON sites(is_active);

-- 2. Organizational Departments [FR-11][FR-14][FR-18]
CREATE TABLE IF NOT EXISTS departments (
    id BIGSERIAL PRIMARY KEY,
    department_code VARCHAR(32) NOT NULL UNIQUE,
    department_name VARCHAR(128) NOT NULL,
    site_id BIGINT REFERENCES sites(id) ON DELETE RESTRICT,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_departments_site ON departments(site_id);
CREATE INDEX IF NOT EXISTS idx_departments_active ON departments(is_active);

-- 3. Users & Employee Identities (Decoupled Employment & Biometric Lifecycle + PIN Vault Material) [FR-05][FR-08][FR-10][FR-19][FR-22][FR-23]
CREATE TABLE IF NOT EXISTS users (
    id BIGSERIAL PRIMARY KEY,
    employee_code VARCHAR(32) NOT NULL UNIQUE,
    full_name VARCHAR(128) NOT NULL,
    email VARCHAR(128) NOT NULL, -- Duy nhất không phân biệt hoa/thường qua uq_users_email_lower (LOWER(email))
    password_hash VARCHAR(255), -- NULL khi tạo mới [FR-19] hoặc nhập hàng loạt [FR-22]; kích hoạt qua luồng tự đặt mật khẩu [FR-23]
    site_id BIGINT NOT NULL REFERENCES sites(id) ON DELETE RESTRICT,
    department_id BIGINT REFERENCES departments(id) ON DELETE SET NULL,
    role VARCHAR(32) NOT NULL DEFAULT 'EMPLOYEE',
    employment_status VARCHAR(32) NOT NULL DEFAULT 'ACTIVE',
    biometric_status VARCHAR(32) NOT NULL DEFAULT 'NOT_CONSENTED',
    token_version INT NOT NULL DEFAULT 1,
    user_pin_salt BYTEA,
    pin_verifier_hash BYTEA,
    encrypted_pin_kdf BYTEA,
    pin_kdf_nonce BYTEA,
    pin_key_version SMALLINT NOT NULL DEFAULT 1,
    pin_updated_at TIMESTAMPTZ,
    pin_failed_attempts INT NOT NULL DEFAULT 0,
    pin_locked_at TIMESTAMPTZ,
    pin_locked_until TIMESTAMPTZ,
    terminated_date DATE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT chk_users_role CHECK (role IN ('ADMIN', 'HR_MANAGER', 'EMPLOYEE', 'DPO')),
    CONSTRAINT chk_users_employment_status CHECK (employment_status IN ('ACTIVE', 'SUSPENDED', 'TERMINATED')),
    CONSTRAINT chk_users_biometric_status CHECK (biometric_status IN ('NOT_CONSENTED', 'CONSENTED_PENDING_ENROLL', 'ENROLLED', 'WITHDRAWN')),
    CONSTRAINT chk_users_token_version CHECK (token_version >= 1),
    CONSTRAINT chk_users_pin_key_version CHECK (pin_key_version >= 1),
    CONSTRAINT chk_users_pin_failed_attempts CHECK (pin_failed_attempts >= 0),
    CONSTRAINT chk_users_pin_vault_atomicity CHECK (
        (user_pin_salt IS NULL AND pin_verifier_hash IS NULL AND encrypted_pin_kdf IS NULL AND pin_kdf_nonce IS NULL AND pin_updated_at IS NULL)
        OR (user_pin_salt IS NOT NULL AND pin_verifier_hash IS NOT NULL AND encrypted_pin_kdf IS NOT NULL AND pin_kdf_nonce IS NOT NULL AND pin_updated_at IS NOT NULL AND OCTET_LENGTH(pin_kdf_nonce) = 12)
    ),
    CONSTRAINT chk_users_pin_lock_window CHECK (pin_locked_at IS NULL OR pin_locked_until IS NULL OR pin_locked_at <= pin_locked_until),
    CONSTRAINT chk_users_terminated_date CHECK (employment_status <> 'TERMINATED' OR terminated_date IS NOT NULL)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_users_email_lower ON users (LOWER(email));
CREATE INDEX IF NOT EXISTS idx_users_site ON users(site_id);
CREATE INDEX IF NOT EXISTS idx_users_department ON users(department_id);
CREATE INDEX IF NOT EXISTS idx_users_employment_status ON users(employment_status);
CREATE INDEX IF NOT EXISTS idx_users_biometric_status ON users(biometric_status);
CREATE INDEX IF NOT EXISTS idx_users_role_active ON users(role, employment_status);
CREATE INDEX IF NOT EXISTS idx_users_terminated_date ON users(terminated_date) WHERE employment_status = 'TERMINATED';

-- 4. Additional Allowed Sites per User (Multi-Site Roaming Gallery & Offline PIN Scope) [FR-02][FR-05][FR-07][FR-19]
CREATE TABLE IF NOT EXISTS user_allowed_sites (
    user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    site_id BIGINT NOT NULL REFERENCES sites(id) ON DELETE RESTRICT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (user_id, site_id)
);

CREATE INDEX IF NOT EXISTS idx_user_allowed_sites_site ON user_allowed_sites(site_id);

-- 5. Work Shifts (Overnight & Shift Pairing Window Support) [FR-11][FR-13]
CREATE TABLE IF NOT EXISTS shifts (
    id BIGSERIAL PRIMARY KEY,
    shift_code VARCHAR(32) NOT NULL UNIQUE,
    shift_name VARCHAR(64) NOT NULL,
    start_time TIME WITHOUT TIME ZONE NOT NULL,
    end_time TIME WITHOUT TIME ZONE NOT NULL,
    working_days VARCHAR(64) NOT NULL, -- Danh sách thứ phân tách dấu phẩy theo chuẩn MON,TUE,WED,THU,FRI,SAT,SUN (ánh xạ danh sách ngày làm việc trong SRS)
    grace_period_minutes INT NOT NULL DEFAULT 15,
    max_pairing_window_hours INT NOT NULL DEFAULT 16,
    is_overnight BOOLEAN NOT NULL DEFAULT FALSE,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT chk_shifts_working_days_nonempty CHECK (LENGTH(TRIM(working_days)) > 0),
    CONSTRAINT chk_shifts_grace_period CHECK (grace_period_minutes BETWEEN 0 AND 60),
    CONSTRAINT chk_shifts_pairing_window CHECK (max_pairing_window_hours BETWEEN 8 AND 20)
);

CREATE INDEX IF NOT EXISTS idx_shifts_active ON shifts(is_active);

-- 6. Employee Shift Assignments (Non-Overlapping Effective Ranges) [FR-11][FR-13][FR-17]
CREATE TABLE IF NOT EXISTS employee_shifts (
    id BIGSERIAL PRIMARY KEY,
    user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    shift_id BIGINT NOT NULL REFERENCES shifts(id) ON DELETE RESTRICT,
    effective_from DATE NOT NULL,
    effective_to DATE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT chk_emp_shifts_date_range CHECK (effective_to IS NULL OR effective_from <= effective_to),
    CONSTRAINT excl_emp_shifts_no_overlap EXCLUDE USING gist (
        user_id WITH =,
        daterange(effective_from, COALESCE(effective_to, 'infinity'::date), '[]') WITH &&
    )
);

CREATE INDEX IF NOT EXISTS idx_emp_shifts_lookup ON employee_shifts(user_id, effective_from, effective_to);
CREATE INDEX IF NOT EXISTS idx_emp_shifts_shift_id ON employee_shifts(shift_id);

-- 7. Company-Wide and Per-Site Holidays [FR-12][FR-13][FR-17]
CREATE TABLE IF NOT EXISTS holidays (
    id BIGSERIAL PRIMARY KEY,
    site_id BIGINT REFERENCES sites(id) ON DELETE RESTRICT,
    holiday_date DATE NOT NULL,
    name VARCHAR(128) NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_holidays_global_date ON holidays(holiday_date) WHERE site_id IS NULL AND is_active = TRUE;
CREATE UNIQUE INDEX IF NOT EXISTS uq_holidays_site_date ON holidays(site_id, holiday_date) WHERE site_id IS NOT NULL AND is_active = TRUE;
CREATE INDEX IF NOT EXISTS idx_holidays_date_active ON holidays(holiday_date, is_active);

-- 8. Approved Employee Leave Records (No Self-Approval Enforced) [FR-12][FR-13][FR-17]
CREATE TABLE IF NOT EXISTS leave_records (
    id BIGSERIAL PRIMARY KEY,
    user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    leave_type VARCHAR(32) NOT NULL,
    start_date DATE NOT NULL,
    end_date DATE NOT NULL,
    status VARCHAR(16) NOT NULL DEFAULT 'ACTIVE',
    note TEXT,
    recorded_by BIGINT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT chk_leave_records_type CHECK (leave_type IN ('ANNUAL_LEAVE', 'SICK_LEAVE', 'UNPAID_LEAVE', 'MATERNITY_LEAVE', 'SPECIAL_LEAVE', 'OTHER')),
    CONSTRAINT chk_leave_records_status CHECK (status IN ('ACTIVE', 'CANCELLED')),
    CONSTRAINT chk_leave_records_date_range CHECK (start_date <= end_date),
    CONSTRAINT chk_leave_records_no_self_approval CHECK (recorded_by <> user_id),
    CONSTRAINT excl_leave_records_no_overlap EXCLUDE USING gist (
        user_id WITH =,
        daterange(start_date, end_date, '[]') WITH &&
    ) WHERE (status = 'ACTIVE')
);

CREATE INDEX IF NOT EXISTS idx_leave_records_user_dates ON leave_records(user_id, status, start_date, end_date);
CREATE INDEX IF NOT EXISTS idx_leave_records_recorded_by ON leave_records(recorded_by);

-- 9. Authorized Edge Kiosks (Site-Bound with Bounded Offline Cache TTL) [FR-04][FR-20]
CREATE TABLE IF NOT EXISTS kiosks (
    id VARCHAR(64) PRIMARY KEY,
    site_id BIGINT NOT NULL REFERENCES sites(id) ON DELETE RESTRICT,
    location_name VARCHAR(128) NOT NULL,
    secret_hash VARCHAR(255) NOT NULL, -- Băm BCrypt khóa bí mật Kiosk (đồng nhất Kiosk.secret_hash trong SRS Domain Model)
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    offline_cache_ttl_hours INT NOT NULL DEFAULT 24,
    last_ping_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT chk_kiosks_offline_ttl CHECK (offline_cache_ttl_hours BETWEEN 1 AND 168)
);

CREATE INDEX IF NOT EXISTS idx_kiosks_site ON kiosks(site_id);
CREATE INDEX IF NOT EXISTS idx_kiosks_active_ping ON kiosks(is_active, last_ping_at DESC);

-- 10. Encrypted ArcFace 512D Biometric Templates (AES-256-GCM + AAD + Key Version) [FR-02][FR-06][FR-07][FR-08][FR-10]
CREATE TABLE IF NOT EXISTS biometric_templates (
    id BIGSERIAL PRIMARY KEY,
    user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    pose_type VARCHAR(20) NOT NULL DEFAULT 'FRONTAL',
    encrypted_vector BYTEA NOT NULL,
    encryption_nonce BYTEA NOT NULL,
    key_version SMALLINT NOT NULL DEFAULT 1,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT chk_biometric_pose_type CHECK (pose_type IN ('FRONTAL', 'LEFT_TILT', 'RIGHT_TILT')),
    CONSTRAINT chk_biometric_key_version CHECK (key_version >= 1),
    CONSTRAINT chk_biometric_nonce_len CHECK (OCTET_LENGTH(encryption_nonce) = 12)
);

CREATE INDEX IF NOT EXISTS idx_biometric_user_active ON biometric_templates(user_id, is_active);
CREATE INDEX IF NOT EXISTS idx_biometric_user_pose_active ON biometric_templates(user_id, pose_type, is_active);
CREATE UNIQUE INDEX IF NOT EXISTS uq_biometric_user_pose_active ON biometric_templates(user_id, pose_type) WHERE is_active = TRUE;
CREATE INDEX IF NOT EXISTS idx_biometric_disposal_scope ON biometric_templates(user_id, is_active, created_at);

-- 11. OTP Enrollment Sessions & Informed Consent Evidence (O(1) Lookup Index) [FR-06][FR-07][FR-08]
CREATE TABLE IF NOT EXISTS enrollment_sessions (
    id BIGSERIAL PRIMARY KEY,
    user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    session_purpose VARCHAR(32) NOT NULL DEFAULT 'INITIAL_ENROLL',
    otp_hash VARCHAR(255) NOT NULL,
    otp_lookup_hash VARCHAR(128) NOT NULL,
    is_used BOOLEAN NOT NULL DEFAULT FALSE,
    expires_at TIMESTAMPTZ NOT NULL,
    consent_version VARCHAR(32) NOT NULL,
    consent_signed_at TIMESTAMPTZ NOT NULL,
    client_ip VARCHAR(45) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT chk_enrollment_purpose CHECK (session_purpose IN ('INITIAL_ENROLL', 'RE_ENROLL'))
);

CREATE INDEX IF NOT EXISTS idx_enrollment_otp_lookup ON enrollment_sessions(otp_lookup_hash, is_used, expires_at);
CREATE INDEX IF NOT EXISTS idx_enrollment_consent ON enrollment_sessions(user_id, consent_signed_at DESC);

-- 12. Attendance Punch Logs (Immutable Site Timezone, Work Date & Offline PIN Post-Verification) [FR-02][FR-03][FR-04][FR-05][FR-13][FR-15][FR-16]
CREATE TABLE IF NOT EXISTS attendance_logs (
    id BIGSERIAL PRIMARY KEY,
    user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    kiosk_id VARCHAR(64) REFERENCES kiosks(id) ON DELETE RESTRICT,
    capture_source VARCHAR(32) NOT NULL,
    punch_type VARCHAR(16) NOT NULL,
    punch_timestamp TIMESTAMPTZ NOT NULL,
    site_timezone VARCHAR(64) NOT NULL,
    work_date DATE NOT NULL,
    status VARCHAR(32) NOT NULL DEFAULT 'ON_TIME',
    late_minutes INT NOT NULL DEFAULT 0,
    overtime_minutes INT NOT NULL DEFAULT 0,
    is_offline_sync BOOLEAN NOT NULL DEFAULT FALSE,
    offline_pin_verified BOOLEAN NOT NULL DEFAULT FALSE,
    verifier_pin_updated_at TIMESTAMPTZ,
    idempotency_key VARCHAR(64),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_attendance_user_timestamp UNIQUE (user_id, punch_timestamp),
    CONSTRAINT chk_attendance_capture_source CHECK (capture_source IN ('KIOSK_FACE', 'KIOSK_PIN', 'EXCUSE_APPROVED', 'HR_MANUAL')),
    CONSTRAINT chk_attendance_punch_type CHECK (punch_type IN ('CHECK_IN', 'CHECK_OUT')),
    CONSTRAINT chk_attendance_status CHECK (status IN ('ON_TIME', 'LATE', 'EARLY_LEAVE', 'OVERTIME', 'ANOMALOUS', 'INCOMPLETE')),
    CONSTRAINT chk_attendance_kiosk_or_manual CHECK ((kiosk_id IS NOT NULL) OR (capture_source IN ('EXCUSE_APPROVED', 'HR_MANUAL'))),
    CONSTRAINT chk_attendance_minutes_nonneg CHECK (late_minutes >= 0 AND overtime_minutes >= 0),
    CONSTRAINT chk_attendance_overtime_15m CHECK (overtime_minutes % 15 = 0)
);

CREATE INDEX IF NOT EXISTS idx_attendance_user_work_date ON attendance_logs(user_id, work_date DESC, punch_timestamp ASC);
CREATE INDEX IF NOT EXISTS idx_attendance_user_timestamp ON attendance_logs(user_id, punch_timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_attendance_kiosk_time ON attendance_logs(kiosk_id, punch_timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_attendance_work_date_status ON attendance_logs(work_date, status);
CREATE INDEX IF NOT EXISTS idx_attendance_status_time ON attendance_logs(status, punch_timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_attendance_idempotency_key ON attendance_logs(idempotency_key) WHERE idempotency_key IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_attendance_kiosk_idempotency ON attendance_logs(kiosk_id, idempotency_key) WHERE idempotency_key IS NOT NULL;

-- 13. Append-Only Attendance Modification History [FR-04][FR-15][FR-16]
CREATE TABLE IF NOT EXISTS attendance_modification_history (
    id BIGSERIAL PRIMARY KEY,
    attendance_log_id BIGINT NOT NULL REFERENCES attendance_logs(id) ON DELETE RESTRICT,
    original_timestamp TIMESTAMPTZ,
    updated_timestamp TIMESTAMPTZ NOT NULL,
    original_status VARCHAR(32),
    updated_status VARCHAR(32) NOT NULL,
    modified_by BIGINT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    reason TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP, -- Thời điểm ghi nhận chỉnh sửa công
    CONSTRAINT chk_att_mod_original_status CHECK (original_status IS NULL OR original_status IN ('ON_TIME', 'LATE', 'EARLY_LEAVE', 'OVERTIME', 'ANOMALOUS', 'INCOMPLETE')),
    CONSTRAINT chk_att_mod_updated_status CHECK (updated_status IN ('ON_TIME', 'LATE', 'EARLY_LEAVE', 'OVERTIME', 'ANOMALOUS', 'INCOMPLETE')),
    CONSTRAINT chk_att_mod_reason_nonempty CHECK (LENGTH(TRIM(reason)) > 0)
);

CREATE INDEX IF NOT EXISTS idx_att_mod_history_log_id ON attendance_modification_history(attendance_log_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_att_mod_history_modified_by ON attendance_modification_history(modified_by);

-- 14. Attendance Excuse Requests (ADJUST_PUNCH & MISSING_PUNCH + No Self-Approval) [FR-15][FR-17]
CREATE TABLE IF NOT EXISTS excuse_requests (
    id BIGSERIAL PRIMARY KEY,
    user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    excuse_type VARCHAR(32) NOT NULL,
    attendance_log_id BIGINT REFERENCES attendance_logs(id) ON DELETE RESTRICT,
    target_date DATE NOT NULL,
    punch_type VARCHAR(16) NOT NULL,
    requested_punch_timestamp TIMESTAMPTZ,
    reason TEXT NOT NULL,
    status VARCHAR(32) NOT NULL DEFAULT 'PENDING',
    rejection_reason TEXT,
    decided_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
    decided_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT chk_excuse_type CHECK (excuse_type IN ('ADJUST_PUNCH', 'MISSING_PUNCH')),
    CONSTRAINT chk_excuse_punch_type CHECK (punch_type IN ('CHECK_IN', 'CHECK_OUT')),
    CONSTRAINT chk_excuse_status CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED')),
    CONSTRAINT chk_excuse_no_self_approval CHECK (decided_by IS NULL OR decided_by <> user_id),
    CONSTRAINT chk_excuse_type_fields CHECK (
        (excuse_type = 'ADJUST_PUNCH' AND attendance_log_id IS NOT NULL)
        OR (excuse_type = 'MISSING_PUNCH' AND attendance_log_id IS NULL AND requested_punch_timestamp IS NOT NULL)
    ),
    CONSTRAINT chk_excuse_rejection_reason CHECK (status <> 'REJECTED' OR (rejection_reason IS NOT NULL AND LENGTH(TRIM(rejection_reason)) > 0))
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_excuse_pending_adjust ON excuse_requests(user_id, attendance_log_id) WHERE status = 'PENDING' AND excuse_type = 'ADJUST_PUNCH';
CREATE UNIQUE INDEX IF NOT EXISTS uq_excuse_pending_missing ON excuse_requests(user_id, target_date, punch_type) WHERE status = 'PENDING' AND excuse_type = 'MISSING_PUNCH';
CREATE INDEX IF NOT EXISTS idx_excuse_user_status ON excuse_requests(user_id, status);
CREATE INDEX IF NOT EXISTS idx_excuse_status_created ON excuse_requests(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_excuse_attendance_log ON excuse_requests(attendance_log_id);
CREATE INDEX IF NOT EXISTS idx_excuse_target_date ON excuse_requests(user_id, target_date);
CREATE INDEX IF NOT EXISTS idx_excuse_pending_target_date ON excuse_requests(target_date) WHERE status = 'PENDING';
CREATE INDEX IF NOT EXISTS idx_excuse_decided_by ON excuse_requests(decided_by);

-- 15. Offline Sync Conflicts (DLQ Quarantine & Audited Resolution) [FR-04][FR-05][FR-17]
CREATE TABLE IF NOT EXISTS offline_sync_conflicts (
    id BIGSERIAL PRIMARY KEY,
    kiosk_id VARCHAR(64) NOT NULL REFERENCES kiosks(id) ON DELETE RESTRICT,
    local_record_id VARCHAR(64) NOT NULL,
    user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    punch_timestamp TIMESTAMPTZ NOT NULL,
    capture_source VARCHAR(32) NOT NULL,
    failure_code VARCHAR(64) NOT NULL,
    failure_detail TEXT,
    status VARCHAR(32) NOT NULL DEFAULT 'OPEN',
    resolved_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
    resolved_at TIMESTAMPTZ,
    resolution_note TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_offline_conflict_kiosk_local UNIQUE (kiosk_id, local_record_id),
    CONSTRAINT chk_offline_conflict_capture_source CHECK (capture_source IN ('KIOSK_FACE', 'KIOSK_PIN')),
    CONSTRAINT chk_offline_conflict_status CHECK (status IN ('OPEN', 'RESOLVED_MANUAL', 'DISMISSED')),
    CONSTRAINT chk_offline_conflict_no_self_approval CHECK (resolved_by IS NULL OR resolved_by <> user_id),
    CONSTRAINT chk_offline_conflict_resolution_note CHECK (status = 'OPEN' OR (resolution_note IS NOT NULL AND LENGTH(TRIM(resolution_note)) > 0))
);

CREATE INDEX IF NOT EXISTS idx_offline_conflicts_status_created ON offline_sync_conflicts(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_offline_conflicts_open_punch_time ON offline_sync_conflicts(punch_timestamp) WHERE status = 'OPEN';
CREATE INDEX IF NOT EXISTS idx_offline_conflicts_kiosk_status ON offline_sync_conflicts(kiosk_id, status, resolved_at);
CREATE INDEX IF NOT EXISTS idx_offline_conflicts_user ON offline_sync_conflicts(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_offline_conflicts_resolved_by ON offline_sync_conflicts(resolved_by);

-- 16. Monthly Payroll Periods (FOR SHARE / FOR UPDATE Lock Boundary) [FR-17]
CREATE TABLE IF NOT EXISTS payroll_periods (
    id BIGSERIAL PRIMARY KEY,
    period_year INT NOT NULL,
    period_month INT NOT NULL,
    status VARCHAR(16) NOT NULL DEFAULT 'OPEN',
    locked_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
    locked_at TIMESTAMPTZ,
    unlocked_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
    unlocked_at TIMESTAMPTZ,
    unlock_reason TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_payroll_period UNIQUE (period_year, period_month),
    CONSTRAINT chk_payroll_period_month CHECK (period_month BETWEEN 1 AND 12),
    CONSTRAINT chk_payroll_periods_status CHECK (status IN ('OPEN', 'LOCKED'))
);

CREATE INDEX IF NOT EXISTS idx_payroll_period_status ON payroll_periods(status);
CREATE INDEX IF NOT EXISTS idx_payroll_periods_locked_by ON payroll_periods(locked_by);
CREATE INDEX IF NOT EXISTS idx_payroll_periods_unlocked_by ON payroll_periods(unlocked_by);

-- 17. Consent Withdrawals & 7-Day Biometric Disposal Queue [FR-08][FR-10]
CREATE TABLE IF NOT EXISTS consent_withdrawals (
    id BIGSERIAL PRIMARY KEY,
    user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    withdrawn_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    client_ip VARCHAR(45) NOT NULL,
    biometric_disposal_due_at TIMESTAMPTZ NOT NULL,
    processed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_consent_withdrawals_user ON consent_withdrawals(user_id, withdrawn_at DESC);
CREATE INDEX IF NOT EXISTS idx_consent_withdrawals_disposal ON consent_withdrawals(biometric_disposal_due_at, processed_at);

-- 18. Data Subject Requests (DSR: ACCESS / CORRECTION / ERASURE + 72h SLA) [FR-09]
CREATE TABLE IF NOT EXISTS data_subject_requests (
    id BIGSERIAL PRIMARY KEY,
    user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    request_type VARCHAR(32) NOT NULL,
    description TEXT NOT NULL,
    status VARCHAR(32) NOT NULL DEFAULT 'RECEIVED',
    due_at TIMESTAMPTZ NOT NULL,
    handled_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
    review_note TEXT,
    responded_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT chk_data_subject_requests_type CHECK (request_type IN ('ACCESS', 'CORRECTION', 'ERASURE')),
    CONSTRAINT chk_data_subject_requests_status CHECK (status IN ('RECEIVED', 'IN_PROGRESS', 'FULFILLED', 'REJECTED')),
    CONSTRAINT chk_dsr_description_length CHECK (LENGTH(TRIM(description)) BETWEEN 10 AND 2000),
    CONSTRAINT chk_dsr_rejection_note CHECK (status <> 'REJECTED' OR (review_note IS NOT NULL AND LENGTH(TRIM(review_note)) > 0))
);

CREATE INDEX IF NOT EXISTS idx_data_requests_user_status ON data_subject_requests(user_id, status);
CREATE INDEX IF NOT EXISTS idx_data_requests_status_due ON data_subject_requests(status, due_at ASC);
CREATE INDEX IF NOT EXISTS idx_data_requests_handled_by ON data_subject_requests(handled_by);

-- 19. Immutable Append-Only Audit Logs (with Admin Fallback Override Flag) [FR-21]
CREATE TABLE IF NOT EXISTS audit_logs (
    id BIGSERIAL PRIMARY KEY,
    actor_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
    actor_email VARCHAR(128),
    action VARCHAR(64) NOT NULL,
    entity_type VARCHAR(64) NOT NULL,
    entity_id VARCHAR(64),
    before_state JSONB,
    after_state JSONB,
    ip_address VARCHAR(45),
    is_fallback_override BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_entity ON audit_logs(entity_type, entity_id);
CREATE INDEX IF NOT EXISTS idx_audit_actor ON audit_logs(actor_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_action ON audit_logs(action, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_entity_type_created ON audit_logs(entity_type, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_fallback_override ON audit_logs(is_fallback_override, created_at DESC) WHERE is_fallback_override = TRUE;

-- 20. Revocable Refresh Tokens (Hashed, 7-Day TTL) [FR-19]
-- Ánh xạ thực thể logic AuthSession trong SRS Domain Model
CREATE TABLE IF NOT EXISTS refresh_tokens (
    id BIGSERIAL PRIMARY KEY,
    user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash VARCHAR(255) NOT NULL UNIQUE,
    expires_at TIMESTAMPTZ NOT NULL,
    revoked_at TIMESTAMPTZ,
    client_ip VARCHAR(45),
    user_agent VARCHAR(255),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_refresh_tokens_user ON refresh_tokens(user_id, revoked_at);
CREATE INDEX IF NOT EXISTS idx_refresh_tokens_expires ON refresh_tokens(expires_at);

-- 21. In-App Notifications [FR-04][FR-09][FR-14][FR-15][FR-17][FR-19]
CREATE TABLE IF NOT EXISTS notifications (
    id BIGSERIAL PRIMARY KEY,
    user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    event_type VARCHAR(64) NOT NULL,
    title VARCHAR(255) NOT NULL,
    body VARCHAR(1000),
    reference_type VARCHAR(64),
    reference_id VARCHAR(64),
    read_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT chk_notifications_event_type CHECK (
        event_type IN (
            'ACCOUNT_CREATED',
            'SESSION_REVOKED',
            'PIN_LOCKED',
            'EXCUSE_REQUEST_DECIDED',
            'CONSENT_WITHDRAWN',
            'PAYROLL_PERIOD_LOCKED',
            'DATA_REQUEST_UPDATED',
            'DSR_SLA_WARNING',
            'OFFLINE_SYNC_CONFLICT_RESOLVED'
        )
    )
);

CREATE INDEX IF NOT EXISTS idx_notifications_user_read ON notifications(user_id, read_at);
CREATE INDEX IF NOT EXISTS idx_notifications_user_unread ON notifications(user_id, created_at DESC) WHERE read_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_notifications_user_created ON notifications(user_id, created_at DESC);

-- 22. One-Time Password Reset & Account Activation Tokens (HMAC-SHA256, 15-Minute TTL) [FR-23]
CREATE TABLE IF NOT EXISTS password_reset_tokens (
    id BIGSERIAL PRIMARY KEY,
    user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash VARCHAR(64) NOT NULL UNIQUE,
    expires_at TIMESTAMPTZ NOT NULL,
    used_at TIMESTAMPTZ,
    requested_ip VARCHAR(45),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT chk_password_reset_expires CHECK (expires_at > created_at)
);

CREATE INDEX IF NOT EXISTS idx_password_reset_user_active ON password_reset_tokens(user_id, created_at DESC) WHERE used_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_password_reset_expires ON password_reset_tokens(expires_at);
