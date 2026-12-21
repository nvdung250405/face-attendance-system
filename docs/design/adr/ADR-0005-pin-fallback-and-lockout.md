---
status: accepted
owner: System Architect
inputs:
  - prd
  - srs
  - architecture
---

# ADR-0005: Chấm công PIN 6 Chữ số Dự phòng (Trực tuyến Xuyên Cơ sở & Ngoại tuyến Gắn Thiết bị)

**Truy vết:** `PR-04`, `PR-06`, `FR-05`, `FR-08`, `NFR-05`, `NFR-06`, `NFR-08`

## Context and Problem Statement

Nhân viên có quyền từ chối hoặc rút chấp thuận sinh trắc học theo Luật 91/2025/QH15 & Nghị định 356/2025/NĐ-CP và phải được chấm công bình đẳng bằng mã PIN 6 chữ số kể cả khi Kiosk mất kết nối mạng giờ cao điểm (`PR-04`, `PR-06`), đồng thời hỗ trợ chấm PIN trực tuyến xuyên cơ sở (`Site`) khi nhân sự đi công tác. Tuy nhiên mã PIN 6 số chỉ có $10^6$ tổ hợp: nếu lưu chỉ một hàm băm một chiều cố định như BCrypt thì Backend không thể dẫn xuất verifier riêng theo khóa từng Kiosk khi thêm/xoay vòng thiết bị, còn nếu đồng bộ hash chung xuống SQLite không mã hóa thì kẻ đánh cắp ổ đĩa Kiosk có thể dò vét ngoại tuyến bằng GPU và vượt qua khóa `5` lần sai.

## Considered Options

- **Phương án A — Chỉ cho phép PIN trực tuyến (Online-Only):** Bị loại bỏ vì khi mất mạng giờ cao điểm, nhóm nhân viên từ chối/rút chấp thuận sinh trắc học mất hoàn toàn quyền chấm công, vi phạm cam kết bình đẳng pháp lý.
- **Phương án B — Đồng bộ `pin_hash` BCrypt chung qua topic STOMP xuống SQLite không mã hóa:** Bị loại bỏ vì dễ bị brute-force ngoại tuyến bằng GPU nếu ổ đĩa Kiosk bị đánh cắp và rò rỉ hash PIN trên kênh broadcast chung.
- **Phương án C — Bàn phím PIN ảo cảm ứng + Trực tuyến xuyên `Site` + Kho PIN Ngoại tuyến Gắn Thiết bị (Unicast Pull) & Hậu kiểm Đồng bộ (Được chọn):** Đảm bảo chấm công PIN bình đẳng cả trực tuyến lẫn ngoại tuyến mà vẫn chặn dò vét ngoại tuyến và chống tua ngược đồng hồ.

## Decision Outcome

Áp dụng **Phương án C**:
1. **Giao diện chống nhìn trộm & Khóa sai PIN bền vững:** Bàn phím ảo PIN 6 số trên màn hình cảm ứng Kiosk tự đóng sau `30 giây` không thao tác; khóa xác thực `15 phút` sau `5` lần nhập sai liên tiếp (`423 PIN_LOCKED`, gửi thông báo `PIN_LOCKED`), lưu bền vững theo UTC epoch trong `pin_lockout_state` kết hợp mốc đơn điệu **`last_seen_utc_epoch = max(last_seen_utc_epoch, current_utc)`** chống tua ngược đồng hồ OS/BIOS. Trên Backend, trạng thái khóa ghi nhận đồng thời **`pin_locked_at`** và **`pin_locked_until`** để hậu kiểm chính xác cửa sổ khóa đối với các lượt chấm ngoại tuyến.
2. **Lưu trữ PIN & Chấm PIN trực tuyến xuyên cơ sở:** Khi nhân viên thiết lập/đổi PIN hoặc xác thực trực tuyến, Backend sinh `user_pin_salt` ngẫu nhiên (`16 byte`) và tính dẫn xuất khóa chậm **`base_kdf = Argon2id(PIN, user_pin_salt)`** với tham số tường minh **`m = 19 MiB, t = 2, p = 1, hashLen = 32 bytes`**, bắt buộc thực thi **ngoài giao dịch cơ sở dữ liệu (outside DB transactions)** để không giữ kết nối/khóa DB. Backend lưu trên `users` bộ cột `(user_pin_salt, pin_verifier_hash, encrypted_pin_kdf, pin_kdf_nonce, pin_key_version, pin_updated_at)` (tuyệt đối không lưu PIN bản rõ): `pin_verifier_hash = HMAC-SHA256(SERVER_PIN_PEPPER, base_kdf)` để xác thực trực tuyến (`POST /api/v1/kiosk/verify-pin`, cho phép chấm công xuyên `Site`) và `encrypted_pin_kdf = AES-256-GCM(key = HKDF-SHA256(ENCRYPTION_MASTER_KEY, info = "fas-pin-kdf-v1"), nonce = pin_kdf_nonce, plaintext = base_kdf, aad = user_id || "pin_kdf")` kèm **`pin_key_version`** (với `pin_kdf_nonce` 12-byte ngẫu nhiên mới mỗi lần đổi PIN) để dẫn xuất verifier gắn từng Kiosk.
3. **Device-Bound Offline PIN Vault (Ngoại tuyến):**
   - Kiosk kéo bộ xác thực PIN của `Site` (`site_id` và `allowed_site_ids`) qua kênh HTTPS unicast riêng (`GET /api/v1/kiosk/pin-verifiers` xác thực `X-Kiosk-Id`/`X-Kiosk-Secret`). Backend dẫn xuất tức thời trong RAM **`kiosk_device_key = HKDF-SHA256(ikm = X-Kiosk-Secret, salt = kiosk_id, info = "fas-offline-pin-v1")`** (không cần lưu thêm bí mật bản rõ nào trong DB), giải mã `base_kdf` trong RAM bằng khóa con `"fas-pin-kdf-v1"` kèm AAD `user_id || "pin_kdf"` và tính **`kiosk_verifier = HMAC-SHA256(kiosk_device_key, base_kdf)`** riêng cho Kiosk đó, trả `(userId, employeeCode, userPinSalt, kioskVerifier, verifierPinUpdatedAt)` qua HTTPS. Xoay vòng `X-Kiosk-Secret` lập tức vô hiệu hóa toàn bộ verifier cũ.
   - Kiosk tự dẫn xuất cùng `kiosk_device_key` từ `X-Kiosk-Secret` lưu trong OS Keyring/TPM, lưu kho cục bộ mã hóa và tự vô hiệu hóa khi vượt `offline_cache_ttl_hours` (mặc định `24 giờ`). Khi ngoại tuyến, Kiosk tính `HMAC-SHA256(kiosk_device_key, Argon2id(PIN, userPinSalt; m=19 MiB, t=2, p=1, hashLen=32 bytes))` so sánh hằng thời gian (áp dụng khóa `5` lần sai bền vững), ghi SQLite WAL với `capture_source = KIOSK_PIN`, cờ `offline_pin_verified = true` và `verifier_pin_updated_at`.
4. **Hậu kiểm bắt buộc khi đồng bộ:** Khi đồng bộ lô, Backend kiểm tra trạng thái tài khoản (`ACTIVE`), cửa sổ khóa PIN ngoại tuyến (`punch_timestamp` nằm trong `[pin_locked_at, pin_locked_until]`) và điều kiện verifier lỗi thời: **`verifier_pin_updated_at < user.pin_updated_at` VÀ `punch_timestamp >= user.pin_updated_at`** (tức lượt chấm diễn ra *sau* thời điểm PIN đã bị đổi nhưng dùng verifier cũ; còn lượt chấm hợp lệ diễn ra *trước* khi đổi PIN vẫn được chấp nhận). Nếu vi phạm, bản ghi bị cô lập vào `offline_sync_conflicts` kèm cảnh báo bảo mật thay vì tự động cộng công.

### Consequences

- **Tích cực:** Đảm bảo quyền chấm công bình đẳng cả khi mất mạng cho nhân viên không dùng sinh trắc học (`PR-04`, `NFR-05`), hỗ trợ công tác xuyên cơ sở và vô hiệu hóa tấn công brute-force ngoại tuyến khi mất ổ đĩa Kiosk (`NFR-06`, `NFR-08`).
- **Tiêu cực:** Phát sinh cửa sổ tranh chấp hẹp (tối đa `offline_cache_ttl_hours`) nếu nhân viên đổi PIN/bị khóa trong lúc Kiosk mất mạng — được giảm thiểu bằng hậu kiểm bắt buộc vào `offline_sync_conflicts` khi đồng bộ.
