---
status: accepted
owner: System Architect
inputs:
  - prd
  - srs
  - architecture
---

# ADR-0001: Chính sách Zero-Photo-Upload & Thu thập đa góc có hướng dẫn tại Kiosk (Đăng ký & Đăng ký lại)

**Truy vết:** `PR-01`, `PR-05`, `FR-01`, `FR-02`, `FR-06`, `FR-07`, `NFR-02`, `NFR-03`, `NFR-07`

## Context and Problem Statement

Các hệ thống chấm công khuôn mặt truyền thống thường cho phép nhân viên tải ảnh chân dung lên từ thiết bị cá nhân qua web. Cách làm này gây ba rủi ro lớn:
1. **Gian lận giả mạo & phát lại:** Ảnh tải lên không qua kiểm tra thực thể sống tại thời điểm thu thập, dễ bị chèn ảnh chỉnh sửa hoặc chụp lại từ màn hình.
2. **Thiên lệch đơn góc & thay đổi ngoại hình:** Đăng ký một góc chính diện duy nhất làm suy giảm độ chính xác 1:N ở các góc tiếp cận tự nhiên (`10°–25°`), đồng thời thiếu quy trình đăng ký lại nguyên tử khi nhân viên thay đổi ngoại hình.
3. **Rủi ro quyền riêng tư & pháp lý:** Lưu ảnh khuôn mặt thô tập trung mở rộng bán kính lộ lọt dữ liệu và gây khó khăn cho tuân thủ Luật Bảo vệ Dữ liệu Cá nhân số 91/2025/QH15 và Nghị định 356/2025/NĐ-CP.

**Động lực quyết định:**
- Thực thi kiểm tra thực thể sống thụ động (MiniFASNet đạt `APCER <= 2.0%`, `NFR-03`) và kiểm tra chất lượng ngay tại thiết bị biên.
- Tuyệt đối không lưu đĩa hay truyền qua mạng bất kỳ khung hình camera thô nào (`NFR-07`).
- Đạt `FNIR <= 5.0%` tại `FPIR <= 0.1%` trên `1,000` nhân viên/cơ sở (`NFR-02`), hỗ trợ cả đăng ký mới (`INITIAL_ENROLL`), đăng ký lại (`RE_ENROLL`) và phân vùng đa cơ sở (`site_id`, `allowed_site_ids`).

## Considered Options

- **Phương án A — Tải ảnh lên qua Web Portal:** Cho phép nhân viên tải ảnh chân dung để máy chủ trích xuất vector. Bị loại bỏ vì không kiểm soát được giả mạo/ánh sáng và vi phạm nguyên tắc Zero-Photo-Upload.
- **Phương án B — Thu thập đa góc rồi tính trung bình tâm cụm (Centroid Averaging):** Nén 3 góc mặt thành 1 vector trung bình duy nhất. Bị loại bỏ vì trung bình hóa vector giữa góc chính diện và góc nghiêng làm mờ đặc trưng phân biệt trong không gian cosine.
- **Phương án C — Zero-Photo-Upload 100% & Thu thập 3 góc độc lập có hướng dẫn tại Edge Kiosk (Được chọn):** Trích xuất 3 vector ArcFace 512D chuẩn hóa L2 độc lập tại Kiosk sau cổng chất lượng + MiniFASNet, hủy ngay khung hình thô trong RAM, hỗ trợ `RE_ENROLL` nguyên tử và đồng bộ theo `Site`.

## Decision Outcome

Áp dụng **Phương án C**:
1. Nhân viên ở mọi vai trò ký `Informed Consent` trên không gian tự phục vụ (`POST /api/v1/employee/consent`, chọn `INITIAL_ENROLL` hoặc `RE_ENROLL`) để nhận OTP 6 chữ số (TTL `48 giờ`, dùng một lần), lưu kèm chỉ mục tra cứu `otp_lookup_hash = HMAC-SHA256(SERVER_PIN_PEPPER, otp)` và bản băm `BCrypt` thay vì dựa vào quét BCrypt $O(N)$ toàn bảng.
2. Tại Edge Kiosk, `POST /api/v1/kiosk/verify-otp` tra cứu $O(1)$ bằng OTP qua chỉ mục `otp_lookup_hash` (`HMAC-SHA256(SERVER_PIN_PEPPER, otp)`) rồi xác minh `BCrypt` (tránh quét BCrypt $O(N)$), cấp `sessionToken` (`15 phút`, khóa chống gửi đúp; `20` lần sai liên tiếp/Kiosk khóa `423 OTP_LOCKED` `15 phút`; hộp thoại tự đóng sau `45 giây` không thao tác). Thông báo hoàn tất đăng ký gửi tới Web Portal sử dụng duy nhất đích STOMP `/user/queue/enrollment` gắn với `Principal` đã xác thực (tuyệt đối không đưa `{otp}` thô vào tên chủ đề STOMP).
3. Kiosk hướng dẫn thu 3 tư thế (`FRONTAL` `[-5°, +5°]`, `LEFT_TILT` `[+10°, +25°]`, `RIGHT_TILT` `[-25°, -10°]`; `|Pitch|, |Roll| <= 15°`, mặt `>= 80 px`, độ nét Laplacian `>= 30.0`, MiniFASNet liveness vượt ngưỡng cấu hình). Khi chấm công hằng ngày yêu cầu ổn định `8` khung hình (`~0.60 s`) và làm mượt liveness `3` khung hình.
4. Ba vector ArcFace 512D chuẩn hóa L2 được gửi về `POST /api/v1/kiosk/enroll-face`; khung hình camera thô hủy ngay khỏi RAM (`0 s` trên đĩa). Nếu gặp lỗi mạng tạm thời, Kiosk giữ nguyên 3 vector đã chụp trong RAM để thử lại.
5. Backend mã hóa độc lập 3 vector mới; nếu là `RE_ENROLL`, thực hiện **xóa cứng nguyên tử (atomic hard-delete)** toàn bộ bộ mẫu cũ bị thay thế ngay trong cùng giao dịch ACID của `enroll-face` (không để lại mẫu cũ tồn dư), cập nhật `User.biometric_status = ENROLLED` (độc lập `employment_status`) và phát tán cập nhật tới các Kiosk thuộc `site_id` và `allowed_site_ids`.

### Consequences

- **Tích cực:** Chặn hoàn toàn gian lận tải ảnh từ client, cải thiện độ chính xác góc nghiêng (`NFR-02`), cho phép cập nhật mẫu sạch khi thay đổi ngoại hình (`RE_ENROLL`) và bảo đảm tuyệt đối Zero-Photo-Upload (`NFR-07`).
- **Tiêu cực:** Nhân viên cần đứng trực tiếp trước Kiosk một lần cho mỗi lần đăng ký/đăng ký lại và giao diện Kiosk phải cung cấp hướng dẫn căn chỉnh trực quan 4 trạng thái.
- **Bảo mật & Tuân thủ:** Không tồn tại API tải ảnh khuôn mặt ở tầng dịch vụ; khung hình thô không bao giờ rời RAM tiến trình Kiosk.
