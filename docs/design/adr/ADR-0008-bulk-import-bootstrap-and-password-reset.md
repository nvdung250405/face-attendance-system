---
status: accepted
owner: System Architect
inputs:
  - prd
  - srs
  - architecture
---

# ADR-0008: Nhập Nhân sự Hàng loạt Không Mật khẩu Sẵn, Khởi tạo `ADMIN` qua Biến môi trường & Tự Đặt lại Mật khẩu SMTP Bất đồng bộ

**Truy vết:** `PR-14`, `PR-17`, `FR-22`, `FR-23`, `NFR-08`, `NFR-10`, `NFR-13`, `NFR-15`

## Context and Problem Statement

Sau khi bổ sung `PR-17`/`FR-22` (nhập hàng loạt nhân sự `.xlsx`/`.csv` tối đa `1,000` dòng và khởi tạo tài khoản `ADMIN` lần đầu) cùng `PR-14`/`FR-23` (tự đặt lại mật khẩu qua email nội bộ), kiến trúc cần giải quyết ba bài toán thiết kế có tác động trực tiếp đến hiệu năng pool kết nối, bảo mật xác thực và bề mặt tấn công:
1. **Cấp mật khẩu khi nhập hàng loạt `1,000` nhân sự:** Nếu chạy `BCrypt` (cost `>= 10`) cho `1,000` dòng ngay trong yêu cầu nhập file, CPU tốn `~60–100 s` đơn luồng (dễ chạm timeout HTTP/Nginx hoặc làm cạn HikariCP `maximum-pool-size: 20`), đồng thời phát sinh rủi ro phân phát mật khẩu mặc định yếu.
2. **Khởi tạo `ADMIN` lần đầu khi hệ thống có `0` người dùng:** Mở trang/API công khai `/setup` có nguy cơ bị kẻ thứ ba chiếm quyền trong khoảng thời gian từ lúc triển khai container tới khi quản trị viên truy cập.
3. **Gửi email đặt lại mật khẩu (`FR-23`):** Gửi SMTP đồng bộ ngay trong luồng HTTP làm lộ sự tồn tại của email qua chênh lệch độ trễ (timing side-channel: `~500 ms` so với `< 10 ms`) và làm treo luồng khi máy chủ SMTP chậm.

## Considered Options

- **Phương án A — Nhập hàng loạt với `password_hash = NULL` (tự kích hoạt qua `FR-23`) + Seed `ADMIN` qua biến môi trường/CLI dưới `pg_advisory_xact_lock` + Gửi SMTP bất đồng bộ trên Java 21 Virtual Thread (Được chọn):** Toàn bộ tệp `<= 1,000` dòng được kiểm định ở Pha 1 (ngoài giao dịch DB) và chèn lô all-or-nothing ở Pha 2 (1 giao dịch ACID, `< 2 s`) không chạy `BCrypt` lúc import; đóng hoàn toàn bề mặt tấn công HTTP bootstrap; phản hồi `202 Accepted` trung tính hằng số triệt tiêu timing side-channel mà không thêm bảng outbox ở v1.0.
- **Phương án B — Sinh mật khẩu tạm (`BCrypt` + `must_change_password`) khi nhập hàng loạt + API công khai `/api/v1/auth/bootstrap-admin` + Gửi SMTP đồng bộ trong request HTTP (Bị loại bỏ):** Gây tải CPU `~60–100 s` khi băm `1,000` mật khẩu tạm (dễ timeout hoặc nghẽn pool), tạo gánh nặng phân phát mật khẩu tạm, mở cửa sổ chiếm quyền quản trị trên API công khai sau triển khai và làm lộ sự tồn tại email qua timing side-channel.
- **Phương án C — Hàng đợi tác vụ nền (`202 Accepted` + polling) cho nhập hàng loạt + Transactional Outbox (`email_outbox` + worker retry) cho SMTP (Bị loại bỏ ở v1.0):** Giải quyết tốt lưu lượng rất lớn nhưng dư thừa độ phức tạp vận hành (over-engineering) cho trần `<= 1,000` dòng/tệp và lưu lượng quên mật khẩu thấp của v1.0.

## Decision Outcome

Áp dụng **Phương án A**:
1. **Nhập hàng loạt 2 pha (`FR-22`):** Cung cấp điểm cuối tải tệp mẫu `GET /api/v1/admin/employees/import/template` (`.xlsx`/`.csv`) và điểm cuối nhập dữ liệu `POST /api/v1/admin/employees/import` giới hạn `<= 5 MB`, `<= 1,000` dòng, tắt XXE và giới hạn tỷ lệ giải nén chống zip-bomb. Pha 1 kiểm định toàn bộ cấu trúc, trùng lặp, mã `Site`/`Department` và ranh giới SoD (`HR_MANAGER` chỉ được nhập `role == EMPLOYEE`, vi phạm trả `403 SOD_VIOLATION`); Pha 2 chèn lô nguyên tử với `password_hash = NULL` và ghi `AuditLog`. Nhân viên chưa đặt mật khẩu bị từ chối đăng nhập thường và được hướng dẫn kích hoạt qua `FR-23`.
2. **Bootstrap `ADMIN` nội bộ (`FR-22`):** Trình seed lúc khởi động Backend đọc `BOOTSTRAP_ADMIN_EMAIL`, `BOOTSTRAP_ADMIN_PASSWORD`, `BOOTSTRAP_ADMIN_FULL_NAME` và chỉ chèn `ADMIN` đầu tiên dưới khóa `pg_advisory_xact_lock` khi `COUNT(users) == 0`, kèm `AuditLog`.
3. **Tự đặt lại mật khẩu / Kích hoạt tài khoản (`FR-23`):** `POST /api/v1/auth/forgot-password` áp dụng giới hạn `5 yêu cầu/giờ` theo email chuẩn hóa và IP (Caffeine), lưu `token_hash = HMAC-SHA256(SERVER_PIN_PEPPER, rawToken)` vào `password_reset_tokens` (TTL `15 phút`, dùng 1 lần, vô hiệu hóa token cũ của cùng `user_id`), đẩy gửi SMTP bất đồng bộ trên Virtual Thread (`timeout <= 5 s`) và trả `202 Accepted` trung tính. `POST /api/v1/auth/reset-password` băm mật khẩu mới bằng `BCrypt` ngoài giao dịch DB, tiêu thụ token dưới khóa `FOR UPDATE`, tăng `token_version`, thu hồi toàn bộ `refresh_tokens`, ngắt phiên STOMP trong `<= 1 giây` và ghi `AuditLog`.

### Consequences

- **Tích cực:** Nhập `1,000` nhân sự hoàn tất nhanh không ảnh hưởng HikariCP (`NFR-13`); triệt tiêu mật khẩu mặc định yếu, cửa sổ chiếm quyền bootstrap và timing side-channel dò email (`NFR-08`); không thêm bảng outbox hay job queue dư thừa ở v1.0.
- **Tiêu cực:** Nhân viên nhập hàng loạt cần có hộp thư nội bộ hoạt động để tự kích hoạt mật khẩu lần đầu; nếu tiến trình Backend tắt đột ngột đúng lúc Virtual Thread đang gửi SMTP, người dùng cần bấm gửi lại yêu cầu đặt lại mật khẩu.
