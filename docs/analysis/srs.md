---
status: approved
owner: System Analyst
inputs: [prd]
---

# Đặc tả Yêu cầu Phần mềm (SRS) — Hệ thống Chấm công Khuôn mặt Doanh nghiệp (FAS)

## Overview

### Purpose

Tài liệu Đặc tả Yêu cầu Phần mềm (SRS) này chuẩn hóa từ điển thuật ngữ miền, tác nhân và ma trận năng lực phân quyền, mô hình miền (thực thể, thuộc tính, quan hệ, bất biến và máy trạng thái), các đặc tả yêu cầu chức năng (`FR-01`..`FR-23`) và các yêu cầu phi chức năng đo lường được (`NFR-01`..`NFR-15`) cùng vòng đời dữ liệu cho **Hệ thống Chấm công Khuôn mặt Doanh nghiệp (Enterprise Face Attendance System - FAS)**. Tài liệu tuân theo mô hình vòng đời **Thác nước (Waterfall)**, được truy xuất trực tiếp từ PRD (`PR-01`..`PR-17`), độc lập với lựa chọn công nghệ triển khai; các mốc thời hạn pháp lý chưa thẩm định với khách hàng thực tế (`20 ngày`, `7 ngày`, `72 giờ làm việc`, `>= 3 năm`, `>= 5 năm`) được gắn nhãn `[GIẢ ĐỊNH]`. Trạng thái `status: approved` đánh dấu đường cơ sở kỹ thuật v1.0 (Engineering Baseline); mọi tham số pháp lý và KPI gắn nhãn `[GIẢ ĐỊNH]` đều cấu hình được trước khi có xác nhận pháp chế chính thức.

### System Scope

FAS hợp nhất ba phân hệ nghiệp vụ logic đáp ứng bài toán chấm công đa cơ sở không chạm và tuân thủ **Luật Bảo vệ Dữ liệu Cá nhân số 91/2025/QH15** cùng **Nghị định 356/2025/NĐ-CP**:

1. **Phân hệ Thiết bị Kiosk Biên (Edge Kiosk):** Thực hiện phát hiện khuôn mặt, đánh giá ổn định tư thế, kiểm tra thực thể sống chống giả mạo thụ động, trích xuất đặc trưng toán học chuẩn hóa và đối khớp 1:N tại chỗ trên CPU phổ thông; hỗ trợ chấm công dự phòng bằng mã PIN 6 chữ số (cả trực tuyến xuyên cơ sở lẫn ngoại tuyến được bảo vệ gắn thiết bị), đăng ký/đăng ký lại 3 góc mặt có hướng dẫn qua OTP, chống chấm lặp cục bộ và hàng đợi ngoại tuyến bền vững (`RPO = 0`).
2. **Phân hệ Dịch vụ Trung tâm (Central Service):** Nguồn chân lý duy nhất quản lý cơ cấu tổ chức (`Site`, `Department`), vòng đời nhân sự độc lập với trạng thái sinh trắc học, phân quyền RBAC kèm Tách biệt Nhiệm vụ (SoD), ca làm việc (kể cả ca qua đêm), lịch ngày lễ, nghỉ phép, đánh giá công theo cửa sổ ghép cặp ca, giải trình, khóa kỳ lương, quản trị đội Kiosk, xử lý hàng đợi lỗi đồng bộ, mã hóa sinh trắc học, tự động tiêu hủy dữ liệu hết hạn và nhật ký kiểm toán bất biến.
3. **Phân hệ Cổng thông tin Web (Web Portal):** Giao diện tự phục vụ cho mọi nhân sự trong doanh nghiệp và các không gian quản trị tách biệt theo vai trò (`HR_MANAGER`, `ADMIN`, `DPO`).

---

## Glossary

| Thuật ngữ | Định nghĩa Chuẩn |
| :--- | :--- |
| **Biometric Embedding** | Vector đặc trưng số thực đã chuẩn hóa độ dài đơn vị (kích thước và chuẩn hóa theo mô hình nhận diện được chọn tại tầng thiết kế), trích xuất tại Kiosk từ vùng khuôn mặt nhằm đại diện toán học cho danh tính mà không chứa hay tái dựng ảnh thô. |
| **Biometric Template** | Bản ghi lưu trữ trung tâm của một `Biometric Embedding` đã được mã hóa đối xứng xác thực độc lập cho một góc mặt cụ thể (`FRONTAL`, `LEFT_TILT`, `RIGHT_TILT`) gắn với một nhân viên. |
| **Capture Source** | Nguồn gốc hình thành bản ghi chấm công: `KIOSK_FACE`, `KIOSK_PIN`, `EXCUSE_APPROVED` hoặc `HR_MANUAL`. |
| **Clock-Skew Tolerance** | Ngưỡng dung sai sai lệch thời gian tương lai tối đa `2 phút` đối với dấu thời gian chấm công tại Dịch vụ Trung tâm; Kiosk đồng thời giám sát độ lệch đồng hồ so với máy chủ và cảnh báo khi lệch quá `5 giây`. |
| **Cooldown Window (120s)** | Cửa sổ chống chấm công trùng lặp `120 giây` cho mỗi nhân viên, thực thi hai lớp tại Kiosk (dùng đồng hồ đơn điệu tránh sai lệch giờ hệ thống) và tại Dịch vụ Trung tâm mang tính nguyên tử. |
| **Data Subject Request (DSR)** | Yêu cầu thực thi quyền chủ thể dữ liệu do nhân viên gửi (`ACCESS`, `CORRECTION`, `ERASURE`) kèm thời hạn xử lý pháp lý (`due_at`), do `DPO` độc lập tiếp nhận và quyết định. |
| **Department** | Đơn vị phòng ban hoặc phân xưởng chuẩn hóa trong cơ cấu tổ chức doanh nghiệp. |
| **Enrollment Session (OTP)** | Phiên đăng ký hoặc đăng ký lại khuôn mặt kích hoạt bằng mã OTP 6 chữ số dùng một lần (hiệu lực `48 giờ`), gắn với bằng chứng `Informed Consent`; sau khi xác minh tại Kiosk cấp phiên thu thập kéo dài `15 phút`. |
| **Excuse Request** | Đơn giải trình do nhân viên gửi trong vòng `30 ngày` cho một bản ghi công bất thường (`ADJUST_PUNCH`) hoặc bổ sung lượt chấm bị thiếu (`MISSING_PUNCH`) khi kỳ lương đang `OPEN`. |
| **Grace Period** | Thời gian ân hạn cấu hình cho mỗi ca làm việc (`0–60 phút`, mặc định `15 phút`) sau giờ bắt đầu ca mà lượt `CHECK_IN` vẫn được tính `ON_TIME`. |
| **Holiday** | Ngày nghỉ lễ chính thức áp dụng toàn công ty hoặc riêng cho một cơ sở (`Site`), dùng để phân biệt ngày lễ (`HOLIDAY`) với vắng không phép (`ABSENT`). |
| **Informed Consent** | Chấp thuận tường minh có phiên bản (`consent_version`), yêu cầu nhân viên đọc đủ 100% điều khoản và lưu bằng chứng thời điểm, địa chỉ mạng trước mọi hoạt động thu thập sinh trắc học. |
| **Leave Record** | Bản ghi ngày nghỉ phép hợp lệ của nhân viên do HR ghi nhận, giúp lịch công và thống kê hiển thị `ON_LEAVE` thay vì báo vắng không phép (`ABSENT`). |
| **No Self-Approval** | Bất biến kiểm soát nội bộ nghiêm cấm bất kỳ cá nhân nào (kể cả `HR_MANAGER`, `ADMIN`) tự phê duyệt đơn giải trình, tự điều chỉnh thủ công bản ghi chấm công, tự ghi nhận `LeaveRecord` hoặc tự giải tỏa/bỏ qua `OfflineSyncConflict` (`RESOLVED_MANUAL`/`DISMISSED`) cho chính mình. |
| **Offline Cache TTL** | Thời hạn tối đa Kiosk được phép duy trì bộ đệm tập mẫu sinh trắc học và bản băm PIN cục bộ khi mất liên lạc liên tục với Dịch vụ Trung tâm trước khi tự vô hiệu hóa bộ đệm để giảm rủi ro lộ dữ liệu nhân sự đã nghỉ việc/rút chấp thuận. |
| **Offline Sync Conflict (DLQ)** | Bản ghi chấm công ngoại tuyến không thể đồng bộ vào Dịch vụ Trung tâm do lỗi nghiệp vụ vĩnh viễn (như kỳ lương `LOCKED` hoặc sai lệch thời gian vượt ngưỡng), được cô lập để `ADMIN`/`HR_MANAGER` kiểm tra và giải tỏa. |
| **Overnight Shift** | Ca làm việc có giờ kết thúc rơi vào ngày dương lịch kế tiếp so với giờ bắt đầu (`is_overnight = true`). |
| **Payroll Period Lock** | Cơ chế đóng băng dữ liệu công theo tháng (`OPEN` -> `LOCKED`) chặn mọi chấm công mới/đồng bộ, giải trình, điều chỉnh công, sửa/hủy `LeaveRecord` và chỉnh sửa hồi tố `Holiday`/`EmployeeShift` chồng lấn kỳ đó. |
| **Retention Purge** | Tác vụ tự động chạy **hằng giờ** xóa cứng vĩnh viễn mẫu sinh trắc học đến hạn của nhân viên đã nghỉ việc (hoàn tất tại hoặc trước trần pháp lý `20 ngày`) hoặc đã rút chấp thuận (hoàn tất tại hoặc trước trần pháp lý `7 ngày`, giới hạn nghiêm ngặt `is_active = false AND created_at <= withdrawn_at`). |
| **Segregation of Duties (SoD)** | Nguyên tắc phân tách nhiệm vụ: `DPO` độc lập quyết định DSR và tuân thủ; `HR_MANAGER` vận hành công và khóa kỳ lương; `ADMIN` quản trị hạ tầng/Kiosk/RBAC/mở khóa kỳ lương và chỉ xem tuân thủ ở chế độ chỉ đọc. |
| **Shift Pairing Window** | Cửa sổ thời gian tối đa (mặc định `16 giờ` kể từ `CHECK_IN`, cấu hình được theo ca) cho phép ghép cặp một lượt `CHECK_OUT` với lượt `CHECK_IN` đang mở, ngăn lỗi gán nhầm lượt chấm ngày hôm sau khi nhân viên quên `CHECK_OUT`. |
| **Site** | Cơ sở, nhà máy hoặc văn phòng vật lý mà các Kiosk và nhân viên trực thuộc, làm ranh giới phân vùng tập mẫu sinh trắc học và lọc báo cáo. |
| **Zero-Photo-Upload** | Bất biến quyền riêng tư tuyệt đối cấm lưu trữ trên đĩa hoặc truyền qua mạng bất kỳ khung hình camera thô hay ảnh khuôn mặt nào. |

---

## Actors

### Roles and Permissions

Mọi tài khoản nhân sự có mã nhân viên (`EMPLOYEE`, `HR_MANAGER`, `DPO`, `ADMIN`) đều sở hữu **Năng lực Tự phục vụ Cá nhân (Employee Self-Service)** để chấm công, quản lý PIN, ký/rút chấp thuận, đăng ký khuôn mặt, xem lịch công cá nhân, nộp giải trình và gửi DSR cho chính mình. Các vai trò quản trị bổ sung quyền theo nguyên tắc **Tách biệt Nhiệm vụ (SoD)** và **Cấm tự phê duyệt (No Self-Approval)**:

| Vai trò (`role`) | Mô tả | Quyền hạn Chính (`permissions`) |
| :--- | :--- | :--- |
| **`EMPLOYEE`** | Nhân viên | Chấm công khuôn mặt hoặc PIN tại Kiosk thuộc cơ sở; sử dụng toàn bộ năng lực Tự phục vụ Cá nhân (lịch công, cài/đổi/đặt lại PIN, ký/rút Informed Consent, tạo OTP đăng ký/đăng ký lại khuôn mặt, gửi và theo dõi `ExcuseRequest` & `DSR`, quản lý thông báo và mật khẩu cá nhân). |
| **`HR_MANAGER`** | Quản lý Nhân sự | Toàn bộ năng lực Tự phục vụ Cá nhân; giám sát chấm công trực tiếp theo cơ sở/phòng ban; quản lý phòng ban (`Department`), hồ sơ và trạng thái làm việc nhân sự (không đổi vai trò RBAC; chỉ được đặt lại thông tin xác thực hoặc chuyển `employment_status` cho tài khoản có `role == EMPLOYEE`, mọi thao tác trên `ADMIN`/`DPO`/`HR_MANAGER` khác bị từ chối như vi phạm SoD và ghi `AuditLog`); cấu hình `Shift`, phân ca `EmployeeShift`, quản lý `Holiday` và `LeaveRecord`; duyệt/từ chối `ExcuseRequest`, điều chỉnh công thủ công và quyết định nghiệp vụ `RESOLVED_MANUAL`/`DISMISSED` cho `OfflineSyncConflict` (đều bị chặn trên bản ghi của chính mình); khóa `PayrollPeriod` và xuất báo cáo bảng công an toàn. |
| **`ADMIN`** | Quản trị viên Hệ thống | Toàn bộ năng lực Tự phục vụ Cá nhân; quản trị cơ sở (`Site`), đội thiết bị `Kiosk` (đăng ký, gắn `Site`, cấu hình, xoay vòng bí mật, giám sát trực tuyến) và xử lý nguyên nhân kỹ thuật của `OfflineSyncConflict`; quản lý phân quyền RBAC và vòng đời tài khoản quản trị (chặn hạ cấp, `SUSPENDED` hoặc `TERMINATED` tài khoản `ADMIN` đang `ACTIVE` cuối cùng và cấm tự `SUSPENDED`/`TERMINATED` chính mình); mở khóa `PayrollPeriod` đã khóa kèm lý do kiểm toán; chỉ thực hiện duyệt giải trình/điều chỉnh công/ghi nhận nghỉ phép/quyết định nghiệp vụ `OfflineSyncConflict` trong kịch bản dự phòng có gắn cờ kiểm toán (và vẫn bị chặn trên bản ghi của chính mình); tra cứu chỉ đọc `AuditLog` toàn hệ thống; xem chỉ số tuân thủ ở chế độ **chỉ đọc** (không được phê duyệt/từ chối/ghi đè quyết định DSR của `DPO`). |
| **`DPO`** | Cán bộ Bảo vệ Dữ liệu | Toàn bộ năng lực Tự phục vụ Cá nhân; độc lập giám sát tuân thủ Luật 91/2025/QH15 & NĐ 356/2025/NĐ-CP: kiểm tra hồ sơ Informed Consent, theo dõi danh sách rút chấp thuận (hạn 7 ngày) và lịch xóa dữ liệu sau nghỉ việc (hạn 20 ngày), **độc quyền** tiếp nhận và quyết định `DataSubjectRequest` (kèm theo dõi SLA), và **tra cứu chỉ đọc lát cắt `AuditLog` thuộc phạm vi tuân thủ** (`CONSENT_*`, `DELETE_BIOMETRIC_DATA`, `DSR_*`, `BIOMETRIC_*`). Bị chặn truy cập bảng công, ca làm, giải trình, kỳ lương, quản trị Kiosk và các bản ghi nhật ký kiểm toán ngoài phạm vi tuân thủ. |
| **`KIOSK_DEVICE`** | Thiết bị Kiosk Biên | Định danh gắn với một `Site` (`is_active = true`); gửi tín hiệu trực tuyến định kỳ; tải và nhận cập nhật tập mẫu sinh trắc học + bản băm PIN của `Site` tương ứng; gửi lượt chấm công trực tuyến, đồng bộ lô ngoại tuyến, báo cáo bản ghi lỗi đồng bộ, xác minh OTP và gửi 3 vector đăng ký/đăng ký lại khuôn mặt. |
| **`SYSTEM_SCHEDULER`** | Tác nhân Lập lịch Nội bộ | Thực thi tự động các tác vụ định kỳ phía Dịch vụ Trung tâm: tiêu hủy cứng mẫu sinh trắc học quá hạn hằng giờ (`FR-10`), quét chuyển `CHECK_IN` quá cửa sổ sang `INCOMPLETE` (`FR-13`), cảnh báo hạn SLA cho `DataSubjectRequest` (`FR-09`) và đánh dấu `Kiosk` quá hạn heartbeat sang `ACTIVE_OFFLINE` (`FR-20`). |
| **`UNAUTHENTICATED`** | Tác nhân Chưa xác thực (Công khai) | Truy cập giới hạn nghiêm ngặt các điểm cuối công khai có giới hạn tần suất: đăng nhập (`FR-19`) và yêu cầu/xác nhận tự đặt lại mật khẩu qua email nội bộ (`FR-23`). Không có điểm cuối công khai cho khởi tạo `ADMIN` ban đầu (`FR-22` được thực thi bằng trình khởi tạo nội bộ lúc khởi động dưới khóa tuần tự nguyên tử). |

### Capability Access Matrix

| Nhóm Năng lực Nghiệp vụ | `EMPLOYEE` | `HR_MANAGER` | `DPO` | `ADMIN` | `KIOSK_DEVICE` | Quy tắc Phụ & Ràng buộc SoD |
| :--- | :---: | :---: | :---: | :---: | :---: | :--- |
| **Tự phục vụ Cá nhân** (Lịch công, PIN, Tự đặt lại mật khẩu, Consent, OTP, Giải trình, DSR, Thông báo) | Có | Có | Có | Có | Không | Phạm vi giới hạn nghiêm ngặt theo chủ sở hữu tài khoản (`self`); riêng yêu cầu tự đặt lại mật khẩu qua email nội bộ mở công khai có giới hạn tần suất |
| **Giám sát Chấm công Trực tiếp** | Không | Có | Không | Có | Không | Lọc theo `Site`/`Department`; `DPO` bị chặn |
| **Quản lý Nhân sự, Phòng ban, Ca làm, Lễ & Nhập hàng loạt** | Không | Có | Không | Có | Không | Chỉ `ADMIN` quản lý danh mục `Site` và thay đổi vai trò RBAC; `HR_MANAGER` chỉ đặt lại thông tin xác thực, chuyển `employment_status` và nhập hàng loạt nhân sự cho `role == EMPLOYEE`; cấm tự `SUSPENDED`/`TERMINATED` và cấm hạ cấp/`SUSPENDED`/`TERMINATED` `ADMIN` đang `ACTIVE` cuối cùng |
| **Duyệt Giải trình, Điều chỉnh Công & Ghi nhận Nghỉ phép** | Không | Có | Không | Dự phòng | Không | Bắt buộc **No Self-Approval** (`actor != target_user`) và kỳ lương `OPEN`; `ADMIN` chỉ thực hiện trong kịch bản dự phòng có gắn cờ kiểm toán |
| **Khóa Kỳ lương & Xuất Báo cáo Bảng công** | Không | Có | Không | Có | Không | Mở khóa kỳ lương `LOCKED` độc quyền cho `ADMIN` kèm lý do bắt buộc |
| **Xử lý Lỗi Đồng bộ Ngoại tuyến (DLQ)** | Không | Quyết định công | Không | Kỹ thuật/Mở kỳ/Dự phòng | Báo cáo | `ADMIN` xử lý nguyên nhân kỹ thuật & mở khóa kỳ lương nếu cần; `HR_MANAGER` (hoặc `ADMIN` dự phòng có gắn cờ kiểm toán khi `HR_MANAGER` duy nhất là chủ bản ghi) quyết định `RESOLVED_MANUAL`/`DISMISSED` kèm **No Self-Approval** (`resolved_by != user_id`), `AttendanceModificationHistory` (khi tạo/sửa công), `AuditLog` & thông báo nhân viên |
| **Giám sát Tuân thủ** (Consents, 7-day, 20-day) | Không | Không | Có | Chỉ đọc | Không | `ADMIN` chỉ xem thống kê/trạng thái tuân thủ |
| **Xử lý & Quyết định DSR** | Không | Không | Độc quyền | Chỉ đọc | Không | Bảo đảm tính độc lập của `DPO` theo nguyên tắc SoD |
| **Quản trị Đội Kiosk & Xoay vòng Bí mật** | Không | Không | Không | Độc quyền | Không | `KIOSK_DEVICE` bị vô hiệu hóa lập tức mất quyền truy cập |
| **Tra cứu Nhật ký Kiểm toán (`AuditLog`)** | Không | Không | Chỉ đọc (Tuân thủ) | Chỉ đọc | Không | `ADMIN` xem toàn hệ thống; `DPO` chỉ đọc lát cắt tuân thủ (`CONSENT_*`, `DELETE_BIOMETRIC_DATA`, `DSR_*`, `BIOMETRIC_*`); không vai trò nào có quyền sửa hoặc xóa |
| **Giao tiếp Biên Kiosk** (Punch, Sync, Gallery, PIN, OTP, Enroll, Ping) | Không | Không | Không | Không | Độc quyền | Giới hạn tập mẫu theo `Site` của Kiosk |

---

## Domain Model

### Core Entities

| Thực thể | Định nghĩa (Definition) | Thuộc tính Chính (Attributes) | Quan hệ (Relations) | Bất biến (Invariants) | Trạng thái (States) |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Site** | Cơ sở, nhà máy hoặc văn phòng vật lý triển khai hệ thống chấm công. | `id`, `site_code`, `site_name`, `timezone`, `is_active` | Chứa nhiều `Kiosk`, `User`, `Holiday`. | `site_code` duy nhất; `timezone` mặc định `Asia/Ho_Chi_Minh`. Không thể vô hiệu hóa `Site` đang có `Kiosk` hoặc `User` hoạt động. | `is_active`: `true` / `false`. |
| **Department** | Phòng ban hoặc phân xưởng chuẩn hóa trong tổ chức. | `id`, `department_code`, `department_name`, `site_id`, `is_active` | Thuộc `Site` (tùy chọn); chứa nhiều `User`. | `department_code` duy nhất. Không thể vô hiệu hóa phòng ban đang có nhân viên `ACTIVE`. | `is_active`: `true` / `false`. |
| **User** | Hồ sơ nhân sự và tài khoản hệ thống. | `id`, `employee_code`, `full_name`, `email`, `site_id`, `allowed_site_ids`, `department_id`, `role`, `employment_status`, `biometric_status`, `terminated_date`, `pin_locked_until` | Thuộc `Site` chính và danh sách `Site` bổ sung (`allowed_site_ids`), `Department`; sở hữu `EmployeeShift`, `LeaveRecord`, `BiometricTemplate`, `EnrollmentSession`, `AttendanceLog`, `ExcuseRequest`, `ConsentWithdrawal`, `DataSubjectRequest`, `AuthSession`, `Notification`. | `employee_code` và `email` duy nhất. `employment_status` tách hoàn toàn khỏi `biometric_status`. Không thể hạ cấp, `SUSPENDED` hoặc `TERMINATED` tài khoản `ADMIN` đang `ACTIVE` cuối cùng; cấm tự `SUSPENDED`/`TERMINATED` chính mình (`actor != target_user`). `HR_MANAGER` chỉ được đặt lại thông tin xác thực hoặc chuyển `employment_status` cho tài khoản có `role == EMPLOYEE` (mọi thao tác trên `ADMIN`/`DPO`/`HR_MANAGER` khác bị từ chối như vi phạm SoD và ghi `AuditLog`). `terminated_date` bắt buộc khi chuyển `TERMINATED`. Khi đổi `site_id`/`allowed_site_ids`, tự động đồng bộ/thu hồi mẫu tại các Kiosk liên quan. | `employment_status`: `ACTIVE`, `SUSPENDED`, `TERMINATED` (kết thúc). `biometric_status`: `NOT_CONSENTED`, `CONSENTED_PENDING_ENROLL`, `ENROLLED`, `WITHDRAWN`. |
| **Shift** | Mẫu ca làm việc chuẩn dùng để đánh giá giờ vào/ra. | `id`, `shift_code`, `shift_name`, `start_time`, `end_time`, `working_days`, `grace_period_minutes`, `max_pairing_window_hours`, `is_overnight`, `is_active` | Định nghĩa nhiều `EmployeeShift`. | `shift_code` duy nhất; `grace_period_minutes` trong `[0, 60]` (mặc định `15`); `max_pairing_window_hours` trong `[8, 20]` (mặc định `16`); `working_days` không rỗng; không thể vô hiệu hóa ca đang được phân công. | `is_active`: `true` / `false`. |
| **EmployeeShift** | Phân công ca làm việc cho nhân viên theo khoảng ngày hiệu lực. | `id`, `user_id`, `shift_id`, `effective_from`, `effective_to` | Liên kết `User` với `Shift`; chịu ràng buộc `PayrollPeriod`. | `effective_from <= effective_to` (nếu có hạn); các phân ca hiệu lực của cùng `User` không bao giờ chồng chéo ngày; chặn chỉnh sửa hồi tố có khoảng hiệu lực chồng lấn với `PayrollPeriod` đang `LOCKED`. | Hiệu lực xác định theo khoảng `[effective_from, effective_to]` và `Shift.is_active`. |
| **Holiday** | Ngày nghỉ lễ chính thức của công ty hoặc riêng một cơ sở. | `id`, `site_id` (nullable = toàn công ty), `holiday_date`, `name`, `is_active` | Áp dụng cho `Site` hoặc toàn hệ thống; chịu ràng buộc `PayrollPeriod`. | Duy nhất theo `(site_id, holiday_date)`; chặn thêm/sửa/vô hiệu hóa hồi tố đối với `holiday_date` rơi vào `PayrollPeriod` đang `LOCKED`. | `is_active`: `true` / `false`. |
| **LeaveRecord** | Bản ghi ngày nghỉ phép hợp lệ của nhân viên do HR ghi nhận. | `id`, `user_id`, `leave_type`, `start_date`, `end_date`, `note`, `recorded_by` | Thuộc `User`; ghi nhận bởi `User` khác (`HR_MANAGER`/`ADMIN` dự phòng). | `start_date <= end_date`; không chồng chéo `LeaveRecord` đang hiệu lực của cùng `User`; bắt buộc **No Self-Approval** (`recorded_by != user_id`); bị chặn sửa/xóa khi kỳ lương tương ứng `LOCKED`. | `ACTIVE`, `CANCELLED`. |
| **Kiosk** | Thiết bị chấm công biên gắn với một cơ sở cụ thể. | `id`, `site_id`, `location_name`, `secret_hash`, `is_active`, `last_ping_at`, `offline_cache_ttl_hours` | Thuộc `Site`; thu thập `AttendanceLog` và báo cáo `OfflineSyncConflict`. | `secret_hash` lưu dạng băm một chiều; thiết bị `is_active = false` bị từ chối mọi giao tiếp; `offline_cache_ttl_hours` mặc định `24` (cấu hình được). | `ACTIVE_OFFLINE`, `ACTIVE_ONLINE`, `INACTIVE` (mất tín hiệu `> 5 phút` chuyển `ACTIVE_OFFLINE`). |
| **BiometricTemplate** | Mẫu đặc trưng khuôn mặt chuẩn hóa đã mã hóa. | `id`, `user_id`, `pose_type`, `encrypted_vector`, `encryption_nonce`, `is_active`, `created_at` | Thuộc `User`. | `pose_type` thuộc `{FRONTAL, LEFT_TILT, RIGHT_TILT}`; mã hóa đối xứng xác thực độc lập kèm nonce/IV ngẫu nhiên duy nhất; vô hiệu hóa ngay khi rút chấp thuận, `SUSPENDED` hoặc `TERMINATED`; khi `RE_ENROLL` sẽ xóa cứng nguyên tử toàn bộ mẫu cũ bị thay thế ngay trong giao dịch lưu bộ 3 mẫu mới. | `is_active`: `true` (đang đối khớp) / `false` (chờ xóa cứng). |
| **EnrollmentSession** | Phiên OTP kích hoạt đăng ký/đăng ký lại kèm bằng chứng chấp thuận. | `id`, `user_id`, `session_purpose`, `otp_hash`, `is_used`, `expires_at`, `consent_version`, `consent_signed_at`, `client_ip` | Khởi tạo bởi `User`. | `session_purpose` thuộc `{INITIAL_ENROLL, RE_ENROLL}`; OTP 6 số lưu băm một chiều, hiệu lực `48 giờ`, dùng một lần; bắt buộc có bằng chứng chấp thuận hợp lệ. | `PENDING` (`is_used = false`, chưa hết hạn) -> `USED` (`is_used = true`) hoặc `EXPIRED`. |
| **AttendanceLog** | Sự kiện chấm công vào/ra đã được ghi nhận bền vững. | `id`, `user_id`, `kiosk_id` (nullable), `capture_source`, `punch_type`, `punch_timestamp`, `site_timezone`, `work_date`, `status`, `late_minutes`, `overtime_minutes`, `is_offline_sync` | Thuộc `User`; thu thập từ `Kiosk` (tùy chọn); chịu ràng buộc `PayrollPeriod`; có nhiều `AttendanceModificationHistory` và `ExcuseRequest`. | Duy nhất theo `(user_id, punch_timestamp)` khi đồng bộ lũy đẳng; `punch_timestamp <= now + 2 phút`; `work_date` và ranh giới `PayrollPeriod` cố định theo `site_timezone` tại thời điểm ghi nhận; `overtime_minutes` làm tròn xuống bội `15 phút`; `kiosk_id` chỉ được null khi `capture_source` là `EXCUSE_APPROVED` hoặc `HR_MANUAL`. | `punch_type`: `CHECK_IN`, `CHECK_OUT`. `status`: `ON_TIME`, `LATE`, `EARLY_LEAVE`, `OVERTIME`, `ANOMALOUS`, `INCOMPLETE`. |
| **AttendanceModificationHistory** | Lịch sử bất biến mọi thay đổi thủ công hoặc do phê duyệt giải trình trên `AttendanceLog`. | `id`, `attendance_log_id`, `original_timestamp` (nullable), `updated_timestamp`, `original_status` (nullable), `updated_status`, `modified_by`, `reason` | Theo dõi `AttendanceLog`; thực hiện bởi `User`. | Chỉ thêm (append-only); `reason` bắt buộc; `original_timestamp` và `original_status` có thể null khi tạo mới bản ghi công bổ sung (`MISSING_PUNCH`, `HR_MANUAL` tạo mới hoặc `OfflineSyncConflict` `RESOLVED_MANUAL` tạo mới); `modified_by != attendance_log.user_id` (No Self-Approval). | Bất biến (không chuyển trạng thái). |
| **ExcuseRequest** | Đơn giải trình sửa bản ghi công hoặc bổ sung lượt chấm bị thiếu. | `id`, `user_id`, `excuse_type`, `attendance_log_id` (nullable), `target_date`, `punch_type`, `requested_punch_timestamp`, `reason`, `status`, `rejection_reason`, `decided_by` | Gửi bởi `User`; quyết định bởi `User` khác; tham chiếu tùy chọn `AttendanceLog`; chịu ràng buộc `PayrollPeriod`. | `excuse_type`: `ADJUST_PUNCH` (bắt buộc `attendance_log_id`) hoặc `MISSING_PUNCH` (`attendance_log_id = null`, bắt buộc `target_date`, `punch_type`, `requested_punch_timestamp`). Nộp trong `30 ngày`; không trùng đơn `PENDING`; chặn khi kỳ lương `LOCKED`; cấm tự duyệt (`decided_by != user_id`); bắt buộc `rejection_reason` khi từ chối. | `PENDING`, `APPROVED`, `REJECTED` (`APPROVED` và `REJECTED` là trạng thái kết thúc). |
| **OfflineSyncConflict** | Bản ghi chấm công ngoại tuyến bị từ chối vĩnh viễn khi đồng bộ (DLQ). | `id`, `kiosk_id`, `local_record_id`, `user_id`, `punch_timestamp`, `capture_source`, `failure_code`, `failure_detail`, `status`, `resolved_by`, `resolution_note` | Báo cáo bởi `Kiosk`; liên kết `User`; xử lý bởi `ADMIN`/`HR_MANAGER`. | Duy nhất theo `(kiosk_id, local_record_id)`; bắt buộc **No Self-Approval** (`resolved_by != user_id`) cho cả `RESOLVED_MANUAL` và `DISMISSED` (cho phép `ADMIN` dự phòng có gắn cờ kiểm toán nếu `HR_MANAGER` duy nhất là chủ bản ghi); bắt buộc `resolution_note` khi giải tỏa hoặc bỏ qua; bắt buộc ghi `AttendanceModificationHistory` khi `RESOLVED_MANUAL` tạo mới hoặc sửa `AttendanceLog`; mọi quyết định ghi `AuditLog`. | `OPEN` -> `RESOLVED_MANUAL` / `DISMISSED`. |
| **PayrollPeriod** | Ranh giới khóa dữ liệu bảng công theo tháng dương lịch. | `id`, `period_year`, `period_month`, `status`, `locked_by`, `unlocked_by`, `unlock_reason` | Khóa/mở khóa bởi `User`; ràng buộc `AttendanceLog`, `ExcuseRequest`, `LeaveRecord`, `Holiday`, `EmployeeShift`. | Duy nhất theo `(period_year, period_month)`. Chặn mọi thay đổi trên `AttendanceLog`, `ExcuseRequest`, `LeaveRecord` và mọi chỉnh sửa hồi tố `Holiday`/`EmployeeShift` chồng lấn kỳ `LOCKED`. Mở khóa độc quyền `ADMIN` kèm `unlock_reason` và `AuditLog`. | `OPEN`, `LOCKED`. |
| **ConsentWithdrawal** | Bản ghi nhân viên rút lại chấp thuận xử lý sinh trắc học. | `id`, `user_id`, `withdrawn_at`, `biometric_disposal_due_at`, `processed_at` | Thuộc `User`. | Vô hiệu hóa ngay mẫu hiện có, chuyển `User.biometric_status = WITHDRAWN`, đặt `biometric_disposal_due_at = withdrawn_at + 7 ngày`. Tác vụ xóa cứng chỉ xóa các `BiometricTemplate` thỏa `is_active = false AND created_at <= withdrawn_at`, tuyệt đối không xóa mẫu mới đang hoạt động nếu nhân viên đã ký lại chấp thuận và đăng ký lại trước khi đến hạn xóa. | `PENDING_DISPOSAL` (`processed_at = null`) -> `DISPOSED` (`processed_at != null`). |
| **DataSubjectRequest** | Yêu cầu thực thi quyền chủ thể dữ liệu theo Luật 91/2025/QH15 & NĐ 356/2025/NĐ-CP. | `id`, `user_id`, `request_type`, `description`, `status`, `due_at`, `review_note`, `handled_by` | Gửi bởi `User`; xử lý độc quyền bởi `DPO`. | `request_type` thuộc `{ACCESS, CORRECTION, ERASURE}`; gán `due_at` tự động theo SLA pháp lý (mặc định `72 giờ` làm việc); cấm chuyển ngược trạng thái; bắt buộc `review_note` khi `REJECTED`. | `RECEIVED`, `IN_PROGRESS`, `FULFILLED`, `REJECTED` (`FULFILLED` và `REJECTED` là trạng thái kết thúc). |
| **AuditLog** | Nhật ký sự kiện bảo mật, nhân sự, công và tuân thủ bất biến. | `id`, `actor_id`, `action`, `entity_type`, `entity_id`, `before_state`, `after_state`, `ip_address`, `created_at` | Thực hiện bởi `User` hoặc hệ thống. | Chỉ thêm (append-only); không tồn tại thao tác sửa hoặc xóa. | Bất biến (không chuyển trạng thái). |
| **AuthSession, PasswordResetToken & Notification** | Phiên làm việc có thể thu hồi, mã đặt lại mật khẩu dùng một lần qua email nội bộ và thông báo trong ứng dụng. | `AuthSession`: `id`, `user_id`, `token_hash`, `expires_at`, `revoked_at`. `PasswordResetToken`: `id`, `user_id`, `token_hash`, `expires_at`, `used_at`, `requested_ip`. `Notification`: `id`, `user_id`, `event_type`, `reference_type`, `reference_id`, `read_at`. | Thuộc `User`. | `AuthSession` (TTL `7 ngày`) thu hồi trong `<= 1 giây` khi đổi/đặt lại mật khẩu, đổi vai trò hoặc khóa/nghỉ việc. `PasswordResetToken` dùng một lần (TTL `15 phút`), vô hiệu hóa mọi mã cũ chưa dùng khi tạo mã mới. `Notification` phân loại rõ sự kiện nghiệp vụ. | `AuthSession`: `ACTIVE`, `REVOKED`, `EXPIRED`. `PasswordResetToken`: `PENDING`, `USED`, `EXPIRED`. `Notification`: `UNREAD`, `READ`. |

### Entity Relationship Diagram

```mermaid
erDiagram
    SITE ||--o{ DEPARTMENT : "chua"
    SITE ||--o{ USER : "co so chinh"
    SITE }o--o{ USER : "allowed_site_ids"
    SITE ||--o{ KIOSK : "trien khai"
    SITE ||--o{ HOLIDAY : "ap dung"
    DEPARTMENT ||--o{ USER : "quan ly"
    USER ||--o{ EMPLOYEE_SHIFT : "duoc phan ca"
    SHIFT ||--o{ EMPLOYEE_SHIFT : "dinh nghia"
    USER ||--o{ LEAVE_RECORD : "nghi phep"
    USER ||--o{ BIOMETRIC_TEMPLATE : "so huu"
    USER ||--o{ ENROLLMENT_SESSION : "khoi tao"
    USER ||--o{ ATTENDANCE_LOG : "ghi nhan"
    KIOSK ||--o{ ATTENDANCE_LOG : "thu thap"
    KIOSK ||--o{ OFFLINE_SYNC_CONFLICT : "bao cao loi"
    USER ||--o{ OFFLINE_SYNC_CONFLICT : "generates"
    ATTENDANCE_LOG ||--o{ ATTENDANCE_MODIFICATION_HISTORY : "lich su sua"
    USER ||--o{ EXCUSE_REQUEST : "gui / duyet"
    ATTENDANCE_LOG ||--o{ EXCUSE_REQUEST : "tham chieu tuy chon"
    PAYROLL_PERIOD ||--o{ ATTENDANCE_LOG : "rang buoc ky"
    PAYROLL_PERIOD ||--o{ EXCUSE_REQUEST : "rang buoc ky"
    PAYROLL_PERIOD ||--o{ LEAVE_RECORD : "rang buoc ky"
    USER ||--o{ CONSENT_WITHDRAWAL : "rut chap thuan"
    USER ||--o{ DATA_SUBJECT_REQUEST : "yeu cau / DPO xu ly"
    USER ||--o{ AUTH_SESSION : "so huu phien"
    USER ||--o{ PASSWORD_RESET_TOKEN : "dat lai mat khau"
    USER ||--o{ NOTIFICATION : "nhan thong bao"
    USER ||--o{ AUDIT_LOG : "thuc hien"
```

### Domain State Machines

#### EmploymentStatus Lifecycle (`User.employment_status`)

```mermaid
stateDiagram-v2
    [*] --> ACTIVE : HR/Admin tạo tài khoản nhân sự
    ACTIVE --> SUSPENDED : HR/Admin tạm khóa (thu hồi phiên & vô hiệu hóa mẫu)
    SUSPENDED --> ACTIVE : HR/Admin mở khóa lại
    ACTIVE --> TERMINATED : Chấm dứt hợp đồng (gán terminated_date)
    SUSPENDED --> TERMINATED : Chấm dứt hợp đồng (gán terminated_date)
    TERMINATED --> [*] : Tại hoặc trước trần 20 ngày tự động xóa cứng mẫu sinh trắc học
```

#### BiometricConsentStatus Lifecycle (`User.biometric_status`)

```mermaid
stateDiagram-v2
    [*] --> NOT_CONSENTED : Nhân viên mới (dùng PIN bình thường)
    NOT_CONSENTED --> CONSENTED_PENDING_ENROLL : Ký Informed Consent & nhận OTP 48h
    CONSENTED_PENDING_ENROLL --> ENROLLED : Hoàn tất đăng ký 3 góc mặt tại Kiosk
    ENROLLED --> ENROLLED : Đăng ký lại 3 góc mặt (Re-enroll thay thế bộ mẫu cũ)
    CONSENTED_PENDING_ENROLL --> WITHDRAWN : Nhân viên rút chấp thuận
    ENROLLED --> WITHDRAWN : Nhân viên rút chấp thuận (xóa mẫu Kiosk, xóa cứng sau 7 ngày)
    WITHDRAWN --> CONSENTED_PENDING_ENROLL : Nhân viên ký lại Informed Consent mới
```

#### Attendance Evaluation Flow

```mermaid
stateDiagram-v2
    [*] --> CHECK_IN : Không có CHECK_IN mở trong Shift Pairing Window
    [*] --> CHECK_OUT : Có CHECK_IN mở trong Shift Pairing Window
    CHECK_IN --> ON_TIME : punchTime <= startTime + gracePeriod
    CHECK_IN --> LATE : punchTime > startTime + gracePeriod
    CHECK_IN --> ANOMALOUS : Không có ca hiệu lực hoặc lượt lẻ/dư trong cùng ca
    ON_TIME --> INCOMPLETE : Quá max_pairing_window_hours mà không có CHECK_OUT
    LATE --> INCOMPLETE : Quá max_pairing_window_hours mà không có CHECK_OUT
    INCOMPLETE --> ON_TIME : Timeline Re-evaluation khi bổ sung/đồng bộ CHECK_OUT hợp lệ
    INCOMPLETE --> LATE : Timeline Re-evaluation khi bổ sung/đồng bộ CHECK_OUT hợp lệ
    CHECK_OUT --> EARLY_LEAVE : punchTime < shiftEnd
    CHECK_OUT --> ON_TIME : 0 <= overtime < 15 phút
    CHECK_OUT --> OVERTIME : overtime >= 15 phút (làm tròn xuống bội 15 phút)
    CHECK_OUT --> ANOMALOUS : Không có ca hiệu lực hoặc lượt trung gian/dư trong cùng ca
```

#### ExcuseRequest Lifecycle

```mermaid
stateDiagram-v2
    [*] --> PENDING : Nhân viên gửi trong 30 ngày & kỳ lương OPEN
    PENDING --> APPROVED : HR/Admin khác người gửi phê duyệt & kỳ lương OPEN
    PENDING --> REJECTED : HR/Admin khác người gửi từ chối kèm rejection_reason & kỳ lương OPEN
```

#### PayrollPeriod Lifecycle

```mermaid
stateDiagram-v2
    [*] --> OPEN : Khởi tạo kỳ công tháng
    OPEN --> LOCKED : HR/Admin khóa kỳ lương
    LOCKED --> OPEN : Chỉ ADMIN mở khóa kèm unlock_reason & AuditLog
```

#### DataSubjectRequest Lifecycle

```mermaid
stateDiagram-v2
    [*] --> RECEIVED : Nhân viên gửi ACCESS / CORRECTION / ERASURE (gán due_at)
    RECEIVED --> IN_PROGRESS : DPO bắt đầu xử lý
    RECEIVED --> FULFILLED : DPO hoàn tất trực tiếp
    RECEIVED --> REJECTED : DPO từ chối kèm review_note
    IN_PROGRESS --> FULFILLED : DPO hoàn tất xử lý
    IN_PROGRESS --> REJECTED : DPO từ chối kèm review_note
```

#### Kiosk Lifecycle

```mermaid
stateDiagram-v2
    [*] --> ACTIVE_OFFLINE : Admin đăng ký gắn Site (is_active = true)
    ACTIVE_OFFLINE --> ACTIVE_ONLINE : Nhận tín hiệu heartbeat hợp lệ trong 5 phút
    ACTIVE_ONLINE --> ACTIVE_OFFLINE : Mất tín hiệu quá 5 phút
    ACTIVE_ONLINE --> INACTIVE : Admin vô hiệu hóa (is_active = false)
    ACTIVE_OFFLINE --> INACTIVE : Admin vô hiệu hóa (is_active = false)
    INACTIVE --> ACTIVE_OFFLINE : Admin kích hoạt lại (is_active = true)
```

---

## Functional Requirements

### Functional Specifications

#### FR-01 [PR-01]: Phát hiện Khuôn mặt Không chạm & Kiểm tra Ổn định Tư thế

- **Statement:** Thiết bị Kiosk Biên phải phát hiện khuôn mặt không chạm theo thời gian thực trên CPU phổ thông và xác nhận tư thế ổn định trước khi kích hoạt nhận diện.
- **Preconditions:** Kiosk đang hoạt động ở chế độ sẵn sàng hoặc chờ, camera quang học đã kết nối và các mô hình nhận diện biên đã nạp vào bộ nhớ làm việc.
- **Business Rules:** Luồng camera hiển thị xem trước mượt mà (`>= 15 FPS`), hiển thị phản hồi trực quan 4 trạng thái (`IDLE`, `ALIGNING`, `SUCCESS`, `ERROR`); chỉ kích hoạt bước tiếp theo khi khuôn mặt đạt kích thước tối thiểu (`>= 80 px`), nằm trong vùng hướng dẫn, góc lệch đầu nằm trong ngưỡng cho phép (`<= 15°`) và giữ ổn định đủ cửa sổ khung hình liên tiếp (`~0.6 giây`).
- **Main Flow:** Kiosk thu khung hình, phát hiện khuôn mặt, hướng dẫn căn chỉnh (`IDLE` -> `ALIGNING`), chuyển vùng khuôn mặt ổn định sang bước kiểm tra thực thể sống và hiển thị kết quả (`SUCCESS` giữ `3.0 giây`).
- **Alternative Flows:** Sau `8.0 giây` không có người trước camera, Kiosk chuyển sang chế độ nghỉ tiết kiệm tài nguyên; nếu căn chỉnh lỗi hoặc nhận diện thất bại, hiển thị `ERROR` trong `2.5 giây` rồi quay lại `IDLE`.
- **Edge Cases & Errors:** Khi có nhiều khuôn mặt trong khung hình, ưu tiên khuôn mặt lớn nhất và gần tâm nhất; khi camera gặp lỗi đọc liên tiếp, Kiosk tự đóng luồng và khởi động lại kết nối camera tự động.
- **Access Rules:** Thực thi hoàn toàn cục bộ tại Kiosk; khung hình thô chỉ tồn tại trong bộ nhớ tạm tiến trình và giải phóng ngay sau mỗi chu kỳ (`Zero-Photo-Upload`).
- **Postconditions:** Vùng khuôn mặt đạt chuẩn được chuyển tiếp sang `FR-02` hoặc giao diện quay về `IDLE`/`STANDBY` với `0` khung hình thô lưu trên đĩa.

#### FR-02 [PR-01]: Chống giả mạo Thụ động & Đối khớp 1:N trên Tập mẫu Cơ sở

- **Statement:** Thiết bị Kiosk Biên phải thực hiện kiểm tra thực thể sống thụ động trước khi trích xuất vector đặc trưng và đối khớp 1:N trên tập mẫu của cơ sở (`Site`) tương ứng.
- **Preconditions:** Đã có vùng khuôn mặt ổn định từ `FR-01`; bộ đệm tập mẫu của `Site` trên RAM Kiosk còn hiệu lực (chưa vượt `Offline Cache TTL`).
- **Business Rules:** Kiểm tra thực thể sống thụ động làm mượt đa khung hình (`3 khung hình`) phải vượt ngưỡng thực thể sống cấu hình được (đáp ứng `NFR-03`) trước khi trích xuất vector đặc trưng chuẩn hóa đơn vị và đối khớp độ tương đồng theo ngưỡng cấu hình được (đáp ứng `NFR-02`) với các mẫu `is_active = true` của nhân viên `ACTIVE` có `site_id` hoặc `allowed_site_ids` bao gồm `Site` của Kiosk.
- **Main Flow:** Khung hình vượt qua cổng thực thể sống được trích xuất đặc trưng, đối khớp 1:N trên RAM và gửi yêu cầu ghi nhận chấm công tới Dịch vụ Trung tâm (hoặc ghi vào hàng đợi ngoại tuyến nếu mất mạng).
- **Alternative Flows:** Nếu không tìm thấy nhân viên khớp ngưỡng tương đồng (kể cả trường hợp nhân viên đi công tác chưa có trong tập mẫu `Site`), Kiosk hiển thị trạng thái `ERROR` (`2.5 giây`) và gợi ý căn chỉnh lại hoặc chuyển sang chấm công bằng mã PIN dự phòng (`FR-05`).
- **Edge Cases & Errors:** (1) Phát hiện tấn công ảnh in 2D hoặc màn hình lập tức chặn trích xuất đặc trưng, báo lỗi và giải phóng khung hình khỏi RAM; (2) Nếu Kiosk ngoại tuyến vượt quá `Offline Cache TTL`, từ chối đối khớp bằng tập mẫu quá hạn và hiển thị cảnh báo yêu cầu kết nối lại.
- **Access Rules:** Chỉ thực thi bởi `KIOSK_DEVICE` đang hoạt động (`is_active = true`) trong phạm vi `Site` được gán.
- **Postconditions:** Lượt chấm công hợp lệ được chuyển tiếp tới kiểm tra cooldown (`FR-03`) và ghi nhận công (`FR-13`) hoặc hàng đợi ngoại tuyến (`FR-04`); không có ảnh khuôn mặt nào bị lưu trữ hoặc truyền ra ngoài.

#### FR-03 [PR-02]: Cơ chế Cooldown Chống Chấm công Trùng Hai lớp

- **Statement:** Hệ thống phải thực thi cửa sổ chống chấm công trùng lặp `120 giây` cho từng nhân viên ở cả tầng Kiosk Biên lẫn tầng Dịch vụ Trung tâm.
- **Preconditions:** Nhân viên đã được xác thực danh tính qua khuôn mặt (`FR-02`) hoặc mã PIN (`FR-05`).
- **Business Rules:** Thời gian chờ `120 giây` tại Kiosk phải đo bằng đồng hồ đơn điệu (không phụ thuộc chỉnh giờ hệ thống); Dịch vụ Trung tâm thực thi kiểm tra nguyên tử `120 giây` trên toàn hệ thống cho mọi Kiosk.
- **Main Flow:** Ngay sau khi một lượt chấm công được chấp nhận, cả Kiosk và Dịch vụ Trung tâm khóa ghi nhận mới cho `user_id` đó trong `120 giây`.
- **Alternative Flows:** Nếu nhân viên vẫn đứng trước cùng Kiosk trong vòng `120 giây`, Kiosk bỏ qua gửi yêu cầu và hiển thị thông báo đã chấm công gần đây (`2.5 giây`).
- **Edge Cases & Errors:** Nếu nhân viên di chuyển sang Kiosk khác trong vòng `120 giây`, Dịch vụ Trung tâm từ chối nguyên tử với lỗi xung đột cooldown.
- **Access Rules:** Áp dụng thống nhất cho mọi lượt chấm công từ `KIOSK_DEVICE` hợp lệ (cả `KIOSK_FACE` và `KIOSK_PIN`).
- **Postconditions:** Không phát sinh bản ghi `AttendanceLog` trùng lặp cho cùng nhân viên trong cửa sổ `120 giây`.

#### FR-04 [PR-03]: Hàng đợi Ngoại tuyến Bền vững, Đồng bộ Lô Lũy đẳng & Xử lý Lỗi Đồng bộ (DLQ)

- **Statement:** Thiết bị Kiosk Biên phải lưu bền vững mọi lượt chấm công khi mất mạng (`RPO = 0`), tự động đồng bộ lô lũy đẳng khi có mạng và cung cấp luồng quản trị phân định rõ trách nhiệm kỹ thuật/nghiệp vụ để giải tỏa bản ghi lỗi đồng bộ.
- **Preconditions:** Nhân viên xác thực thành công (khuôn mặt hoặc PIN) trong khi kết nối tới Dịch vụ Trung tâm bị gián đoạn; bộ nhớ lưu trữ bền vững cục bộ trên Kiosk khả dụng.
- **Business Rules:** Mọi lượt chấm ngoại tuyến lưu kèm khóa lũy đẳng duy nhất, dấu thời gian chấm, `site_timezone` và thông tin lệch đồng hồ; tác vụ nền đồng bộ theo lô tối đa `50` bản ghi/lần kèm lùi lũy thừa khi lỗi tạm thời; trùng lặp hợp lệ được Dịch vụ Trung tâm xác nhận đã đồng bộ thay vì báo lỗi; bản ghi vi phạm nghiệp vụ vĩnh viễn (kỳ lương `LOCKED`, lệch giờ vượt `+2 phút`, tài khoản bị `TERMINATED`, hoặc lượt PIN ngoại tuyến không vượt hậu kiểm) bị cô lập thành `OfflineSyncConflict` (DLQ). Bản ghi đã đồng bộ quá `20 ngày` được dọn tự động trên Kiosk.
- **Main Flow:** Khi mất mạng, Kiosk lưu hàng đợi cục bộ trạng thái chờ và hiển thị thẻ xác nhận ngoại tuyến. Khi mạng phục hồi, Kiosk đồng bộ từng lô (kích hoạt tái đánh giá chuỗi thời gian theo `FR-13` nếu đến trễ); bản ghi hợp lệ chuyển sang đã đồng bộ, bản ghi lỗi vĩnh viễn được báo cáo thành `OfflineSyncConflict`. `ADMIN` xử lý nguyên nhân kỹ thuật hoặc mở khóa kỳ lương theo `FR-17` nếu cần; `HR_MANAGER` (hoặc `ADMIN` trong kịch bản dự phòng có gắn cờ kiểm toán nếu `HR_MANAGER` duy nhất là chủ bản ghi) đưa ra quyết định nghiệp vụ `RESOLVED_MANUAL` (tạo mới hoặc điều chỉnh `AttendanceLog` khi kỳ `OPEN`, bắt buộc ghi kèm `AttendanceModificationHistory`) hoặc `DISMISSED` kèm `resolution_note`, tuân thủ **No Self-Approval** (`resolved_by != user_id`), tự động ghi `AuditLog` và gửi thông báo tới nhân viên liên quan.
- **Alternative Flows:** Khi gặp lỗi mạng hoặc lỗi máy chủ tạm thời, Kiosk giữ trạng thái chờ và thử lại theo lùi lũy thừa; lỗi xác thực thiết bị (`is_active = false` hoặc khóa sai) được tách biệt khỏi trạng thái mất mạng và cảnh báo quản trị viên.
- **Edge Cases & Errors:** (1) Nhiều lượt chấm ca qua đêm hoặc đến trễ trong cùng một lô được sắp xếp và tái đánh giá theo trục thời gian (`FR-13`); (2) Mất điện đột ngột trên Kiosk không làm mất bản ghi đã xác nhận trên màn hình (`RPO = 0`); (3) Nếu kỳ lương đang `LOCKED`, thao tác chọn `RESOLVED_MANUAL` để tạo công bù bị chặn cho tới khi `ADMIN` mở khóa kỳ theo `FR-17`; (4) Người xử lý trùng với chủ bản ghi (`resolved_by == user_id`) cho cả `RESOLVED_MANUAL` lẫn `DISMISSED` bị từ chối theo nguyên tắc **No Self-Approval** và ghi `AuditLog`.
- **Access Rules:** Đồng bộ lô độc quyền `KIOSK_DEVICE` (`is_active = true`); `ADMIN` xem và xử lý nguyên nhân kỹ thuật/mở khóa kỳ; `HR_MANAGER` (hoặc `ADMIN` dự phòng có gắn cờ kiểm toán khi `HR_MANAGER` duy nhất là chủ bản ghi) có thẩm quyền quyết định nghiệp vụ `RESOLVED_MANUAL`/`DISMISSED` với ràng buộc `resolved_by != user_id`.
- **Postconditions:** 100% lượt chấm ngoại tuyến hợp lệ được đồng bộ lũy đẳng và tái đánh giá chính xác vào `AttendanceLog`; mọi bản ghi lỗi đồng bộ đều được giải tỏa đúng thẩm quyền, tuân thủ No Self-Approval, có `AttendanceModificationHistory` (khi `RESOLVED_MANUAL` tạo/sửa công), `AuditLog` và thông báo cho nhân viên.

#### FR-05 [PR-04]: Mã PIN Dự phòng 6 Chữ số (Trực tuyến & Ngoại tuyến) & Khóa Chống Dò vét

- **Statement:** Hệ thống phải cho phép mọi nhân viên thiết lập mã PIN 6 chữ số để chấm công dự phòng tại Kiosk cả khi trực tuyến (hỗ trợ xuyên cơ sở) lẫn khi mất mạng (bảo vệ gắn thiết bị chống dò vét ngoại tuyến), kèm cơ chế khóa chống dò vét.
- **Preconditions:** Tài khoản nhân sự ở trạng thái `employment_status = ACTIVE` và không nằm trong thời gian khóa `pin_locked_until`; tại Kiosk khi ngoại tuyến, kho xác thực PIN cục bộ của `Site` (gồm nhân viên có `site_id` hoặc `allowed_site_ids` chứa `Site` đó) còn nằm trong `Offline Cache TTL`.
- **Business Rules:** Mã PIN 6 chữ số luôn lưu dạng băm một chiều có salt an toàn tại Dịch vụ Trung tâm. Dữ liệu xác thực PIN đồng bộ xuống Kiosk phải được bảo vệ bằng **kho lưu trữ cục bộ mã hóa gắn thiết bị kết hợp bí mật riêng thiết bị (device-bound keyed hash)** nhằm vô hiệu hóa tấn công dò vét ngoại tuyến nếu ổ đĩa Kiosk bị đánh cắp. Bàn phím ảo PIN trên Kiosk tự đóng sau `30 giây` không thao tác. Nhập sai `5 lần liên tiếp` kích hoạt khóa xác thực PIN trong `15 phút` bền vững ở cả Kiosk và Dịch vụ Trung tâm, đồng thời gửi thông báo cho nhân viên.
- **Main Flow:** Nhân viên tự thiết lập/đổi PIN trong không gian tự phục vụ. Tại Kiosk, nhân viên nhập mã nhân viên và PIN 6 chữ số: khi trực tuyến, Kiosk gửi xác thực lên Dịch vụ Trung tâm (cho phép chấm công xuyên `Site`); khi ngoại tuyến, Kiosk xác thực cục bộ trong kho mã hóa gắn thiết bị (áp dụng khóa 5 lần sai), xếp hàng đồng bộ (`capture_source = KIOSK_PIN`, gắn cờ hậu kiểm ngoại tuyến) và hiển thị thẻ xác nhận ngoại tuyến.
- **Alternative Flows:** Nhân viên quên PIN có thể tự đặt lại sau khi xác thực mật khẩu tài khoản trên Web Portal hoặc yêu cầu `HR_MANAGER` (chỉ áp dụng cho tài khoản có `role == EMPLOYEE`) / `ADMIN` đặt lại thông tin xác thực.
- **Edge Cases & Errors:** (1) Khi nhập sai 5 lần liên tiếp, hệ thống từ chối mọi nỗ lực PIN tiếp theo trong `15 phút` và ghi nhận sự kiện bảo mật; (2) Khi đồng bộ lượt PIN ngoại tuyến, Dịch vụ Trung tâm hậu kiểm trạng thái tài khoản và mốc đổi/khóa PIN — nếu tài khoản bị `SUSPENDED`/`TERMINATED` hoặc PIN bị đổi/khóa trước thời điểm `punch_timestamp`, bản ghi bị cô lập vào `OfflineSyncConflict` kèm cảnh báo bảo mật; (3) Nếu bộ đệm PIN vượt `Offline Cache TTL`, Kiosk từ chối xác thực PIN ngoại tuyến cho tới khi kết nối lại; (4) `HR_MANAGER` cố gắng đặt lại PIN cho tài khoản `ADMIN`, `DPO` hoặc `HR_MANAGER` khác bị từ chối như vi phạm SoD và ghi `AuditLog`.
- **Access Rules:** Quản lý PIN cá nhân áp dụng cho mọi người dùng đã đăng nhập (`self`); đặt lại PIN bởi `HR_MANAGER` bị giới hạn nghiêm ngặt cho mục tiêu `role == EMPLOYEE`, còn `ADMIN` được đặt lại cho các vai trò khác; xác thực PIN tại Kiosk thuộc `KIOSK_DEVICE` hợp lệ.
- **Postconditions:** PIN được bảo vệ chống dò vét cả trực tuyến lẫn ngoại tuyến; lượt chấm PIN hợp lệ được ghi nhận (trực tiếp hoặc qua hàng đợi ngoại tuyến có hậu kiểm) và đặt lại bộ đếm sai về `0`; nhập sai đủ 5 lần kích hoạt khóa `15 phút` và gửi thông báo `PIN_LOCKED`.

#### FR-06 [PR-05]: Đăng ký & Đăng ký lại Khuôn mặt Đa góc có Hướng dẫn qua OTP 48 giờ

- **Statement:** Nhân viên sau khi ký Chấp thuận có Thông tin sẽ nhận mã OTP 6 chữ số hiệu lực 48 giờ để tự đăng ký mới hoặc đăng ký lại 3 góc khuôn mặt có hướng dẫn tại Kiosk.
- **Preconditions:** Nhân viên có `employment_status = ACTIVE`, đã ký `Informed Consent` (`FR-08`) tạo `EnrollmentSession` (`is_used = false`, chưa hết hạn) cho mục đích `INITIAL_ENROLL` hoặc `RE_ENROLL`; Kiosk đang trực tuyến và không bị khóa OTP.
- **Business Rules:** OTP 6 chữ số lưu dạng băm một chiều, hiệu lực `48 giờ`, dùng một lần; xác minh thành công cấp phiên thu thập `15 phút`. Bắt buộc thu thập đủ 3 góc mặt: chính diện (`FRONTAL`: `[-5°, +5°]`), nghiêng trái (`LEFT_TILT`: `[+10°, +25°]`) và nghiêng phải (`RIGHT_TILT`: `[-25°, -10°]`), mỗi góc đều phải vượt qua kiểm tra chất lượng (kích thước mặt `>= 80 px`, độ nét Laplacian `>= 30.0`, góc nghiêng dọc `|pitch| <= 15°` và xoay ngang `|roll| <= 15°`) và ngưỡng thực thể sống cấu hình được (đáp ứng `NFR-03`). Hộp thoại đăng ký tự đóng sau `45 giây` không thao tác.
- **Main Flow:** Nhân viên nhập OTP tại Kiosk để mở phiên thu thập `15 phút`, làm theo hướng dẫn thu thập lần lượt 3 góc mặt và gửi 3 vector đặc trưng chuẩn hóa đơn vị về Dịch vụ Trung tâm (`FR-07`).
- **Alternative Flows:** (1) Nhân viên đã ở trạng thái `ENROLLED` có thể tạo phiên `RE_ENROLL` để đăng ký lại khi thay đổi ngoại hình; (2) Nếu gửi dữ liệu gặp lỗi mạng tạm thời, Kiosk giữ nguyên 3 vector đã thu thập trong RAM để thử gửi lại mà không bắt chụp lại từ đầu; (3) Nếu OTP hết hạn sau 48 giờ, nhân viên khởi tạo OTP mới trên Web Portal.
- **Edge Cases & Errors:** (1) `20 lần` nhập sai OTP liên tiếp trên cùng một Kiosk khóa chức năng xác minh OTP trên Kiosk đó trong `15 phút`; (2) OTP đã sử dụng, hết hạn hoặc sai bị từ chối với mã lỗi phân biệt rõ ràng; (3) Chặn gửi đúp khi đang xác minh OTP.
- **Access Rules:** Khởi tạo OTP thuộc phạm vi tự phục vụ của mọi nhân sự đã đăng nhập (`self`); xác minh OTP và gửi vector thuộc `KIOSK_DEVICE` (`is_active = true`).
- **Postconditions:** 3 vector đặc trưng chuẩn hóa đạt chuẩn cho 3 góc mặt được chuyển an toàn tới `FR-07`; không có ảnh khuôn mặt thô nào bị lưu hoặc truyền đi.

#### FR-07 [PR-05]: Mã hóa Mẫu Sinh trắc học Độc lập & Phát tán Cập nhật Tập mẫu theo Cơ sở

- **Statement:** Dịch vụ Trung tâm phải mã hóa độc lập từng vector đặc trưng bằng thuật toán mã hóa đối xứng xác thực và phát tán cập nhật tập mẫu trong `<= 5 giây` trên mạng nội bộ tới các Kiosk thuộc cơ sở chính và cơ sở bổ sung được phép của nhân viên.
- **Preconditions:** Dịch vụ Trung tâm nhận đủ 3 vector đặc trưng chuẩn hóa hợp lệ kèm phiên đăng ký còn hiệu lực (`<= 15 phút`) và `EnrollmentSession` chưa sử dụng; khóa chủ mã hóa đã nạp từ cấu hình bảo mật bên ngoài.
- **Business Rules:** Mỗi `BiometricTemplate` được mã hóa đối xứng xác thực mức 256-bit độc lập với giá trị ngẫu nhiên khởi tạo duy nhất (đáp ứng `NFR-06`). Với phiên `RE_ENROLL`, bộ 3 mẫu mới được lưu và toàn bộ mẫu cũ bị thay thế bị **xóa cứng nguyên tử** trong cùng một giao dịch (không để lại mẫu mồ côi). Sau khi lưu, `EnrollmentSession.is_used = true` và `User.biometric_status = ENROLLED`.
- **Main Flow:** Dịch vụ Trung tâm xác thực 3 vector, mã hóa độc lập, lưu trữ nguyên tử (đồng thời xóa cứng bộ mẫu cũ nếu là `RE_ENROLL`), cập nhật trạng thái phiên và nhân viên, sau đó phát tán sự kiện hoàn tất đăng ký tới phiên Web của nhân viên và phát tán cập nhật tập mẫu gia tăng (`<= 5 giây`) tới các Kiosk thuộc `site_id` và `allowed_site_ids` của nhân viên đó.
- **Alternative Flows:** Kiosk mất kết nối thời gian thực sẽ tự đồng bộ lại toàn bộ tập mẫu của `Site` khi kết nối phục hồi và theo chu kỳ đối soát định kỳ (`20 phút`).
- **Edge Cases & Errors:** (1) Nếu kiểm tra hợp lệ vector hoặc mã hóa thất bại, toàn bộ giao dịch được hoàn tác, OTP không bị đánh dấu đã dùng; (2) Kiosk sử dụng dấu thứ tự thu hồi đơn điệu để gói đồng bộ toàn phần đến chậm không ghi đè sự kiện xóa mẫu mới hơn.
- **Access Rules:** Tiếp nhận vector đăng ký dành cho `KIOSK_DEVICE`; phân phối tập mẫu giới hạn theo `Site` của từng `KIOSK_DEVICE`.
- **Postconditions:** 3 `BiometricTemplate` được lưu bền vững dạng bản mã, `User.biometric_status = ENROLLED`, bộ mẫu cũ (nếu `RE_ENROLL`) bị xóa cứng nguyên tử không để lại bản ghi mồ côi, và các Kiosk thuộc các `Site` liên quan cập nhật bộ nhớ đối khớp trong `<= 5 giây`.

#### FR-08 [PR-06]: Chấp thuận có Thông tin, Rút Chấp thuận & Tiêu hủy Dữ liệu sau 7 ngày (`[GIẢ ĐỊNH]`)

- **Statement:** Hệ thống phải thu thập Chấp thuận có Thông tin trước mọi hoạt động xử lý sinh trắc học và cho phép nhân viên rút lại chấp thuận bất kỳ lúc nào với thời hạn tiêu hủy dữ liệu không vượt quá `7 ngày` (`[GIẢ ĐỊNH]`).
- **Preconditions:** Nhân sự có `employment_status = ACTIVE` đã đăng nhập vào không gian tự phục vụ cá nhân.
- **Business Rules:** Chỉ mở xác nhận ký sau khi người dùng cuộn đọc 100% nội dung điều khoản; ghi nhận `consent_version`, `consent_signed_at`, `client_ip`. Khi rút chấp thuận: vô hiệu hóa ngay toàn bộ `BiometricTemplate` (`is_active = false`), chuyển `User.biometric_status = WITHDRAWN`, phát lệnh xóa mẫu tới các Kiosk thuộc `site_id` và `allowed_site_ids` trong `<= 5 giây`, tạo `ConsentWithdrawal` với `biometric_disposal_due_at = withdrawn_at + 7 ngày` (`[GIẢ ĐỊNH]`), giữ nguyên `User.employment_status = ACTIVE`, gửi thông báo và ghi `AuditLog`.
- **Main Flow:** Nhân viên đọc và ký chấp thuận để chuyển `biometric_status` sang `CONSENTED_PENDING_ENROLL` và nhận OTP 48 giờ. Khi rút chấp thuận, hệ thống vô hiệu hóa mẫu trong giao dịch, đẩy lệnh xóa tới Kiosk (`<= 5 giây`), lập lịch tiêu hủy 7 ngày và chuyển nhân viên sang chấm công bằng PIN dự phòng bình thường.
- **Alternative Flows:** Nhân viên đã rút chấp thuận có thể xem trạng thái lịch tiêu hủy và có quyền ký lại Chấp thuận có Thông tin mới nếu muốn sử dụng lại nhận diện khuôn mặt.
- **Edge Cases & Errors:** (1) Kiosk đang ngoại tuyến chưa nhận lệnh xóa sẽ xóa mẫu ngay khi kết nối lại (hoặc tự vô hiệu hóa bộ đệm khi quá `Offline Cache TTL`); (2) Gửi yêu cầu ký chấp thuận với `consent_version` không hợp lệ/đã lỗi thời hoặc chưa xác nhận đã cuộn đọc `100%` nội dung điều khoản bị từ chối rõ ràng; (3) Yêu cầu rút chấp thuận khi `User.biometric_status` đang ở `NOT_CONSENTED` hoặc `WITHDRAWN` bị từ chối với lỗi trạng thái không hợp lệ; (4) Tài khoản có `employment_status` là `SUSPENDED` hoặc `TERMINATED` bị chặn thực hiện ký hoặc rút chấp thuận.
- **Access Rules:** Áp dụng cho mọi nhân sự đã đăng nhập trong phạm vi tự phục vụ cá nhân (`self`).
- **Postconditions:** Bằng chứng pháp lý chấp thuận hoặc bản ghi `ConsentWithdrawal` (hạn 7 ngày) được lưu bền vững kèm `AuditLog`; trạng thái `biometric_status` và tập mẫu trên cụm Kiosk được cập nhật nhất quán trong `<= 5 giây`.

#### FR-09 [PR-06]: Yêu cầu Chủ thể Dữ liệu (DSR) & Cảnh báo SLA Pháp lý (`[GIẢ ĐỊNH]`)

- **Statement:** Nhân viên có quyền gửi Yêu cầu Chủ thể Dữ liệu (`ACCESS`, `CORRECTION`, `ERASURE`) và `DPO` độc lập xử lý theo vòng đời một chiều có theo dõi thời hạn phản hồi (`72 giờ làm việc` — `[GIẢ ĐỊNH]`).
- **Preconditions:** Nhân viên đã đăng nhập không gian tự phục vụ để gửi/theo dõi DSR; `DPO` đã đăng nhập không gian tuân thủ để xử lý DSR.
- **Business Rules:** Hỗ trợ 3 loại yêu cầu: `ACCESS` (truy cập/xuất bản sao dữ liệu cá nhân), `CORRECTION` (yêu cầu chỉnh sửa sai sót), `ERASURE` (yêu cầu xóa dữ liệu trong phạm vi pháp luật cho phép). Mỗi DSR tự động gán `due_at` theo SLA phản hồi mặc định `72 giờ làm việc` (`[GIẢ ĐỊNH]`) và gắn cờ cảnh báo khi sắp/đã quá hạn. Vòng đời hợp lệ một chiều: `RECEIVED -> IN_PROGRESS|FULFILLED|REJECTED`, `IN_PROGRESS -> FULFILLED|REJECTED`. Bắt buộc nhập `review_note` khi `REJECTED` hoặc khi đáp ứng một phần. Riêng với `ERASURE`: khi `DPO` chuyển trạng thái sang `FULFILLED`, hệ thống thực thi nguyên tử trong cùng giao dịch: xóa cứng toàn bộ `BiometricTemplate` của nhân viên, đặt `User.biometric_status = WITHDRAWN`, phát lệnh thu hồi mẫu tới các Kiosk thuộc `site_id` và `allowed_site_ids` (`<= 5 giây`), đóng mọi `ConsentWithdrawal` đang mở (`processed_at = now`) và ghi `AuditLog` hành động `DELETE_BIOMETRIC_DATA`; đồng thời bảo lưu các chứng từ lao động/kế toán và kiểm toán bắt buộc theo luật định (`AttendanceLog`, `PayrollPeriod`, `AuditLog`) kèm căn cứ pháp lý ghi rõ trong `review_note`.
- **Main Flow:** Nhân viên tạo DSR (`RECEIVED`) và theo dõi tiến độ. `DPO` lọc danh sách theo trạng thái/hạn SLA, cập nhật tiến độ hoặc kết luận `FULFILLED`/`REJECTED`; hệ thống gửi thông báo cập nhật cho nhân viên và ghi `AuditLog`.
- **Alternative Flows:** `DPO` có thể chuyển thẳng `RECEIVED -> FULFILLED` hoặc `REJECTED` đối với yêu cầu rõ ràng.
- **Edge Cases & Errors:** (1) Mọi nỗ lực chuyển từ trạng thái kết thúc (`FULFILLED`, `REJECTED`) hoặc quay lui `IN_PROGRESS -> RECEIVED` bị từ chối; (2) `ADMIN` cố gắng thay đổi trạng thái DSR bị từ chối theo nguyên tắc SoD (chỉ được xem ở chế độ chỉ đọc).
- **Access Rules:** Tạo/xem DSR cá nhân dành cho mọi nhân sự (`self`); chuyển trạng thái DSR **độc quyền cho `DPO`**; `ADMIN` chỉ có quyền xem chỉ đọc.
- **Postconditions:** DSR được xử lý đúng vòng đời và hạn SLA, nhân viên nhận thông báo kết quả và `AuditLog` ghi nhận đầy đủ quyết định của `DPO`; riêng `ERASURE` chuyển `FULFILLED` đã xóa cứng `BiometricTemplate`, thu hồi mẫu khỏi Kiosk (`<= 5 giây`), đóng `ConsentWithdrawal` mở và ghi `DELETE_BIOMETRIC_DATA` nguyên tử.

#### FR-10 [PR-07]: Tự động Tiêu hủy Dữ liệu Sinh trắc học Hết hạn & Giám sát Tuân thủ

- **Statement:** Hệ thống phải tự động xóa cứng vĩnh viễn dữ liệu sinh trắc học hết hạn lưu trữ (`20 ngày` sau nghỉ việc / `7 ngày` sau rút chấp thuận — `[GIẢ ĐỊNH]`) và cung cấp bảng giám sát tuân thủ.
- **Preconditions:** Bộ lập lịch định kỳ chạy **hằng giờ** (đảm bảo tiêu hủy hoàn tất tại hoặc trước trần `7 ngày` / `20 ngày`, không bao giờ vượt hạn sang `7 ngày + 23 giờ`); tồn tại nhân viên `TERMINATED` có `terminated_date <= current_date - 20 ngày` hoặc `ConsentWithdrawal` có `biometric_disposal_due_at <= now` và `processed_at IS NULL`.
- **Business Rules:** Xử lý theo lô phân trang (`100` bản ghi/lô) để tránh khóa cơ sở dữ liệu kéo dài; đối với `TERMINATED`, xóa cứng vĩnh viễn toàn bộ `BiometricTemplate` của nhân viên đến hạn; đối với `ConsentWithdrawal`, chỉ xóa cứng các `BiometricTemplate` thỏa đồng thời `is_active = false AND created_at <= withdrawn_at` (bảo vệ tuyệt đối bộ mẫu mới đang hoạt động nếu nhân viên đã ký lại chấp thuận và đăng ký lại trước hạn xóa), cập nhật `ConsentWithdrawal.processed_at` và ghi `AuditLog` riêng cho từng nhân viên bị xóa mẫu.
- **Main Flow:** Tác vụ định kỳ hằng giờ quét hai nhóm đến hạn, thực hiện xóa cứng theo phạm vi quy định, cập nhật trạng thái xử lý và ghi kiểm toán. `DPO` (và `ADMIN` ở chế độ chỉ đọc) theo dõi bằng chứng chấp thuận, danh sách rút chấp thuận 7 ngày và lịch xóa 20 ngày trên cổng tuân thủ.
- **Alternative Flows:** Nếu không có bản ghi đến hạn, tác vụ hoàn tất sạch mà không tạo bản ghi kiểm toán thừa.
- **Edge Cases & Errors:** (1) Nhân viên vừa `TERMINATED` vừa có `ConsentWithdrawal` chưa xử lý được xóa an toàn một lần duy nhất, không phát sinh lỗi khóa ngoại và vẫn đóng `processed_at`; (2) Nhân viên rút chấp thuận rồi ký lại chấp thuận và đăng ký lại khuôn mặt trước mốc `7 ngày`: tác vụ chỉ xóa các mẫu cũ (`is_active = false AND created_at <= withdrawn_at`), giữ nguyên bộ mẫu mới (`is_active = true`) và đóng `ConsentWithdrawal.processed_at`.
- **Access Rules:** Xem cổng tuân thủ cấp cho `DPO` (đầy đủ) và `ADMIN` (chỉ đọc); `HR_MANAGER` và `EMPLOYEE` bị chặn.
- **Postconditions:** 100% mẫu sinh trắc học quá hạn bị xóa vĩnh viễn khỏi lưu trữ trung tâm, `ConsentWithdrawal` đến hạn được đánh dấu `DISPOSED` và có đầy đủ `AuditLog`.

#### FR-11 [PR-08]: Quản lý Cơ sở, Phòng ban, Ca làm việc & Phân ca Không chồng chéo

- **Statement:** Hệ thống cho phép quản trị danh mục cơ sở (`Site`), phòng ban (`Department`), mẫu ca làm việc (kể cả ca qua đêm và ngày làm việc chuẩn) và phân ca không chồng chéo cho nhân viên.
- **Preconditions:** `ADMIN` (cho `Site`) hoặc `HR_MANAGER`/`ADMIN` (cho `Department`, `Shift`, `EmployeeShift`) đã đăng nhập; khi phân ca, `User` (`ACTIVE`) và `Shift` (`is_active = true`) tồn tại hợp lệ.
- **Business Rules:** `grace_period_minutes` trong `[0, 60]` (mặc định `15`); `max_pairing_window_hours` trong `[8, 20]` (mặc định `16`); `working_days` xác định các ngày làm việc chuẩn trong tuần; hỗ trợ ca qua đêm (`is_overnight = true`, cho phép `end_time < start_time`). Phân ca đơn lẻ hoặc hàng loạt không được chồng chéo khoảng `[effective_from, effective_to]` của cùng nhân viên. Mọi thao tác tạo, sửa hoặc kết thúc hồi tố `EmployeeShift` có khoảng hiệu lực chồng lấn với `PayrollPeriod` đang `LOCKED` đều bị từ chối. Không được vô hiệu hóa `Site`, `Department` hoặc `Shift` đang được tham chiếu hoạt động.
- **Main Flow:** `ADMIN` quản lý `Site`; `HR_MANAGER`/`ADMIN` tạo/cập nhật `Department`, mẫu `Shift` và thực hiện phân ca đơn lẻ hoặc hàng loạt cho nhân viên theo múi giờ cơ sở (`Asia/Ho_Chi_Minh`).
- **Alternative Flows:** Khi thay đổi lịch làm việc mới, HR kết thúc `effective_to` của phân ca cũ trước khi gán phân ca mới nối tiếp.
- **Edge Cases & Errors:** (1) Vô hiệu hóa `Shift`/`Site`/`Department` đang sử dụng bị từ chối với lỗi xung đột; (2) Phân ca hàng loạt có dù chỉ một nhân viên bị chồng chéo ngày sẽ báo rõ danh sách nhân viên xung đột và không tạo dữ liệu bán phần; (3) Chỉnh sửa hồi tố `EmployeeShift` có khoảng hiệu lực chồng lấn với `PayrollPeriod` đang `LOCKED` bị từ chối.
- **Access Rules:** Quản trị `Site` độc quyền `ADMIN`; quản trị `Department`, `Shift`, `EmployeeShift` dành cho `HR_MANAGER` và `ADMIN`.
- **Postconditions:** Cơ cấu tổ chức và lịch phân ca nhất quán, không chồng chéo, sẵn sàng cho bộ máy đánh giá công (`FR-13`).

#### FR-12 [PR-08]: Quản lý Lịch Ngày lễ & Ghi nhận Nghỉ phép

- **Statement:** HR/Admin quản lý lịch ngày lễ theo toàn công ty hoặc theo từng cơ sở và HR (hoặc Admin dự phòng có kiểm toán) ghi nhận ngày nghỉ phép hợp lệ của nhân viên khác để tổng hợp lịch công chính xác.
- **Preconditions:** `HR_MANAGER` hoặc `ADMIN` đã đăng nhập cho `Holiday`; khi ghi nhận `LeaveRecord`, `HR_MANAGER` (hoặc `ADMIN` trong kịch bản dự phòng) đã đăng nhập, `User` tồn tại hợp lệ, khác người thực hiện (**No Self-Approval**) và các kỳ lương liên quan đang ở trạng thái `OPEN`.
- **Business Rules:** `Holiday` có thể áp dụng toàn công ty (`site_id = null`) hoặc riêng một `Site` và duy nhất theo `(site_id, holiday_date)`; mọi thao tác thêm, sửa hoặc vô hiệu hóa hồi tố `Holiday` có `holiday_date` rơi vào `PayrollPeriod` đang `LOCKED` đều bị chặn. `LeaveRecord` không được chồng chéo ngày với bản ghi nghỉ phép đang hiệu lực khác của cùng nhân viên; bắt buộc tuân thủ **No Self-Approval** (`recorded_by != user_id`); mọi thay đổi trên `LeaveRecord` trong kỳ lương `LOCKED` đều bị chặn và mọi tạo/hủy `LeaveRecord` đều ghi `AuditLog`.
- **Main Flow:** `HR_MANAGER`/`ADMIN` cấu hình danh sách ngày lễ năm; `HR_MANAGER` (hoặc `ADMIN` dự phòng) ghi nhận (hoặc nhập) ngày nghỉ phép cho nhân viên khác; lịch công và thống kê tự động hiển thị `HOLIDAY` và `ON_LEAVE` cho các ngày tương ứng thay vì `ABSENT`.
- **Alternative Flows:** Nếu nhân viên vẫn đi làm và chấm công vào ngày `HOLIDAY` hoặc `REST_DAY`, hệ thống vẫn ghi nhận `AttendanceLog` thực tế và giữ nguyên dấu hiệu ngày lễ/ngày nghỉ trên báo cáo để bộ phận tính lương xử lý hệ số ngoài hệ thống.
- **Edge Cases & Errors:** Tự ghi nhận `LeaveRecord` cho chính mình (`recorded_by == user_id`), chồng chéo khoảng ngày nghỉ phép, chỉnh sửa hồi tố `Holiday` rơi vào kỳ lương `LOCKED` hoặc sửa/hủy `LeaveRecord` thuộc kỳ lương `LOCKED` đều bị từ chối với mã lỗi rõ ràng.
- **Access Rules:** Quản lý `Holiday` dành cho `HR_MANAGER` và `ADMIN`; quản lý `LeaveRecord` dành cho `HR_MANAGER` (và `ADMIN` trong kịch bản dự phòng có gắn cờ kiểm toán) kèm ràng buộc **No Self-Approval** (`actor != target_user`); nhân viên xem được ngày lễ và ngày nghỉ phép của chính mình trên lịch công cá nhân.
- **Postconditions:** Lịch ngày lễ và bản ghi nghỉ phép được lưu nhất quán, tuân thủ No Self-Approval và loại bỏ tình trạng báo vắng không phép (`ABSENT`) oan.

#### FR-13 [PR-09]: Đánh giá Chấm công Tự động, Cửa sổ Ghép cặp Ca, Tái đánh giá Chuỗi thời gian & Lượng tử hóa Tăng ca

- **Statement:** Dịch vụ Trung tâm phải tự động phân loại lượt `CHECK_IN`/`CHECK_OUT` dựa trên Cửa sổ Ghép cặp Ca (`Shift Pairing Window`), cố định ngày công theo múi giờ cơ sở phát sinh, hỗ trợ tái đánh giá chuỗi thời gian khi dữ liệu đến trễ hoặc bổ sung và lượng tử hóa phút tăng ca theo bội số 15 phút.
- **Preconditions:** Nhận được lượt chấm công hợp lệ từ `FR-02`, `FR-04` hoặc `FR-05` có `punch_timestamp <= now + 2 phút`, vượt qua cooldown 120s (`FR-03`) và `PayrollPeriod` tương ứng (theo `site_timezone`) đang `OPEN`.
- **Business Rules:**
  1. **Cố định múi giờ cơ sở:** Mỗi `AttendanceLog` lưu bất biến `site_timezone` của `Site` tại thời điểm ghi nhận để xác định `work_date` và ranh giới `PayrollPeriod` (không bị lệch khi nhân viên chuyển `Site` về sau).
  2. **Ghép cặp theo `Shift Pairing Window` & Quét quá hạn `INCOMPLETE`:** Kiểm tra lượt `CHECK_IN` chưa đóng trong cửa sổ `max_pairing_window_hours` (mặc định `16 giờ`, bao gồm ca qua đêm ngày `D-1`). Nếu có -> phân loại lượt mới là `CHECK_OUT`; nếu không -> phân loại lượt mới là `CHECK_IN` của ngày công mới (ban đầu đánh giá `ON_TIME` hoặc `LATE`), đồng thời lượt `CHECK_IN` cũ quá cửa sổ chuyển từ `ON_TIME`/`LATE` sang `INCOMPLETE`. Ngoài ra, tác vụ quét định kỳ (hoặc đánh giá tự động ngay khi vượt quá `max_pairing_window_hours`) chủ động chuyển mọi lượt `CHECK_IN` mở đã quá hạn từ `ON_TIME`/`LATE` sang `INCOMPLETE` mà không cần chờ nhân viên phát sinh lượt chấm tiếp theo.
  3. **Tái đánh giá theo trục thời gian (Timeline Re-evaluation):** Khi nhận lượt đồng bộ ngoại tuyến đến trễ (`is_offline_sync = true`) hoặc khi duyệt `ExcuseRequest` (`FR-15`) / sửa thủ công (`FR-16`) làm thay đổi hay bổ sung lượt chấm (kể cả bổ sung `CHECK_IN` hoặc `CHECK_OUT` bị quên), hệ thống sắp xếp lại toàn bộ lượt chấm trong `work_date` và ca liền kề theo `punch_timestamp` tăng dần rồi tái phân loại `CHECK_IN`/`CHECK_OUT` và tái tính trạng thái cho cả chuỗi (chuyển ngược `INCOMPLETE` về `ON_TIME`/`LATE` khi có `CHECK_OUT` hợp lệ).
  4. **Nhiều lượt chấm trong cùng ca/ngày công (`> 2` lượt):** Mọi lượt chấm từ thứ 3 trở đi phát sinh trong cùng ca/ngày dương lịch giữ nguyên cùng `work_date` (tuyệt đối không mở `work_date` mới cho lượt thứ 3+ trên cùng ca); hệ thống đánh giá trạng thái ca dựa trên lượt `CHECK_IN` đầu tiên và lượt `CHECK_OUT` cuối cùng của ca, đồng thời gắn cờ `ANOMALOUS` cho các lượt trung gian hoặc lượt lẻ dư thừa để HR xem xét.
  5. **Đánh giá trạng thái & Tăng ca:** `CHECK_IN` `<= start_time + grace_period_minutes` -> `ON_TIME`, ngược lại -> `LATE`; `CHECK_OUT` `< end_time` -> `EARLY_LEAVE`, `>= end_time` và dư `>= 15 phút` -> `OVERTIME` (`floor(diffMinutes / 15) * 15`), ngược lại -> `ON_TIME`.
  6. **Tổng hợp ngày không có chấm công:** Ưu tiên `ON_LEAVE` -> `HOLIDAY` -> `REST_DAY` -> `ABSENT`.
- **Main Flow:** Dịch vụ Trung tâm cố định `site_timezone`, kiểm tra kỳ lương `OPEN`, xác định `punch_type` và `work_date` (hoặc kích hoạt tái đánh giá chuỗi thời gian nếu có lượt đến trễ/bổ sung), tra cứu ca hiệu lực (ưu tiên ca qua đêm ngày `D-1` cho lượt rạng sáng), tính trạng thái/phút trễ/tăng ca, lưu `AttendanceLog` và trả kết quả hiển thị cho Kiosk.
- **Alternative Flows:** Với nhân viên làm việc ngoài lịch phân công chuẩn, các lượt ngoài khung ca hiệu lực được gắn cờ `ANOMALOUS` để HR kiểm tra.
- **Edge Cases & Errors:** (1) Nhân viên quên `CHECK_OUT` ngày trước không bị gán nhầm lượt chấm sáng hôm sau thành `CHECK_OUT`; (2) Quên `CHECK_IN` buổi sáng và chỉ chấm buổi chiều được tự động tái phân loại đúng thành `CHECK_IN` + `CHECK_OUT` sau khi duyệt `MISSING_PUNCH`; (3) Lượt chấm ngoại tuyến đến trễ sau lượt chấm trực tuyến cùng ngày được sắp xếp lại đúng thứ tự; (4) Kỳ lương `LOCKED` từ chối ghi nhận.
- **Access Rules:** Chạy nội bộ trong luồng tiếp nhận chấm công Kiosk, đồng bộ ngoại tuyến (`FR-04`), duyệt giải trình (`FR-15`) và điều chỉnh thủ công (`FR-16`).
- **Postconditions:** Chuỗi `AttendanceLog` trong `work_date` lưu chính xác `site_timezone`, `work_date`, `punch_type`, `status`, `late_minutes`, `overtime_minutes` và `capture_source`; thẻ kết quả được trả về Kiosk.

#### FR-14 [PR-10]: Bảng điều khiển Chấm công Thời gian thực & Thông báo Trong ứng dụng

- **Statement:** Hệ thống phải phát tán sự kiện chấm công thời gian thực tới Bảng điều khiển Trực tiếp của HR/Admin và gửi thông báo trong ứng dụng cho mọi người dùng liên quan.
- **Preconditions:** Bản ghi `AttendanceLog` vừa được lưu (`FR-13`) hoặc sự kiện nghiệp vụ phát sinh thông báo; phiên truyền thông thời gian thực đã thiết lập cho client có quyền.
- **Business Rules:** Sự kiện chấm công mới phát tán tức thời (`<= 200 ms` trên mạng nội bộ) kèm thông tin cơ sở/phòng ban để lọc trực tiếp. Thông báo trong ứng dụng lưu bền vững trạng thái chưa đọc/đã đọc cho các sự kiện: `ACCOUNT_CREATED`, `SESSION_REVOKED`, `PIN_LOCKED`, `EXCUSE_REQUEST_DECIDED`, `CONSENT_WITHDRAWN`, `PAYROLL_PERIOD_LOCKED`, `DATA_REQUEST_UPDATED`, `DSR_SLA_WARNING`, `OFFLINE_SYNC_CONFLICT_RESOLVED`.
- **Main Flow:** Sau khi lưu `AttendanceLog`, Dịch vụ Trung tâm phát sự kiện cập nhật chỉ số KPI và danh sách trực tiếp trên bảng điều khiển không cần tải lại trang. Người dùng xem danh sách thông báo, bộ đếm chưa đọc và đánh dấu đã đọc (từng mục hoặc tất cả).
- **Alternative Flows:** Khi mất kết nối thời gian thực tạm thời, Web Portal tự kết nối lại và đồng bộ lại số liệu tổng hợp mới nhất.
- **Edge Cases & Errors:** Tài khoản `DPO` và `EMPLOYEE` bị chặn đăng ký kênh sự kiện chấm công trực tiếp.
- **Access Rules:** Kênh chấm công trực tiếp cấp cho `HR_MANAGER` và `ADMIN`; thông báo cá nhân cấp cho mọi người dùng đã đăng nhập theo phạm vi `self`.
- **Postconditions:** Bảng điều khiển hiển thị sự kiện mới theo thời gian thực; thông báo được lưu bền vững và cập nhật chính xác trạng thái đã đọc.

#### FR-15 [PR-11]: Tự phục vụ Nhân viên, Lịch công Cá nhân & Quy trình Giải trình

- **Statement:** Mọi nhân sự có quyền xem lịch công cá nhân và gửi đơn giải trình (sửa bản ghi công hiện có hoặc bổ sung lượt chấm bị thiếu) trong vòng 30 ngày để HR/Admin khác xét duyệt khi kỳ lương đang mở.
- **Preconditions:** Người gửi đã đăng nhập không gian tự phục vụ; ngày công/bản ghi cần giải trình nằm trong `30 ngày` tính theo múi giờ cơ sở, chưa có đơn `PENDING` trùng lặp và `PayrollPeriod` liên quan đang `OPEN`.
- **Business Rules:** Hỗ trợ 2 loại đơn: `ADJUST_PUNCH` (gắn `attendance_log_id`) và `MISSING_PUNCH` (không có `attendance_log_id`, chỉ rõ `target_date`, `punch_type`, `requested_punch_timestamp`). Bắt buộc áp dụng **No Self-Approval** (`decided_by != user_id`). Từ chối bắt buộc có `rejection_reason`. Duyệt đơn ghi `AttendanceModificationHistory`, `AuditLog` và gửi `EXCUSE_REQUEST_DECIDED`.
- **Main Flow:** Nhân viên xem lịch công cá nhân (hiển thị đủ `ON_TIME`, `LATE`, `EARLY_LEAVE`, `OVERTIME`, `INCOMPLETE`, `ANOMALOUS`, `ABSENT`, `REST_DAY`, `HOLIDAY`, `ON_LEAVE`) và nộp đơn giải trình. `HR_MANAGER` (hoặc `ADMIN` trong kịch bản dự phòng có gắn cờ kiểm toán, khác người gửi) đối chiếu thời gian gốc và đề xuất để phê duyệt (cập nhật bản ghi hiện có với `ADJUST_PUNCH`, hoặc tạo mới `AttendanceLog` có `capture_source = EXCUSE_APPROVED`, `kiosk_id = null` với `MISSING_PUNCH` rồi tái đánh giá theo `FR-13`) hoặc từ chối.
- **Alternative Flows:** Nhân viên theo dõi toàn bộ lịch sử đơn giải trình (`PENDING`, `APPROVED`, `REJECTED`) và lý do từ chối.
- **Edge Cases & Errors:** (1) Quá `30 ngày` bị từ chối; (2) Trùng đơn `PENDING` cho cùng bản ghi/ngày công bị từ chối; (3) Người duyệt trùng với người gửi đơn bị chặn (`No Self-Approval`); (4) Nếu kỳ lương chứa thời gian gốc hoặc thời gian đề xuất đang `LOCKED`, cả nộp lẫn duyệt/từ chối đều bị chặn.
- **Access Rules:** Nộp/xem đơn cá nhân mở cho mọi vai trò (`self`); xét duyệt mở cho `HR_MANAGER` (và `ADMIN` dự phòng có gắn cờ kiểm toán) với ràng buộc `actor != requester`.
- **Postconditions:** Đơn `ExcuseRequest` kết thúc ở `APPROVED` (kèm cập nhật/tạo mới `AttendanceLog`, lịch sử chỉnh sửa bất biến và `AuditLog`) hoặc `REJECTED` (kèm lý do); nhân viên nhận thông báo kết quả.

#### FR-16 [PR-12]: Điều chỉnh Chấm công Thủ công bởi Nhân sự & Lịch sử Bất biến

- **Statement:** HR (hoặc Admin trong kịch bản dự phòng có gắn cờ kiểm toán) được phép chỉnh sửa hoặc bổ sung thủ công bản ghi chấm công của nhân viên khác kèm lý do bắt buộc và lưu vết lịch sử bất biến.
- **Preconditions:** `HR_MANAGER` (hoặc `ADMIN` dự phòng) đã đăng nhập; nhân viên mục tiêu khác người thực hiện (**No Self-Approval**); kỳ lương của thời gian gốc và thời gian sau chỉnh sửa đều đang `OPEN`.
- **Business Rules:** Bắt buộc nhập `reason`; khi tạo bổ sung thủ công gán `capture_source = HR_MANUAL` và `kiosk_id = null`; tự động tái đánh giá chuỗi thời gian theo `FR-13`; luôn ghi `AttendanceModificationHistory` bất biến và `AuditLog` (gắn cờ dự phòng nếu người thực hiện là `ADMIN`).
- **Main Flow:** `HR_MANAGER` (hoặc `ADMIN` dự phòng) tìm kiếm bản ghi công, nhập thời gian/trạng thái mới kèm lý do xác nhận; hệ thống cập nhật (hoặc tạo mới), tính lại chỉ số ca và ghi lịch sử bất biến.
- **Alternative Flows:** HR/Admin tra cứu toàn bộ chuỗi lịch sử chỉnh sửa của từng bản ghi công để giải đáp khiếu nại bảng lương.
- **Edge Cases & Errors:** (1) Cố gắng tự chỉnh sửa công của chính mình bị chặn; (2) Kỳ lương `LOCKED` hoặc thiếu `reason` bị từ chối.
- **Access Rules:** Dành cho `HR_MANAGER` (và `ADMIN` dự phòng có gắn cờ kiểm toán) với ràng buộc `actor != target_user`.
- **Postconditions:** `AttendanceLog` được cập nhật nhất quán kèm một bản ghi `AttendanceModificationHistory` bất biến và `AuditLog`.

#### FR-17 [PR-13]: Khóa Kỳ tính lương Hàng tháng & Mở khóa có Kiểm toán

- **Statement:** HR/Admin chỉ được khóa kỳ tính lương hàng tháng khi toàn bộ mục tồn đọng trong kỳ đã được xử lý dứt điểm; chỉ Admin được quyền mở khóa kèm lý do bắt buộc.
- **Preconditions:** `HR_MANAGER`/`ADMIN` đã đăng nhập để khóa kỳ `OPEN` và **không còn** bất kỳ `ExcuseRequest` trạng thái `PENDING`, `AttendanceLog` trạng thái `INCOMPLETE` hoặc `OfflineSyncConflict` trạng thái `OPEN` nào thuộc kỳ đó; riêng thao tác mở khóa kỳ `LOCKED` yêu cầu `ADMIN` và `unlock_reason` không rỗng.
- **Business Rules:** Trước khi chuyển `OPEN -> LOCKED`, hệ thống kiểm tra toàn bộ kỳ lương: nếu còn tối thiểu `1` mục tồn đọng (`ExcuseRequest.status = PENDING`, `AttendanceLog.status = INCOMPLETE`, hoặc `OfflineSyncConflict.status = OPEN`) thuộc kỳ thì từ chối khóa và trả về số lượng tồn đọng chính xác của từng nhóm. Khi đạt trạng thái `LOCKED`, lập tức chặn mọi chấm công mới/đồng bộ, nộp/duyệt/từ chối giải trình, điều chỉnh công thủ công, sửa/hủy `LeaveRecord` và chỉnh sửa hồi tố `Holiday`/`EmployeeShift` chồng lấn kỳ đó, đồng thời phát thông báo `PAYROLL_PERIOD_LOCKED`. Chuyển `LOCKED -> OPEN` độc quyền `ADMIN`, bắt buộc `unlock_reason` và ghi `AuditLog`.
- **Main Flow:** Sau khi xử lý xong toàn bộ giải trình, bản ghi `INCOMPLETE` và lỗi đồng bộ trong tháng, `HR_MANAGER`/`ADMIN` khóa kỳ lương tháng. Trong trường hợp ngoại lệ cần hiệu chỉnh sau chốt, `ADMIN` mở khóa kèm lý do kiểm toán rồi khóa lại sau khi hoàn tất.
- **Alternative Flows:** Hệ thống hiển thị danh sách kỳ lương theo năm cùng trạng thái, số lượng mục tồn đọng cản khóa (`pendingExcuses`, `incompleteLogs`, `openConflicts`), người khóa/mở khóa và lý do gần nhất.
- **Edge Cases & Errors:** (1) Còn tối thiểu `1` mục `PENDING`/`INCOMPLETE`/`OPEN` thuộc kỳ bị từ chối khóa kèm chi tiết từng nhóm tồn đọng; (2) `HR_MANAGER` gọi mở khóa bị chặn; (3) Khóa kỳ đã `LOCKED` hoặc mở khóa kỳ đang `OPEN` bị từ chối.
- **Access Rules:** Xem và khóa kỳ dành cho `HR_MANAGER` và `ADMIN`; mở khóa độc quyền `ADMIN`.
- **Postconditions:** `PayrollPeriod.status` chỉ chuyển sang `LOCKED` khi 0 mục tồn đọng (kèm dấu vết người khóa và thông báo), hoặc chuyển `OPEN` kèm `unlock_reason` và `AuditLog`.

#### FR-18 [PR-13]: Xuất Báo cáo Bảng công An toàn

- **Statement:** HR/Admin xuất dữ liệu chấm công đã lọc theo cơ sở, phòng ban, nhân viên và khoảng ngày ra tệp bảng tính Excel an toàn chống chèn công thức độc hại.
- **Preconditions:** `HR_MANAGER` hoặc `ADMIN` đã đăng nhập và cung cấp tiêu chí lọc hợp lệ.
- **Business Rules:** Giới hạn tối đa `5,000` dòng mỗi lần xuất; bao gồm đầy đủ thông tin cơ sở, phòng ban, loại nguồn chấm công (`capture_source`), phút đi trễ và phút tăng ca; mọi ô văn bản bắt đầu bằng ký tự kích hoạt công thức (`=`, `+`, `-`, `@`, tab, xuống dòng) đều phải được vô hiệu hóa chống chèn công thức (Formula Injection).
- **Main Flow:** `HR_MANAGER`/`ADMIN` chọn bộ lọc và yêu cầu xuất tệp `.xlsx`; hệ thống tổng hợp, làm sạch dữ liệu và trả tệp tải xuống.
- **Alternative Flows:** Nếu không có bản ghi khớp bộ lọc, hệ thống trả về tệp bảng tính chỉ gồm dòng tiêu đề chuẩn.
- **Edge Cases & Errors:** Bộ lọc vượt ngưỡng `5,000` dòng được cảnh báo rõ ràng để người dùng thu hẹp phạm vi ngày hoặc cơ sở/phòng ban.
- **Access Rules:** Chỉ `HR_MANAGER` và `ADMIN`.
- **Postconditions:** Tệp bảng tính `.xlsx` hợp lệ, đã làm sạch chống chèn công thức được tải xuống an toàn.

#### FR-19 [PR-14]: Vòng đời Nhân sự, Phân quyền RBAC, Tách biệt Nhiệm vụ & Quản lý Phiên

- **Statement:** Hệ thống quản lý xác thực phiên làm việc, vòng đời nhân sự tách độc lập với sinh trắc học, phân quyền RBAC theo nguyên tắc SoD và thu hồi phiên trong `<= 1 giây` / thu hồi mẫu Kiosk trong `<= 5 giây` khi có thay đổi bảo mật.
- **Preconditions:** Tài khoản tồn tại hợp lệ để đăng nhập; `HR_MANAGER`/`ADMIN` quản lý hồ sơ/trạng thái làm việc; riêng `ADMIN` thay đổi vai trò RBAC.
- **Business Rules:** Phiên làm việc dùng mã truy cập ngắn hạn (TTL `15 phút`) kết hợp mã làm mới phiên có thời hạn `7 ngày` (hỗ trợ xoay vòng và thu hồi trong `<= 1 giây`). Nhân viên mới khởi tạo ở `employment_status = ACTIVE` và `biometric_status = NOT_CONSENTED` (dùng PIN được ngay sau khi thiết lập). `TERMINATED` là trạng thái kết thúc không thể kích hoạt lại. Bắt buộc thực thi ranh giới vai trò mục tiêu: `HR_MANAGER` chỉ được đặt lại thông tin xác thực (mật khẩu/PIN) hoặc chuyển `employment_status` cho tài khoản có `role == EMPLOYEE` (mọi thao tác trên `ADMIN`, `DPO` hoặc `HR_MANAGER` khác bị từ chối như vi phạm SoD và ghi `AuditLog`). Cấm tự tạm khóa (`SUSPENDED`) hoặc tự chấm dứt (`TERMINATED`) tài khoản của chính mình (`actor != target_user`); cấm tự hạ cấp, hạ cấp, `SUSPENDED` hoặc `TERMINATED` tài khoản `ADMIN` đang `ACTIVE` cuối cùng.
- **Main Flow:** Người dùng đăng nhập, đổi mật khẩu hoặc đăng xuất. `HR_MANAGER` (giới hạn cho `role == EMPLOYEE`) và `ADMIN` tạo/cập nhật hồ sơ, đặt lại mật khẩu/PIN và chuyển `employment_status` (`ACTIVE`, `SUSPENDED`, `TERMINATED`). `ADMIN` gán/đổi vai trò (`EMPLOYEE`, `HR_MANAGER`, `DPO`, `ADMIN`).
- **Alternative Flows:** (1) Khi đổi mật khẩu, đặt lại thông tin xác thực, đổi vai trò RBAC hoặc chuyển `SUSPENDED`/`TERMINATED`, toàn bộ phiên làm việc hiện tại bị thu hồi trong `<= 1 giây` (`SESSION_REVOKED`); riêng `SUSPENDED`/`TERMINATED` vô hiệu hóa toàn bộ `BiometricTemplate` và phát lệnh xóa mẫu tới các Kiosk thuộc `site_id` và `allowed_site_ids` trong `<= 5 giây`; (2) Khi mở khóa lại từ `SUSPENDED -> ACTIVE`, nếu nhân viên vẫn ở `biometric_status = ENROLLED` (chưa rút chấp thuận), hệ thống tự động kích hoạt lại bộ 3 `BiometricTemplate` gần nhất và đồng bộ lại tới các Kiosk thuộc `site_id`/`allowed_site_ids` trong `<= 5 giây`; (3) Khi thay đổi `site_id` hoặc `allowed_site_ids` (điều chuyển/cấp quyền cơ sở), Dịch vụ Trung tâm tự động phát lệnh thu hồi mẫu/dữ liệu PIN khỏi Kiosk thuộc cơ sở bị gỡ và đồng bộ sang Kiosk cơ sở mới trong `<= 5 giây`.
- **Edge Cases & Errors:** (1) Kích hoạt lại từ `TERMINATED` bị từ chối; (2) Hạ cấp, `SUSPENDED` hoặc `TERMINATED` tài khoản `ADMIN` đang `ACTIVE` cuối cùng bị từ chối; (3) Tự `SUSPENDED`/`TERMINATED` chính mình (`actor == target_user`) bị từ chối; (4) `HR_MANAGER` cố gắng thay đổi trường `role`, đặt lại thông tin xác thực hoặc chuyển `employment_status` cho tài khoản `ADMIN`, `DPO` hoặc `HR_MANAGER` khác bị từ chối như vi phạm SoD và ghi `AuditLog`.
- **Access Rules:** Quản lý hồ sơ, đặt lại thông tin xác thực và chuyển `employment_status` bởi `HR_MANAGER` giới hạn nghiêm ngặt cho `role == EMPLOYEE`; `ADMIN` quản trị mọi vai trò (tuân thủ `actor != target_user` khi tạm khóa/chấm dứt và bất biến `ADMIN` đang `ACTIVE` cuối cùng) và độc quyền thay đổi `role` RBAC.
- **Postconditions:** Trạng thái nhân sự, vai trò RBAC, phiên đăng nhập và tập mẫu Kiosk luôn đồng nhất tức thì kèm `AuditLog`.

#### FR-20 [PR-15]: Quản trị Cụm Thiết bị Kiosk theo Cơ sở, Giám sát Heartbeat & Hết hạn Bộ đệm Ngoại tuyến

- **Statement:** Admin đăng ký, gắn cơ sở (`Site`), xoay vòng khóa định danh, giám sát trạng thái trực tuyến và cấu hình thời hạn bộ đệm ngoại tuyến cho cụm Kiosk.
- **Preconditions:** `ADMIN` đã đăng nhập; khi Kiosk gửi heartbeat, thiết bị phải có định danh hợp lệ và `is_active = true`.
- **Business Rules:** Khóa bí mật Kiosk lưu dạng băm một chiều. Kiosk gửi tín hiệu heartbeat mỗi `60 giây`; mất tín hiệu quá `5 phút` chuyển trạng thái cảnh báo `ACTIVE_OFFLINE`. Mỗi Kiosk gắn đúng một `Site` và áp dụng `offline_cache_ttl_hours` (mặc định `24 giờ`) để tự vô hiệu hóa bộ đệm sinh trắc học/PIN cục bộ nếu ngoại tuyến kéo dài quá ngưỡng.
- **Main Flow:** `ADMIN` đăng ký Kiosk gắn `Site`, cập nhật vị trí/TTL, kích hoạt/vô hiệu hóa hoặc xoay vòng khóa bí mật. Dịch vụ Trung tâm nhận heartbeat cập nhật `last_ping_at` và phát sự kiện trạng thái trực tuyến tới màn hình quản trị Kiosk.
- **Alternative Flows:** Khi xoay vòng khóa bí mật, khóa cũ bị vô hiệu hóa ngay lập tức và khóa mới được hiển thị một lần duy nhất cho `ADMIN` kèm `AuditLog`.
- **Edge Cases & Errors:** (1) Kiosk bị vô hiệu hóa (`is_active = false`) bị từ chối ở mọi giao tiếp biên; (2) Mất kết nối quá `5 phút` tách biệt rõ với trạng thái bị vô hiệu hóa chủ động (`INACTIVE`).
- **Access Rules:** Quản trị và giám sát Kiosk độc quyền `ADMIN`.
- **Postconditions:** Cấu hình, liên kết `Site`, khóa bí mật (dạng băm) và trạng thái trực tuyến của cụm Kiosk được duy trì chính xác kèm `AuditLog`.

#### FR-21 [PR-16]: Nhật ký Kiểm toán Bất biến Toàn hệ thống

- **Statement:** Mọi thao tác thay đổi nhạy cảm về bảo mật, nhân sự, dữ liệu công, thiết bị và tuân thủ phải được ghi nhận tự động vào nhật ký kiểm toán bất biến chỉ đọc.
- **Preconditions:** Một thao tác nhạy cảm hoàn tất trên Dịch vụ Trung tâm; `ADMIN` hoặc `DPO` đã đăng nhập để tra cứu nhật ký kiểm toán theo phạm vi quyền hạn.
- **Business Rules:** Ghi nhận đầy đủ tác nhân (`actor_id`), hành động (`action`), loại và mã thực thể (`entity_type`, `entity_id`), ảnh chụp dữ liệu trước/sau (`before_state`, `after_state`), địa chỉ mạng (`ip_address`) và mốc thời gian; nghiêm cấm mọi cơ chế chỉnh sửa hoặc xóa `AuditLog`. Phạm vi tra cứu của `DPO` được lọc bắt buộc ở tầng Dịch vụ Trung tâm theo tập hành động tuân thủ (`CONSENT_*`, `DELETE_BIOMETRIC_DATA`, `DSR_*`, `BIOMETRIC_*`).
- **Main Flow:** Hệ thống tự động ghi `AuditLog` cho các sự kiện xác thực nhạy cảm, đổi vai trò, đặt lại thông tin xác thực, thay đổi vòng đời nhân sự, vi phạm SoD/No Self-Approval, ký/rút chấp thuận, quyết định DSR, xóa sinh trắc học, duyệt/từ chối giải trình, sửa công thủ công, ghi nhận/hủy nghỉ phép, khóa/mở khóa kỳ lương, quản trị Kiosk và giải tỏa lỗi đồng bộ. `ADMIN` tra cứu phân trang toàn hệ thống và lọc theo tác nhân, hành động, thực thể, khoảng thời gian; `DPO` tra cứu chỉ đọc lát cắt nhật ký thuộc phạm vi tuân thủ.
- **Alternative Flows:** `ADMIN` (hoặc `DPO` trong lát cắt tuân thủ) kết hợp nhiều bộ lọc để đối chiếu chi tiết ảnh chụp trước/sau của một vụ việc.
- **Edge Cases & Errors:** `HR_MANAGER` và `EMPLOYEE` bị từ chối truy cập nhật ký kiểm toán; `DPO` bị chặn truy vấn mọi bản ghi `AuditLog` ngoài tập hành động tuân thủ (`CONSENT_*`, `DELETE_BIOMETRIC_DATA`, `DSR_*`, `BIOMETRIC_*`).
- **Access Rules:** `ADMIN` tra cứu chỉ đọc toàn hệ thống; `DPO` tra cứu chỉ đọc lát cắt tuân thủ (`CONSENT_*`, `DELETE_BIOMETRIC_DATA`, `DSR_*`, `BIOMETRIC_*`).
- **Postconditions:** Mọi thay đổi nhạy cảm đều để lại dấu vết bất biến, đầy đủ và truy vấn được phục vụ kiểm toán.

#### FR-22 [PR-17]: Nhập hàng loạt Hồ sơ Nhân sự từ Tệp & Khởi tạo Hệ thống Ban đầu

- **Statement:** Hệ thống phải cho phép HR/Admin tải tệp mẫu chuẩn và nhập hàng loạt hồ sơ nhân sự từ tệp bảng tính có kiểm tra toàn vẹn toàn bộ tệp, đồng thời hỗ trợ khởi tạo tài khoản `ADMIN` đầu tiên khi triển khai trên cơ sở dữ liệu trống.
- **Preconditions:** Đối với nhập hàng loạt: `HR_MANAGER` hoặc `ADMIN` đã đăng nhập, tệp `.xlsx`/`.csv` hợp lệ định dạng, dung lượng `<= 5 MB` và không vượt quá `1,000` dòng dữ liệu; đối với khởi tạo ban đầu: hệ thống có đúng `0` tài khoản `User`.
- **Business Rules:** Cung cấp tệp mẫu chuẩn tải xuống cho hồ sơ nhân sự. Kiểm tra toàn bộ dòng trong tệp theo nguyên tắc nguyên tử (all-or-nothing): nếu có ít nhất `1` dòng lỗi (trùng `employee_code`/`email`, tham chiếu `site_code`/`department_code` không tồn tại hoặc dữ liệu bắt buộc sai định dạng), hủy toàn bộ lần nhập và trả danh sách lỗi chi tiết gồm số dòng, tên cột và mã lỗi. `HR_MANAGER` chỉ được nhập hồ sơ nhân sự có `role == EMPLOYEE` (mọi dòng chứa vai trò khác bị từ chối như vi phạm SoD). Mọi lần nhập thành công ghi nhận `AuditLog` tổng hợp (số bản ghi tạo mới, tên tệp). Luồng khởi tạo `ADMIN` đầu tiên tự động vô hiệu hóa vĩnh viễn ngay sau khi tồn tại `>= 1` tài khoản.
- **Main Flow:** `HR_MANAGER`/`ADMIN` tải tệp mẫu chuẩn, điền danh sách hồ sơ nhân sự và tải lên hệ thống; hệ thống kiểm tra hợp lệ toàn bộ dòng, lưu nguyên tử vào cơ sở dữ liệu và trả về thống kê số bản ghi đã nhập thành công kèm `AuditLog`.
- **Alternative Flows:** Khi triển khai mới trên hệ thống trống, quản trị viên khởi tạo tài khoản `ADMIN` đầu tiên và cơ sở (`Site`) mặc định trước khi mở sử dụng.
- **Edge Cases & Errors:** (1) Tệp rỗng (`0` dòng dữ liệu), dung lượng vượt `5 MB` hoặc vượt `1,000` dòng bị từ chối với thông báo giới hạn cụ thể; (2) Tệp chứa ký tự kích hoạt công thức hoặc sai mã hóa UTF-8 bị làm sạch/từ chối rõ ràng; (3) `HR_MANAGER` tải tệp có dòng gán vai trò `ADMIN`/`DPO`/`HR_MANAGER` bị từ chối toàn tệp và ghi `AuditLog` vi phạm SoD.
- **Access Rules:** Tải tệp mẫu và nhập hàng loạt hồ sơ nhân sự (`role == EMPLOYEE` đối với `HR_MANAGER`) dành cho `HR_MANAGER` và `ADMIN`; khởi tạo `ADMIN` đầu tiên chỉ hoạt động khi số tài khoản `== 0`.
- **Postconditions:** Toàn bộ hồ sơ nhân sự hợp lệ trong tệp được lưu nguyên tử kèm `AuditLog` (hoặc không có bản ghi bán phần nào bị ghi nếu phát sinh lỗi); tài khoản `ADMIN` đầu tiên được tạo duy nhất một lần.

#### FR-23 [PR-14]: Tự đặt lại Mật khẩu Đăng nhập qua Email Nội bộ

- **Statement:** Mọi nhân sự quên mật khẩu đăng nhập phải có thể tự yêu cầu đặt lại mật khẩu bằng mã/liên kết dùng một lần gửi tới email nội bộ đã đăng ký mà không làm lộ sự tồn tại của tài khoản.
- **Preconditions:** Tài khoản nhân sự tồn tại với `employment_status = ACTIVE` và có `email` nội bộ hợp lệ; dịch vụ gửi email nội bộ khả dụng.
- **Business Rules:** Yêu cầu đặt lại mật khẩu giới hạn tần suất tối đa `5` lần/giờ cho mỗi địa chỉ email và mỗi địa chỉ mạng (IP) để chống lạm dụng. Phản hồi bước yêu cầu luôn mang thông điệp trung lập giống nhau dù email có tồn tại hay không (chống dò tài khoản). Mã `PasswordResetToken` có hiệu lực `15 phút`, dùng một lần, lưu dạng mã hóa một chiều; khi phát sinh mã mới, toàn bộ mã cũ chưa dùng của cùng nhân sự bị vô hiệu hóa ngay. Khi đặt lại mật khẩu thành công, toàn bộ `AuthSession` đang hoạt động bị thu hồi trong `<= 1 giây` (`SESSION_REVOKED`) và ghi `AuditLog`.
- **Main Flow:** Người dùng nhập email trên màn hình đăng nhập; hệ thống tạo `PasswordResetToken` (`15 phút`) và gửi hướng dẫn tới email nội bộ. Người dùng nhập mã/mở liên kết cùng mật khẩu mới đạt chuẩn độ mạnh (`>= 8 ký tự`, gồm ít nhất `1` chữ hoa, `1` chữ thường, `1` chữ số và `1` ký tự đặc biệt); hệ thống cập nhật mật khẩu, đánh dấu `used_at`, thu hồi toàn bộ phiên cũ và yêu cầu đăng nhập lại.
- **Alternative Flows:** Khi nhân viên mất quyền truy cập email nội bộ hoặc địa chỉ email chưa chính xác, `HR_MANAGER` (chỉ áp dụng cho `role == EMPLOYEE`) hoặc `ADMIN` cập nhật lại địa chỉ email nội bộ hợp lệ trong hồ sơ nhân sự theo `FR-19` trước khi kích hoạt gửi lại liên kết đặt lại mật khẩu qua email (`FR-23`); hệ thống không cấp mật khẩu tạm dạng rõ.
- **Edge Cases & Errors:** (1) Mã hết hạn sau `15 phút`, không hợp lệ hoặc đã sử dụng đều bị từ chối bằng một mã lỗi gộp duy nhất (`RESET_TOKEN_INVALID_OR_EXPIRED`) để tránh làm lộ trạng thái token; (2) Tài khoản `SUSPENDED` hoặc `TERMINATED` không được phát mã đặt lại (vẫn trả phản hồi trung lập); (3) Vượt giới hạn `5` lần/giờ bị từ chối tạm thời.
- **Access Rules:** Điểm cuối yêu cầu và xác nhận đặt lại mật khẩu mở công khai (không cần đăng nhập) nhưng giới hạn tần suất nghiêm ngặt và không tiết lộ thông tin tài khoản.
- **Postconditions:** Mật khẩu mới được lưu an toàn, `PasswordResetToken.used_at` được gán, 100% phiên cũ bị thu hồi trong `<= 1 giây` và `AuditLog` ghi nhận sự kiện đặt lại mật khẩu.

### Critical Processing Flows

```mermaid
sequenceDiagram
    actor NV as Nhân viên
    participant Kiosk as Thiết bị Kiosk Biên
    participant Cache as Bộ đệm & Hàng đợi Cục bộ
    participant Core as Dịch vụ Trung tâm
    participant Web as Cổng Web (HR/Admin)

    NV->>Kiosk: Căn chỉnh khuôn mặt (hoặc nhập mã PIN 6 số)
    alt Xác thực Khuôn mặt
        Kiosk->>Kiosk: Phát hiện mặt -> Kiểm tra sống -> Trích xuất vector chuẩn hóa -> Đối khớp RAM 1:N (Site)
    else Dự phòng PIN 6 số
        Kiosk->>Kiosk: Kiểm tra khóa 5 lần sai (15 phút)
    end
    Kiosk->>Kiosk: Kiểm tra Cooldown 120s (đồng hồ đơn điệu)
    alt Trực tuyến
        Kiosk->>Core: Gửi lượt chấm công (Face hoặc PIN xuyên cơ sở)
        Core->>Core: Kiểm tra Clock Skew (<= +2p), Cooldown 120s, Kỳ lương OPEN
        Core->>Core: Cố định site_timezone -> Ghép cặp Shift Pairing Window & Đánh giá ca
        Core-->>Kiosk: Trả kết quả chấm công
        Core->>Web: Phát sự kiện thời gian thực (<= 200 ms)
    else Ngoại tuyến (trong Offline Cache TTL)
        Kiosk->>Cache: Xác thực PIN gắn thiết bị (nếu dùng PIN) & Lưu bền vững kèm khóa lũy đẳng (RPO = 0)
        Kiosk-->>NV: Hiển thị thẻ xác nhận ngoại tuyến
        loop Khi kết nối phục hồi
            Cache->>Core: Đồng bộ lô lũy đẳng (<= 50 bản ghi/lần) + Hậu kiểm PIN & Tái đánh giá chuỗi thời gian
            Core-->>Cache: Xác nhận đồng bộ / Cô lập lỗi vĩnh viễn vào OfflineSyncConflict (DLQ)
        end
    end
```

---

## Non-functional Requirements

### Measurable Non-functional Requirements

| Mã & Truy vết | Nhóm (`category`) | Phát biểu Yêu cầu (`statement`) | Tiêu chí Đo lường & Kiểm chứng (`measure`) |
| :--- | :--- | :--- | :--- |
| **NFR-01 [PR-01]** | Performance Efficiency | Toàn bộ chu trình nhận diện tại Kiosk (phát hiện, chống giả mạo, trích xuất đặc trưng, đối khớp 1:N) hoàn tất nhanh trên CPU phổ thông không GPU rời. | Tổng độ trễ `<= 350 ms` với tập mẫu `1,000` nhân viên/cơ sở (`3,000` vector); luồng xem trước `>= 15 FPS`. Kiểm chuẩn hiệu năng trên phần cứng mục tiêu. |
| **NFR-02 [PR-01]** | Functional Suitability | Đối khớp 1:N bằng vector đặc trưng chuẩn hóa đơn vị đạt độ chính xác cao ở điều kiện ánh sáng chuẩn với ngưỡng tương đồng cấu hình được theo mô hình. | `FNIR <= 5.0%` tại `FPIR <= 0.1%` trên `1,000` nhân viên/cơ sở (ánh sáng `>= 150 lux`). Kiểm chứng bằng tập kiểm thử đa góc tiêu chuẩn. |
| **NFR-03 [PR-01]** | Security | Kiểm tra thực thể sống thụ động (làm mượt đa khung hình, ngưỡng cấu hình được theo mô hình) chặn hiệu quả tấn công giả mạo 2D (ảnh in, phát lại màn hình). | Tỉ lệ lọt giả mạo `APCER <= 2.0%` (chặn `>= 98%`) theo chuẩn ISO/IEC 30107-3. |
| **NFR-04 [PR-10]** | Performance Efficiency | Sự kiện chấm công được phát tán gần tức thời từ Dịch vụ Trung tâm tới Bảng điều khiển Trực tiếp. | Độ trễ đầu-cuối `<= 200 ms` trên mạng nội bộ doanh nghiệp; phát hiện mất kết nối và tự nối lại trong `<= 15 giây`. |
| **NFR-05 [PR-03, PR-04]** | Reliability | Kiosk không làm mất lượt chấm công (cả khuôn mặt lẫn PIN) khi mất mạng hoặc mất điện đột ngột và đồng bộ lũy đẳng an toàn. | `RPO = 0` tại Kiosk; sức chứa cục bộ `>= 5,000` lượt; đồng bộ lô tối đa `50` bản ghi/lần kèm khóa lũy đẳng và cơ chế cô lập `OfflineSyncConflict`. |
| **NFR-06 [PR-04, PR-07]** | Security | 100% mẫu sinh trắc học lưu trung tâm được mã hóa đối xứng xác thực độc lập; bộ đệm mẫu và kho xác thực PIN trên Kiosk chống lộ và chống dò vét ngoại tuyến. | Mã hóa đối xứng xác thực mức `256-bit` với nonce/IV ngẫu nhiên duy nhất cho từng mẫu; khóa chủ nạp ngoài mã nguồn; tập mẫu Kiosk không lưu dạng tệp rõ; dữ liệu xác thực PIN ngoại tuyến lưu trong kho mã hóa gắn thiết bị (device-bound keyed hash) và tự hết hạn theo `Offline Cache TTL`. |
| **NFR-07 [PR-06, PR-07]** | Security | Tuyệt đối không lưu/truyền ảnh khuôn mặt thô; tự động tiêu hủy mẫu sinh trắc học đúng hạn pháp lý. | `0 giây` lưu đĩa ảnh thô; tác vụ chạy **hằng giờ** xóa cứng `100%` mẫu đến hạn tại hoặc trước trần pháp lý `20 ngày` nghỉ việc và `7 ngày` rút chấp thuận (giới hạn `is_active = false AND created_at <= withdrawn_at` cho rút chấp thuận để không bao giờ xóa mẫu đăng ký lại); 100% DSR có hạn SLA và cảnh báo quá hạn. |
| **NFR-08 [PR-04, PR-05, PR-14, PR-15]** | Security | Bảo vệ mạnh chống dò vét PIN/OTP (cả trực tuyến lẫn ngoại tuyến), băm toàn bộ mật khẩu/PIN/OTP/bí mật Kiosk và mã hóa đường truyền sản xuất. | Khóa PIN `15 phút` sau `5` lần sai (bền vững cả ngoại tuyến) + hậu kiểm lượt PIN ngoại tuyến khi đồng bộ; khóa OTP Kiosk `15 phút` sau `20` lần sai; 100% kênh truyền sản xuất bắt buộc TLS; từ chối khóa mặc định. |
| **NFR-09 [PR-02, PR-03]** | Reliability | Ngăn chặn gian lận chỉnh giờ thiết bị và chấm công trùng lặp hai lớp. | Cooldown `120 giây` nguyên tử hai lớp; từ chối dấu thời gian vượt `now + 2 phút`; cảnh báo lệch đồng hồ Kiosk `> 5 giây`. |
| **NFR-10 [PR-13]** | Security | Mọi phản hồi lỗi API nhất quán theo chuẩn có cấu trúc; tệp xuất bảng công chống chèn công thức. | 100% lỗi dịch vụ trả cấu trúc chuẩn hóa (mã lỗi ngữ nghĩa + chi tiết trường); `.xlsx` tối đa `5,000` dòng và vô hiệu hóa 100% ký tự kích hoạt công thức (`=`, `+`, `-`, `@`, `\t`, `\r`). |
| **NFR-11 [PR-01]** | Reliability | Tiến trình Kiosk hoạt động liên tục cả ca sản xuất không rò rỉ bộ nhớ và tự phục hồi thiết bị ngoại vi. | Tiêu thụ bộ nhớ `<= 1.2 GB` trong kiểm thử chạy liên tục `8 giờ`; tự khôi phục camera trong `<= 5 giây` khi mất tín hiệu USB. |
| **NFR-12 [PR-01..PR-17]** | Interaction Capability | Cổng thông tin Web dễ tiếp cận trên máy tính để bàn và máy tính bảng. | Đạt chuẩn `WCAG 2.1 Mức AA`: điều hướng đầy đủ bằng bàn phím, nhãn ngữ nghĩa hỗ trợ trình đọc màn hình và độ tương phản tối thiểu `4.5:1`. Kiểm chứng bằng `axe-core` / Lighthouse Accessibility `>= 90` kết hợp kiểm thử điều hướng bàn phím thủ công (keyboard walkthrough). |
| **NFR-13 [PR-01, PR-03, PR-09]** | Performance Efficiency | Dịch vụ Trung tâm chịu được tải đỉnh tập trung 15 phút đầu/cuối ca và kịch bản nhiều Kiosk đồng loạt đồng bộ sau sự cố mạng. | Xử lý ổn định tối thiểu `50` yêu cầu/giây với độ trễ `p95 <= 250 ms` cho các yêu cầu chấm công trực tuyến/API (tỷ lệ lỗi `0%`) ngay cả khi `10` Kiosk đồng bộ đồng thời (`50` bản ghi/lô với ngưỡng thời gian chờ lô `sync-batch` từ `10–15 giây`). |
| **NFR-14 [PR-03, PR-13, PR-16]** | Reliability | Dịch vụ Trung tâm và cơ sở dữ liệu bảo đảm tính sẵn sàng trong giờ làm việc và có khả năng khôi phục dữ liệu công/kiểm toán sau sự cố. | Tính sẵn sàng `>= 99.5%` trong khung giờ vận hành ca làm; sao lưu tự động hằng ngày với mục tiêu `RPO <= 15 phút` và `RTO <= 60 phút` cho Dịch vụ Trung tâm, được kiểm chứng bằng diễn tập khôi phục theo điểm thời gian (PITR restore drill) hằng quý. |
| **NFR-15 [PR-03, PR-08, PR-11, PR-12, PR-14, PR-16]** | Security | Mọi quy tắc Tách biệt Nhiệm vụ (SoD), ranh giới vai trò mục tiêu, bất biến `ADMIN` cuối cùng và Cấm tự phê duyệt (cho giải trình, điều chỉnh công, ghi nhận nghỉ phép, xử lý `OfflineSyncConflict` và tự tạm khóa/chấm dứt tài khoản) được thực thi ở tầng Dịch vụ Trung tâm, không chỉ ẩn trên giao diện. | `100%` thao tác vi phạm SoD (`ADMIN` sửa DSR, `HR_MANAGER` mở khóa kỳ lương, `HR_MANAGER` đặt lại thông tin xác thực hoặc chuyển `employment_status` trên `ADMIN`/`DPO`/`HR_MANAGER`, hạ cấp/`SUSPENDED`/`TERMINATED` `ADMIN` đang `ACTIVE` cuối cùng) hoặc vi phạm `actor == target_user` / `resolved_by == user_id` bị tầng Dịch vụ Trung tâm từ chối và ghi `AuditLog`. |

### Data Lifecycle and Retention

| Loại Dữ liệu | Phạm vi Lưu trữ Logic | Thời hạn Lưu giữ (Retention) | Cơ chế Tiêu hủy / Lưu trữ |
| :--- | :--- | :--- | :--- |
| **Khung hình Camera thô** | Bộ nhớ tạm tiến trình Kiosk | `0 giây` (tức thời) | Giải phóng ngay sau mỗi khung hình suy luận; nghiêm cấm ghi đĩa hoặc truyền qua mạng (`Zero-Photo-Upload`). |
| **Mẫu Sinh trắc học (`BiometricTemplate`)** | Lưu trữ Trung tâm (mã hóa) & bộ nhớ tạm Kiosk thuộc `Site` (chỉ nhân viên `ACTIVE` & `ENROLLED`) | Tối đa `20 ngày` sau `terminated_date` hoặc `7 ngày` sau `withdrawn_at` (`[GIẢ ĐỊNH]`) | Tự động xóa cứng vĩnh viễn định kỳ **hằng giờ** (hoàn tất tại hoặc trước trần `20 ngày` / `7 ngày`; giới hạn `is_active = false AND created_at <= withdrawn_at` cho rút chấp thuận) kèm `AuditLog`; `RE_ENROLL` xóa cứng nguyên tử mẫu cũ ngay lập tức; bộ đệm Kiosk tự hết hạn theo `Offline Cache TTL`. |
| **Hàng đợi Ngoại tuyến Kiosk** | Lưu trữ bền vững cục bộ trên Kiosk | Chờ đồng bộ: giữ tới khi hoàn tất; Đã đồng bộ: `20 ngày`; Lỗi vĩnh viễn: giữ tới khi `OfflineSyncConflict` được giải tỏa | Tự động dọn bản ghi đã đồng bộ quá `20 ngày`; bản ghi lỗi đồng bộ được đồng bộ trạng thái giải tỏa từ Dịch vụ Trung tâm. |
| **Nhật ký Công, Lịch sử Sửa, Giải trình & Nghỉ phép** | Lưu trữ Trung tâm | Tối thiểu `3 năm` (`[GIẢ ĐỊNH]` theo quy định lưu trữ chứng từ lao động/kế toán) | Không xóa tự động trong kỳ lưu trữ; sau kỳ hoạt động có thể chuyển sang lưu trữ lạnh chỉ đọc. |
| **Nhật ký Kiểm toán (`AuditLog`)** | Lưu trữ Trung tâm (chỉ thêm) | Tối thiểu `5 năm` (`[GIẢ ĐỊNH]`, hỗ trợ lưu trữ lạnh định kỳ theo năm) | Bất biến (append-only); chính sách ẩn danh hóa trường định danh cá nhân sau thời hạn pháp lý được theo dõi tại `Open Questions` của PRD. |
| **Phiên Xác thực (`AuthSession`)** | Lưu trữ Trung tâm (dạng mã hóa một chiều) | `7 ngày` | Xoay vòng khi làm mới; thu hồi trong `<= 1 giây` khi đăng xuất, đổi/tự đặt lại mật khẩu, đổi vai trò hoặc khóa/nghỉ việc. |
| **Mã Đặt lại Mật khẩu (`PasswordResetToken`)** | Lưu trữ Trung tâm (dạng mã hóa một chiều) | `15 phút` | Dùng một lần (`used_at`); tự động vô hiệu hóa mọi mã cũ khi tạo mã mới hoặc khi quá hạn `15 phút`. |
| **Phiên OTP Đăng ký (`EnrollmentSession`)** | Lưu trữ Trung tâm (dạng mã hóa một chiều) | OTP `48 giờ`; phiên thu thập Kiosk `15 phút` | Dùng một lần; giữ lại siêu dữ liệu bằng chứng `Informed Consent` phục vụ kiểm tra của DPO. |
