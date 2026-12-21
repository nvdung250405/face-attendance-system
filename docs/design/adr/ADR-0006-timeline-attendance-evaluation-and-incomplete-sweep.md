---
status: accepted
owner: System Architect
inputs:
  - prd
  - srs
  - architecture
---

# ADR-0006: Đánh giá Công theo Trục thời gian (Timeline Re-evaluation), Khóa Tuần tự & Quét Quá hạn `INCOMPLETE`

**Truy vết:** `PR-08`, `PR-09`, `PR-11`, `PR-12`, `PR-13`, `FR-11`, `FR-12`, `FR-13`, `FR-15`, `FR-16`, `FR-17`, `NFR-09`, `NFR-13`, `NFR-15`

## Context and Problem Statement

Đánh giá chấm công bằng cách xen kẽ máy móc (`CHECK_IN -> CHECK_OUT -> CHECK_IN`) gãy nghiêm trọng trong 4 tình huống thực tế của nhà máy đa cơ sở:
1. Nhân viên quên `CHECK_OUT` hôm trước -> lượt chấm sáng hôm sau bị gán nhầm làm `CHECK_OUT` ngày cũ.
2. Nhân viên quên `CHECK_IN` sáng và chỉ chấm `CHECK_OUT` chiều -> khi HR duyệt đơn giải trình bổ sung `CHECK_IN`, hai bản ghi bị lệch loại.
3. Kiosk A mất mạng gửi lượt `08:00` đến trễ sau khi Kiosk B đã gửi lượt `17:30` trực tuyến (out-of-order sync) -> đảo ngược cặp vào/ra.
4. Nhiều luồng Java 21 Virtual Threads (`punch`, `sync-batch`, phê duyệt giải trình, tác vụ quét quá hạn) cùng sửa chuỗi công của một nhân viên gây tranh chấp (Lost Update), hoặc chuyển `Site` khác múi giờ làm lệch `work_date`.

## Considered Options

- **Phương án A — Xen kẽ `CHECK_IN`/`CHECK_OUT` đơn giản theo lượt cuối:** Bị loại bỏ vì sai dây chuyền khi quên chấm công hoặc đồng bộ đến trễ.
- **Phương án B — Tự động đóng ca cuối ngày (Auto-Checkout bằng giờ kết thúc ca):** Bị loại bỏ vì tạo ra lượt `CHECK_OUT` giả không có căn cứ, dễ bị lạm dụng để gian lận công và trái phạm vi `Out-of-Scope` của PRD.
- **Phương án C — `site_timezone` Bất biến + `Shift Pairing Window` + `Timeline Re-evaluation` (khóa `pg_advisory_xact_lock`) + `IncompleteSweepScheduler` (Được chọn):** Bảo đảm tính đúng đắn theo trục thời gian, an toàn đồng thời và minh bạch dữ liệu công.

## Decision Outcome

Áp dụng **Phương án C**:
1. **Cố định múi giờ cơ sở:** Mỗi `AttendanceLog` lưu bất biến `site_timezone` (chuẩn IANA) của `Site` tại thời điểm ghi nhận để khóa cứng `work_date` và ranh giới `PayrollPeriod`.
2. **Cửa sổ ghép cặp ca & Quét `INCOMPLETE` chủ động:** Ghép `CHECK_OUT` với `CHECK_IN` mở chỉ khi nằm trong `Shift.max_pairing_window_hours` (mặc định `16 giờ`, hỗ trợ ca qua đêm ngày `D-1`). Tác vụ `IncompleteSweepScheduler` chạy mỗi giờ chủ động chuyển mọi `CHECK_IN` mở đã quá hạn sang `INCOMPLETE` mà không cần chờ lượt chấm kế tiếp, đồng thời **bỏ qua toàn bộ bản ghi thuộc kỳ lương `PayrollPeriod` đang ở trạng thái `LOCKED`**.
3. **Tái đánh giá chuỗi thời gian (`Timeline Re-evaluation`), Cooldown DB & Khóa đồng thời:**
   - Mọi luồng ghi/sửa/bổ sung/đồng bộ đến trễ trong `TimelineEngine`, luồng giải quyết `OfflineSyncConflict` (`RESOLVED_MANUAL`) và `IncompleteSweepScheduler` đều lấy khóa tư vấn giao dịch PostgreSQL `pg_advisory_xact_lock(user_id)` (riêng `sync-batch` dùng lớp điều phối phi giao dịch, nhóm bản ghi theo `user_id ASC` và mở một giao dịch độc lập riêng cho từng `user_id` giữ đúng 1 khóa để triệt tiêu hoàn toàn deadlock đa nhân viên).
   - Bên trong `pg_advisory_xact_lock(user_id)`, Backend cưỡng chế **cooldown `120 s` có thẩm quyền ngay trên cơ sở dữ liệu** (`ABS(punch_timestamp - existing.punch_timestamp) < 120s`; bộ đệm Caffeine chỉ đóng vai trò fast-path sau commit).
   - Để chống tranh chấp giữa ghi công và chốt/mở khóa kỳ lương, mọi giao dịch ghi công thực hiện **`SELECT ... FROM payroll_periods ... FOR SHARE`** (từ chối nếu `LOCKED`), đối xứng với **`SELECT ... FROM payroll_periods ... FOR UPDATE`** khi khóa/mở khóa kỳ lương. Ngay dưới khóa `FOR UPDATE` khi khóa kỳ lương (`OPEN -> LOCKED`, `FR-17`), Backend bắt buộc đếm nguyên tử 3 nhóm tồn đọng trong kỳ (`ExcuseRequest` ở trạng thái `PENDING`, `AttendanceLog` ở trạng thái `INCOMPLETE`, `OfflineSyncConflict` ở trạng thái `OPEN`); nếu bất kỳ nhóm nào `> 0`, hệ thống từ chối khóa bằng `409 PAYROLL_PERIOD_UNRESOLVED_ITEMS` kèm `{pendingExcuses, incompleteLogs, openConflicts}` để triệt tiêu hoàn toàn khe hở TOCTOU trước khi chốt công.
   - Sau khi sắp xếp lại toàn bộ lượt chấm trong cùng `work_date` (và ca qua đêm liền kề) theo `punch_timestamp` tăng dần, hệ thống tái phân loại `CHECK_IN`/`CHECK_OUT` và tái tính trạng thái (`ON_TIME`, `LATE`, `EARLY_LEAVE`, `OVERTIME` làm tròn `15 phút`). Khi xuất hiện **`> 2` lượt chấm trong cùng ca/ngày `work_date`**, lượt đầu tiên (`CHECK_IN`) và lượt cuối cùng (`CHECK_OUT`) giữ nguyên đánh giá công của ca, còn các lượt trung gian hoặc lượt lẻ dư được gắn cờ **`ANOMALOUS`** để HR rà soát.
4. **Tổng hợp lịch không chấm công:** Thứ tự ưu tiên chuẩn `ON_LEAVE` (`LeaveRecord`) -> `HOLIDAY` (`Holiday`) -> `REST_DAY` (`Shift.working_days`) -> `ABSENT`.

### Consequences

- **Tích cực:** Loại bỏ hoàn toàn lỗi đảo ngược vào/ra khi đồng bộ đến trễ hoặc quên chấm công, loại bỏ Lost Update dưới tải đỉnh Virtual Threads (`NFR-13`) và không bao giờ tạo công giả.
- **Tiêu cực:** Mỗi lần đồng bộ đến trễ hoặc duyệt giải trình phải khóa theo `user_id` và tái đánh giá toàn bộ ngày công liên quan (chi phí rất nhỏ vì số lượt chấm của 1 nhân viên/ngày chỉ khoảng `2–4` bản ghi).
