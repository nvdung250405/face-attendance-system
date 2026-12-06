---
status: accepted
owner: System Architect
inputs:
  - prd
  - srs
  - architecture
---

# ADR-0003: Mã hóa Tập trung AES-256-GCM, Vòng đời Mẫu Sinh trắc học & Giới hạn Tuân thủ

**Truy vết:** `PR-05`, `PR-06`, `PR-07`, `PR-14`, `FR-07`, `FR-08`, `FR-09`, `FR-10`, `FR-19`, `NFR-06`, `NFR-07`

## Context and Problem Statement

Theo Luật Bảo vệ Dữ liệu Cá nhân số 91/2025/QH15 và Nghị định 356/2025/NĐ-CP, các vector đặc trưng khuôn mặt là dữ liệu sinh trắc học nhạy cảm: nếu lưu bản rõ trong cơ sở dữ liệu hoặc bản sao lưu, kẻ tấn công có thể khai thác cho tấn công tái tạo khuôn mặt (template inversion). Đồng thời hệ thống phải quản trị nhất quán toàn bộ vòng đời mẫu sinh trắc học qua các sự kiện: đăng ký/đăng ký lại, tạm khóa/mở khóa tài khoản (`SUSPENDED <-> ACTIVE`), rút chấp thuận (`7 ngày`), nghỉ việc (`20 ngày`) và yêu cầu xóa dữ liệu (`DSR: ERASURE`).

## Considered Options

- **Phương án A — Lưu vector dạng thuần / `pgvector`:** Bị loại bỏ vì rò rỉ dump/backup cơ sở dữ liệu sẽ làm lộ toàn bộ vector sinh trắc học, vi phạm `NFR-06`.
- **Phương án B — AES-256-CBC:** Bị loại bỏ vì thiếu xác thực tính toàn vẹn tích hợp sẵn và dễ bị tấn công padding-oracle hoặc sửa bit ngầm.
- **Phương án C — AES-256-GCM độc lập từng mẫu kết hợp quản trị vòng đời tuân thủ tự động (Được chọn):** Đảm bảo đồng thời tính bí mật, toàn vẹn xác thực, xóa cứng đúng hạn và phân tách rõ phạm vi bảo lưu chứng từ luật định.

## Decision Outcome

Áp dụng **Phương án C**:
1. **Mã hóa xác thực độc lập & Phân tách khóa con HKDF:** Từ khóa chủ `ENCRYPTION_MASTER_KEY` (`256-bit`, chỉ nạp qua biến môi trường, kiểm tra hợp lệ khi khởi động và không bao giờ ghi log), Backend dẫn xuất các khóa con tách biệt bằng **`HKDF-SHA256`**: `info = "fas-biometric-v1"` cho vector sinh trắc học và `info = "fas-pin-kdf-v1"` cho `encrypted_pin_kdf` của PIN. Mỗi `BiometricTemplate` (`FRONTAL`, `LEFT_TILT`, `RIGHT_TILT`) được mã hóa độc lập bằng `AES-256-GCM` (`AES/GCM/NoPadding`) với IV/nonce ngẫu nhiên `12 byte` sinh từ `SecureRandom`, thẻ xác thực `16 byte`, dữ liệu xác thực bổ sung **AAD (`user_id || pose_type`)** chống hoán đổi bản mã giữa các nhân viên/tư thế, và lưu cột **`key_version`** hỗ trợ xoay vòng khóa cùng cặp `BYTEA` (`encrypted_vector`, `encryption_nonce`).
2. **Vòng đời vô hiệu hóa, đăng ký lại & kích hoạt lại:**
   - Khi chuyển `ACTIVE -> SUSPENDED`, `TERMINATED` hoặc rút chấp thuận (`ConsentWithdrawal`), toàn bộ `BiometricTemplate` lập tức đặt `is_active = false` và phát `DELETE_VECTOR` tới các Kiosk thuộc `site_id`/`allowed_site_ids`.
   - Khi thực hiện `RE_ENROLL`, bộ mẫu cũ bị thay thế được **xóa cứng nguyên tử (atomic hard-delete)** ngay trong cùng giao dịch ACID lưu bộ mẫu mới để không tồn dư bản ghi cũ.
   - Khi mở khóa `SUSPENDED -> ACTIVE`, nếu nhân viên vẫn ở `biometric_status = ENROLLED` (chưa rút chấp thuận), Backend tự động kích hoạt lại bộ 3 mẫu gần nhất (`is_active = true`) và phát `UPSERT_VECTOR` xuống Kiosk liên quan.
3. **Tự động xóa cứng `20 ngày` / `7 ngày` & `DSR: ERASURE`:**
   - Tác vụ `ComplianceRetentionScheduler` chạy **mỗi giờ (`cron: 0 0 * * * ?`)**, xử lý theo lô `100` bản ghi, xóa cứng vĩnh viễn `biometric_templates` của nhân viên `TERMINATED` quá `20 ngày` và `ConsentWithdrawal` quá hạn `7 ngày` với điều kiện lọc chặt **`is_active = false AND created_at <= withdrawn_at`** (tránh xóa nhầm mẫu mới nếu nhân viên tái đồng thuận trước khi lịch chạy) trong giao dịch ACID, ghi `AuditLog` (`DELETE_BIOMETRIC_DATA`).
   - Với `DataSubjectRequest` loại `ERASURE` khi `DPO` chuyển sang trạng thái `FULFILLED`, hệ thống thực hiện **xóa cứng nguyên tử tức thì (immediate atomic hard-delete)** toàn bộ `biometric_templates` của chủ thể dữ liệu và phát `DELETE_VECTOR`, đồng thời bảo lưu có căn cứ pháp lý đối với chứng từ lao động/kế toán (`attendance_logs`, `payroll_periods`) và `audit_logs` bất biến.
4. **Giới hạn tại biên:** Tập mẫu giải mã chỉ tồn tại trong RAM Kiosk (không lưu tệp rõ xuống đĩa), phân vùng theo `Site` và tự hủy khi vượt `offline_cache_ttl_hours`.

### Consequences

- **Tích cực:** Đảm bảo bí mật và toàn vẹn cấp từng bản ghi (tận dụng AES-NI), khép kín toàn bộ vòng đời sinh trắc học (kể cả `SUSPENDED -> ACTIVE` và `DSR: ERASURE`) và kiểm chứng được bởi DPO.
- **Tiêu cực:** Không thể thực hiện truy vấn tìm kiếm tương đồng vector trực tiếp trong PostgreSQL; đòi hỏi quản trị vận hành an toàn cho `ENCRYPTION_MASTER_KEY`.
