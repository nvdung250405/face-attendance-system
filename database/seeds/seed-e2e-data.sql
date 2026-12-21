-- Comprehensive E2E / Demo seed data (fas-postgres).
-- Scoped strictly to seed accounts (employee_code LIKE 'NV-%' OR employee_code = 'ADMIN-001').
-- PIN/biometric values are synthetic test fixtures. Legal basis: Luật 91/2025/QH15 & Nghị định 356/2025/NĐ-CP.
-- Usage:
--   docker exec -i fas-postgres psql -v ON_ERROR_STOP=1 -U fas_admin -d fas_db < database/seeds/seed-e2e-data.sql

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto;

INSERT INTO sites (site_code, site_name, timezone, is_active)
VALUES ('SITE-HQ', 'Trụ sở chính', 'Asia/Ho_Chi_Minh', TRUE)
ON CONFLICT (site_code) DO NOTHING;

INSERT INTO kiosks (id, location_name, site_id, secret_token_hash, is_active, last_ping_at, created_at)
VALUES
    (
        'KIOSK-LOBBY-01',
        'Sảnh Chính Tòa Nhà A - Cửa Vào 01',
        (SELECT id FROM sites WHERE site_code = 'SITE-HQ'),
        crypt('kiosk-secret-lobby-01', gen_salt('bf', 10)),
        TRUE,
        CURRENT_TIMESTAMP - INTERVAL '30 seconds',
        CURRENT_TIMESTAMP - INTERVAL '60 days'
    ),
    (
        'KIOSK-LOBBY-02',
        'Cổng Phụ Tòa Nhà B - Cửa Vào 02',
        (SELECT id FROM sites WHERE site_code = 'SITE-HQ'),
        crypt('kiosk-secret-lobby-02', gen_salt('bf', 10)),
        TRUE,
        CURRENT_TIMESTAMP - INTERVAL '7 minutes',
        CURRENT_TIMESTAMP - INTERVAL '45 days'
    ),
    (
        'KIOSK-GATE-01',
        'Cổng Bảo Vệ - Khu Nhà Máy & Sản Xuất',
        (SELECT id FROM sites WHERE site_code = 'SITE-HQ'),
        crypt('kiosk-secret-gate-01', gen_salt('bf', 10)),
        TRUE,
        CURRENT_TIMESTAMP - INTERVAL '1 minute',
        CURRENT_TIMESTAMP - INTERVAL '30 days'
    ),
    (
        'KIOSK-WAREHOUSE',
        'Cửa Nhập Hàng - Khu Kho Vận',
        (SELECT id FROM sites WHERE site_code = 'SITE-HQ'),
        crypt('kiosk-secret-warehouse', gen_salt('bf', 10)),
        FALSE,
        CURRENT_TIMESTAMP - INTERVAL '3 days',
        CURRENT_TIMESTAMP - INTERVAL '20 days'
    )
ON CONFLICT (id) DO UPDATE
SET location_name = EXCLUDED.location_name,
    site_id = EXCLUDED.site_id,
    is_active = EXCLUDED.is_active,
    last_ping_at = EXCLUDED.last_ping_at,
    updated_at = CURRENT_TIMESTAMP;

INSERT INTO shifts (shift_code, shift_name, start_time, end_time, working_days, grace_period_minutes, is_overnight, is_active, created_at)
VALUES
    ('CA-HANH-CHINH', 'Ca Hành Chính Văn Phòng', '08:00:00', '17:00:00', 'MON,TUE,WED,THU,FRI',     15, FALSE, TRUE, CURRENT_TIMESTAMP - INTERVAL '90 days'),
    ('CA-SANG',       'Ca Sáng Sản Xuất',        '06:00:00', '14:00:00', 'MON,TUE,WED,THU,FRI,SAT', 15, FALSE, TRUE, CURRENT_TIMESTAMP - INTERVAL '90 days'),
    ('CA-CHIEU',      'Ca Chiều Sản Xuất',       '14:00:00', '22:00:00', 'MON,TUE,WED,THU,FRI,SAT', 15, FALSE, TRUE, CURRENT_TIMESTAMP - INTERVAL '90 days'),
    ('CA-DEM',        'Ca Đêm Nhà Xưởng',        '22:00:00', '06:00:00', 'MON,TUE,WED,THU,FRI,SAT', 15, TRUE,  TRUE, CURRENT_TIMESTAMP - INTERVAL '90 days')
ON CONFLICT (shift_code) DO UPDATE
SET shift_name = EXCLUDED.shift_name,
    start_time = EXCLUDED.start_time,
    end_time = EXCLUDED.end_time,
    working_days = EXCLUDED.working_days,
    grace_period_minutes = EXCLUDED.grace_period_minutes,
    is_overnight = EXCLUDED.is_overnight,
    is_active = EXCLUDED.is_active,
    updated_at = CURRENT_TIMESTAMP;

INSERT INTO users (
    employee_code,
    full_name,
    email,
    password_hash,
    role,
    status,
    employment_status,
    biometric_status,
    site_id,
    department,
    pin_hash,
    created_at,
    updated_at
)
VALUES (
    'ADMIN-001',
    'Administrator Hệ Thống',
    'admin@fas.com',
    crypt('Admin@123456', gen_salt('bf', 10)),
    'ADMIN',
    'ACTIVE',
    'ACTIVE',
    'NOT_CONSENTED',
    (SELECT id FROM sites WHERE site_code = 'SITE-HQ'),
    'Ban Quản Trị Hệ Thống',
    crypt('123456', gen_salt('bf', 10)),
    CURRENT_TIMESTAMP - INTERVAL '120 days',
    CURRENT_TIMESTAMP
)
ON CONFLICT (email) DO UPDATE
SET employee_code = 'ADMIN-001',
    full_name = 'Administrator Hệ Thống',
    password_hash = crypt('Admin@123456', gen_salt('bf', 10)),
    pin_hash = crypt('123456', gen_salt('bf', 10)),
    role = 'ADMIN',
    status = 'ACTIVE',
    employment_status = 'ACTIVE',
    biometric_status = 'NOT_CONSENTED',
    site_id = (SELECT id FROM sites WHERE site_code = 'SITE-HQ'),
    department = 'Ban Quản Trị Hệ Thống',
    updated_at = CURRENT_TIMESTAMP;

INSERT INTO users (
    employee_code,
    full_name,
    email,
    password_hash,
    role,
    status,
    employment_status,
    biometric_status,
    site_id,
    department,
    pin_hash,
    created_at,
    updated_at
)
VALUES
    (
        'NV-HR01',
        'Trần Thị Bích',
        'hr@fas.com',
        crypt('Hr@123456', gen_salt('bf', 10)),
        'HR_MANAGER',
        'ACTIVE',
        'ACTIVE',
        'ENROLLED',
        (SELECT id FROM sites WHERE site_code = 'SITE-HQ'),
        'Phòng Nhân sự & Đào tạo',
        crypt('123456', gen_salt('bf', 10)),
        CURRENT_TIMESTAMP - INTERVAL '100 days',
        CURRENT_TIMESTAMP
    ),
    (
        'NV-DPO01',
        'Lê Văn Dũng',
        'dpo@fas.com',
        crypt('Dpo@123456', gen_salt('bf', 10)),
        'DPO',
        'ACTIVE',
        'ACTIVE',
        'NOT_CONSENTED',
        (SELECT id FROM sites WHERE site_code = 'SITE-HQ'),
        'Ban Pháp chế & Bảo mật',
        crypt('123456', gen_salt('bf', 10)),
        CURRENT_TIMESTAMP - INTERVAL '90 days',
        CURRENT_TIMESTAMP
    ),
    (
        'NV-001',
        'Nguyễn Văn A',
        'nguyenvana@fas.local',
        crypt('Admin@123', gen_salt('bf', 10)),
        'EMPLOYEE',
        'ACTIVE',
        'ACTIVE',
        'ENROLLED',
        (SELECT id FROM sites WHERE site_code = 'SITE-HQ'),
        'Phòng Kỹ thuật & Tích hợp',
        crypt('123456', gen_salt('bf', 10)),
        CURRENT_TIMESTAMP - INTERVAL '90 days',
        CURRENT_TIMESTAMP
    ),
    (
        'NV-002',
        'Trần Thị Mai',
        'tranthimai@fas.local',
        crypt('Nhanvien@123', gen_salt('bf', 10)),
        'EMPLOYEE',
        'ACTIVE',
        'ACTIVE',
        'ENROLLED',
        (SELECT id FROM sites WHERE site_code = 'SITE-HQ'),
        'Phòng Kỹ thuật & Tích hợp',
        crypt('123456', gen_salt('bf', 10)),
        CURRENT_TIMESTAMP - INTERVAL '80 days',
        CURRENT_TIMESTAMP
    ),
    (
        'NV-003',
        'Lê Hoàng Nam',
        'lehoangnam@fas.local',
        crypt('Nhanvien@123', gen_salt('bf', 10)),
        'EMPLOYEE',
        'ACTIVE',
        'ACTIVE',
        'ENROLLED',
        (SELECT id FROM sites WHERE site_code = 'SITE-HQ'),
        'Phòng Kinh doanh & Khách hàng',
        crypt('123456', gen_salt('bf', 10)),
        CURRENT_TIMESTAMP - INTERVAL '75 days',
        CURRENT_TIMESTAMP
    ),
    (
        'NV-004',
        'Phạm Quỳnh Nga',
        'phamquynhnga@fas.local',
        crypt('Nhanvien@123', gen_salt('bf', 10)),
        'EMPLOYEE',
        'ACTIVE',
        'ACTIVE',
        'ENROLLED',
        (SELECT id FROM sites WHERE site_code = 'SITE-HQ'),
        'Phòng Kế toán - Tài chính',
        crypt('123456', gen_salt('bf', 10)),
        CURRENT_TIMESTAMP - INTERVAL '70 days',
        CURRENT_TIMESTAMP
    ),
    (
        'NV-005',
        'Đỗ Minh Trí',
        'dominhtri@fas.local',
        crypt('Nhanvien@123', gen_salt('bf', 10)),
        'EMPLOYEE',
        'ACTIVE',
        'ACTIVE',
        'ENROLLED',
        (SELECT id FROM sites WHERE site_code = 'SITE-HQ'),
        'Phòng Kỹ thuật & Tích hợp',
        crypt('123456', gen_salt('bf', 10)),
        CURRENT_TIMESTAMP - INTERVAL '60 days',
        CURRENT_TIMESTAMP
    ),
    (
        'NV-006',
        'Vũ Hải Đăng',
        'vuhaidang@fas.local',
        crypt('Nhanvien@123', gen_salt('bf', 10)),
        'EMPLOYEE',
        'ACTIVE',
        'ACTIVE',
        'ENROLLED',
        (SELECT id FROM sites WHERE site_code = 'SITE-HQ'),
        'Phòng Kho vận & Logistics',
        crypt('123456', gen_salt('bf', 10)),
        CURRENT_TIMESTAMP - INTERVAL '55 days',
        CURRENT_TIMESTAMP
    ),
    (
        'NV-007',
        'Hoàng Bích Ngọc',
        'hoangbichngoc@fas.local',
        crypt('Nhanvien@123', gen_salt('bf', 10)),
        'EMPLOYEE',
        'ACTIVE',
        'ACTIVE',
        'ENROLLED',
        (SELECT id FROM sites WHERE site_code = 'SITE-HQ'),
        'Phòng Nhân sự & Đào tạo',
        crypt('123456', gen_salt('bf', 10)),
        CURRENT_TIMESTAMP - INTERVAL '50 days',
        CURRENT_TIMESTAMP
    ),
    (
        'NV-008',
        'Bùi Tuấn Anh',
        'buituananh@fas.local',
        crypt('Nhanvien@123', gen_salt('bf', 10)),
        'EMPLOYEE',
        'ACTIVE',
        'ACTIVE',
        'ENROLLED',
        (SELECT id FROM sites WHERE site_code = 'SITE-HQ'),
        'Phòng Kinh doanh & Khách hàng',
        crypt('123456', gen_salt('bf', 10)),
        CURRENT_TIMESTAMP - INTERVAL '40 days',
        CURRENT_TIMESTAMP
    ),
    (
        'NV-009',
        'Ngô Thu Thảo',
        'ngothuthao@fas.local',
        crypt('Nhanvien@123', gen_salt('bf', 10)),
        'EMPLOYEE',
        'ACTIVE',
        'ACTIVE',
        'ENROLLED',
        (SELECT id FROM sites WHERE site_code = 'SITE-HQ'),
        'Phòng Kế toán - Tài chính',
        crypt('123456', gen_salt('bf', 10)),
        CURRENT_TIMESTAMP - INTERVAL '35 days',
        CURRENT_TIMESTAMP
    ),
    (
        'NV-010',
        'Đinh Quốc Huy',
        'dinhquochuy@fas.local',
        crypt('Nhanvien@123', gen_salt('bf', 10)),
        'EMPLOYEE',
        'ACTIVE',
        'ACTIVE',
        'ENROLLED',
        (SELECT id FROM sites WHERE site_code = 'SITE-HQ'),
        'Phòng Kho vận & Logistics',
        crypt('123456', gen_salt('bf', 10)),
        CURRENT_TIMESTAMP - INTERVAL '30 days',
        CURRENT_TIMESTAMP
    ),
    (
        'NV-011',
        'Triệu Lan Anh',
        'trieulananh@fas.local',
        crypt('Nhanvien@123', gen_salt('bf', 10)),
        'EMPLOYEE',
        'PENDING_CONSENT',
        'ACTIVE',
        'NOT_CONSENTED',
        (SELECT id FROM sites WHERE site_code = 'SITE-HQ'),
        'Phòng Kỹ thuật & Tích hợp',
        NULL,
        CURRENT_TIMESTAMP - INTERVAL '5 days',
        CURRENT_TIMESTAMP
    ),
    (
        'NV-012',
        'Phan Thanh Tùng',
        'phanthantung@fas.local',
        crypt('Nhanvien@123', gen_salt('bf', 10)),
        'EMPLOYEE',
        'SUSPENDED',
        'SUSPENDED',
        'NOT_CONSENTED',
        (SELECT id FROM sites WHERE site_code = 'SITE-HQ'),
        'Phòng Kinh doanh & Khách hàng',
        NULL,
        CURRENT_TIMESTAMP - INTERVAL '45 days',
        CURRENT_TIMESTAMP
    )
ON CONFLICT (employee_code) DO UPDATE
SET full_name = EXCLUDED.full_name,
    email = EXCLUDED.email,
    password_hash = EXCLUDED.password_hash,
    role = EXCLUDED.role,
    status = EXCLUDED.status,
    employment_status = EXCLUDED.employment_status,
    biometric_status = EXCLUDED.biometric_status,
    site_id = EXCLUDED.site_id,
    department = EXCLUDED.department,
    pin_hash = EXCLUDED.pin_hash,
    updated_at = CURRENT_TIMESTAMP;

DO $$
DECLARE
    v_shift_hc BIGINT;
    v_shift_sang BIGINT;
    v_shift_chieu BIGINT;
    r RECORD;
BEGIN
    SELECT id INTO v_shift_hc FROM shifts WHERE shift_code = 'CA-HANH-CHINH';
    SELECT id INTO v_shift_sang FROM shifts WHERE shift_code = 'CA-SANG';
    SELECT id INTO v_shift_chieu FROM shifts WHERE shift_code = 'CA-CHIEU';

    DELETE FROM employee_shifts
    WHERE user_id IN (SELECT id FROM users WHERE employee_code LIKE 'NV-%' OR employee_code = 'ADMIN-001');

    FOR r IN
        SELECT id, employee_code, department
        FROM users
        WHERE (employee_code LIKE 'NV-%' OR employee_code = 'ADMIN-001')
          AND employment_status = 'ACTIVE'
    LOOP
        IF r.department = 'Phòng Kho vận & Logistics' THEN
            IF r.employee_code = 'NV-006' THEN
                INSERT INTO employee_shifts (user_id, shift_id, effective_from, effective_to)
                VALUES (r.id, v_shift_sang, CURRENT_DATE - 90, CURRENT_DATE + 180);
            ELSE
                INSERT INTO employee_shifts (user_id, shift_id, effective_from, effective_to)
                VALUES (r.id, v_shift_chieu, CURRENT_DATE - 90, CURRENT_DATE + 180);
            END IF;
        ELSE
            INSERT INTO employee_shifts (user_id, shift_id, effective_from, effective_to)
            VALUES (r.id, v_shift_hc, CURRENT_DATE - 90, CURRENT_DATE + 180);
        END IF;
    END LOOP;
END $$;

DELETE FROM enrollment_sessions
WHERE user_id IN (SELECT id FROM users WHERE employee_code LIKE 'NV-%' OR employee_code = 'ADMIN-001');

INSERT INTO enrollment_sessions (
    user_id,
    otp_hash,
    consent_version,
    consent_signed_at,
    client_ip,
    expires_at,
    is_used,
    created_at
)
SELECT
    u.id,
    crypt('123456', gen_salt('bf', 10)),
    'v2.0-L91-ND356',
    CURRENT_TIMESTAMP - INTERVAL '30 days',
    '192.168.1.105',
    CURRENT_TIMESTAMP + INTERVAL '365 days',
    TRUE,
    CURRENT_TIMESTAMP - INTERVAL '30 days'
FROM users u
WHERE u.employee_code IN ('NV-001', 'NV-002', 'NV-003', 'NV-004', 'NV-005', 'NV-006', 'NV-007', 'NV-008', 'NV-009', 'NV-010', 'NV-HR01', 'ADMIN-001');

-- Distinct 12-byte GCM nonces per (user, pose) populated in both encryption_nonce and encryption_iv.
DELETE FROM biometric_templates
WHERE user_id IN (SELECT id FROM users WHERE employee_code LIKE 'NV-%' OR employee_code = 'ADMIN-001');

INSERT INTO biometric_templates (
    user_id,
    encrypted_vector,
    encryption_nonce,
    encryption_iv,
    algorithm,
    version,
    key_version,
    is_active,
    pose_type,
    created_at
)
SELECT
    u.id,
    decode(repeat('0123456789abcdef', 32), 'hex'),
    decode(substr(md5(u.employee_code || ':' || p.pose), 1, 24), 'hex'),
    decode(substr(md5(u.employee_code || ':' || p.pose), 1, 24), 'hex'),
    'ARCFACE_512D',
    1,
    1,
    TRUE,
    p.pose,
    CURRENT_TIMESTAMP - INTERVAL '30 days'
FROM users u
CROSS JOIN (VALUES ('FRONTAL'), ('LEFT_TILT'), ('RIGHT_TILT')) AS p(pose)
WHERE u.employee_code IN ('NV-001', 'NV-002', 'NV-003', 'NV-004', 'NV-005', 'NV-006', 'NV-007', 'NV-008', 'NV-009', 'NV-010', 'NV-HR01');

DELETE FROM excuse_requests
WHERE user_id IN (SELECT id FROM users WHERE employee_code LIKE 'NV-%' OR employee_code = 'ADMIN-001');

DELETE FROM attendance_logs
WHERE user_id IN (SELECT id FROM users WHERE employee_code LIKE 'NV-%' OR employee_code = 'ADMIN-001');

-- Explicit Asia/Ho_Chi_Minh timezone prevents 7-hour shift when running on UTC containers.
DO $$
DECLARE
    v_u1 BIGINT; v_u2 BIGINT; v_u3 BIGINT; v_u4 BIGINT; v_u5 BIGINT;
    v_u6 BIGINT; v_u7 BIGINT; v_u8 BIGINT; v_u9 BIGINT; v_u10 BIGINT;
    v_today_date DATE := CURRENT_DATE;
BEGIN
    SELECT id INTO v_u1 FROM users WHERE employee_code = 'NV-001';
    SELECT id INTO v_u2 FROM users WHERE employee_code = 'NV-002';
    SELECT id INTO v_u3 FROM users WHERE employee_code = 'NV-003';
    SELECT id INTO v_u4 FROM users WHERE employee_code = 'NV-004';
    SELECT id INTO v_u5 FROM users WHERE employee_code = 'NV-005';
    SELECT id INTO v_u6 FROM users WHERE employee_code = 'NV-006';
    SELECT id INTO v_u7 FROM users WHERE employee_code = 'NV-007';
    SELECT id INTO v_u8 FROM users WHERE employee_code = 'NV-008';
    SELECT id INTO v_u9 FROM users WHERE employee_code = 'NV-009';
    SELECT id INTO v_u10 FROM users WHERE employee_code = 'NV-010';

    INSERT INTO attendance_logs (user_id, punch_timestamp, site_timezone, work_date, punch_type, capture_source, verification_method, confidence_score, kiosk_id, status, late_minutes, is_offline_sync)
    VALUES
        (v_u1, (v_today_date + TIME '07:55:12') AT TIME ZONE 'Asia/Ho_Chi_Minh', 'Asia/Ho_Chi_Minh', v_today_date, 'CHECK_IN',  'KIOSK_FACE', 'FACE_MATCH',   0.9650, 'KIOSK-LOBBY-01', 'ON_TIME', 0,  FALSE),
        (v_u2, (v_today_date + TIME '08:22:30') AT TIME ZONE 'Asia/Ho_Chi_Minh', 'Asia/Ho_Chi_Minh', v_today_date, 'CHECK_IN',  'KIOSK_FACE', 'FACE_MATCH',   0.9320, 'KIOSK-LOBBY-01', 'LATE',    22, FALSE),
        (v_u3, (v_today_date + TIME '07:58:05') AT TIME ZONE 'Asia/Ho_Chi_Minh', 'Asia/Ho_Chi_Minh', v_today_date, 'CHECK_IN',  'KIOSK_PIN',  'FALLBACK_PIN', NULL,   'KIOSK-LOBBY-02', 'ON_TIME', 0,  FALSE),
        (v_u4, (v_today_date + TIME '08:08:40') AT TIME ZONE 'Asia/Ho_Chi_Minh', 'Asia/Ho_Chi_Minh', v_today_date, 'CHECK_IN',  'KIOSK_FACE', 'FACE_MATCH',   0.9120, 'KIOSK-LOBBY-01', 'ON_TIME', 8,  FALSE),
        (v_u5, (v_today_date + TIME '08:40:15') AT TIME ZONE 'Asia/Ho_Chi_Minh', 'Asia/Ho_Chi_Minh', v_today_date, 'CHECK_IN',  'KIOSK_FACE', 'FACE_MATCH',   0.8840, 'KIOSK-LOBBY-01', 'LATE',    40, FALSE),
        (v_u6, (v_today_date + TIME '05:52:10') AT TIME ZONE 'Asia/Ho_Chi_Minh', 'Asia/Ho_Chi_Minh', v_today_date, 'CHECK_IN',  'KIOSK_FACE', 'FACE_MATCH',   0.9780, 'KIOSK-GATE-01',  'ON_TIME', 0,  TRUE),
        (v_u6, (v_today_date + TIME '14:05:00') AT TIME ZONE 'Asia/Ho_Chi_Minh', 'Asia/Ho_Chi_Minh', v_today_date, 'CHECK_OUT', 'KIOSK_FACE', 'FACE_MATCH',   0.9810, 'KIOSK-GATE-01',  'ON_TIME', 0,  FALSE),
        (v_u7, (v_today_date + TIME '07:48:22') AT TIME ZONE 'Asia/Ho_Chi_Minh', 'Asia/Ho_Chi_Minh', v_today_date, 'CHECK_IN',  'KIOSK_FACE', 'FACE_MATCH',   0.9450, 'KIOSK-LOBBY-01', 'ON_TIME', 0,  FALSE),
        (v_u8, (v_today_date + TIME '08:18:00') AT TIME ZONE 'Asia/Ho_Chi_Minh', 'Asia/Ho_Chi_Minh', v_today_date, 'CHECK_IN',  'KIOSK_FACE', 'FACE_MATCH',   0.9250, 'KIOSK-LOBBY-02', 'LATE',    18, FALSE);

    FOR d IN 1..4 LOOP
        INSERT INTO attendance_logs (user_id, punch_timestamp, site_timezone, work_date, punch_type, capture_source, verification_method, confidence_score, kiosk_id, status, late_minutes, is_offline_sync)
        VALUES
            (v_u1, ((v_today_date - d) + TIME '07:52:00') AT TIME ZONE 'Asia/Ho_Chi_Minh', 'Asia/Ho_Chi_Minh', v_today_date - d, 'CHECK_IN',  'KIOSK_FACE', 'FACE_MATCH',   0.9610, 'KIOSK-LOBBY-01', 'ON_TIME',  0,  FALSE),
            (v_u2, ((v_today_date - d) + TIME '07:56:00') AT TIME ZONE 'Asia/Ho_Chi_Minh', 'Asia/Ho_Chi_Minh', v_today_date - d, 'CHECK_IN',  'KIOSK_FACE', 'FACE_MATCH',   0.9420, 'KIOSK-LOBBY-01', 'ON_TIME',  0,  FALSE),
            (v_u3, ((v_today_date - d) + TIME '08:10:00') AT TIME ZONE 'Asia/Ho_Chi_Minh', 'Asia/Ho_Chi_Minh', v_today_date - d, 'CHECK_IN',  'KIOSK_FACE', 'FACE_MATCH',   0.9200, 'KIOSK-LOBBY-02', 'ON_TIME',  10, FALSE),
            (v_u4, ((v_today_date - d) + TIME '07:45:00') AT TIME ZONE 'Asia/Ho_Chi_Minh', 'Asia/Ho_Chi_Minh', v_today_date - d, 'CHECK_IN',  'KIOSK_FACE', 'FACE_MATCH',   0.9530, 'KIOSK-LOBBY-01', 'ON_TIME',  0,  FALSE),
            (v_u5, ((v_today_date - d) + TIME '08:25:00') AT TIME ZONE 'Asia/Ho_Chi_Minh', 'Asia/Ho_Chi_Minh', v_today_date - d, 'CHECK_IN',  'KIOSK_PIN',  'FALLBACK_PIN', NULL,   'KIOSK-LOBBY-01', 'LATE',     25, FALSE),
            (v_u7, ((v_today_date - d) + TIME '07:59:00') AT TIME ZONE 'Asia/Ho_Chi_Minh', 'Asia/Ho_Chi_Minh', v_today_date - d, 'CHECK_IN',  'KIOSK_FACE', 'FACE_MATCH',   0.9380, 'KIOSK-LOBBY-01', 'ON_TIME',  0,  FALSE),
            (v_u8, ((v_today_date - d) + TIME '07:50:00') AT TIME ZONE 'Asia/Ho_Chi_Minh', 'Asia/Ho_Chi_Minh', v_today_date - d, 'CHECK_IN',  'KIOSK_FACE', 'FACE_MATCH',   0.9460, 'KIOSK-LOBBY-02', 'ON_TIME',  0,  FALSE),
            (v_u9, ((v_today_date - d) + TIME '07:42:00') AT TIME ZONE 'Asia/Ho_Chi_Minh', 'Asia/Ho_Chi_Minh', v_today_date - d, 'CHECK_IN',  'KIOSK_FACE', 'FACE_MATCH',   0.9670, 'KIOSK-LOBBY-01', 'ON_TIME',  0,  FALSE),
            (v_u1, ((v_today_date - d) + TIME '17:05:00') AT TIME ZONE 'Asia/Ho_Chi_Minh', 'Asia/Ho_Chi_Minh', v_today_date - d, 'CHECK_OUT', 'KIOSK_FACE', 'FACE_MATCH',   0.9700, 'KIOSK-LOBBY-01', 'ON_TIME',  0,  FALSE),
            (v_u2, ((v_today_date - d) + TIME '17:02:00') AT TIME ZONE 'Asia/Ho_Chi_Minh', 'Asia/Ho_Chi_Minh', v_today_date - d, 'CHECK_OUT', 'KIOSK_FACE', 'FACE_MATCH',   0.9510, 'KIOSK-LOBBY-01', 'ON_TIME',  0,  FALSE),
            (v_u3, ((v_today_date - d) + TIME '17:15:00') AT TIME ZONE 'Asia/Ho_Chi_Minh', 'Asia/Ho_Chi_Minh', v_today_date - d, 'CHECK_OUT', 'KIOSK_FACE', 'FACE_MATCH',   0.9340, 'KIOSK-LOBBY-02', 'ON_TIME',  0,  FALSE),
            (v_u4, ((v_today_date - d) + TIME '17:01:00') AT TIME ZONE 'Asia/Ho_Chi_Minh', 'Asia/Ho_Chi_Minh', v_today_date - d, 'CHECK_OUT', 'KIOSK_FACE', 'FACE_MATCH',   0.9600, 'KIOSK-LOBBY-01', 'ON_TIME',  0,  FALSE),
            (v_u5, ((v_today_date - d) + TIME '17:30:00') AT TIME ZONE 'Asia/Ho_Chi_Minh', 'Asia/Ho_Chi_Minh', v_today_date - d, 'CHECK_OUT', 'KIOSK_FACE', 'FACE_MATCH',   0.8920, 'KIOSK-LOBBY-01', 'OVERTIME', 0,  FALSE),
            (v_u7, ((v_today_date - d) + TIME '17:08:00') AT TIME ZONE 'Asia/Ho_Chi_Minh', 'Asia/Ho_Chi_Minh', v_today_date - d, 'CHECK_OUT', 'KIOSK_FACE', 'FACE_MATCH',   0.9410, 'KIOSK-LOBBY-01', 'ON_TIME',  0,  FALSE),
            (v_u8, ((v_today_date - d) + TIME '17:10:00') AT TIME ZONE 'Asia/Ho_Chi_Minh', 'Asia/Ho_Chi_Minh', v_today_date - d, 'CHECK_OUT', 'KIOSK_FACE', 'FACE_MATCH',   0.9500, 'KIOSK-LOBBY-02', 'ON_TIME',  0,  FALSE),
            (v_u9, ((v_today_date - d) + TIME '17:00:00') AT TIME ZONE 'Asia/Ho_Chi_Minh', 'Asia/Ho_Chi_Minh', v_today_date - d, 'CHECK_OUT', 'KIOSK_FACE', 'FACE_MATCH',   0.9650, 'KIOSK-LOBBY-01', 'ON_TIME',  0,  FALSE);
    END LOOP;
END $$;

DO $$
DECLARE
    v_u2 BIGINT; v_u5 BIGINT; v_u8 BIGINT; v_hr BIGINT;
    v_log_id BIGINT;
BEGIN
    SELECT id INTO v_u2 FROM users WHERE employee_code = 'NV-002';
    SELECT id INTO v_u5 FROM users WHERE employee_code = 'NV-005';
    SELECT id INTO v_u8 FROM users WHERE employee_code = 'NV-008';
    SELECT id INTO v_hr FROM users WHERE email = 'hr@fas.com';

    SELECT id INTO v_log_id FROM attendance_logs WHERE user_id = v_u2 AND status = 'LATE' ORDER BY punch_timestamp DESC LIMIT 1;
    INSERT INTO excuse_requests (user_id, attendance_log_id, excuse_type, target_date, punch_type, reason, requested_punch_timestamp, status, created_at)
    VALUES (
        v_u2,
        v_log_id,
        'ADJUST_PUNCH',
        CURRENT_DATE,
        'CHECK_IN',
        'Ngập úng đường ngã tư Hàng Xanh do mưa to lúc 7h45, xe chết máy vào muộn. Kính mong HR xem xét tính công đúng giờ.',
        (CURRENT_DATE + TIME '08:00:00') AT TIME ZONE 'Asia/Ho_Chi_Minh',
        'PENDING',
        CURRENT_TIMESTAMP - INTERVAL '2 hours'
    );

    SELECT id INTO v_log_id FROM attendance_logs WHERE user_id = v_u5 AND status = 'LATE' ORDER BY punch_timestamp DESC LIMIT 1;
    INSERT INTO excuse_requests (user_id, attendance_log_id, excuse_type, target_date, punch_type, reason, requested_punch_timestamp, status, decided_by, decided_at, created_at)
    VALUES (
        v_u5,
        v_log_id,
        'ADJUST_PUNCH',
        CURRENT_DATE - 1,
        'CHECK_IN',
        'Đi hỗ trợ kỹ thuật khắc phục sự cố tại trạm Kiosk chi nhánh khách hàng theo yêu cầu khẩn của phòng kỹ thuật.',
        ((CURRENT_DATE - 1) + TIME '08:00:00') AT TIME ZONE 'Asia/Ho_Chi_Minh',
        'APPROVED',
        v_hr,
        CURRENT_TIMESTAMP - INTERVAL '1 day',
        CURRENT_TIMESTAMP - INTERVAL '1 day 4 hours'
    );

    INSERT INTO excuse_requests (user_id, attendance_log_id, excuse_type, target_date, punch_type, reason, requested_punch_timestamp, status, decided_by, decided_at, rejection_reason, created_at)
    VALUES (
        v_u8,
        NULL,
        'MISSING_PUNCH',
        CURRENT_DATE - 2,
        'CHECK_IN',
        'Quên quẹt mặt lúc vào ca sáng do vội vào họp phòng ban.',
        ((CURRENT_DATE - 2) + TIME '08:00:00') AT TIME ZONE 'Asia/Ho_Chi_Minh',
        'REJECTED',
        v_hr,
        CURRENT_TIMESTAMP - INTERVAL '2 days',
        'Lý do cá nhân không đủ căn cứ minh chứng theo quy chế kỷ luật lao động công ty.',
        CURRENT_TIMESTAMP - INTERVAL '2 days 3 hours'
    );
END $$;

INSERT INTO payroll_periods (period_year, period_month, status, locked_by, locked_at, created_at, updated_at)
SELECT
    EXTRACT(YEAR FROM CURRENT_DATE - INTERVAL '2 months')::INT,
    EXTRACT(MONTH FROM CURRENT_DATE - INTERVAL '2 months')::INT,
    'LOCKED',
    u.id,
    CURRENT_TIMESTAMP - INTERVAL '35 days',
    CURRENT_TIMESTAMP - INTERVAL '65 days',
    CURRENT_TIMESTAMP - INTERVAL '35 days'
FROM users u WHERE u.email = 'admin@fas.com'
ON CONFLICT (period_year, period_month) DO UPDATE
SET status = 'LOCKED',
    locked_by = EXCLUDED.locked_by,
    locked_at = EXCLUDED.locked_at,
    updated_at = CURRENT_TIMESTAMP;

INSERT INTO payroll_periods (period_year, period_month, status, locked_by, locked_at, created_at, updated_at)
SELECT
    EXTRACT(YEAR FROM CURRENT_DATE - INTERVAL '1 month')::INT,
    EXTRACT(MONTH FROM CURRENT_DATE - INTERVAL '1 month')::INT,
    'LOCKED',
    u.id,
    CURRENT_TIMESTAMP - INTERVAL '10 days',
    CURRENT_TIMESTAMP - INTERVAL '40 days',
    CURRENT_TIMESTAMP - INTERVAL '10 days'
FROM users u WHERE u.email = 'admin@fas.com'
ON CONFLICT (period_year, period_month) DO UPDATE
SET status = 'LOCKED',
    locked_by = EXCLUDED.locked_by,
    locked_at = EXCLUDED.locked_at,
    updated_at = CURRENT_TIMESTAMP;

INSERT INTO payroll_periods (period_year, period_month, status, locked_by, locked_at, created_at, updated_at)
VALUES (
    EXTRACT(YEAR FROM CURRENT_DATE)::INT,
    EXTRACT(MONTH FROM CURRENT_DATE)::INT,
    'OPEN',
    NULL,
    NULL,
    CURRENT_TIMESTAMP - INTERVAL '15 days',
    CURRENT_TIMESTAMP
)
ON CONFLICT (period_year, period_month) DO UPDATE
SET status = 'OPEN',
    locked_by = NULL,
    locked_at = NULL,
    updated_at = CURRENT_TIMESTAMP;

DELETE FROM audit_logs
WHERE actor_id IN (SELECT id FROM users WHERE employee_code LIKE 'NV-%' OR employee_code = 'ADMIN-001');

DO $$
DECLARE
    v_admin_id BIGINT;
    v_hr_id BIGINT;
    v_u1_id BIGINT;
    v_u5_id BIGINT;
    v_approved_excuse_id BIGINT;
    v_prev_period_label TEXT := to_char(CURRENT_DATE - INTERVAL '1 month', 'YYYY-MM');
    v_curr_export_id TEXT := 'EXPORT-' || to_char(CURRENT_DATE, 'YYYYMM');
BEGIN
    SELECT id INTO v_admin_id FROM users WHERE email = 'admin@fas.com';
    SELECT id INTO v_hr_id FROM users WHERE email = 'hr@fas.com';
    SELECT id INTO v_u1_id FROM users WHERE employee_code = 'NV-001';
    SELECT id INTO v_u5_id FROM users WHERE employee_code = 'NV-005';
    SELECT id INTO v_approved_excuse_id
    FROM excuse_requests
    WHERE user_id = v_u5_id AND status = 'APPROVED'
    ORDER BY id DESC
    LIMIT 1;

    INSERT INTO audit_logs (actor_id, actor_email, action, entity_type, entity_id, before_state, after_state, ip_address, created_at)
    VALUES
        (
            v_admin_id,
            'admin@fas.com',
            'USER_LOGIN',
            'AUTHENTICATION',
            v_admin_id::TEXT,
            NULL,
            '{"status": "SUCCESS", "userAgent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)"}'::JSONB,
            '192.168.1.50',
            CURRENT_TIMESTAMP - INTERVAL '4 hours'
        ),
        (
            v_admin_id,
            'admin@fas.com',
            'LOCK_PAYROLL_PERIOD',
            'PAYROLL_PERIOD',
            v_prev_period_label,
            '{"status": "OPEN"}'::JSONB,
            jsonb_build_object('status', 'LOCKED', 'period', v_prev_period_label),
            '192.168.1.50',
            CURRENT_TIMESTAMP - INTERVAL '15 days'
        ),
        (
            v_hr_id,
            'hr@fas.com',
            'EXCUSE_REQUEST_DECIDED',
            'EXCUSE_REQUEST',
            v_approved_excuse_id::TEXT,
            '{"status": "PENDING"}'::JSONB,
            '{"status": "APPROVED", "decidedBy": "hr@fas.com"}'::JSONB,
            '192.168.1.62',
            CURRENT_TIMESTAMP - INTERVAL '1 day'
        ),
        (
            v_u1_id,
            'nguyenvana@fas.local',
            'ENROLL_BIOMETRIC',
            'BIOMETRIC_TEMPLATE',
            v_u1_id::TEXT,
            NULL,
            '{"algorithm": "ARCFACE_512D", "version": 1, "kioskId": "KIOSK-LOBBY-01"}'::JSONB,
            '192.168.1.105',
            CURRENT_TIMESTAMP - INTERVAL '30 days'
        ),
        (
            v_hr_id,
            'hr@fas.com',
            'EXPORT_ATTENDANCE_REPORT',
            'REPORT',
            v_curr_export_id,
            NULL,
            '{"format": "XLSX", "recordCount": 142}'::JSONB,
            '192.168.1.62',
            CURRENT_TIMESTAMP - INTERVAL '3 days'
        );
END $$;

DELETE FROM notifications
WHERE user_id IN (SELECT id FROM users WHERE employee_code LIKE 'NV-%' OR employee_code = 'ADMIN-001');

DO $$
DECLARE
    v_u1 BIGINT; v_u2 BIGINT; v_u5 BIGINT;
    v_approved_excuse_id BIGINT;
BEGIN
    SELECT id INTO v_u1 FROM users WHERE employee_code = 'NV-001';
    SELECT id INTO v_u2 FROM users WHERE employee_code = 'NV-002';
    SELECT id INTO v_u5 FROM users WHERE employee_code = 'NV-005';
    SELECT id INTO v_approved_excuse_id
    FROM excuse_requests
    WHERE user_id = v_u5 AND status = 'APPROVED'
    ORDER BY id DESC
    LIMIT 1;

    INSERT INTO notifications (user_id, event_type, title, body, reference_type, reference_id, read_at, created_at)
    VALUES
        (
            v_u1,
            'ACCOUNT_CREATED',
            'Chào mừng bạn đến với Hệ thống Điểm danh FAS',
            'Tài khoản của bạn đã được kích hoạt thành công. Vui lòng tiến hành đăng ký khuôn mặt tại Kiosk sảnh gần nhất.',
            'USER',
            v_u1::TEXT,
            CURRENT_TIMESTAMP - INTERVAL '25 days',
            CURRENT_TIMESTAMP - INTERVAL '30 days'
        ),
        (
            v_u2,
            'PIN_LOCKED',
            'Cảnh báo nhập sai mã PIN khẩn cấp',
            'Mã PIN của bạn đã bị khóa tạm thời 15 phút do nhập sai quá 5 lần liên tiếp tại trạm Kiosk.',
            'SECURITY',
            'PIN_ALERT',
            NULL,
            CURRENT_TIMESTAMP - INTERVAL '1 day'
        ),
        (
            v_u5,
            'EXCUSE_REQUEST_DECIDED',
            'Đơn giải trình điểm danh đã được duyệt',
            'Đơn giải trình ngày hôm qua của bạn đã được Phòng Nhân sự phê duyệt thành công.',
            'EXCUSE_REQUEST',
            v_approved_excuse_id::TEXT,
            NULL,
            CURRENT_TIMESTAMP - INTERVAL '1 day'
        );
END $$;

DELETE FROM data_subject_requests
WHERE user_id IN (SELECT id FROM users WHERE employee_code LIKE 'NV-%' OR employee_code = 'ADMIN-001');

DO $$
DECLARE
    v_u3 BIGINT; v_u7 BIGINT; v_dpo BIGINT;
BEGIN
    SELECT id INTO v_u3 FROM users WHERE employee_code = 'NV-003';
    SELECT id INTO v_u7 FROM users WHERE employee_code = 'NV-007';
    SELECT id INTO v_dpo FROM users WHERE email = 'dpo@fas.com';

    INSERT INTO data_subject_requests (
        user_id, request_type, detail, description, status,
        handled_by, response, review_note, due_at, responded_at, created_at
    )
    VALUES
        (
            v_u3,
            'ACCESS',
            'Kính gửi Cán bộ Bảo vệ Dữ liệu: Tôi muốn trích xuất toàn bộ lịch sử điểm danh và dữ liệu mẫu nhận diện khuôn mặt cá nhân đã lưu trữ.',
            'Kính gửi Cán bộ Bảo vệ Dữ liệu: Tôi muốn trích xuất toàn bộ lịch sử điểm danh và dữ liệu mẫu nhận diện khuôn mặt cá nhân đã lưu trữ.',
            'IN_PROGRESS',
            v_dpo,
            'Đã tiếp nhận yêu cầu, đang thực hiện tổng hợp báo cáo kiểm toán dữ liệu cá nhân theo quy định.',
            'Đã tiếp nhận yêu cầu, đang thực hiện tổng hợp báo cáo kiểm toán dữ liệu cá nhân theo quy định.',
            (CURRENT_TIMESTAMP - INTERVAL '3 days') + INTERVAL '72 hours',
            CURRENT_TIMESTAMP - INTERVAL '1 day',
            CURRENT_TIMESTAMP - INTERVAL '3 days'
        ),
        (
            v_u7,
            'CORRECTION',
            'Yêu cầu cập nhật lại thông tin số điện thoại liên lạc nội bộ và đính chính phòng ban trực thuộc.',
            'Yêu cầu cập nhật lại thông tin số điện thoại liên lạc nội bộ và đính chính phòng ban trực thuộc.',
            'FULFILLED',
            v_dpo,
            'Hồ sơ nhân sự và phân ca làm việc đã được cập nhật chính xác theo dữ liệu mới.',
            'Hồ sơ nhân sự và phân ca làm việc đã được cập nhật chính xác theo dữ liệu mới.',
            (CURRENT_TIMESTAMP - INTERVAL '12 days') + INTERVAL '72 hours',
            CURRENT_TIMESTAMP - INTERVAL '10 days',
            CURRENT_TIMESTAMP - INTERVAL '12 days'
        );
END $$;

COMMIT;
