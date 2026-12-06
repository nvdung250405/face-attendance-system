---
status: accepted
owner: System Architect
inputs:
  - prd
  - srs
  - architecture
---

# ADR-0004: Truyền Sự kiện Thời gian thực qua STOMP 1.2 WebSocket Phân vùng theo Cơ sở

**Truy vết:** `PR-05`, `PR-10`, `PR-15`, `FR-07`, `FR-14`, `FR-19`, `FR-20`, `NFR-04`, `NFR-06`

## Context and Problem Statement

Hệ thống cần phát tán sự kiện chấm công tới Live Dashboard (`<= 200 ms`, `NFR-04`), đóng modal OTP tức thì trên Web Portal khi hoàn tất đăng ký tại Kiosk, giám sát trạng thái trực tuyến đội Kiosk và cập nhật nóng tập mẫu sinh trắc học theo từng cơ sở (`Site`) khi đăng ký mới, đăng ký lại, chuyển cơ sở hoặc thu hồi mẫu. Đồng thời phải đảm bảo tuyệt đối **không phát tán bản băm PIN gắn thiết bị qua topic broadcast dùng chung**.

## Considered Options

- **Phương án A — HTTP Short Polling (1–2 s):** Bị loại bỏ vì lãng phí tài nguyên cho phản hồi rỗng và độ trễ trường hợp xấu nhất vượt `200 ms`.
- **Phương án B — Server-Sent Events (SSE):** Bị loại bỏ vì chỉ một chiều, không có chuẩn phân quyền theo chủ đề (`SUBSCRIBE` interceptor) và heartbeat hai chiều thống nhất cho cả Python Kiosk và React SPA.
- **Phương án C — STOMP 1.2 qua WebSocket/SockJS với Topic Phân vùng theo `Site` & Tách kênh PIN Unicast (Được chọn):** Đáp ứng `<= 200 ms`, cô lập luồng dữ liệu theo `Site` và bảo vệ nghiêm ngặt thông tin xác thực PIN từng thiết bị.

## Decision Outcome

Áp dụng **Phương án C**:
1. **Điểm cuối, Nhịp tim & Sổ đăng ký phiên chủ động ngắt kết nối:** Cung cấp `/ws` (ưu tiên Edge Kiosk, xác thực `X-Kiosk-Id` + `X-Kiosk-Secret`) và `/ws-attendance` (ưu tiên Web Portal qua SockJS, xác thực `Bearer JWT`). Cấu hình STOMP Transport Heartbeat hai chiều đồng bộ `10,000 ms / 10,000 ms`, kết nối lại lùi lũy thừa có nhiễu `min(2^min(attempt, 5), 30) * U(0.8, 1.2)` và bắt buộc `wss://` trên production. Backend duy trì **sổ đăng ký phiên STOMP đang hoạt động (active STOMP session registry)** theo `userId`/`kioskId` để **ngắt kết nối cưỡng bức tức thì** mọi phiên của người dùng hoặc Kiosk bị thu hồi phiên (`SESSION_REVOKED`), tạm khóa hoặc xoay vòng bí mật.
2. **Phân quyền Topic tại thời điểm `SUBSCRIBE`:**
   - `/topic/live-attendance` (`ROLE_HR_MANAGER`, `ROLE_ADMIN`; chặn `ROLE_DPO` và `ROLE_EMPLOYEE`): Sự kiện chấm công kèm `siteId`, `departmentId` để lọc trực tiếp.
   - `/user/queue/enrollment` (ràng buộc theo `Principal` đã xác thực; loại bỏ hoàn toàn `{otp}` thô khỏi tên chủ đề): Thông báo hoàn tất đăng ký để đóng modal OTP.
   - `/topic/kiosk-gallery/{siteId}` (**độc quyền `ROLE_KIOSK` thuộc đúng `siteId` đó**; loại bỏ hoàn toàn `ROLE_ADMIN` khỏi quyền `SUBSCRIBE`): Chỉ phát tán cập nhật vector sinh trắc học (`UPSERT_VECTOR`, `DELETE_VECTOR`) và tín hiệu nhẹ `PIN_VERIFIER_INVALIDATED` / `PIN_VERIFIER_SYNC_REQUIRED` (**không bao giờ gửi hash PIN qua topic broadcast**). Từng Kiosk tự kéo bộ PIN verifier gắn khóa riêng của mình qua HTTPS unicast (`GET /api/v1/kiosk/pin-verifiers`).
   - `/topic/kiosk-status` (độc quyền `ROLE_ADMIN`): Trạng thái trực tuyến của cụm Kiosk với `KioskStatusEvent.status` chuẩn hóa gồm **`ACTIVE_ONLINE`**, **`ACTIVE_OFFLINE`**, **`INACTIVE`**, kèm `siteId` và `lastPingAt`.
3. **Đối soát, Watermark bền vững & Phân tách Heartbeat:** Kiosk kết hợp đối soát toàn phần (`GET /api/v1/kiosk/gallery` và `GET /api/v1/kiosk/pin-verifiers`) mỗi `20 phút` với dấu thứ tự thu hồi đơn điệu bền vững dùng PostgreSQL **`BIGINT SEQUENCE` (`kiosk_sync_watermark_seq`)** áp dụng thống nhất cho **cả hai kênh `gallery` và `pin-verifiers`**. Liveness kết nối dùng STOMP heartbeat `10s/10s`, tách biệt với heartbeat thiết bị HTTP `POST /api/v1/kiosk/ping` (`60 s`).

### Consequences

- **Tích cực:** Đạt độ trễ `<= 200 ms` (`NFR-04`), cô lập lưu lượng cập nhật tập mẫu theo từng `Site`, ngăn rò rỉ hash PIN chéo thiết bị và chặn nghe lén chéo vai trò ngay tại bước `SUBSCRIBE`.
- **Tiêu cực:** Cần cấu hình Nginx reverse proxy hỗ trợ `Upgrade`/`Connection` với timeout WebSocket dài (`3600 s`) và kiểm tra ràng buộc `kiosk.site_id == {siteId}` trong bộ chặn STOMP.
