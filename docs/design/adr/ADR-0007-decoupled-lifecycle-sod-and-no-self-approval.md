---
status: accepted
owner: System Architect
inputs:
  - prd
  - srs
  - architecture
---

# ADR-0007: Tách biệt Vòng đời Nhân sự/Sinh trắc học, Thực thi SoD & Chống Tự phê duyệt tại Lõi Dịch vụ

**Truy vết:** `PR-06`, `PR-08`, `PR-11`, `PR-12`, `PR-14`, `PR-16`, `FR-08`, `FR-09`, `FR-12`, `FR-15`, `FR-16`, `FR-19`, `FR-21`, `NFR-15`

## Context and Problem Statement

Trong thiết kế ban đầu, việc gộp trạng thái đồng thuận sinh trắc học vào `User.status` (`PENDING_CONSENT`), chặn các vai trò quản trị (`HR_MANAGER`, `ADMIN`, `DPO`) khỏi không gian tự phục vụ và trao toàn quyền vừa sửa công vừa xử lý DSR cho `ADMIN` đã tạo ra ba lỗ hổng nghiêm trọng:
1. Nhân viên từ chối sinh trắc học để dùng PIN bị kẹt trạng thái tài khoản, vi phạm nguyên tắc không phân biệt đối xử theo Luật 91/2025/QH15.
2. Nhân sự giữ vai trò `HR_MANAGER`, `ADMIN`, `DPO` không thể tự chấm công, xem lịch công hay gửi giải trình cá nhân trên chính tài khoản của mình.
3. Không có hàng rào kỹ thuật ngăn `HR_MANAGER`/`ADMIN` tự phê duyệt giải trình/sửa công/ghi nhận nghỉ phép cho chính mình, hoặc `ADMIN` ghi đè quyết định DSR độc lập của `DPO`.

## Considered Options

- **Phương án A — Giữ một enum trạng thái duy nhất và chỉ ẩn nút trên Web Portal:** Bị loại bỏ vì không tách được quyền từ chối sinh trắc học và dễ bị vượt qua nếu gọi trực tiếp REST API.
- **Phương án B — Yêu cầu mỗi quản trị viên dùng 2 tài khoản riêng (1 tài khoản nhân viên, 1 tài khoản quản trị):** Bị loại bỏ vì gây phức tạp quản lý danh tính, sai lệch ánh xạ `employee_code` và vẫn không cưỡng chế được `No Self-Approval` ở tầng dịch vụ.
- **Phương án C — Tách hai máy trạng thái độc lập + Self-Service mặc định + Cưỡng chế SoD & `No Self-Approval` tại tầng Backend Service (Được chọn):** Giải quyết triệt để cả tuân thủ pháp lý, trải nghiệm người dùng lẫn kiểm soát nội bộ.

## Decision Outcome

Áp dụng **Phương án C**:
1. **Hai máy trạng thái độc lập trên `User`:**
   - `employment_status` (`ACTIVE`, `SUSPENDED`, `TERMINATED`) điều khiển quyền làm việc và đăng nhập. Nhân viên mới khởi tạo ngay ở `ACTIVE` để có thể thiết lập và dùng PIN.
   - `biometric_status` (`NOT_CONSENTED`, `CONSENTED_PENDING_ENROLL`, `ENROLLED`, `WITHDRAWN`) điều khiển riêng vòng đời sinh trắc học.
2. **Self-Service cho mọi nhân sự:** Toàn bộ `/api/v1/employee/**` và không gian `/employee/*` mở cho mọi vai trò đã xác thực (`EMPLOYEE`, `HR_MANAGER`, `DPO`, `ADMIN`), luôn ràng buộc chặt theo chủ sở hữu `Principal` (`self`).
3. **Cưỡng chế SoD, Biên vai trò & `No Self-Approval` tại tầng Backend Service/Security (`NFR-15`):**
   - Mọi thao tác duyệt `ExcuseRequest`, sửa `AttendanceLog` thủ công, ghi nhận `LeaveRecord` và giải quyết **`OfflineSyncConflict` (`RESOLVED_MANUAL`/`DISMISSED`)** đều kiểm tra `actorId != targetUserId`; vi phạm trả `403 SELF_APPROVAL_FORBIDDEN` và ghi `AuditLog`. Khi `ADMIN` thực hiện các thao tác này trong kịch bản dự phòng (tránh bế tắc khi tổ chức chỉ có 1 HR vắng mặt), hệ thống bắt buộc gắn cờ `is_fallback_override = true` trong `AuditLog` để kiểm toán riêng biệt.
   - **Biên vai trò mục tiêu của `HR_MANAGER`:** `HR_MANAGER` chỉ được phép đặt lại thông tin xác thực (credential reset) và chuyển trạng thái `employment_status` cho tài khoản mục tiêu có **`role == EMPLOYEE`**; mọi thao tác nhắm tới vai trò khác trả `403 SOD_VIOLATION`.
   - **Bất biến quản trị viên cuối cùng (Last-Admin Invariant):** Chặn hạ vai trò cũng như chặn chuyển `employment_status` sang **`SUSPENDED`/`TERMINATED`** đối với tài khoản `ADMIN` ở trạng thái `ACTIVE` cuối cùng, đồng thời bắt buộc **`actorId != targetUserId`** khi thay đổi trạng thái/vai trò quản trị.
   - **Độc lập của `DPO` & Lát cắt kiểm toán tuân thủ:** `DPO` giữ độc quyền ghi (`PATCH`) vòng đời `DataSubjectRequest` (`ADMIN` chỉ có quyền đọc trên cổng tuân thủ; cố gắng ghi trả `403 SOD_VIOLATION`), và `DPO` được cấp **quyền chỉ đọc trên lát cắt `AuditLog` đã lọc theo phạm vi tuân thủ** (`CONSENT_*`, `DELETE_BIOMETRIC_DATA`, `DSR_*`, `BIOMETRIC_*`).
4. **Rút ngắn JWT TTL & Thu hồi phiên tức thời:** Giảm **JWT TTL xuống `15 phút`**, kết hợp kiểm tra **`token_version`** và bộ đệm thu hồi phiên (revocation cache); khi phát sinh `SESSION_REVOKED` (đổi vai trò, đặt lại thông tin xác thực, khóa/chấm dứt tài khoản), Backend vô hiệu hóa ngay JWT cũ và **ngắt kết nối cưỡng bức các phiên STOMP đang hoạt động** của tài khoản đó.

### Consequences

- **Tích cực:** Đáp ứng hoàn toàn nguyên tắc không phân biệt đối xử với người từ chối sinh trắc học, bảo đảm tính độc lập của DPO, loại bỏ gian lận tự duyệt công/nghỉ phép ngay từ tầng API (`NFR-15`) và giúp mọi nhân sự dùng một tài khoản duy nhất.
- **Tiêu cực:** Tổ chức vận hành cần duy trì tối thiểu 2 tài khoản có thẩm quyền duyệt công (`HR_MANAGER` hoặc `ADMIN` dự phòng) để không bị bế tắc khi một người nộp giải trình.
