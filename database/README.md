# Trung Tâm Quản Trị Cơ Sở Dữ Liệu (`database/`)

> **Cấp độ không gian:** Cấp 2 (Database Hub)
> **Không gian cha:** [`README.md`](../README.md) (Thư mục Gốc)
> **Công nghệ lưu trữ:** PostgreSQL 16 (Container `fas-postgres`), Flyway 10.x (V1–V15), SQLite (Edge Kiosk).

---

## 1. Sơ Đồ Thực Thể Liên Kết (ERD)

Sơ đồ dưới đây thể hiện các thực thể lõi; hợp đồng vật lý đầy đủ (22 bảng) nằm tại [`docs/design/contracts/schema.sql`](../docs/design/contracts/schema.sql). Các bảng nghiệp vụ/phụ trợ khác không vẽ chi tiết trong ERD gồm: `user_allowed_sites`, `holidays`, `leave_records`, `attendance_modification_history`, `payroll_periods`, `consent_withdrawals`, `data_subject_requests`, `audit_logs`.

```mermaid
erDiagram
    sites ||--o{ departments : "chứa"
    sites ||--o{ users : "nơi làm việc chính"
    sites ||--o{ kiosks : "lắp đặt"
    departments ||--o{ users : "trực thuộc"
    users ||--o{ biometric_templates : "sở hữu (1..3 tư thế)"
    users ||--o{ employee_shifts : "phân ca"
    users ||--o{ attendance_logs : "chấm công"
    users ||--o{ enrollment_sessions : "đăng ký OTP"
    users ||--o{ excuse_requests : "khiếu nại"
    users ||--o{ refresh_tokens : "phiên JWT"
    users ||--o{ password_reset_tokens : "đặt lại mật khẩu"
    users ||--o{ notifications : "thông báo"
    shifts ||--o{ employee_shifts : "áp dụng"
    kiosks ||--o{ attendance_logs : "ghi nhận tại"
    kiosks ||--o{ offline_sync_conflicts : "cách ly DLQ"
    attendance_logs ||--o{ excuse_requests : "giải trình"

    users {
        bigserial id PK
        varchar employee_code UK
        varchar full_name
        varchar email UK
        varchar password_hash
        bigint site_id FK
        bigint department_id FK
        varchar role
        varchar employment_status
        varchar biometric_status
        int token_version
        bytea user_pin_salt
        bytea pin_verifier_hash
        bytea encrypted_pin_kdf
        bytea pin_kdf_nonce
        smallint pin_key_version
        timestamptz pin_updated_at
        int pin_failed_attempts
    }

    biometric_templates {
        bigserial id PK
        bigint user_id FK
        varchar pose_type
        bytea encrypted_vector
        bytea encryption_nonce
        smallint key_version
        boolean is_active
    }

    shifts {
        bigserial id PK
        varchar shift_code UK
        varchar shift_name
        time start_time
        time end_time
        varchar working_days
        int grace_period_minutes
        int max_pairing_window_hours
        boolean is_overnight
        boolean is_active
    }

    attendance_logs {
        bigserial id PK
        bigint user_id FK
        varchar kiosk_id FK
        varchar capture_source
        varchar punch_type
        timestamptz punch_timestamp
        varchar site_timezone
        date work_date
        varchar status
        int late_minutes
        int overtime_minutes
        boolean is_offline_sync
        boolean offline_pin_verified
    }
```

---

## 2. Danh Mục Các Phiên Bản Migration (Flyway V1..V15)

Toàn bộ script DDL gốc nằm tại [`apps/backend-service/src/main/resources/db/migration/`](../apps/backend-service/src/main/resources/db/migration/) (`V1–V14`) và [`apps/backend-service/src/main/resources/db/postgresql/`](../apps/backend-service/src/main/resources/db/postgresql/) (`V15`, chỉ chạy trên PostgreSQL 16):

| Phiên Bản | Tệp Migration | Phạm Vi Thay Đổi Cốt Lõi |
| :---: | :--- | :--- |
| **`V1`** | `V1__initial_schema.sql` | Khởi tạo 8 bảng gốc: `users`, `shifts`, `kiosks`, `attendance_logs`, `biometric_templates`... |
| **`V2`** | `V2__add_credential_lifecycle.sql` | Bổ sung cờ bắt buộc đổi mật khẩu lần đầu |
| **`V3`** | `V3__add_excuse_requests_and_kiosk_lifecycle.sql` | Bổ sung bảng đơn giải trình `excuse_requests` và chỉ mục kiểm toán |
| **`V4`** | `V4__add_lifecycle_entities.sql` | Bổ sung kỳ công lương `payroll_periods`, `refresh_tokens`, `notifications` |
| **`V5`** | `V5__drop_must_change_password.sql` | Tối ưu hóa chu trình đăng nhập lần đầu |
| **`V6`** | `V6__add_pin_failed_attempts.sql` | Bổ sung bộ đếm số lần nhập sai mã PIN và khóa trạm tạm thời |
| **`V7`** | `V7__add_audit_logs_entity_type_created_idx.sql` | Bổ sung chỉ mục hiệu năng cho bảng nhật ký kiểm toán |
| **`V8`** | `V8__add_pose_type_to_biometric_templates.sql` | Thêm cột `pose_type` lưu 3 tư thế khuôn mặt (`FRONTAL`, `LEFT_TILT`, `RIGHT_TILT`) |
| **`V9`** | `V9__performance_and_foreign_key_indexes.sql` | Bổ sung chỉ mục khóa ngoại, Composite Index và Partial Index tăng tốc truy vấn |
| **`V10`** | `V10__add_enum_check_constraints.sql` | Ràng buộc `CHECK` khóa chặt tập giá trị enum trên `users`, `attendance_logs`, `excuse_requests`, `payroll_periods` |
| **`V11`** | `V11__performance_indexes.sql` | Đổi sang `idx_attendance_status_time` và bổ sung covering index `idx_attendance_timestamp_user` |
| **`V12`** | `V12__attendance_overtime_and_audit_schema.sql` | Bổ sung `overtime_minutes`, `is_overnight`, ràng buộc chống trùng punch và bảng `attendance_modification_history` |
| **`V13`** | `V13__v2_multi_site_and_contracts_schema.sql` | Đa cơ sở (`sites`, `departments`), `kiosk_sync_watermark_seq`, vòng đời tách biệt, Offline PIN Vault, DLQ, ngày lễ và nghỉ phép |
| **`V14`** | `V14__v1_sync_schema_and_indexes.sql` | Cho phép `users.password_hash` nullable (nhập hàng loạt), bảng `password_reset_tokens` và chỉ mục FK cho `offline_sync_conflicts` / `payroll_periods` |
| **`V15`** | `apps/backend-service/src/main/resources/db/postgresql/V15__pg_gist_partial_indexes_and_strict_constraints.sql` | PostgreSQL 16-only: `btree_gist`, ràng buộc GiST chống chồng chéo `employee_shifts`/`leave_records`, partial unique indexes và các ràng buộc `CHECK` nghiêm ngặt khớp `schema.sql` |

---

## 3. Danh Mục Bộ Dữ Liệu Mẫu (Seeds & Scripts)

| Đường dẫn tệp | Loại tài nguyên | Mục đích sử dụng |
| :--- | :--- | :--- |
| [**`database/seeds/seed-staging-data.sql`**](seeds/seed-staging-data.sql) | Dữ liệu Staging/UAT | Nạp 3 Sites, 5 Phòng ban, 5 Kiosk, 5 Ca kíp, 13 Nhân sự (đủ role `ADMIN`/`DPO`/`HR_MANAGER`/`EMPLOYEE`) |
| [**`database/seeds/seed-e2e-data.sql`**](seeds/seed-e2e-data.sql) | Dữ liệu Test E2E | Phục vụ bộ chạy tự động FlaUI, Playwright và System Integration (khoanh vùng theo `NV-%` / `ADMIN-001`) |
| [**`database/scripts/clean-db-data.sql`**](scripts/clean-db-data.sql) | Kịch bản dọn dẹp | **Chỉ dùng DEV/STAGING/TEST — cấm chạy trên production.** `TRUNCATE RESTART IDENTITY CASCADE` toàn bộ 17 bảng nghiệp vụ & phiên (gồm `employee_shifts`, `offline_sync_conflicts`, `leave_records`, `audit_logs`, ...), xóa `users` không phải `ADMIN`, giữ lại tài khoản `ADMIN` và danh mục nền `sites`, `departments`, `shifts`, `kiosks` |

---

## 4. Lệnh Thao Tác CSDL Thường Dùng

```bash
# 1. Nạp dữ liệu mẫu Staging vào container đang chạy
docker exec -i fas-postgres psql -v ON_ERROR_STOP=1 -U fas_admin -d fas_db < database/seeds/seed-staging-data.sql

# 2. Nạp dữ liệu mẫu E2E vào container đang chạy
docker exec -i fas-postgres psql -v ON_ERROR_STOP=1 -U fas_admin -d fas_db < database/seeds/seed-e2e-data.sql

# 3. Làm sạch toàn bộ dữ liệu nghiệp vụ (KHÔNG chạy trên production)
docker exec -i fas-postgres psql -v ON_ERROR_STOP=1 -U fas_admin -d fas_db < database/scripts/clean-db-data.sql

# 4. Đăng nhập trực tiếp vào dòng lệnh psql của CSDL
docker exec -it fas-postgres psql -v ON_ERROR_STOP=1 -U fas_admin -d fas_db
```
