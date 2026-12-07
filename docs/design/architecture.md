---
status: approved
owner: System Architect
inputs:
  - srs
  - prd
---

# Kiến trúc Hệ thống: Enterprise Face Attendance System (FAS)

## Overview

**Enterprise Face Attendance System (FAS)** là nền tảng chấm công sinh trắc học không chạm đa cơ sở (`Multi-Site`) dành cho nhà máy sản xuất và văn phòng doanh nghiệp, phát triển theo mô hình vòng đời **Waterfall (cá nhân + AI)** (chốt đặc tả kiến trúc và hợp đồng máy trước khi xây dựng). Kiến trúc hợp nhất ba phân hệ: **Edge Kiosk** thực thi AI nhận diện khuôn mặt tại biên hoàn toàn trên CPU phổ thông, **Central Backend** (Modular Monolith) làm nguồn chân lý duy nhất cho nghiệp vụ tổ chức, công – lương và tuân thủ pháp lý, cùng **Web Portal SPA** phục vụ không gian tự phục vụ cho mọi nhân sự và các không gian quản trị tách biệt theo vai trò (`HR_MANAGER`, `ADMIN`, `DPO`). Các mốc thời hạn pháp lý và SLA (`20 ngày`, `7 ngày`, `72 giờ` làm việc, `>= 3 năm`, `>= 5 năm`) kế thừa từ PRD/SRS ở trạng thái `[GIẢ ĐỊNH]` và được tham số hóa cấu hình để dễ điều chỉnh khi có xác nhận pháp lý chính thức.

Kiến trúc được xây dựng trên năm nguyên lý cốt lõi:
1. **Quyền riêng tư Zero-Photo-Upload:** Khung hình camera thô và ảnh khuôn mặt không bao giờ được lưu xuống đĩa hoặc truyền qua mạng. Chỉ các vector đặc trưng toán học 512 chiều chuẩn hóa L2 được trích xuất tại biên và mã hóa AES-256-GCM khi lưu trung tâm.
2. **Vận hành Ngoại tuyến Bình đẳng & An toàn (Offline-First & Bounded Cache):** Edge Kiosk hỗ trợ chấm công ngoại tuyến (`RPO = 0`) cho cả nhận diện khuôn mặt lẫn mã PIN 6 chữ số dự phòng (kho xác thực PIN mã hóa gắn thiết bị), tự động vô hiệu hóa bộ đệm khi vượt `Offline Cache TTL`, đồng bộ lô lũy đẳng và liên thông luồng giải tỏa lỗi đồng bộ (`OfflineSyncConflict`).
3. **Phân vùng Đa cơ sở (Site-Partitioned Edge):** Tập mẫu sinh trắc học và dữ liệu xác thực biên được phân vùng theo `Site` (hỗ trợ cả `allowed_site_ids` và chấm PIN trực tuyến xuyên cơ sở), giúp mở rộng tuyến tính số lượng Kiosk và cô lập bán kính ảnh hưởng bảo mật.
4. **Đánh giá Công theo Trục thời gian (Timeline-Consistent Evaluation):** Mọi lượt chấm công cố định múi giờ cơ sở (`site_timezone`), ghép cặp theo `Shift Pairing Window`, tự động quét quá hạn `INCOMPLETE` và hỗ trợ tái đánh giá chuỗi thời gian (`Timeline Re-evaluation`) khi có dữ liệu đồng bộ đến trễ hoặc giải trình bổ sung.
5. **Tách biệt Nhiệm vụ & Kiểm soát Nội bộ tại Lõi (SoD & No Self-Approval):** Tách độc lập trạng thái nhân sự (`employment_status`) với trạng thái sinh trắc học (`biometric_status`), thực thi `No Self-Approval` và quyền quyết định DSR độc lập của `DPO` ngay tại tầng dịch vụ trung tâm.

### Quality Goals

| Thuộc tính Chất lượng | Mục tiêu & Cơ chế Kiến trúc | Truy vết |
| :--- | :--- | :--- |
| **Hiệu năng tại Biên** | Chu trình chấm công tại Kiosk `<= 350 ms` trên CPU x86-64 phổ thông; camera `1280x720 @ 30 FPS` (xem trước `>= 15 FPS`); ổn định `8` khung hình (`~0.60 s`); đối khớp 1:N trên RAM bằng BLAS `< 2 ms` cho `1,000` nhân viên/cơ sở (`3,000` vector). | `NFR-01` |
| **Độ chính xác Sinh trắc học** | `FNIR <= 5.0%` tại `FPIR <= 0.1%` cho `1,000` nhân viên/cơ sở (`>= 150 lux`); vector ArcFace 512D chuẩn hóa L2 (`1.0 +/- 1e-4`), ngưỡng cosine cấu hình được (mặc định `>= 0.65`); đăng ký/đăng ký lại 3 góc mặt (`FRONTAL`, `LEFT_TILT`, `RIGHT_TILT`, khuôn mặt `>= 80 px`, độ nét Laplacian `>= 30.0`). | `NFR-02` |
| **Chống giả mạo (PAD)** | MiniFASNet thụ động làm mượt cửa sổ `3` khung hình với ngưỡng cấu hình được (mặc định `>= 0.85`), đạt `APCER <= 2.0%` (chặn `>= 98%`) với tấn công ảnh in 2D và phát lại màn hình theo ISO/IEC 30107-3. | `NFR-03` |
| **Độ trễ Thời gian thực** | Phát tán sự kiện STOMP 1.2 WebSocket `<= 200 ms` trên mạng LAN qua `/ws` và `/ws-attendance`; heartbeat hai chiều `10,000 ms / 10,000 ms`; tự phát hiện mất kết nối và nối lại `<= 15 s`. | `NFR-04` |
| **Chịu lỗi Ngoại tuyến & DLQ** | `RPO = 0` tại Kiosk qua SQLite WAL (`synchronous=FULL`, `busy_timeout=5000 ms`); sức chứa `>= 5,000` lượt (cả khuôn mặt và PIN); đồng bộ lô `<= 50` bản ghi/`10 s` kèm `Idempotency-Key` và lùi lũy thừa; lỗi nghiệp vụ vĩnh viễn đồng bộ lên bảng `offline_sync_conflicts` để `ADMIN`/`HR_MANAGER` giải tỏa. | `NFR-05` |
| **Mã hóa & Bảo mật Bộ đệm** | Mã hóa AES-256-GCM độc lập từng mẫu (IV ngẫu nhiên `12 byte` + thẻ xác thực `16 byte`, kèm AAD và `key_version`) dùng khóa con tách biệt qua HKDF từ `ENCRYPTION_MASTER_KEY` (`"fas-biometric-v1"`, `"fas-pin-kdf-v1"`); tập mẫu Kiosk chỉ tồn tại trên RAM; bộ xác thực PIN ngoại tuyến lưu trong kho mã hóa gắn thiết bị (OS Keyring/TPM + device-bound keyed hash) và hết hạn theo `offline_cache_ttl_hours`. | `NFR-06` |
| **Quyền riêng tư & Lưu trữ** | `0 s` lưu đĩa khung hình thô; `ComplianceRetentionScheduler` chạy **hằng giờ (`cron: 0 0 * * * ?`)** (lô `100` bản ghi) xóa cứng mẫu nhân viên `TERMINATED` quá `20 ngày` và `ConsentWithdrawal` quá `7 ngày` (phạm vi `is_active = false AND created_at <= withdrawn_at`, bảo đảm không vượt trần luật định `7 ngày`) kèm `AuditLog`; xóa cứng nguyên tử mẫu cũ khi `RE_ENROLL`; cảnh báo hạn SLA `72 giờ` làm việc cho `DataSubjectRequest`. | `NFR-07` |
| **Bảo mật Xác thực & Chống Dò vét** | PIN dùng `Argon2id` ngoài giao dịch DB; mật khẩu, OTP và `X-Kiosk-Secret` dùng `BCrypt`; khóa PIN `15 phút` sau `5` lần sai (HTTP `423`, bền vững cả ngoại tuyến) kèm hậu kiểm cửa sổ `[pin_locked_at, pin_locked_until]` khi đồng bộ; khóa OTP Kiosk `15 phút` sau `20` lần sai; production bắt buộc TLS (`https://`, `wss://`) và từ chối bí mật mặc định. | `NFR-08` |
| **Toàn vẹn Thời gian & Chống Trùng** | Cooldown `120 s` có thẩm quyền kiểm tra trực tiếp trên `attendance_logs` (`ABS(punch_timestamp - existing.punch_timestamp) < 120s`) trong `TimelineEngine` dưới khóa `pg_advisory_xact_lock(user_id)` cho cả `punch` và `sync-batch` (Caffeine chỉ làm tiền kiểm nhanh, cập nhật *sau khi* commit giao dịch); từ chối `punch_timestamp > now + 2 phút`; cảnh báo lệch đồng hồ Kiosk qua HTTP `Date` (`|drift| > 5.0 s`); cố định `site_timezone` trên mỗi `attendance_logs`. | `NFR-09` |
| **Chuẩn hóa Lỗi & Xuất An toàn** | Mọi lỗi REST tuân thủ RFC 9457 `ProblemDetails` (`application/problem+json`); xuất `.xlsx` tối đa `5,000` dòng (kèm `site`, `department`, `capture_source`, `late_minutes`, `overtime_minutes`) và vô hiệu hóa tiền tố `=`, `+`, `-`, `@`, `\t`, `\r` bằng `'` chống CWE-1236. | `NFR-10` |
| **Độ ổn định Dài hạn tại Biên** | Bộ nhớ tiến trình Kiosk `<= 1.2 GB` trong kiểm thử ngâm `8 giờ @ 30 FPS`; tự khởi động lại kết nối camera USB trong `<= 5 s` sau `10` lần đọc lỗi liên tiếp; gửi heartbeat mỗi `60 s`. | `NFR-11` |
| **Khả năng Tiếp cận Web** | Web Portal tuân thủ WCAG 2.1 Mức AA (điều hướng bàn phím, bẫy tiêu điểm hộp thoại, nhãn ARIA ngữ nghĩa, độ tương phản `>= 4.5:1`). | `NFR-12` |
| **Thông lượng Đỉnh & Đồng bộ Bão** | Backend xử lý ổn định `>= 50 req/s` và giữ độ trễ chấm công trực tuyến/API ở mức `p95 <= 250 ms` (`0%` lỗi) ngay cả trong cơn bão `10` Kiosk đồng bộ đồng thời (`50` bản ghi/lô, `sync-batch` dùng timeout `10–15 s`), nhờ Java 21 Virtual Threads, bộ điều phối `sync-batch` **phi giao dịch (non-transactional)** tránh khóa chết pool `REQUIRES_NEW` trên HikariCP (`maximum-pool-size: 20`) và tách `Argon2id` ra ngoài mọi giao dịch DB. | `NFR-13` |
| **Tính sẵn sàng & Khôi phục** | Tính sẵn sàng `>= 99.5%` trong giờ vận hành ca làm; PostgreSQL WAL archiving liên tục (`archive_timeout = 600s` tới đích lưu trữ ngoài máy chủ/object storage) kết hợp sao lưu định kỳ hằng ngày đạt mục tiêu `RPO <= 15 phút` và `RTO <= 60 phút`. | `NFR-14` |
| **Kiểm soát Nội bộ (SoD & No Self-Approval)** | Thực thi cưỡng chế ở tầng Service/Security Backend: `DPO` độc quyền cập nhật DSR (`ADMIN` chỉ đọc), chặn tự duyệt giải trình/sửa công/nghỉ phép (`actor != target_user`), gắn cờ kiểm toán dự phòng (`is_fallback_override`) khi `ADMIN` thao tác thay `HR_MANAGER`. | `NFR-15` |

---

## Constraints

Các ràng buộc pháp lý, tổ chức và nghiệp vụ (bao gồm tuân thủ bảo vệ dữ liệu cá nhân, thời hạn lưu giữ, quy tắc SoD và phạm vi vận hành) được định nghĩa tại PRD và SRS; phần này chỉ ghi nhận các **Ràng buộc Kỹ thuật (Technical Constraints)** định hình trực tiếp thiết kế kiến trúc:

- **Thực thi Biên chỉ dùng CPU x86-64 (ONNX/BLAS, không GPU rời):** Edge Kiosk thực thi toàn bộ pipeline suy luận thị giác máy tính (ONNX Runtime) và đối khớp ma trận vector trên RAM (BLAS) hoàn toàn trên CPU x86-64 phổ thông (Intel Core i5 Gen 8+ / 8 GB RAM), không phụ thuộc GPU rời.
- **Nguồn Chân lý Duy nhất (PostgreSQL 16 ACID) so với Lưu trữ Biên Tạm thời:** PostgreSQL 16 là kho lưu trữ ACID chính thức duy nhất cho toàn bộ dữ liệu miền; RAM Kiosk và SQLite WAL chỉ đóng vai trò bộ đệm dẫn xuất có giới hạn thời gian (`Offline Cache TTL`) và hàng đợi ghi trước ngoại tuyến tạm thời.
- **Chuẩn Múi giờ IANA & Cưỡng chế Đồng bộ Thời gian (NTP / HTTP `Date`):** Mỗi `Site` gắn định danh múi giờ chuẩn IANA (mặc định `Asia/Ho_Chi_Minh`) và cố định `site_timezone` trên từng bản ghi công để bất biến `work_date` và ranh giới kỳ lương; hạ tầng máy chủ/Kiosk vận hành đồng bộ thời gian NTP, đồng thời Kiosk giám sát độ lệch đồng hồ qua header HTTP `Date` (`|drift| > 5.0 s`) và Backend từ chối dấu thời gian lệch tương lai quá `+2 phút`.
- **Chấm dứt TLS 1.2/1.3 & Từ chối Plaintext trên Production:** Môi trường production bắt buộc chấm dứt TLS 1.2/1.3 (`https://`, `wss://`) tại lớp Reverse Proxy; Edge Kiosk từ chối mọi kết nối không mã hóa tới đích ngoài `localhost` và Backend từ chối khởi động khi dùng bí mật mặc định.

---

## Context and Scope

### System Context

```mermaid
flowchart TD
    AllStaff["Mọi Nhân sự (Self-Service)<br/>EMPLOYEE / HR / DPO / ADMIN"]
    HRManager["Quản lý Nhân sự (HR_MANAGER)<br/>Ca làm, Lễ/Phép, Giải trình, DLQ, Khóa lương"]
    DPO["Cán bộ Bảo vệ Dữ liệu (DPO)<br/>Tuân thủ độc lập & Quyết định DSR"]
    Admin["Quản trị Hệ thống (ADMIN)<br/>Site, Kiosk, RBAC, Mở khóa kỳ, AuditLog"]

    subgraph FAS["Enterprise Face Attendance System (FAS)"]
        Kiosk["Cụm Edge Kiosk (theo Site)<br/>AI biên, PIN ngoại tuyến gắn thiết bị & WAL"]
        Backend["Central Backend Service<br/>REST API, STOMP, Timeline Engine, Crypto & Schedulers"]
        Web["Web Portal SPA<br/>Self-Service + Không gian HR / DPO / Admin"]
    end

    MailServer["Máy chủ Mail Nội bộ (SMTP)<br/>Đặt lại mật khẩu & Kích hoạt tài khoản"]
    NTPServer["Máy chủ Thời gian (NTP)<br/>Đồng bộ đồng hồ máy chủ & Kiosk"]

    AllStaff -->|"Chấm công Khuôn mặt / PIN (trực tuyến & ngoại tuyến)"| Kiosk
    AllStaff -->|"Lịch công cá nhân, PIN, Consent, OTP, Giải trình, DSR, Quên mật khẩu"| Web
    HRManager -->|"Live Dashboard, Ca/Lễ/Phép, Nhập nhân sự, Duyệt giải trình, DLQ, Khóa lương, Excel"| Web
    DPO -->|"Giám sát 20d/7d, Consent, Độc quyền xử lý DSR (SLA 72h)"| Web
    Admin -->|"Quản trị Site/Kiosk/RBAC, Nhập nhân sự, Mở khóa kỳ, Xem AuditLog & Tuân thủ (chỉ đọc)"| Web

    Kiosk <-->|"HTTPS REST /api/v1/kiosk/* & WSS STOMP /ws"| Backend
    Web <-->|"HTTPS REST /api/v1/* & WSS STOMP /ws-attendance"| Backend
    Backend -->|"SMTP TLS (bất đồng bộ Virtual Thread)"| MailServer
    NTPServer -.->|"Đồng bộ thời gian (<= 5s)"| Backend
    NTPServer -.->|"Đồng bộ thời gian (<= 5s)"| Kiosk
```

### Actors and Edge Boundaries

| Tác nhân | Giao diện Tương tác | Trách nhiệm & Giới hạn Phạm vi |
| :--- | :--- | :--- |
| **Mọi Nhân sự (`Self-Service`)** | Edge Kiosk & Web Portal (`/employee/*`, `/forgot-password`, `/reset-password`) | Áp dụng cho cả `EMPLOYEE`, `HR_MANAGER`, `DPO`, `ADMIN` trong phạm vi tài khoản cá nhân (`self`): tự đặt lại mật khẩu / kích hoạt tài khoản qua email nội bộ (`FR-23`), chấm công khuôn mặt/PIN (`FR-01`, `FR-02`, `FR-04`, `FR-05`), cài/đổi PIN (`FR-05`), ký/rút chấp thuận (`FR-08`), tạo OTP đăng ký/đăng ký lại khuôn mặt (`FR-06`), xem lịch công (`FR-15`), gửi `ExcuseRequest` (`ADJUST_PUNCH`/`MISSING_PUNCH`, `FR-15`) và `DSR` (`ACCESS`/`CORRECTION`/`ERASURE`, `FR-09`). |
| **`HR_MANAGER`** | Web Portal (`/admin/*` vận hành công – nhân sự) | Live Dashboard lọc theo `Site`/`Department` (`FR-14`); quản lý `Department`, hồ sơ nhân sự (`FR-11`, `FR-19`) và nhập hàng loạt `.xlsx`/`.csv` `<= 1,000` dòng (`FR-22`) (chỉ tạo mới, đặt lại thông tin xác thực và chuyển `employment_status` cho `role == EMPLOYEE`, chặn `ADMIN`/`DPO`/`HR_MANAGER` bằng `403 SOD_VIOLATION`), `site_id`/`allowed_site_ids`, `Shift`, `EmployeeShift`, `Holiday`, `LeaveRecord` (`FR-11`, `FR-12`); duyệt giải trình (`FR-15`) và điều chỉnh công (`FR-16`, tuân thủ `No Self-Approval`); quyết định nghiệp vụ `RESOLVED_MANUAL`/`DISMISSED` cho `OfflineSyncConflict` (`FR-04`, tuân thủ `No Self-Approval`); khóa kỳ lương (`FR-17`, bị chặn nếu còn tồn đọng `PENDING`/`INCOMPLETE`/`OPEN`) và xuất `.xlsx` (`FR-18`). |
| **`DPO`** | Web Portal (`/admin/compliance`) | Độc lập giám sát bằng chứng chấp thuận, rút chấp thuận (`7 ngày`, `FR-08`), lịch xóa (`20 ngày`, `FR-10`), **độc quyền** quyết định vòng đời `DataSubjectRequest` (`FR-09`) kèm cảnh báo SLA `72 giờ`, và quyền **chỉ đọc** lát cắt `AuditLog` tuân thủ (`FR-21`: `CONSENT_*`, `DELETE_BIOMETRIC_DATA`, `DSR_*`, `BIOMETRIC_*`); bị chặn truy cập bảng công, ca làm, Kiosk và `AuditLog` ngoài phạm vi tuân thủ. |
| **`ADMIN`** | Web Portal (`/admin/*` hạ tầng, bảo mật, kiểm toán) | Khởi tạo ban đầu qua seed biến môi trường/CLI khi hệ thống có `0` người dùng (`FR-22`); quản trị `Site` (`FR-11`), đội `Kiosk` (`FR-20`), nhập hàng loạt nhân sự (mọi vai trò, `FR-22`), xử lý kỹ thuật `OfflineSyncConflict` (`FR-04`), phân quyền RBAC (`FR-19`, chặn hạ cấp hoặc chuyển `SUSPENDED`/`TERMINATED` với `ADMIN` `ACTIVE` cuối cùng và `actorId != targetUserId`), mở khóa `PayrollPeriod` kèm lý do (`FR-17`), tra cứu chỉ đọc toàn bộ `AuditLog` (`FR-21`) và xem chỉ số tuân thủ **chỉ đọc**; chỉ duyệt giải trình/sửa công/nghỉ phép/giải tỏa `OfflineSyncConflict` trong kịch bản dự phòng có gắn cờ kiểm toán `is_fallback_override = true` (`No Self-Approval`). |
| **`KIOSK_DEVICE`** | HTTPS REST & WSS STOMP (`/ws`) | Thiết bị gắn cố định một `Site` (`is_active = true`); nhận tập mẫu & kho PIN mã hóa của `Site` tương ứng; gửi chấm công trực tuyến (kể cả PIN xuyên `Site`), đồng bộ lô ngoại tuyến, báo cáo `OfflineSyncConflict`, xác minh OTP, gửi vector đăng ký/đăng ký lại và gửi heartbeat định kỳ. |

---

## Solution Strategy

### Architecture Style

Hệ thống áp dụng kiến trúc **Site-Partitioned Edge-First Biometric AI kết hợp Layered Modular Monolith và Contract-Driven Web SPA**:

- **Edge-First AI phân vùng theo Cơ sở:** Toàn bộ thị giác máy tính (YuNet, MiniFASNet, ArcFace 512D và đối khớp BLAS 1:N trên RAM) chạy cục bộ tại Kiosk theo phân vùng `Site` (bao gồm `site_id` và `allowed_site_ids`). Mỗi Kiosk chỉ tải tối đa `<= 1,000` nhân viên của cơ sở, cho phép mở rộng sang nhiều nhà máy mà không tăng tải CPU Kiosk hay băng thông máy chủ trung tâm.
- **Offline-First có Giới hạn Tin cậy (Bounded Offline Trust):** Kiosk dùng SQLite WAL (`synchronous=FULL`) cho hàng đợi chấm công (`RPO = 0`) và kho mã hóa gắn thiết bị cho bản băm PIN ngoại tuyến, đồng thời áp dụng `Offline Cache TTL` (mặc định `24 giờ`) để tự vô hiệu hóa bộ đệm khi mất liên lạc kéo dài.
- **Layered Modular Monolith trên Java 21 Virtual Threads:** Backend tổ chức thành các mô-đun nghiệp vụ rõ ranh giới (`identity-rbac`, `org-calendar`, `biometric-crypto`, `attendance-timeline`, `excuse-payroll`, `kiosk-fleet-dlq`, `compliance-dpo`, `audit-notification`) dùng chung cơ sở dữ liệu PostgreSQL 16 với giao dịch ACID và lược đồ quản trị bằng Flyway. Virtual Threads kết hợp HikariCP cho phép xử lý tải đỉnh `>= 50 req/s` và đồng bộ bão `10` Kiosk đồng thời mà không cần kiến trúc phân tán phức tạp ở v1.0.
- **Timeline-Consistent Evaluation & Scheduled Sweeps:** Tách bộ máy đánh giá công thành thành phần thuần túy theo chuỗi thời gian (`Timeline Re-evaluation`) hỗ trợ cả chấm công thời gian thực, đồng bộ đến trễ, giải trình `MISSING_PUNCH`/`ADJUST_PUNCH` và tác vụ định kỳ quét quá hạn `INCOMPLETE`.
- **Role-Aware Web SPA:** Web Portal tách rạch ròi không gian Self-Service (mở cho mọi nhân sự đã đăng nhập) với không gian vận hành (`HR_MANAGER`, `ADMIN`) và tuân thủ (`DPO`), lưu Access Token hoàn toàn trên RAM trình duyệt (Zustand) và đồng bộ trạng thái bất đồng bộ qua TanStack Query + STOMP 1.2.

### Technology Stack

| Phân hệ | Runtime & Framework | Thư viện & Giao thức Chính |
| :--- | :--- | :--- |
| **Backend Service** | Java 21 LTS (Virtual Threads), Spring Boot 3.4+ / 4.x (baseline hiện tại 4.1.1) | Spring Security, Spring Data JPA, Spring WebSocket (STOMP 1.2 + SockJS), Flyway, Caffeine Cache, Apache POI (`.xlsx`), JJWT, Spring Boot Actuator |
| **Database** | PostgreSQL 16 LTS | Lưu trữ quan hệ ACID, `BYTEA` cho vector mã hóa AES-256-GCM, `JSONB` cho ảnh chụp `AuditLog`, WAL archiving & `pg_basebackup` |
| **Edge Kiosk** | Python 3.11+, PySide6 (Qt Quick/QML) | ONNX Runtime (YuNet, MiniFASNet, ArcFace 512D), OpenCV headless, NumPy (BLAS), SQLite WAL, kho khóa OS Keyring / mã hóa gắn thiết bị (cho PIN ngoại tuyến), HTTPX, STOMP 1.2 client |
| **Web Portal** | React 19, TypeScript 5+, Vite 6+ | Tailwind CSS, Zustand, TanStack Query, React Router, Radix UI, Axios, `@stomp/stompjs`, `sockjs-client`, DOMPurify |

---

## Building Block View

### Container and Component View

```mermaid
flowchart TD
    subgraph Edge["Hạ tầng Biên theo Cơ sở (Edge Site Premises)"]
        subgraph KioskApp["Edge Kiosk (Python 3.11+ / PySide6)"]
            KioskUI["Qt Quick/QML UI<br/>(Oval 4 trạng thái, PIN 30s, Modal OTP 45s, Huy hiệu DLQ)"]
            AIPipeline["Edge AI Pipeline<br/>(YuNet + MiniFASNet 3-frame + ArcFace 512D)"]
            RAMGallery["Site RAM Gallery & TTL Guard<br/>(Float32 3N x 512, Watermark thu hồi, Cooldown đơn điệu 120s)"]
            PinVault["Device-Bound Offline PIN Vault<br/>(Kho mã hóa gắn thiết bị + Device Pepper + Lockout 15p)"]
            LocalWAL[("SQLite WAL cục bộ<br/>(PENDING / SYNCED / FAILED_DLQ + pin_lockout_state)")]
            SyncWorker["Sync, Reconcile & Ping Worker<br/>(sync-batch 50/10s, reconcile 20p, ping 60s, dọn 20d)"]
        end
    end

    subgraph Browser["Trình duyệt Khách (Client Browser)"]
        subgraph WebPortal["Web Portal SPA (React 19 / TypeScript)"]
            PortalUI["Self-Service & Admin/HR/DPO Views<br/>(WCAG 2.1 AA, DOMPurify)"]
            StateLayer["Zustand In-Memory Auth + TanStack Query"]
            StompClient["STOMP 1.2 SockJS Client (Heartbeat 10s/10s)"]
        end
    end

    subgraph Server["Hạ tầng Máy chủ (Docker Compose: fas-net)"]
        subgraph BackendSvc["Central Backend (Java 21 Virtual Threads / Spring Boot 3.4+)"]
            SecurityGuard["Security, SoD & No-Self-Approval Guard<br/>(JWT, X-Kiosk-Id/Secret, RBAC, SoD, Fallback Audit Flag)"]
            RestControllers["REST API Layer (/api/v1)<br/>(Employee Self-Service, Org/Calendar, Attendance, Payroll, DLQ, Kiosk, DPO, Audit)"]
            OrgCalendar["Org & Calendar Module<br/>(Site, Department, Shift, Holiday, LeaveRecord)"]
            TimelineEngine["Timeline Attendance Engine<br/>(site_timezone, Shift Pairing, Timeline Re-eval, Overtime 15p, Payroll Lock)"]
            CryptoCooldown["AES-256-GCM Crypto & Cooldown<br/>(Vector Encryption, Caffeine Cooldown 120s, Site Sync Dispatch)"]
            DlqCompliance["DLQ Conflict & Compliance Module<br/>(OfflineSyncConflict, DSR SLA 72h, Consent 7d, Retention 20d)"]
            StompBroker["STOMP 1.2 Broker & Session Registry (/ws & /ws-attendance)<br/>(/live-attendance, /kiosk-gallery/{siteId} [KIOSK-only], /kiosk-status, /user/queue/enrollment)"]
            Schedulers["Background Schedulers<br/>(Hourly Purge 20d/7d, Incomplete Sweep, DSR SLA Warning)"]
        end

        PostgresDB[("PostgreSQL 16 (fas-postgres)<br/>ACID Tables, BYTEA Templates,<br/>Append-Only Audit & Modification History")]
    end

    KioskUI --> AIPipeline
    KioskUI --> PinVault
    AIPipeline --> RAMGallery
    AIPipeline -->|"Trực tuyến (X-Kiosk-Id/Secret)"| SecurityGuard
    PinVault -->|"PIN trực tuyến xuyên Site"| SecurityGuard
    AIPipeline -->|"Ngoại tuyến"| LocalWAL
    PinVault -->|"PIN ngoại tuyến gắn cờ hậu kiểm"| LocalWAL
    LocalWAL --> SyncWorker
    SyncWorker -->|"sync-batch, ping & DLQ status"| SecurityGuard
    StompBroker <-->|"STOMP /ws (/topic/kiosk-gallery/{siteId})"| KioskApp

    PortalUI --> StateLayer
    StateLayer -->|"HTTPS JSON + Bearer JWT"| SecurityGuard
    StompClient <-->|"STOMP /ws-attendance"| StompBroker

    SecurityGuard --> RestControllers
    RestControllers --> OrgCalendar
    RestControllers --> TimelineEngine
    RestControllers --> CryptoCooldown
    RestControllers --> DlqCompliance
    RestControllers --> StompBroker
    OrgCalendar --> PostgresDB
    TimelineEngine --> PostgresDB
    CryptoCooldown --> PostgresDB
    DlqCompliance --> PostgresDB
    Schedulers --> PostgresDB
```

### Critical Synchronous and Asynchronous Flows

#### Flow A: Face and Offline PIN Punch, Timeline Re-evaluation, and DLQ Resolution

```mermaid
sequenceDiagram
    actor Emp as Nhân viên
    participant Kiosk as Edge Kiosk (AI & PIN Vault)
    participant WAL as SQLite WAL cục bộ
    participant BE as Central Backend (Timeline Engine)
    participant DB as PostgreSQL 16
    participant Web as Web Portal (HR/Admin)

    Emp->>Kiosk: Căn chỉnh khuôn mặt (hoặc nhập mã PIN 6 số)
    Kiosk->>Kiosk: Kiểm tra Offline Cache TTL & Cooldown RAM 120s
    alt Mạng Trực tuyến
        Kiosk->>BE: POST /api/v1/kiosk/punch hoặc /verify-pin (hỗ trợ PIN xuyên Site)
        BE->>BE: Kiểm tra Clock Skew (<= +2p), Argon2id ngoài giao dịch DB, tiền kiểm nhanh Caffeine
        BE->>DB: Khóa pg_advisory_xact_lock(user_id) + kiểm tra Cooldown 120s trên attendance_logs & Kỳ lương OPEN (FOR SHARE)
        BE->>BE: Ghép cặp Shift Pairing Window & Đánh giá ca (Holiday/Leave/Overnight)
        BE->>DB: INSERT attendance_logs (lưu bất biến site_timezone, work_date, capture_source) -> commit -> cập nhật Caffeine
        BE-->>Kiosk: 200 OK (PunchResult)
        BE->>Web: STOMP /topic/live-attendance (<= 200 ms)
    else Mạng Ngoại tuyến (trong Offline Cache TTL)
        Kiosk->>Kiosk: Đối khớp RAM Gallery (Face) hoặc xác thực Device-Bound PIN Vault (5 lần sai -> khóa 15p)
        Kiosk->>WAL: INSERT offline_punches (PENDING, idempotency_key, site_timezone, offline_pin_verified)
        Kiosk-->>Emp: Hiển thị thẻ xác nhận ngoại tuyến (RPO = 0)
        loop Mỗi 10s khi phục hồi mạng (Exponential Backoff)
            WAL->>BE: POST /api/v1/kiosk/sync-batch (<= 50 bản ghi, header Idempotency-Key)
            BE->>BE: Hậu kiểm trạng thái tài khoản, mốc đổi PIN & cửa sổ khóa [pin_locked_at, pin_locked_until] (nếu PIN ngoại tuyến)
            BE->>BE: Tái đánh giá chuỗi thời gian (Timeline Re-evaluation) + Cooldown 120s trên DB dưới khóa user_id
            BE->>DB: Lưu bản ghi hợp lệ (ON CONFLICT DO NOTHING) + Tạo offline_sync_conflicts cho bản ghi lỗi vĩnh viễn
            BE-->>WAL: Trả về syncedLocalIds & failedLocalIds
            WAL->>WAL: syncedLocalIds -> SYNCED (dọn sau 20d) | failedLocalIds -> FAILED_DLQ
        end
    end
```

- **Khóa tuần tự theo nhân viên (`Per-Employee Serialization`), Cooldown có Thẩm quyền & Tránh Deadlock Pool:** Mọi thao tác ghi hoặc tái đánh giá `attendance_logs` trong `TimelineEngine` (`punch`, `sync-batch`, phê duyệt `ExcuseRequest`, sửa thủ công, giải tỏa `OfflineSyncConflict` dạng `RESOLVED_MANUAL`) và `IncompleteSweepScheduler` đều lấy khóa tư vấn giao dịch PostgreSQL (`pg_advisory_xact_lock` theo `user_id`) nhằm triệt tiêu tranh chấp (Lost Update) dưới Java 21 Virtual Threads. Bên trong `TimelineEngine` dưới khóa `pg_advisory_xact_lock(user_id)`, quy tắc cooldown `120 s` được thực thi **có thẩm quyền trực tiếp trên `attendance_logs`** (`ABS(punch_timestamp - existing.punch_timestamp) < 120s`) cho cả `punch` lẫn `sync-batch`; bộ đệm Caffeine chỉ đóng vai trò tiền kiểm nhanh (fast-path pre-check) và chỉ được cập nhật *sau khi* giao dịch commit thành công. Riêng `sync-batch` bắt buộc dùng **bộ điều phối phi giao dịch (non-transactional orchestrator)** (tránh khóa chết pool `REQUIRES_NEW` trên HikariCP `maximum-pool-size: 20`), nhóm bản ghi theo `user_id` (sắp xếp `user_id ASC`) và xử lý từng `user_id` trong một giao dịch độc lập riêng biệt (mỗi giao dịch giữ đúng 1 khóa `pg_advisory_xact_lock(user_id)`), đồng thời bảo đảm `Argon2id` luôn chạy **ngoài mọi giao dịch DB**.
- **Quét quá hạn `INCOMPLETE` chủ động:** Bên cạnh việc đánh dấu `INCOMPLETE` khi phát sinh `CHECK_IN` mới vượt `max_pairing_window_hours`, tác vụ định kỳ `IncompleteSweepScheduler` chạy mỗi giờ quét các lượt `CHECK_IN` chưa ghép cặp đã vượt `max_pairing_window_hours` (dưới khóa `pg_advisory_xact_lock` và **bỏ qua các kỳ lương đang `LOCKED`**) để chủ động chuyển trạng thái `INCOMPLETE` (xử lý triệt để trường hợp quên `CHECK_OUT` trước cuối tuần/nghỉ phép/nghỉ việc).
- **Giải tỏa `OfflineSyncConflict` (DLQ) & Đồng bộ ngược `resolvedLocalIds`:** Bản ghi lỗi vĩnh viễn (kỳ lương `LOCKED`, sai lệch thời gian, tài khoản `TERMINATED`, hoặc lượt PIN ngoại tuyến không vượt hậu kiểm) được ghi vào `offline_sync_conflicts` (`OPEN`). `ADMIN` xử lý nguyên nhân kỹ thuật hoặc mở khóa kỳ lương nếu cần; `HR_MANAGER` (hoặc `ADMIN` trong kịch bản dự phòng bắt buộc gắn cờ kiểm toán `is_fallback_override = true`) quyết định `RESOLVED_MANUAL` (lấy khóa `pg_advisory_xact_lock(user_id)`, kích hoạt tạo/cập nhật `attendance_logs`, chạy `Timeline Re-evaluation` khi kỳ `OPEN` và bắt buộc ghi `AttendanceModificationHistory`) hoặc `DISMISSED`. Mọi quyết định giải tỏa đều cưỡng chế `No Self-Approval` (`actorId != conflict.userId`, vi phạm trả `403 SELF_APPROVAL_FORBIDDEN`), ghi `AuditLog` và phát thông báo `OFFLINE_SYNC_CONFLICT_RESOLVED` tới nhân viên. Khi gọi `POST /api/v1/kiosk/ping` (mỗi `60 s`) và `GET /api/v1/kiosk/dlq-resolutions`, Kiosk gửi kèm con trỏ đơn điệu `dlqResolutionCursor` để danh sách `resolvedLocalIds` Backend trả về luôn có biên giới hạn và không thất thoát, giúp Kiosk dọn `FAILED_DLQ` và hạ `dlqCount` ngay cả khi bỏ lỡ sự kiện STOMP.

#### Flow B: Guided Multi-Pose Enrollment, Re-Enrollment, Site Transfer, and Reactivation

```mermaid
sequenceDiagram
    actor Emp as Nhân viên (mọi vai trò)
    participant Web as Web Portal (Self-Service)
    participant BE as Central Backend
    participant DB as PostgreSQL 16
    participant Kiosk as Cụm Kiosk theo Site

    Emp->>Web: Đọc 100% & ký Informed Consent (INITIAL_ENROLL hoặc RE_ENROLL)
    Web->>BE: POST /api/v1/employee/consent (Bearer JWT)
    BE->>DB: Tạo OTP 6 số (TTL 48h, chỉ mục otp_lookup_hash = HMAC-SHA256(SERVER_PIN_PEPPER, otp) + BCrypt)
    BE-->>Web: Trả mã OTP & đăng ký STOMP /user/queue/enrollment (gắn Principal đã xác thực)
    Emp->>Kiosk: Nhập OTP 6 số (20 lần sai/Kiosk -> 423 OTP_LOCKED 15p)
    Kiosk->>BE: POST /api/v1/kiosk/verify-otp (tra cứu O(1) qua otp_lookup_hash + BCrypt, không quét O(N)) -> sessionToken (TTL 15p)
    Kiosk->>Kiosk: Thu 3 góc mặt (FRONTAL, LEFT_TILT, RIGHT_TILT) đạt chất lượng & MiniFASNet liveness
    Kiosk->>BE: POST /api/v1/kiosk/enroll-face (3x Vector Float32 512D, Zero-Photo-Upload)
    BE->>BE: Mã hóa độc lập từng vector bằng AES-256-GCM (HKDF "fas-biometric-v1", IV 12B + Tag 16B + AAD)
    BE->>DB: Lưu 3 mẫu mới + Xóa cứng nguyên tử mẫu cũ (nếu RE_ENROLL) + biometric_status = ENROLLED (ACID)
    BE->>Web: STOMP /user/queue/enrollment (EnrollmentSuccessEvent)
    BE->>Kiosk: STOMP /topic/kiosk-gallery/{siteId} [độc quyền ROLE_KIOSK] (cho site_id và mọi allowed_site_ids)
```

- **Đồng bộ Chuyển Cơ sở, Mở khóa Tài khoản & Tách kênh PIN Unicast:**
  - Khi `HR_MANAGER`/`ADMIN` thay đổi `User.site_id` hoặc `allowed_site_ids`, Backend tự động phát `DELETE_VECTOR` cùng tín hiệu nhẹ `PIN_VERIFIER_INVALIDATED (userId)` (cả hai đều gắn mốc từ `kiosk_sync_watermark_seq`) tới `/topic/kiosk-gallery/{oldSiteId}` (**chỉ `ROLE_KIOSK` thuộc đúng `siteId`**, không bao giờ phát tới trình duyệt) và phát `UPSERT_VECTOR` cùng tín hiệu `PIN_VERIFIER_SYNC_REQUIRED` tới `/topic/kiosk-gallery/{newSiteId}`. **Tuyệt đối không phát tán hash PIN qua topic STOMP chung**; thay vào đó từng Kiosk tự kéo bộ xác thực PIN gắn khóa riêng của mình qua HTTPS unicast (`GET /api/v1/kiosk/pin-verifiers` xác thực `X-Kiosk-Id`/`X-Kiosk-Secret`), Backend tính `device-bound keyed hash` theo bí mật riêng của đúng Kiosk đó.
  - Khi chuyển `ACTIVE -> SUSPENDED` hoặc `TERMINATED`, toàn bộ `BiometricTemplate` bị đặt `is_active = false` và phát `DELETE_VECTOR` + `PIN_VERIFIER_INVALIDATED` (kèm mốc `kiosk_sync_watermark_seq`) tới mọi `Site` liên quan. Khi mở khóa `SUSPENDED -> ACTIVE`, nếu `biometric_status == ENROLLED`, Backend tự động kích hoạt lại bộ 3 mẫu gần nhất và phát `UPSERT_VECTOR` xuống các Kiosk của `site_id`/`allowed_site_ids`. Riêng khi `RE_ENROLL` thành công tại `enroll-face`, các mẫu sinh trắc học cũ bị thay thế được **xóa cứng nguyên tử** ngay trong cùng giao dịch ACID.
  - Edge Kiosk đối soát toàn phần gallery (`GET /api/v1/kiosk/gallery`) và bộ PIN verifier gắn thiết bị (`GET /api/v1/kiosk/pin-verifiers`) khi khởi động, khi phục hồi kết nối và định kỳ mỗi `20 phút`. Backend bắt buộc dùng **`PostgreSQL BIGINT SEQUENCE` (`kiosk_sync_watermark_seq`)** làm mốc tuần tự thu hồi đơn điệu bền vững (persistent monotonic revocation watermark), trả về trong **cả hai** phản hồi `/api/v1/kiosk/gallery` và `/api/v1/kiosk/pin-verifiers` đồng thời gắn kèm **cả hai** sự kiện STOMP `DELETE_VECTOR` và `PIN_VERIFIER_INVALIDATED`, bảo đảm phản hồi HTTP đang bay không bao giờ ghi đè sự kiện thu hồi mới hơn từ STOMP.

#### Flow C: Kiosk Heartbeat, Site Status, Anti-Rollback Clock, and Offline Cache TTL

1. Mỗi `60 s`, Edge Kiosk gửi `POST /api/v1/kiosk/ping` kèm `X-Kiosk-Id`, `X-Kiosk-Secret` và con trỏ đơn điệu `dlqResolutionCursor` để đối soát DLQ có biên và không thất thoát (thăm dò kết nối `/api/v1/kiosk/health` mỗi `10 s`; đồng bộ bổ sung qua `GET /api/v1/kiosk/dlq-resolutions` cũng truyền `dlqResolutionCursor`).
2. Backend cập nhật `kiosks.last_ping_at`, trả về cấu hình `offline_cache_ttl_hours`, mốc thời gian máy chủ hiện hành và danh sách `resolvedLocalIds` (giới hạn theo con trỏ đơn điệu `dlqResolutionCursor` của Kiosk), đồng thời phát `KioskStatusEvent` (`kioskId`, `siteId`, `status` chuẩn hóa thuộc `ACTIVE_ONLINE` / `ACTIVE_OFFLINE` / `INACTIVE`, `lastPingAt`) lên `/topic/kiosk-status` (chỉ `ROLE_ADMIN`). Trạm đang kích hoạt mất tín hiệu `> 5 phút` chuyển sang `ACTIVE_OFFLINE`; trạm bị vô hiệu hóa (`is_active = false`) mang trạng thái `INACTIVE`.
3. Phía Kiosk ghi nhận mốc kết nối thành công gần nhất và cập nhật đơn điệu mỗi phút `last_seen_utc_epoch = max(last_seen_utc_epoch, current_utc)` vào SQLite WAL để **chống tua ngược đồng hồ OS/BIOS**: nếu khi khởi động hoặc vận hành phát hiện `current_utc < last_seen_utc_epoch - 60s`, hoặc thời gian mất liên lạc liên tục vượt `offline_cache_ttl_hours` (mặc định `24 giờ`), Kiosk lập tức xóa RAM Gallery và khóa xác thực PIN ngoại tuyến theo **trạng thái cục bộ tại Kiosk `OFFLINE_CACHE_EXPIRED`** (không phải mã lỗi HTTP `409` từ Backend) cho tới khi kết nối lại và đồng bộ thời gian với Backend.

#### Flow D: Retention Purge (20d/7d), Independent DPO DSR, and 72h SLA Alerts

1. `ComplianceRetentionScheduler` chạy **hằng giờ (`cron: 0 0 * * * ?`)** (bảo đảm không bao giờ vượt quá trần luật định `7 ngày` của `ConsentWithdrawal`), quét theo lô `100` bản ghi các nhân viên `TERMINATED` (`terminated_date <= current_date - 20 days`) và các `ConsentWithdrawal` chưa xử lý (`biometric_disposal_due_at <= now`, giới hạn phạm vi xóa cứng chỉ áp dụng cho mẫu thỏa **`is_active = false AND created_at <= withdrawn_at`** để không xóa nhầm mẫu mới nếu nhân viên đăng ký lại sau đó), xóa cứng vĩnh viễn `biometric_templates` trong giao dịch ACID, cập nhật `processed_at` và ghi `AuditLog` (`DELETE_BIOMETRIC_DATA`).
2. Khi nhân viên tạo `DataSubjectRequest` (`ACCESS`, `CORRECTION`, `ERASURE`), Backend tự động tính `due_at` (`72 giờ` làm việc); tác vụ `DsrSlaScheduler` quét định kỳ phát thông báo `DSR_SLA_WARNING` tới `DPO` khi yêu cầu sắp đến hạn hoặc quá hạn.
3. Chỉ tài khoản có `ROLE_DPO` được phép chuyển trạng thái DSR (`RECEIVED -> IN_PROGRESS -> FULFILLED / REJECTED`) và được cấp quyền **chỉ đọc** lát cắt `AuditLog` tuân thủ (`CONSENT_*`, `DELETE_BIOMETRIC_DATA`, `DSR_*`, `BIOMETRIC_*`); với `DSR: ERASURE` khi chuyển sang `FULFILLED`, Backend kích hoạt **xóa cứng nguyên tử tức thì** toàn bộ `biometric_templates` và ghi nhận rút chấp thuận, đồng thời bảo lưu chứng từ công/lương và `AuditLog` kèm căn cứ pháp lý bắt buộc trong `review_note`.

#### Flow E: Payroll Period Lock, Excuse/Leave Protection, and Safe Excel Export

1. `HR_MANAGER` hoặc `ADMIN` khóa `PayrollPeriod` (`OPEN -> LOCKED`, `FR-17`) bằng khóa bản ghi **`SELECT ... FROM payroll_periods ... FOR UPDATE`** (áp dụng cho cả khóa và mở khóa), trong khi mọi giao dịch ghi công, duyệt giải trình, nghỉ phép, ngày lễ và phân ca đều lấy **`SELECT ... FROM payroll_periods ... FOR SHARE`** nhằm loại bỏ hoàn toàn điều kiện tranh chấp khóa kỳ lương (lock race). Ngay dưới khóa `FOR UPDATE`, Backend bắt buộc đếm 3 nhóm tồn đọng thuộc kỳ lương đó: `ExcuseRequest` trạng thái `PENDING`, `AttendanceLog` trạng thái `INCOMPLETE` và `OfflineSyncConflict` trạng thái `OPEN`. Nếu bất kỳ nhóm nào `> 0`, Backend từ chối khóa bằng `HTTP 409 PAYROLL_PERIOD_UNRESOLVED_ITEMS` kèm payload chi tiết `{pendingExcuses, incompleteLogs, openConflicts}`. Chỉ khi cả 3 bộ đếm đều bằng `0`, kỳ lương mới chuyển sang `LOCKED`, lập tức chặn mọi chấm công mới/đồng bộ, nộp/duyệt/từ chối `ExcuseRequest`, điều chỉnh thủ công và tạo/sửa/hủy `LeaveRecord` trong kỳ (`HTTP 409 PERIOD_LOCKED`), đồng thời phát thông báo `PAYROLL_PERIOD_LOCKED`.
2. Khi duyệt `ExcuseRequest` (`ADJUST_PUNCH` cập nhật bản ghi hiện có; `MISSING_PUNCH` tạo mới `AttendanceLog` với `kiosk_id = null`, `capture_source = EXCUSE_APPROVED`, `FR-15`) hoặc điều chỉnh thủ công (`HR_MANUAL`, `FR-16`), Backend cưỡng chế `actor != target_user` (`No Self-Approval`), gọi `TimelineEngine` tái đánh giá toàn bộ chuỗi ngày công, ghi `AttendanceModificationHistory` bất biến và `AuditLog` (gắn `is_fallback_override = true` nếu `actor` là `ADMIN`).
3. Chỉ `ADMIN` mở khóa kỳ `LOCKED` kèm `unlock_reason` bắt buộc và `AuditLog`. Xuất báo cáo `.xlsx` (`FR-18`, Apache POI, `<= 5,000` dòng) bao gồm cơ sở, phòng ban, `capture_source`, `late_minutes`, `overtime_minutes` và làm sạch chống CWE-1236.

#### Flow F: Bulk Employee Import, First-Run Admin Bootstrap, and Self-Service Password Reset

1. **Khởi tạo `ADMIN` lần đầu (`FR-22`):** Khi khởi động `fas-backend`, trình seed nội bộ lấy khóa tư vấn DB (`pg_advisory_xact_lock`) kiểm tra `COUNT(users) == 0`; nếu đúng, tạo duy nhất 1 tài khoản `ADMIN` (`ACTIVE`) từ biến môi trường (`BOOTSTRAP_ADMIN_EMAIL`, `BOOTSTRAP_ADMIN_PASSWORD`, `BOOTSTRAP_ADMIN_FULL_NAME`), băm mật khẩu bằng `BCrypt`, ghi `AuditLog` (`BOOTSTRAP_ADMIN_CREATED`) và không phơi bày API khởi tạo công khai trên mạng.
2. **Nhập hàng loạt nhân sự `.xlsx`/`.csv` (`FR-22`):** `HR_MANAGER` hoặc `ADMIN` tải tệp mẫu qua `GET /api/v1/admin/employees/import/template` (`.xlsx`/`.csv`) và tải tệp dữ liệu lên `POST /api/v1/admin/employees/import` (`<= 5 MB`, `<= 1,000` dòng, tắt XXE và giới hạn tỷ lệ giải nén chống zip-bomb). Backend chạy 2 pha tách biệt:
   - *Pha 1 (Ngoài giao dịch DB):* Giải mã tệp, kiểm tra định dạng từng dòng (`employeeCode`, `fullName`, `email`, `siteCode`, `departmentCode`, `role`), kiểm tra trùng lặp nội bộ trong file và so chiếu mã `Site`/`Department`/email hiện có trong DB; nếu `actor` là `HR_MANAGER` và có bất kỳ dòng nào có `role != EMPLOYEE`, từ chối toàn bộ file bằng `403 SOD_VIOLATION` kèm `AuditLog`. Nếu có bất kỳ lỗi dữ liệu nào, trả `400 VALIDATION_FAILED` kèm danh sách `rowErrors[]` (số dòng, cột, lý do) và không ghi bản ghi nào.
   - *Pha 2 (Một giao dịch ACID all-or-nothing):* Chèn lô toàn bộ `users` với `password_hash = NULL` (chưa kích hoạt mật khẩu — loại bỏ hoàn toàn nghẽn `1,000` lần băm `BCrypt` và mật khẩu mặc định yếu) cùng `AuditLog` (`BULK_IMPORT_EMPLOYEES`). Nhân viên mới tự kích hoạt mật khẩu qua luồng `FR-23`.
3. **Tự đặt lại mật khẩu / Kích hoạt tài khoản qua Email Nội bộ (`FR-23`):**
   - Người dùng gửi `POST /api/v1/auth/forgot-password` (công khai). Backend kiểm tra giới hạn tốc độ (`5 yêu cầu/giờ` theo email chuẩn hóa lowercase và theo IP trong Caffeine; vượt ngưỡng trả `429 RATE_LIMITED`). Nếu email thuộc tài khoản `ACTIVE`, Backend sinh token ngẫu nhiên `32 byte` (`Base64URL`), lưu `token_hash = HMAC-SHA256(SERVER_PIN_PEPPER, rawToken)` vào `password_reset_tokens` (TTL `15 phút`, `used_at = NULL`, vô hiệu hóa mọi token chưa dùng trước đó của cùng `user_id`) và đẩy tác vụ gửi email chứa liên kết đặt lại mật khẩu chạy **bất đồng bộ trên Java 21 Virtual Thread** (SMTP TLS timeout `<= 5 s`). Endpoint luôn trả `202 Accepted` trung tính với thời gian hằng số bất kể email có tồn tại hay không (chống enumeration và timing side-channel).
   - Người dùng gửi `POST /api/v1/auth/reset-password` kèm `token` và `newPassword` (đạt chính sách độ mạnh mật khẩu). Backend tính `token_hash`, tra cứu O(1) theo chỉ mục duy nhất trong giao dịch ACID (khóa dòng `FOR UPDATE`), kiểm tra `used_at IS NULL AND expires_at > now` (sai/hết hạn trả `400 RESET_TOKEN_INVALID_OR_EXPIRED`), cập nhật `password_hash` (`BCrypt` tính ngoài giao dịch DB), đánh dấu `used_at = now`, tăng `user.token_version`, thu hồi toàn bộ `refresh_tokens`, ngắt cưỡng bức mọi phiên STOMP của `userId` trong `<= 1 giây` và ghi `AuditLog` (`PASSWORD_RESET_COMPLETED`).

---

## Deployment View

### Infrastructure and Container Topology

Nền tảng máy chủ đóng gói container qua Docker Compose trên mạng cầu nối cô lập (`fas-net`), phía trước đặt lớp Reverse Proxy chấm dứt TLS 1.2/1.3; các Edge Kiosk triển khai ứng dụng desktop nguyên bản tại từng cơ sở (`Site`):

| Container / Nút mạng | Vai trò | Cổng / Phơi bày | Sức khỏe, Sizing, Backup & Lưu trữ |
| :--- | :--- | :--- | :--- |
| **`fas-postgres`** | PostgreSQL 16 LTS | `5432` (nội bộ `fas-net`) | Kiểm tra `pg_isready`; volume bền vững `pgdata`; kích hoạt **WAL archiving liên tục (`archive_timeout = 600s` đẩy tới đích lưu trữ ngoài máy chủ/object storage) + `pg_basebackup` hằng ngày** (mục tiêu PITR `RPO <= 15 phút`, `RTO <= 60 phút`); HikariCP pool `maximum-pool-size: 20`, `minimum-idle: 10` đáp ứng đỉnh `>= 50 req/s` và `10` Kiosk đồng bộ đồng thời. |
| **`fas-backend`** | Spring Boot 3.4+ (Java 21 Virtual Threads) | `8080` (`SERVER_PORT`) | Kiểm tra `/actuator/health` (graceful shutdown `30 s`); phụ thuộc `fas-postgres` healthy; biến môi trường bảo mật (`ENCRYPTION_MASTER_KEY`, `SERVER_PIN_PEPPER`, `JWT_SECRET`, `DB_PASSWORD`); duy trì sổ đăng ký phiên STOMP (`userId`/`kioskId`) và bộ đệm thu hồi `token_version` trong Caffeine để ngắt phiên cưỡng bức tức thì. |
| **`fas-web`** | Nginx TLS Reverse Proxy & React SPA | `443` (`HTTPS`/`WSS`), chuyển hướng `80 -> 443` | Kiểm tra `/healthz`; chấm dứt TLS 1.2/1.3; proxy `/api/`, `/ws` và `/ws-attendance` (header `Upgrade` WebSocket, timeout `3600 s`) tới `fas-backend`. |
| **Edge Kiosk (theo `Site`)** | Desktop Python 3.11+ / PySide6 | Kết nối ra ngoài `HTTPS` + `WSS` (từ chối plaintext ngoài `localhost`) | `kiosk_local.db` (SQLite WAL) + kho xác thực PIN mã hóa gắn thiết bị (OS Keyring/TPM); thăm dò `/kiosk/health` mỗi `10 s`, gửi `ping` mỗi `60 s`, đối soát `Site` mỗi `20 phút`, tự khóa cache khi quá `offline_cache_ttl_hours`. |

### Data Lifecycle

| Tầng Lưu trữ | Loại Dữ liệu | Thời hạn / TTL | Cơ chế Dọn dẹp & Tiêu hủy |
| :--- | :--- | :--- | :--- |
| **Edge RAM (Kiosk)** | Khung hình camera thô (`1280x720`) | `0 s` | Giải phóng ngay sau mỗi khung hình suy luận; cấm ghi đĩa hoặc truyền mạng. |
| **Edge RAM (Kiosk)** | Ma trận Gallery `Site` (`Float32 3N x 512`) & Cooldown | Giới hạn bởi `offline_cache_ttl_hours` (mặc định `24h`) / Cooldown `120 s` | Cập nhật nóng qua `/topic/kiosk-gallery/{siteId}`; đối soát mỗi `20 phút`; tự xóa sạch khi quá TTL ngoại tuyến. |
| **Edge Encrypted Vault** | Bộ xác thực PIN ngoại tuyến (device-bound keyed hash) | Giới hạn bởi `offline_cache_ttl_hours` | Mã hóa gắn khóa thiết bị; tự vô hiệu hóa khi vượt TTL ngoại tuyến; xóa/cập nhật khi đối soát `Site`. |
| **Edge SQLite WAL** | Hàng đợi `PENDING`, `SYNCED`, `FAILED_DLQ` & `pin_lockout_state` | `PENDING`: tới khi sync; `SYNCED`: `20 ngày`; `FAILED_DLQ`: tới khi Backend báo đã giải tỏa; `pin_lockout_state`: `15 phút` | Dọn `SYNCED > 20 ngày` mỗi `24 giờ`; gỡ `FAILED_DLQ` khi nhận trạng thái `RESOLVED_MANUAL`/`DISMISSED`. |
| **Central PostgreSQL** | `biometric_templates` (`BYTEA` AES-256-GCM + AAD + `key_version`) | Tối đa `20 ngày` sau `TERMINATED` hoặc `7 ngày` sau `ConsentWithdrawal` | `ComplianceRetentionScheduler` chạy **hằng giờ (`cron: 0 0 * * * ?`)** xóa cứng lô `100` bản ghi (với `ConsentWithdrawal` chỉ xóa `is_active = false AND created_at <= withdrawn_at`) và ghi `AuditLog`; xóa cứng nguyên tử mẫu cũ khi `RE_ENROLL` hoặc khi `DSR: ERASURE` đạt `FULFILLED`. |
| **Central PostgreSQL** | `enrollment_sessions` (OTP băm BCrypt + chỉ mục O(1) + bằng chứng Consent) | OTP `48 giờ`; `sessionToken` `15 phút` | Đánh dấu `is_used = true`; giữ siêu dữ liệu bằng chứng `Informed Consent` phục vụ kiểm tra DPO. |
| **Central PostgreSQL** | `attendance_logs`, `attendance_modification_history`, `excuse_requests`, `leave_records`, `offline_sync_conflicts` | Tối thiểu `3 năm` | Bảo toàn chứng từ lao động; `attendance_modification_history` chỉ thêm (append-only); hỗ trợ chuyển lưu trữ lạnh theo năm. |
| **Central PostgreSQL** | `audit_logs` (`JSONB` trước/sau) | Tối thiểu `5 năm` (lưu trữ lạnh định kỳ theo năm) | Bất biến (append-only); không có API sửa/xóa. |
| **Central PostgreSQL** | `password_reset_tokens` (`token_hash` `HMAC-SHA256`, dùng 1 lần) | TTL `15 phút` | Đánh dấu `used_at` ngay khi dùng hoặc vô hiệu hóa khi cấp token mới; dọn định kỳ các bản ghi hết hạn/đã dùng quá `24 giờ`. |
| **Central PostgreSQL & Browser RAM** | JWT Access Token, `refresh_tokens` & STOMP Session Registry | JWT (RAM trình duyệt): `15 phút`; Refresh Token (Web Portal qua cookie `HttpOnly; Secure; SameSite=Strict`, DB lưu băm): `7 ngày` | Xoay vòng khi làm mới (client API phi trình duyệt có thể truyền `refreshToken` trong JSON body); kiểm tra `user.token_version` / bộ đệm thu hồi Caffeine trên mọi yêu cầu đã xác thực; ngắt kết nối cưỡng bức phiên STOMP (`userId`/`kioskId`) trong `<= 1 giây` khi `SESSION_REVOKED`, đặt lại mật khẩu (`FR-23`), đổi vai trò, vô hiệu hóa Kiosk (`is_active = false`) hoặc xoay vòng `X-Kiosk-Secret`. |
| **Backend Caffeine Cache** | Fast-path Cooldown `120 s`, Revocation/`token_version` Cache, Kiosk Secret Auth Cache `(kioskId, SHA-256(secret))` & Stats Cache `30 s` | `120 s` / đồng bộ tức thì / `5 phút` / `30 s` | Cooldown chỉ làm tiền kiểm nhanh (cập nhật sau khi commit DB; kiểm tra thẩm quyền nằm ở PostgreSQL); vô hiệu hóa tức thì `token_version` khi thu hồi phiên; **Kiosk Secret Auth Cache** lưu kết quả đã kiểm định `BCrypt` theo khóa `(kioskId, SHA-256(secret))` (TTL `5 phút`, vô hiệu hóa tức thì khi xoay vòng `X-Kiosk-Secret` hoặc đặt `is_active = false`) để tránh chạy `BCrypt` trên từng yêu cầu Kiosk ở tải đỉnh `>= 50 req/s`; xóa Stats Cache khi duyệt giải trình hoặc sửa công. |

---

## Cross-cutting Concepts

### Conventions

- **Đặt tên (Naming):** Bảng và cột cơ sở dữ liệu dùng `snake_case` (`attendance_logs`, `offline_sync_conflicts`, `site_timezone`); tài nguyên REST dùng danh từ số nhiều dạng `kebab-case` dưới `/api/v1/...` (`/sites`, `/departments`, `/holidays`, `/leave-records`, `/offline-sync-conflicts`, `/payroll-periods`, `/audit-logs`, `/consent-withdrawals`); thuộc tính JSON API và thông điệp STOMP dùng `camelCase`; enum và mã lỗi dùng `UPPER_SNAKE_CASE`.
- **Định dạng Dữ liệu (Data Formats):** Dấu thời gian dùng ISO 8601 kèm offset múi giờ của cơ sở (mặc định `+07:00`); lưu kèm `site_timezone` (chuẩn IANA, ví dụ `Asia/Ho_Chi_Minh`) trên `attendance_logs`; vector 512D truyền ở dạng `Float32` chuẩn hóa L2 và lưu trữ `BYTEA` sau mã hóa AES-256-GCM (`2,048` byte plaintext -> `2,064` byte ciphertext kèm tag 16B); khóa lũy đẳng dùng UUIDv4 (đơn) và UUIDv5 (lô); báo cáo xuất định dạng `.xlsx`.
- **Mô hình Lỗi (Error Model RFC 9457):** Mọi phản hồi lỗi 4xx/5xx tuân thủ chuẩn `application/problem+json` gồm `type`, `title`, `status`, `detail`, `instance`, mã lỗi máy đọc được `code` (`COOLDOWN_ACTIVE` `409`, `PERIOD_LOCKED` `409`, `PAYROLL_PERIOD_UNRESOLVED_ITEMS` `409`, `SELF_APPROVAL_FORBIDDEN` `403`, `SOD_VIOLATION` `403`, `PIN_LOCKED` `423`, `OTP_LOCKED` `423`, `RATE_LIMITED` `429`, `RESET_TOKEN_INVALID_OR_EXPIRED` `400`, `KIOSK_UNAUTHORIZED` `401`, `VALIDATION_FAILED` `400`), `timestamp` và `invalidParams`. Lưu ý `OFFLINE_CACHE_EXPIRED` là **trạng thái cục bộ tại Edge Kiosk** (không phải mã lỗi HTTP `409` của Backend).
- **Quản lý Phiên bản (Versioning):** API REST gắn tiền tố phiên bản rõ ràng `/api/v1` theo chuẩn OpenAPI; giao tiếp thời gian thực chuẩn hóa trên STOMP 1.2 qua WebSocket; tiến hóa lược đồ quan hệ quản lý tuần tự bằng các bản di trú Flyway bất biến.
- **Phân trang (Pagination):** Các điểm cuối danh sách nhận `page` (bắt đầu từ `0`), `size` (mặc định `20`, giới hạn `1..100`) và `sort` (`property(,asc|desc)`), trả về cấu trúc `PageResponse` (`content`, `page`, `size`, `totalElements`, `totalPages`, `first`, `last`). Ngoại lệ có chủ đích cho các danh mục dữ liệu chủ quy mô nhỏ (`/admin/sites`, `/admin/departments`, `/admin/shifts`, `/admin/holidays`, `/admin/payroll-periods`, `/admin/kiosks`, `/admin/attendance/{id}/history`) trả về mảng JSON phẳng thay vì bọc `PageResponse`.

### Resiliency

- **Thời gian chờ & Điều phối Pool (Timeouts & Pool Isolation):** Kiosk đặt HTTP timeout `3.0 s` cho chấm công đơn để chuyển sang chế độ ngoại tuyến trong `<= 3.0 s` không gây ùn tắc giờ cao điểm, và `10.0 s`–`15.0 s` cho `sync-batch` (mục tiêu `p95 <= 250 ms` áp dụng cho chấm công trực tuyến/API ngay trong cơn bão `10` Kiosk đồng bộ đồng thời). Bộ điều phối `sync-batch` chạy **phi giao dịch (non-transactional)** trước khi tách từng `user_id` vào giao dịch riêng (triệt tiêu khóa chết pool `REQUIRES_NEW` trên HikariCP `maximum-pool-size: 20`), `Argon2id` và `BCrypt` luôn chạy **ngoài mọi giao dịch DB**, kết quả xác thực `X-Kiosk-Secret` (`BCrypt`) được đệm trong Caffeine theo khóa `(kioskId, SHA-256(secret))` (TTL `5 phút`, xóa tức thì khi xoay vòng bí mật hoặc vô hiệu hóa Kiosk) để tránh nghẽn CPU ở `>= 50 req/s`, và gửi email SMTP (`FR-23`) chạy bất đồng bộ trên Java 21 Virtual Thread với timeout `<= 5.0 s`. Nginx đặt WebSocket timeout `3600 s`; Backend graceful shutdown `30 s`.
- **Thử lại & Lùi lũy thừa (Retry & Backoff):** Đồng bộ lô ngoại tuyến chạy mỗi `10 s` (tối đa `50` bản ghi/lô) với lùi lũy thừa có nhiễu `min(10 * 2^min(fail, 5), 60) * U(0.8, 1.2)` khi lỗi mạng/`5xx`; STOMP client nối lại theo `min(2^min(attempt, 5), 30) * U(0.8, 1.2)`; camera USB tự mở lại sau `3.0 s` khi gặp `10` lần đọc lỗi liên tiếp.
- **Tính lũy đẳng & Cô lập Lỗi (Idempotency & DLQ):** Mọi lượt chấm công gắn `Idempotency-Key` (UUIDv4/UUIDv5). Backend thực thi cooldown `120 s` **có thẩm quyền trên `attendance_logs`** (`ABS(punch_timestamp - existing.punch_timestamp) < 120s`) trong `TimelineEngine` dưới khóa `pg_advisory_xact_lock(user_id)` cho cả `punch` lẫn `sync-batch` (Caffeine chỉ làm tiền kiểm nhanh và chỉ cập nhật *sau khi* commit giao dịch), kết hợp ràng buộc duy nhất `(user_id, punch_timestamp)` và chèn lô an toàn; lỗi nghiệp vụ vĩnh viễn đẩy vào `offline_sync_conflicts` (`OPEN`) để giải tỏa có kiểm toán thay vì làm tắc hàng đợi Kiosk.

### Security

- **Xác thực Web Portal, Thu hồi Phiên & Self-Service:** Access Token JWT (`HMAC-SHA256`, `JWT_SECRET >= 32 byte`, **TTL `15 phút`**) lưu hoàn toàn trong RAM trình duyệt (Zustand) và được xác thực `user.token_version` / bộ đệm thu hồi Caffeine trên **mọi yêu cầu đã xác thực**. Refresh Token băm một chiều trong DB (TTL `7 ngày`, xoay vòng và thu hồi tức thì) đối với Web Portal được lưu trữ và xoay vòng qua cookie `HttpOnly; Secure; SameSite=Strict` (ngăn đánh cắp qua XSS giữa các lần tải lại trang), trong khi các client API phi trình duyệt có thể truyền `refreshToken` trong thân yêu cầu JSON. Backend duy trì **sổ đăng ký phiên STOMP WebSocket đang hoạt động (`userId`/`kioskId`)** để ngắt kết nối cưỡng bức tức thì khi phát sinh `SESSION_REVOKED`, thay đổi vai trò, vô hiệu hóa Kiosk (`is_active = false`) hoặc xoay vòng `X-Kiosk-Secret`. Không gian `/api/v1/employee/**` mở cho **mọi vai trò đã xác thực** (`EMPLOYEE`, `HR_MANAGER`, `DPO`, `ADMIN`) với bộ lọc chủ sở hữu nghiêm ngặt theo `Principal` (`self`).
- **Thực thi RBAC, SoD & No Self-Approval tại Tầng Dịch vụ:**
  - `DPO`: Độc quyền ghi (`PATCH`) trên `/api/v1/dpo/data-requests/**` (chuyển `DSR: ERASURE -> FULFILLED` kích hoạt xóa cứng nguyên tử tức thì `biometric_templates`); truy cập toàn bộ cổng tuân thủ và quyền **chỉ đọc** lát cắt `AuditLog` tuân thủ (`CONSENT_*`, `DELETE_BIOMETRIC_DATA`, `DSR_*`, `BIOMETRIC_*`); bị chặn vận hành công/lương/Kiosk và `AuditLog` ngoài phạm vi tuân thủ.
  - `ADMIN`: Quản trị `Site`, `Kiosk`, RBAC (`/api/v1/admin/users/{id}/role`), mở khóa `PayrollPeriod`, tra cứu chỉ đọc toàn bộ `AuditLog` và xem chỉ đọc cổng tuân thủ (chặn mọi thao tác ghi DSR). Bất biến `ADMIN` cuối cùng chặn hạ cấp vai trò **lẫn** chuyển trạng thái `SUSPENDED`/`TERMINATED` đối với tài khoản `ADMIN` đang `ACTIVE` cuối cùng, đồng thời yêu cầu `actorId != targetUserId` (chặn tự hạ cấp/tự khóa). Khi `ADMIN` thực hiện duyệt giải trình/sửa công/nghỉ phép/giải tỏa `OfflineSyncConflict` (`RESOLVED_MANUAL`/`DISMISSED`) trong kịch bản dự phòng, bắt buộc tuân thủ `No Self-Approval` và gắn cờ `is_fallback_override = true` trong `AuditLog`.
  - `HR_MANAGER`: Vận hành nhân sự (`Department`, `site_id`/`allowed_site_ids`, đặt lại thông tin xác thực và chuyển `employment_status` **chỉ áp dụng cho `role == EMPLOYEE`** — mọi nỗ lực tác động lên `ADMIN`, `DPO` hoặc `HR_MANAGER` khác bị chặn `403 SOD_VIOLATION` kèm ghi `AuditLog`), `Shift`, `Holiday`, `LeaveRecord`, duyệt giải trình, sửa công, quyết định nghiệp vụ `OfflineSyncConflict` (`RESOLVED_MANUAL`/`DISMISSED`), khóa kỳ lương và xuất `.xlsx`.
  - **No Self-Approval Guard:** Mọi thao tác duyệt `ExcuseRequest`, sửa `AttendanceLog` thủ công, ghi nhận `LeaveRecord` và giải tỏa `OfflineSyncConflict` (`RESOLVED_MANUAL`/`DISMISSED`) đều bị Backend chặn (`403 SELF_APPROVAL_FORBIDDEN`) nếu `actorId == targetUserId` (hoặc `actorId == conflict.userId`).
- **Xác thực Kiosk, Phân vùng STOMP, Tra cứu OTP & PIN Ngoại tuyến:** Kiosk xác thực bằng `X-Kiosk-Id` + `X-Kiosk-Secret` (`BCrypt`; kết quả kiểm định hợp lệ được đệm trong Caffeine theo khóa `(kioskId, SHA-256(secret))` với TTL `5 phút` và bị xóa tức thì khi xoay vòng `X-Kiosk-Secret` hoặc đặt `is_active = false`, nhằm tránh chạy `BCrypt` trên từng yêu cầu Kiosk ở tải đỉnh `>= 50 req/s` mà vẫn giữ thu hồi `<= 1 giây`). Bộ chặn STOMP kiểm tra quyền khi `SUBSCRIBE`: `/topic/live-attendance` (`ROLE_HR_MANAGER`, `ROLE_ADMIN`), `/topic/kiosk-gallery/{siteId}` (**độc quyền `ROLE_KIOSK`** thuộc đúng `siteId`, loại bỏ hoàn toàn `ROLE_ADMIN` để vector 512D bản rõ không bao giờ tới trình duyệt — chỉ truyền vector sinh trắc học và tín hiệu thu hồi/vô hiệu hóa, không truyền hash PIN), `/topic/kiosk-status` (`ROLE_ADMIN`), `/user/queue/enrollment` (ràng buộc theo `Principal` đã xác thực, tuyệt đối không dùng `{otp}` thô). Endpoint `POST /api/v1/kiosk/verify-otp` tra cứu O(1) theo chỉ mục `otp_lookup_hash` (`HMAC-SHA256(SERVER_PIN_PEPPER, otp)`) trước khi xác minh BCrypt (cấm quét O(N) BCrypt). Dữ liệu PIN trên `users` gồm `(user_pin_salt, pin_verifier_hash, encrypted_pin_kdf, pin_kdf_nonce, pin_key_version, pin_updated_at, pin_locked_at, pin_locked_until)` (không bao giờ lưu PIN bản rõ): Backend tính `base_kdf = Argon2id(PIN, user_pin_salt; m = 19 MiB, t = 2, p = 1, hashLen = 32 bytes)` **ngoài mọi giao dịch DB**, lưu `pin_verifier_hash = HMAC-SHA256(SERVER_PIN_PEPPER, base_kdf)` cho xác thực trực tuyến và `encrypted_pin_kdf = AES-256-GCM(key = HKDF(ENCRYPTION_MASTER_KEY, "fas-pin-kdf-v1"), nonce = pin_kdf_nonce [12B], plaintext = base_kdf, aad = user_id || "pin_kdf")` gắn `pin_key_version`. Khi Kiosk kéo `GET /api/v1/kiosk/pin-verifiers` qua HTTPS unicast, Backend dẫn xuất tức thời trong RAM `kiosk_device_key = HKDF-SHA256(ikm = X-Kiosk-Secret, salt = kiosk_id, info = "fas-offline-pin-v1")` (không lưu khóa bản rõ trong DB) rồi tính `kiosk_verifier = HMAC-SHA256(kiosk_device_key, base_kdf)` riêng cho từng thiết bị kèm mốc `verifierPinUpdatedAt` và watermark từ `kiosk_sync_watermark_seq`; Kiosk tự dẫn xuất cùng `kiosk_device_key` từ `X-Kiosk-Secret` trong OS Keyring/TPM, lưu kho mã hóa cục bộ, duy trì đơn điệu `last_seen_utc_epoch = max(last_seen_utc_epoch, current_utc)` chống tua ngược đồng hồ và gửi kèm `verifierPinUpdatedAt` khi đồng bộ để Backend hậu kiểm (`verifier_pin_updated_at < user.pin_updated_at` VÀ `punch_timestamp >= user.pin_updated_at`, hoặc `punch_timestamp` rơi vào cửa sổ khóa `[pin_locked_at, pin_locked_until]`, hoặc tài khoản bị khóa/nghỉ việc).
- **Mật mã Sinh trắc học & Chống Tiêm Công thức:** Tách khóa con từ `ENCRYPTION_MASTER_KEY` qua HKDF (`"fas-biometric-v1"` cho sinh trắc học và `"fas-pin-kdf-v1"` cho PIN KDF); mã hóa AES-256-GCM độc lập từng mẫu sinh trắc học kèm AAD (`user_id || pose_type`) và `key_version`; lọc công thức Excel chống CWE-1236; làm sạch XSS đầu ra trên Web Portal (DOMPurify).

### Observability

- **Truy vết Yêu cầu Xuyên phân hệ (`X-Request-Id` / `X-Correlation-Id` & MDC):** Web Portal và Edge Kiosk sinh (hoặc Nginx Reverse Proxy cấp phát nếu thiếu) header `X-Request-Id` / `X-Correlation-Id` (UUIDv4) trên mọi yêu cầu HTTP; Backend nạp vào `MDC` của log cấu trúc JSON, phản hồi lại trên header đáp ứng lẫn các phản hồi lỗi `ProblemDetails` gửi về Edge Kiosk/Web Portal, và lan truyền sang các tác vụ bất đồng bộ trên Java 21 Virtual Thread (như gửi SMTP `FR-23`) cũng như sự kiện STOMP liên quan để truy vết đầu-cuối xuyên suốt Reverse Proxy -> Backend MDC -> Kiosk/Web.
- **Nhật ký Kiểm toán Bất biến (`audit_logs`):** Tự động ghi tác nhân, hành động, thực thể, ảnh chụp `before_state`/`after_state` (`JSONB`), `ip_address` và cờ `is_fallback_override` cho toàn bộ thao tác bảo mật, nhân sự, nhập hàng loạt, đặt lại mật khẩu, công, kỳ lương, tuân thủ, Kiosk và giải tỏa DLQ.
- **Lịch sử Chỉnh sửa Công (`attendance_modification_history`):** Bảng chỉ thêm lưu đầy đủ thời gian/trạng thái trước – sau, người sửa và lý do bắt buộc.
- **Chỉ số Sức khỏe, SLA & Cảnh báo:** Backend phơi bày `/actuator/health`, `/actuator/info`, `/actuator/metrics` (theo dõi thông lượng chấm công/sync, số `offline_sync_conflicts` đang `OPEN`, số `INCOMPLETE` chưa giải trình, số DSR sắp quá hạn `72 giờ`, tỷ lệ gửi SMTP thành công/lỗi); `fas-web` phơi bày `/healthz`; Edge Kiosk báo cáo heartbeat `60 s`, `dlqCount`, trạng thái `Offline Cache TTL` và cảnh báo lệch đồng hồ `|drift| > 5.0 s`.

### Construction-Deferred Decisions

Các quyết định chi phí thay đổi thấp sau đây được chủ động giao cho giai đoạn xây dựng (không khóa cứng ở mức kiến trúc):
- Tổ chức gói (package) nội bộ chi tiết bên trong từng mô-đun Backend và cấu trúc thư mục component trong Web Portal.
- Chiến lược ánh xạ DTO nội bộ (thủ công hay bộ sinh mã) và lựa chọn thư viện đọc `.csv` cụ thể (miễn đáp ứng kiểm định `<= 1,000` dòng và phòng chống CWE-1236).
- Định dạng mẫu email HTML/plain-text gửi qua SMTP và định dạng trường log cấu trúc nội bộ ngoài các trường bắt buộc của `audit_logs`.

---

## Risks and Technical Debt

| Hạng mục | Thực trạng Thiết kế v1.0 | Rủi ro & Hệ quả Kỹ thuật | Hướng Giảm thiểu / Lộ trình |
| :--- | :--- | :--- | :--- |
| **1. Camera RGB đơn vs Cảm biến kép RGB-IR / WDR** | Kiosk dùng camera quang học RGB (`1280x720 @ 30 FPS`) kết hợp MiniFASNet thụ động làm mượt 3 khung hình. | Giảm độ chính xác dưới ngược sáng mạnh ngoài trời và giới hạn trước mặt nạ 3D/silicon tinh vi so với phần cứng RGB-IR chuyên dụng. | Kiểm soát vị trí lắp đặt trong nhà (`>= 150 lux`), duy trì PIN dự phòng và mở rộng mô-đun camera RGB-IR/WDR ở các cổng ánh sáng phức tạp. |
| **2. Dữ liệu sinh trắc học trên RAM Kiosk & Rủi ro xâm nhập vật lý** | Vector giải mã lưu trên RAM Kiosk để đối khớp `< 2 ms`, không lưu tệp rõ xuống đĩa; PIN ngoại tuyến dùng kho mã hóa gắn thiết bị + `Offline Cache TTL`. | Nếu thiết bị Kiosk bị chiếm quyền quản trị OS trong lúc đang chạy, kẻ tấn công có thể đọc bộ nhớ tiến trình RAM. | Khóa cứng OS chế độ kiosk, tắt swap/core-dump, phân vùng mẫu theo `Site`, áp dụng `Offline Cache TTL` và xoay vòng/vô hiệu hóa khóa Kiosk tức thì khi mất thiết bị. |
| **3. Modular Monolith đơn nút vs Cụm High Availability (HA)** | Một instance `fas-backend` (Caffeine cooldown nội bộ + STOMP simple broker) và một nút `fas-postgres` có WAL archiving/backup. | Tồn tại thời gian gián đoạn khi máy chủ gặp sự cố (phục hồi trong `RTO <= 60 phút`, được Kiosk hấp thụ ngoại tuyến); chưa mở rộng ngang nhiều nút Backend đồng thời. | Thiết kế sẵn ranh giới mô-đun sạch để khi vượt ngưỡng tải đơn nút có thể chuyển Cooldown sang Redis, dùng external STOMP broker và bật PostgreSQL Streaming Replication. |
| **4. Cửa sổ tranh chấp PIN ngoại tuyến khi mất mạng kéo dài** | Cho phép chấm công PIN ngoại tuyến trong `Offline Cache TTL` và hậu kiểm khi đồng bộ. | Nhân viên bị đổi PIN hoặc bị khóa tài khoản trong lúc Kiosk mất mạng vẫn có thể tạo lượt chấm cục bộ và chỉ bị tách vào `OfflineSyncConflict` khi có mạng lại. | Giới hạn chặt `offline_cache_ttl_hours` (mặc định `24 giờ`), gắn cảnh báo bảo mật trên `OfflineSyncConflict` và yêu cầu HR đối soát trước khi giải tỏa. |
| **5. Chấm dứt TLS & Quản trị Bí mật tại Lớp Biên** | Kiosk production bắt buộc `https://`/`wss://`; `ENCRYPTION_MASTER_KEY`, `SERVER_PIN_PEPPER` và `JWT_SECRET` nạp qua biến môi trường. | Cấu hình sai chứng chỉ TLS hoặc lộ biến môi trường trên máy chủ gây gián đoạn diện rộng hoặc rủi ro giải mã dữ liệu sinh trắc học/PIN. | Tự động hóa gia hạn chứng chỉ trên Nginx reverse proxy, tích hợp kho bí mật chuyên dụng (Secret Manager/Vault) và lập quy trình xoay vòng khóa ở giai đoạn tiếp theo. |
