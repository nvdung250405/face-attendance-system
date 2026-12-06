---
status: accepted
owner: System Architect
inputs:
  - prd
  - srs
  - architecture
---

# ADR-0002: Hàng đợi Ngoại tuyến SQLite WAL, Đồng bộ Lô Lũy đẳng, DLQ & Giới hạn TTL Bộ đệm

**Truy vết:** `PR-03`, `PR-04`, `FR-04`, `FR-13`, `FR-20`, `NFR-05`, `NFR-06`, `NFR-09`, `NFR-13`

## Context and Problem Statement

Các Edge Kiosk đặt tại cổng nhà máy và chi nhánh có thể gặp gián đoạn mạng LAN/WAN hoặc mất điện đột ngột đúng giờ cao điểm đầu/cuối ca. Hệ thống phải đồng thời giải quyết bốn thách thức:
1. Đảm bảo không mất bất kỳ lượt chấm công nào (`RPO = 0`, sức chứa `>= 5,000` lượt) cho cả nhận diện khuôn mặt lẫn mã PIN dự phòng ngoại tuyến (`NFR-05`).
2. Ngăn bão tải (thundering-herd) khi `10` Kiosk đồng loạt kết nối lại (`NFR-13`) và xử lý đúng thứ tự thời gian khi lượt chấm đến trễ (`FR-13`).
3. Cô lập lỗi nghiệp vụ vĩnh viễn (`PERIOD_LOCKED`, sai lệch giờ, tài khoản bị khóa, PIN ngoại tuyến không vượt hậu kiểm) kèm quy trình giải tỏa rõ thẩm quyền thay vì để bản ghi kẹt vĩnh viễn trên Kiosk (`FR-04`).
4. Giới hạn rủi ro lộ/lạm dụng bộ đệm ngoại tuyến khi Kiosk mất liên lạc kéo dài hoặc bị tua ngược đồng hồ OS/BIOS (`FR-20`, `NFR-06`).

## Considered Options

- **Phương án A — Hàng đợi trên RAM Kiosk:** Bị loại bỏ vì mất điện hoặc khởi động lại sẽ xóa sạch lượt chấm chưa đồng bộ, vi phạm `RPO = 0`.
- **Phương án B — Tệp nhật ký phẳng (JSON/CSV append-only):** Bị loại bỏ vì thiếu giao dịch ACID (`fsync`), dễ hỏng tệp khi mất điện đột ngột và khó theo dõi trạng thái từng bản ghi (`PENDING`/`SYNCED`/`FAILED_DLQ`).
- **Phương án C — SQLite WAL + Đồng bộ lô lũy đẳng + Backend `offline_sync_conflicts` + `Offline Cache TTL` & chống tua ngược đồng hồ (Được chọn):** Đáp ứng `RPO = 0`, kiểm soát nhịp đồng bộ bão, khép kín vòng đời giải tỏa DLQ và giới hạn bán kính rủi ro ngoại tuyến.

## Decision Outcome

Áp dụng **Phương án C**:
1. **Bền vững cục bộ:** `kiosk_local.db` bật `journal_mode=WAL`, `synchronous=FULL`, `busy_timeout=5000 ms`. Khi ngoại tuyến (trong `offline_cache_ttl_hours`) hoặc timeout HTTP (`3.0 s` punch đơn), Kiosk ghi `offline_punches` (`PENDING`) kèm `idempotency_key` (UUIDv4), `site_timezone` và cờ `offline_pin_verified` (nếu dùng PIN).
2. **Chống tua ngược đồng hồ & `Offline Cache TTL`:** Kiosk cập nhật đơn điệu **`last_seen_utc_epoch = max(last_seen_utc_epoch, current_utc)`** mỗi phút vào SQLite WAL (không bao giờ ghi đè lùi mốc); nếu phát hiện `current_utc < last_seen_utc_epoch - 60s` hoặc mất kết nối liên tục vượt `offline_cache_ttl_hours` (mặc định `24 giờ`), Kiosk lập tức xóa RAM Gallery và khóa xác thực PIN ngoại tuyến (`OFFLINE_CACHE_EXPIRED`) tới khi kết nối và đồng bộ thời gian với Backend.
3. **Đồng bộ lô lũy đẳng, điều phối phi giao dịch & Cooldown DB có thẩm quyền:** Tác vụ nền chạy mỗi `10 s` (lùi lũy thừa có nhiễu `min(10 * 2^min(fail, 5), 60) * U(0.8, 1.2)` khi lỗi mạng/`5xx`, tách biệt lỗi `401`/`403`) gửi tối đa `50` bản ghi/lô tới `POST /api/v1/kiosk/sync-batch` kèm `Idempotency-Key`. Lớp điều phối (**orchestrator**) của `sync-batch` bắt buộc chạy **phi giao dịch (non-transactional)**, nhóm các bản ghi theo `user_id` (sắp xếp `user_id ASC`) và mở một giao dịch độc lập riêng cho từng `user_id` giữ đúng 1 khóa `pg_advisory_xact_lock(user_id)` (triệt tiêu hoàn toàn deadlock đa nhân viên và cô lập lỗi theo từng nhân viên). Bên trong phạm vi `pg_advisory_xact_lock(user_id)`, Backend thực hiện hậu kiểm lượt PIN ngoại tuyến, khử trùng lũy đẳng theo `(user_id, punch_timestamp)`, cưỡng chế **cooldown `120 s` có thẩm quyền ngay trên DB** (`ABS(punch_timestamp - existing.punch_timestamp) < 120s`; bộ đệm Caffeine chỉ là fast-path sau commit `post-commit`) và kích hoạt `Timeline Re-evaluation`.
4. **Vòng đời giải tỏa DLQ khép kín:** Bản ghi bị từ chối vĩnh viễn được Backend lưu vào `offline_sync_conflicts` (`OPEN`) và trả về trong `failedLocalIds` để Kiosk chuyển sang `FAILED_DLQ` (hiển thị `dlqCount > 0`). `ADMIN` xử lý nguyên nhân kỹ thuật/mở khóa kỳ lương nếu cần; `HR_MANAGER` (hoặc `ADMIN` dự phòng có kiểm toán) quyết định `RESOLVED_MANUAL` hoặc `DISMISSED` với cưỡng chế **`No Self-Approval` (`actorId != conflict.userId`)**, ghi nhận **`AttendanceModificationHistory`** khi tạo/cập nhật công thủ công, kèm `AuditLog` và thông báo `OFFLINE_SYNC_CONFLICT_RESOLVED`. Phản hồi `POST /api/v1/kiosk/ping` (mỗi `60 s`) và `GET /api/v1/kiosk/dlq-resolutions` dùng cơ chế có chặn trên qua con trỏ đơn điệu **`dlqResolutionCursor`** để trả `resolvedLocalIds` theo lô giới hạn kích thước, giúp Kiosk hạ `FAILED_DLQ` nhất quán mà không phình payload. Bản ghi `SYNCED` quá `20 ngày` được dọn mỗi `24 giờ`.

### Consequences

- **Tích cực:** Đạt `RPO = 0`, hấp thụ tải bão `10` Kiosk đồng bộ đồng thời (`NFR-13`), không còn bản ghi DLQ "kẹt chết" trên Kiosk và chống vượt rào TTL bằng chỉnh lùi đồng hồ BIOS.
- **Tiêu cực:** Tăng thêm bảng `offline_sync_conflicts` và giao thức đồng bộ ngược `resolvedLocalIds` qua `ping`; Kiosk mất mạng vượt quá `offline_cache_ttl_hours` sẽ tạm ngừng chấm công ngoại tuyến để bảo vệ tuân thủ.
