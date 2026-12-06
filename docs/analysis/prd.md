---
status: approved
owner: Product Owner
inputs: []
---

# Tài liệu Yêu cầu Sản phẩm (PRD): Hệ thống Chấm công Khuôn mặt Doanh nghiệp (FAS)

## Overview

**Hệ thống Chấm công Khuôn mặt Doanh nghiệp (Enterprise Face Attendance System - FAS)** là nền tảng chấm công sinh trắc học không chạm, được thiết kế cho nhà máy sản xuất và văn phòng doanh nghiệp có một hoặc nhiều cơ sở. Hệ thống hợp nhất ba bề mặt vận hành:

- **Thiết bị Kiosk Biên (Edge Kiosk):** Thiết bị đầu cuối màn hình cảm ứng đặt tại các cơ sở, thực hiện phát hiện khuôn mặt, kiểm tra thực thể sống chống giả mạo và đối khớp danh tính ngay tại thiết bị trên phần cứng CPU phổ thông (không yêu cầu GPU rời), đồng thời duy trì chấm công liên tục khi mất kết nối mạng.
- **Dịch vụ Trung tâm (Central Service):** Nền tảng nghiệp vụ trung tâm quản lý cơ cấu tổ chức (cơ sở, phòng ban), hồ sơ nhân sự, ca làm việc, lịch ngày lễ, nghỉ phép, đánh giá công tự động, giải trình, khóa kỳ lương, quản trị thiết bị và các luồng tuân thủ bảo vệ dữ liệu cá nhân.
- **Cổng thông tin Web (Web Portal):** Giao diện web phục vụ vận hành nhân sự (`HR_MANAGER`), quản trị hệ thống (`ADMIN`), giám sát tuân thủ độc lập (`DPO`) và không gian tự phục vụ cá nhân cho mọi nhân viên trong doanh nghiệp.

Hệ thống tuân thủ nguyên tắc **Zero-Photo-Upload** (Không tải hay lưu ảnh khuôn mặt thô): khung hình camera thô không bao giờ được lưu xuống đĩa hoặc truyền qua mạng; chỉ đặc trưng toán học đại diện khuôn mặt được trích xuất tại biên, mã hóa khi lưu trữ và tự động xóa vĩnh viễn khi hết thời hạn lưu trữ theo định hướng tuân thủ **Luật Bảo vệ Dữ liệu Cá nhân Việt Nam số 91/2025/QH15** và **Nghị định 356/2025/NĐ-CP** *(các mốc thời hạn lưu trữ và phản hồi cụ thể được gắn nhãn `[GIẢ ĐỊNH]` do chưa thẩm định với khách hàng thực tế)*. Dự án triển khai theo mô hình vòng đời **Thác nước (Waterfall)** (đặc tả đầy đủ trước khi thiết kế và lập trình). Trạng thái `status: approved` đánh dấu đường cơ sở kỹ thuật v1.0 (Engineering Baseline); mọi tham số pháp lý và KPI gắn nhãn `[GIẢ ĐỊNH]` đều cấu hình được trước khi có xác nhận pháp chế chính thức.

```mermaid
flowchart LR
    Staff["Mọi Nhân sự & Quản trị<br/>(EMPLOYEE / HR / DPO / ADMIN)"] -->|"Chấm công & Tự phục vụ / Quản trị"| FAS["Hệ thống FAS<br/>(Kiosk Biên + Dịch vụ Trung tâm + Web)"]
    FAS -->|"Xuất bảng công (.xlsx) đã chốt"| Payroll["Hệ thống Tính lương / Kế toán ngoài"]
    FAS -->|"Gửi mã đặt lại mật khẩu 15 phút"| Mail["Dịch vụ Email Nội bộ"]
    NTP["Máy chủ Thời gian Nội bộ (NTP)"] -->|"Đồng bộ mốc thời gian chuẩn"| FAS
```

---

## Problem Statement

Các phương thức chấm công truyền thống (thẻ RFID, vân tay quang học, mã QR tĩnh) bộc lộ bốn điểm nghẽn vận hành lớn tại nhà máy và văn phòng doanh nghiệp:

1. **Gian lận chấm công hộ (Buddy Punching):** Thẻ từ và mã QR dễ chuyển nhượng, gây sai lệch quỹ lương và thiếu công bằng nội bộ.
2. **Ma sát và ùn tắc giờ cao điểm:** Vân tay quang học suy giảm độ chính xác khi tay ướt, dính dầu hoặc mòn trong môi trường sản xuất, gây ùn tắc tập trung vào 15 phút đầu và cuối ca.
3. **Đối soát bảng công thủ công kéo dài:** Thiết bị chấm công rời rạc thiếu liên thông với lịch ca (đặc biệt ca qua đêm), ngày lễ, nghỉ phép và quy trình giải trình khiến bộ phận Nhân sự tốn hàng chục giờ đối soát cuối tháng.
4. **Rủi ro pháp lý và quyền riêng tư:** Các giải pháp nhận diện khuôn mặt phổ thông thường lưu ảnh chân dung thô trên máy chủ hoặc đám mây mà không có quy trình chấp thuận tường minh, quyền từ chối sinh trắc học hay cơ chế tự động tiêu hủy dữ liệu đúng hạn theo Luật 91/2025/QH15 và Nghị định 356/2025/NĐ-CP.

FAS giải quyết đồng thời bốn điểm nghẽn này bằng kiến trúc xử lý sinh trắc học tại biên trên CPU phổ thông, vận hành ngoại tuyến liên tục, gắn kết trực tiếp với nghiệp vụ ca làm – nghỉ lễ – giải trình – chốt kỳ lương, và đặt tuân thủ quyền riêng tư làm nền tảng mặc định.

---

## Goals and Success Metrics

> [!NOTE]
> `[GIẢ ĐỊNH]` Toàn bộ các con số ở cột **Mức nền (Baseline)** và các mốc thời hạn pháp lý (`20 ngày`, `7 ngày`, `72 giờ làm việc`) dưới đây là giả định tham khảo để thiết kế (chưa đo đạc trên khách hàng thực tế và chưa qua thẩm định pháp chế độc lập).

| Chỉ số Thành công | Mức nền (Baseline — `[GIẢ ĐỊNH]`) | Mục tiêu (Target) | Phương pháp Kiểm chứng |
| :--- | :--- | :--- | :--- |
| **Độ trễ chấm công tại Kiosk** | `~1,200 ms` (hệ thống cũ) | `<= 350 ms` trên CPU phổ thông (không GPU) | Đo telemetry từ lúc khuôn mặt ổn định đến khi hiển thị kết quả chấm công |
| **Độ chính xác nhận diện 1:N (quy mô 1,000 nhân viên/cơ sở)** | Tỷ lệ từ chối sai `~12%` (đăng ký đơn góc) | Tỷ lệ nhận đúng `>= 95.0%` (`FNIR <= 5.0%` tại `FPIR <= 0.1%`) | Kiểm thử đánh giá trên tập mẫu đa góc trong điều kiện ánh sáng `>= 150 lux` |
| **Khả năng chặn giả mạo 2D (ảnh in / màn hình)** | Tỷ lệ lọt giả mạo `~15%` | Tỷ lệ lọt giả mạo `APCER <= 2.0%` | Kiểm thử chống giả mạo theo bộ kiểm thử ảnh in/màn hình 2D |
| **Độ bền dữ liệu khi mất kết nối mạng** | Mất `1–5` lượt chấm khi rớt mạng | Không mất dữ liệu (`RPO = 0`) cho cả khuôn mặt và PIN dự phòng | Kiểm thử ngắt kết nối mạng giờ cao điểm và đối chiếu sau khi đồng bộ |
| **Độ trễ cập nhật bảng giám sát trực tiếp** | Nhập dữ liệu thủ công cuối ngày | `<= 200 ms` trên mạng nội bộ doanh nghiệp | Đo thời gian từ lúc ghi nhận chấm công đến khi hiển thị trên màn hình HR |
| **Tuân thủ tự động xóa dữ liệu sinh trắc học hết hạn** | `0%` (xóa thủ công hoặc lưu vô thời hạn) | `100%` xóa cứng đúng hạn (`20 ngày` sau nghỉ việc; `7 ngày` sau rút chấp thuận — `[GIẢ ĐỊNH]`) | Đối soát nhật ký kiểm toán định kỳ hằng giờ của DPO |
| **Đúng hạn xử lý Yêu cầu Chủ thể Dữ liệu (DSR)** | Không theo dõi được | `>= 98%` yêu cầu được xử lý trong hạn (`72 giờ làm việc` — `[GIẢ ĐỊNH]`) | Thống kê thời gian xử lý DSR trên cổng tuân thủ |
| **Thời gian đối soát bảng công cuối tháng của HR** | `24–36 giờ/tháng` | `<= 4 giờ/tháng` (giảm `>= 85%`) | Đo lường thời gian chu trình chốt kỳ lương hằng tháng |

---

## Stakeholders and Personas

### Stakeholders

| Bên liên quan | Vai trò & Mối quan tâm chính | Kỳ vọng từ Sản phẩm |
| :--- | :--- | :--- |
| **Ban Lãnh đạo** | Tài trợ đầu tư, kiểm soát gian lận công và tối ưu chi phí triển khai | Chạy được trên phần cứng CPU phổ thông không cần GPU, vận hành ổn định tại nhiều cơ sở và ngăn thất thoát quỹ lương |
| **Phòng Nhân sự** | Vận hành ca làm, ngày lễ, nghỉ phép, giải trình và chốt công trả lương | Dữ liệu công minh bạch theo ca, xử lý giải trình nhanh, khóa kỳ lương an toàn và xuất bảng công sạch cho bộ phận tính lương |
| **Bộ phận CNTT** | Triển khai, giám sát hạ tầng mạng nội bộ và đội thiết bị Kiosk | Kiosk bền bỉ khi mất mạng, giám sát trực tuyến tập trung, xoay vòng khóa thiết bị nhanh và xử lý gọn lỗi đồng bộ |
| **Pháp chế & DPO** | Đảm bảo tuân thủ độc lập Luật 91/2025/QH15 và Nghị định 356/2025/NĐ-CP | Zero-Photo-Upload, mã hóa mẫu sinh trắc học, không phân biệt đối xử với người từ chối sinh trắc học, xử lý DSR đúng hạn và xóa dữ liệu tự động |
| **Nhân viên** | Sử dụng Kiosk hằng ngày và theo dõi công cá nhân | Chấm công nhanh không chạm, có mã PIN dự phòng kể cả khi mất mạng, lịch công minh bạch và làm chủ quyền riêng tư sinh trắc học |

### Personas

| Chân dung Người dùng | Vai trò Hệ thống | Mục tiêu & Trách nhiệm chính |
| :--- | :--- | :--- |
| **Nhân viên (Employee)** | `EMPLOYEE` *(năng lực tự phục vụ mặc định cho mọi nhân sự)* | Chấm công vào/ra bằng khuôn mặt hoặc mã PIN 6 chữ số dự phòng; ký hoặc rút lại Chấp thuận có Thông tin (Informed Consent); đăng ký hoặc đăng ký lại khuôn mặt đa góc; xem lịch công cá nhân; gửi đơn giải trình (sửa công hoặc bổ sung lượt chấm bị thiếu); gửi và theo dõi Yêu cầu Chủ thể Dữ liệu (DSR). |
| **Quản lý Nhân sự (HR Manager)** | `HR_MANAGER` | Giám sát chấm công thời gian thực; quản lý hồ sơ và vòng đời nhân sự (không đổi vai trò RBAC); cấu hình phòng ban, ca làm việc (kể cả ca qua đêm), lịch ngày lễ và ghi nhận nghỉ phép; xét duyệt đơn giải trình và điều chỉnh công thủ công (trừ bản ghi của chính mình); khóa kỳ lương và xuất bảng công. Đồng thời sử dụng đầy đủ chức năng tự phục vụ cho bản thân. |
| **Quản trị viên Hệ thống (System Admin)** | `ADMIN` | Quản trị cơ sở (`Site`), đội thiết bị Kiosk (đăng ký, giám sát trực tuyến, xoay vòng định danh, xử lý hàng đợi lỗi đồng bộ), phân quyền RBAC, mở khóa kỳ lương trong trường hợp ngoại lệ có lý do kiểm toán, tra cứu nhật ký kiểm toán toàn hệ thống và xem chỉ số tuân thủ ở chế độ chỉ đọc (không ghi đè quyết định DSR của DPO). Đồng thời sử dụng chức năng tự phục vụ cho bản thân. |
| **Cán bộ Bảo vệ Dữ liệu (DPO)** | `DPO` | Độc lập giám sát tuân thủ Luật 91/2025/QH15 & Nghị định 356/2025/NĐ-CP: kiểm tra bằng chứng chấp thuận, theo dõi danh sách rút chấp thuận (hạn 7 ngày) và lịch xóa dữ liệu sau nghỉ việc (hạn 20 ngày), độc quyền tiếp nhận và quyết định Yêu cầu Chủ thể Dữ liệu (DSR) kèm theo dõi hạn xử lý, và tra cứu chỉ đọc lát cắt nhật ký kiểm toán thuộc phạm vi tuân thủ. Không can thiệp nghiệp vụ công/lương hay quản trị Kiosk. Đồng thời sử dụng chức năng tự phục vụ cho bản thân. |
| **Thiết bị Kiosk Biên (Edge Kiosk)** | `KIOSK_DEVICE` | Thiết bị đầu cuối được định danh gắn với một cơ sở (`Site`), thực hiện nhận diện khuôn mặt, chống giả mạo, xác thực PIN dự phòng (cả trực tuyến và ngoại tuyến), chống chấm lặp, lưu hàng đợi ngoại tuyến an toàn và tự động đồng bộ với Dịch vụ Trung tâm. |

---

## Scope and Non-goals

### In-Scope

- **Chấm công tại biên & Chống giả mạo:** Nhận diện khuôn mặt không chạm chạy trên CPU phổ thông với hướng dẫn căn chỉnh trực quan, kiểm tra thực thể sống chống ảnh in/màn hình 2D, chống chấm công trùng lặp hai lớp và nguyên tắc tuyệt đối không lưu hay tải lên ảnh khuôn mặt thô.
- **Vận hành ngoại tuyến liên tục & PIN dự phòng bình đẳng:** Lưu trữ bền vững lượt chấm công tại Kiosk khi mất mạng cho cả chấm công khuôn mặt lẫn mã PIN 6 chữ số dự phòng (có chống dò vét), tự động đồng bộ lô lũy đẳng khi có mạng và có quy trình quản trị xử lý các bản ghi lỗi đồng bộ.
- **Đăng ký & Đăng ký lại khuôn mặt đa góc:** Luồng nhân viên tự đăng ký hoặc đăng ký lại khuôn mặt đa góc có hướng dẫn tại Kiosk bằng mã xác thực một lần (OTP) sau khi ký Chấp thuận có Thông tin điện tử.
- **Tuân thủ Bảo vệ Dữ liệu Cá nhân:** Tách độc lập trạng thái làm việc và trạng thái chấp thuận sinh trắc học; cho phép rút chấp thuận tức thì; quản lý DSR (Truy cập, Chỉnh sửa, Xóa) có theo dõi hạn xử lý bởi DPO độc lập; mã hóa mẫu sinh trắc học và tự động xóa vĩnh viễn sau 20 ngày nghỉ việc / 7 ngày rút chấp thuận.
- **Nghiệp vụ Tổ chức, Ca làm, Lễ, Phép & Đánh giá công:** Quản lý cơ sở (`Site`), phòng ban (`Department`), ca hành chính và ca qua đêm kèm ngày làm việc chuẩn, lịch ngày lễ (`Holiday`), ghi nhận ngày nghỉ phép tối giản (`LeaveRecord`), đánh giá đúng giờ/đi trễ/về sớm/tăng ca/bất thường/thiếu lượt ra.
- **Tự phục vụ, Giải trình, Chốt kỳ công, Di chuyển dữ liệu & Kiểm toán:** Mọi nhân sự (kể cả HR, DPO, Admin) đều có cổng tự phục vụ cá nhân (bao gồm tự đặt lại mật khẩu qua email nội bộ); đơn giải trình hỗ trợ cả điều chỉnh lượt chấm hiện có và bổ sung lượt chấm bị thiếu; cấm tự phê duyệt; điều chỉnh công thủ công có lịch sử bất biến; khóa kỳ lương bắt buộc không còn mục tồn đọng (`PENDING`/`INCOMPLETE`/`OPEN`); nhập hàng loạt hồ sơ nhân sự từ tệp `.xlsx`/`.csv`; xuất báo cáo Excel an toàn và nhật ký kiểm toán bất biến.

### Out-of-Scope

- **Nhập hàng loạt phòng ban và phân ca (v1.1):** Phiên bản 1.0 chỉ hỗ trợ nhập hàng loạt hồ sơ nhân sự từ tệp `.xlsx`/`.csv` (`PR-17`); tính năng nhập hàng loạt danh mục phòng ban (`departments`) và lịch phân ca (`employee-shifts`) được dời sang phiên bản v1.1.

- **Tính lương thực lĩnh & Động cơ hệ số tăng ca lễ/cuối tuần (150%/200%/300%):** Hệ thống không tính thuế thu nhập cá nhân, bảo hiểm xã hội, chi trả lương hay tự động nhân hệ số lương ngày lễ; dữ liệu công đã chốt được xuất sang phần mềm kế toán/tính lương bên ngoài.
- **Quy trình phê duyệt nghỉ phép đa cấp phức tạp & quản lý quỹ phép năm:** Phiên bản 1.0 chỉ hỗ trợ HR ghi nhận ngày nghỉ phép để hiển thị chính xác trạng thái ngày công (`ON_LEAVE` thay vì báo vắng oan `ABSENT`); không xây dựng hệ thống quản lý quỹ phép hay phê duyệt nghỉ phép nhiều cấp.
- **Phần cứng cảm biến chiều sâu 3D / Hồng ngoại kép (RGB-IR):** Phiên bản 1.0 tập trung vào camera quang học RGB tiêu chuẩn kết hợp chống giả mạo bằng phần mềm.
- **Điều khiển thiết bị kiểm soát ra vào vật lý:** Không tích hợp đóng/mở cổng xoay (turnstile), cửa từ hay barrier.
- **Giám sát đám đông tầm xa (CCTV):** Chỉ hỗ trợ chấm công chủ động cự ly gần (`0.4–0.8 m`) từng người một.
- **Ứng dụng di động gốc (Native Mobile App):** Trải nghiệm người dùng được cung cấp qua Web Portal đáp ứng trên máy tính và thiết bị di động.
- **Lưu trữ hoặc truyền tải ảnh khuôn mặt thô:** Bị nghiêm cấm tuyệt đối ở mọi phiên bản.

---

## Product Requirements

| ID | Yêu cầu & Câu chuyện Người dùng (Story) | Độ ưu tiên | Tiêu chí Nghiệm thu (Acceptance Criteria) |
| :--- | :--- | :--- | :--- |
| **PR-01** | **Chấm công Khuôn mặt Không chạm & Chống giả mạo**<br>Là **Nhân viên**, tôi muốn chấm công không chạm trước Kiosk mà không cần thẻ hay vân tay, đồng thời hệ thống tự chặn ảnh hoặc màn hình giả mạo. | `P0` | **1.** Kiosk hiển thị hình ảnh camera trực tiếp ở tốc độ `>= 15 khung hình/giây` kèm khung hướng dẫn căn chỉnh 4 trạng thái (`IDLE`, `ALIGNING`, `SUCCESS`, `ERROR`) và tự chuyển chế độ nghỉ sau `8.0 giây` không có người.<br>**2.** Chỉ thực hiện đối khớp khi khuôn mặt đạt kích thước tối thiểu, góc nghiêng `<= 15°` và giữ ổn định đủ `~0.6 giây`.<br>**3.** Hệ thống từ chối các tấn công giả mạo bằng ảnh in 2D hoặc phát lại qua màn hình (`APCER <= 2.0%`) trước khi ghi nhận công.<br>**4.** Toàn bộ quá trình đối khớp hoàn tất trong `<= 350 ms` tại Kiosk mà không lưu hay truyền bất kỳ ảnh thô nào. |
| **PR-02** | **Chống Chấm công Trùng lặp Hai lớp**<br>Là **Quản lý Nhân sự & Thiết bị Kiosk Biên**, tôi cần ngăn chặn các lượt chấm công lặp lại trong thời gian ngắn để tránh ghi nhận dư thừa khi nhân viên đứng lâu trước Kiosk hoặc di chuyển giữa hai Kiosk. | `P0` | **1.** Kiosk tự chặn các lượt chấm lặp lại của cùng nhân viên trong vòng `120 giây` (không bị ảnh hưởng bởi chỉnh giờ thiết bị) và hiển thị thông báo gồm họ tên, mốc chấm gần nhất và thời gian chờ còn lại trong `2.5 giây`.<br>**2.** Dịch vụ Trung tâm kiểm tra nguyên tử cửa sổ `120 giây` trên toàn hệ thống và từ chối mọi lượt chấm trùng lặp từ bất kỳ Kiosk nào. |
| **PR-03** | **Vận hành Ngoại tuyến Liên tục, Đồng bộ Tự động & Xử lý Lỗi Đồng bộ**<br>Là **Nhân viên & Quản trị viên**, tôi muốn Kiosk vẫn chấm công khi mất mạng nội bộ, tự động đồng bộ đủ dữ liệu khi có mạng và có quy trình giải tỏa các bản ghi lỗi đồng bộ. | `P0` | **1.** Khi mất kết nối tới Dịch vụ Trung tâm, Kiosk lưu bền vững mọi lượt chấm công cục bộ (`RPO = 0`), hiển thị chỉ báo ngoại tuyến và thẻ xác nhận (họ tên, mã nhân viên, phòng ban, loại lượt chấm).<br>**2.** Khi kết nối phục hồi, Kiosk tự động đồng bộ theo lô một cách lũy đẳng (không tạo bản ghi trùng nếu gửi lại), tách biệt lỗi mạng tạm thời với lỗi xác thực thiết bị.<br>**3.** Các bản ghi không thể đồng bộ do vi phạm nghiệp vụ (như kỳ lương đã khóa hoặc sai lệch thời gian vượt `+2 phút`) được cô lập vào danh sách lỗi đồng bộ kèm mã lý do và cảnh báo; Quản trị viên xử lý nguyên nhân kỹ thuật hoặc mở khóa kỳ lương nếu cần, còn quyết định nghiệp vụ tạo công bù hay bỏ qua thuộc thẩm quyền Quản lý Nhân sự (hoặc Quản trị viên trong kịch bản dự phòng có gắn cờ kiểm toán) kèm nguyên tắc cấm tự phê duyệt (`No Self-Approval`), lưu vết kiểm toán và thông báo cho nhân viên. |
| **PR-04** | **Dự phòng Mã PIN 6 Chữ số (Trực tuyến & Ngoại tuyến) & Chống Dò vét**<br>Là **Nhân viên**, tôi muốn chấm công bằng mã PIN 6 chữ số tại Kiosk khi không nhận diện được khuôn mặt hoặc khi tôi từ chối/rút chấp thuận sinh trắc học, kể cả khi Kiosk đang mất mạng. | `P0` | **1.** Mọi nhân viên có thể tự thiết lập, đổi và đặt lại mã PIN 6 chữ số cá nhân trên cổng tự phục vụ (hoặc nhờ HR đặt lại khi quên).<br>**2.** Kiosk cung cấp bàn phím ảo nhập mã nhân viên và PIN (tự đóng khi không thao tác) hoạt động được cả khi trực tuyến (hỗ trợ chấm công xuyên cơ sở) lẫn khi mất mạng (dữ liệu xác thực cục bộ được bảo vệ gắn thiết bị chống dò vét ngoại tuyến, và mọi lượt chấm PIN ngoại tuyến đều được hậu kiểm trạng thái tài khoản/PIN khi đồng bộ).<br>**3.** Nhập sai PIN `5 lần liên tiếp` sẽ khóa xác thực PIN trong `15 phút` tại cả Kiosk và Dịch vụ Trung tâm, đồng thời gửi thông báo cho nhân viên. |
| **PR-05** | **Đăng ký & Đăng ký lại Khuôn mặt Đa góc có Hướng dẫn qua OTP**<br>Là **Nhân viên**, tôi muốn tự đăng ký mới hoặc đăng ký lại khuôn mặt đa góc tại Kiosk bằng mã xác thực một lần (OTP) một cách nhanh chóng và có hướng dẫn rõ ràng. | `P0` | **1.** Sau khi ký Chấp thuận có Thông tin, nhân viên nhận mã OTP 6 chữ số dùng một lần có hiệu lực `48 giờ` để kích hoạt đăng ký tại Kiosk.<br>**2.** Kiosk hướng dẫn thu thập đủ 3 góc mặt (chính diện, nghiêng trái, nghiêng phải) đạt chuẩn chất lượng và kiểm tra thực thể sống; tự động khóa xác minh OTP trong `15 phút` nếu nhập sai `20 lần` liên tiếp trên cùng thiết bị.<br>**3.** Nhân viên đã có mẫu khuôn mặt vẫn có thể thực hiện đăng ký lại khi thay đổi ngoại hình; bộ mẫu mới thay thế nguyên tử bộ mẫu cũ và tự động cập nhật tới các Kiosk thuộc các cơ sở được phép của nhân viên. |
| **PR-06** | **Chấp thuận có Thông tin, Rút Chấp thuận & Yêu cầu Chủ thể Dữ liệu (DSR)**<br>Là **Nhân viên & DPO**, tôi muốn quy trình chấp thuận, rút chấp thuận sinh trắc học và xử lý yêu cầu dữ liệu cá nhân tuân thủ đầy đủ Luật 91/2025/QH15 và Nghị định 356/2025/NĐ-CP. | `P0` | **1.** Không cho phép thu thập mẫu sinh trắc học trước khi nhân viên đọc hết điều khoản Chấp thuận có Thông tin và xác nhận điện tử (lưu vết phiên bản, thời điểm, địa chỉ mạng).<br>**2.** Nhân viên có quyền từ chối hoặc rút lại chấp thuận bất kỳ lúc nào mà vẫn duy trì tài khoản làm việc bình thường bằng mã PIN; khi rút chấp thuận, mẫu sinh trắc học bị vô hiệu hóa ngay, xóa khỏi các Kiosk và đặt lịch tiêu hủy vĩnh viễn không vượt quá `7 ngày`.<br>**3.** Nhân viên có thể gửi và theo dõi DSR (Truy cập, Chỉnh sửa, Xóa dữ liệu); DPO độc lập tiếp nhận và xử lý theo vòng đời một chiều có cảnh báo hạn phản hồi pháp lý, bắt buộc ghi lý do khi từ chối; riêng yêu cầu Xóa dữ liệu áp dụng xóa vĩnh viễn cho dữ liệu sinh trắc học và dữ liệu không bắt buộc lưu trữ, đồng thời bảo lưu có căn cứ pháp lý đối với chứng từ công/lương và nhật ký kiểm toán theo luật định.<br>**4.** DPO có quyền tra cứu chỉ đọc các bản ghi nhật ký kiểm toán thuộc phạm vi tuân thủ (chấp thuận, rút chấp thuận, xử lý DSR và xóa dữ liệu sinh trắc học). |
| **PR-07** | **Bảo vệ Mẫu Sinh trắc học & Tự động Xóa vĩnh viễn theo Thời hạn Pháp lý**<br>Là **DPO**, tôi muốn toàn bộ mẫu sinh trắc học được mã hóa an toàn và tự động xóa vĩnh viễn khi hết hạn lưu trữ mà không phụ thuộc thao tác thủ công. | `P0` | **1.** Mọi mẫu sinh trắc học lưu trữ trung tâm đều được mã hóa độc lập với khóa quản lý tập trung; dữ liệu mẫu trên Kiosk không lưu dưới dạng tệp rõ và tự hết hạn nếu thiết bị mất kết nối quá ngưỡng Offline Cache TTL (mặc định `24 giờ`, cấu hình theo Kiosk).<br>**2.** Hệ thống tự động xóa cứng vĩnh viễn định kỳ theo giờ (bảo đảm hoàn tất không vượt trần `20 ngày` sau nghỉ việc và `7 ngày` sau rút chấp thuận), kèm nhật ký kiểm toán cho từng nhân viên.<br>**3.** DPO có bảng giám sát tập trung tiến độ chấp thuận, rút chấp thuận và lịch xóa dữ liệu; Quản trị viên chỉ có quyền xem chỉ số tuân thủ ở chế độ chỉ đọc. |
| **PR-08** | **Quản lý Cơ sở, Phòng ban, Ca làm việc, Lịch nghỉ lễ & Nghỉ phép**<br>Là **Quản lý Nhân sự & Quản trị viên**, tôi muốn cấu hình cơ cấu tổ chức, ca làm việc, ngày lễ và ngày nghỉ phép để hệ thống có đủ dữ liệu đánh giá công chính xác. | `P0` | **1.** Quản trị viên quản lý danh mục cơ sở (`Site`); HR/Admin quản lý danh mục phòng ban (`Department`), gán cơ sở chính và cơ sở được phép chấm công bổ sung cho nhân viên (tự động đồng bộ/thu hồi dữ liệu Kiosk khi điều chuyển cơ sở).<br>**2.** HR/Admin cấu hình mẫu ca làm việc (ca hành chính, ca qua đêm, thời gian ân hạn 0–60 phút, các ngày làm việc chuẩn trong tuần) và phân ca đơn lẻ/hàng loạt đảm bảo không chồng chéo ngày hiệu lực; không cho vô hiệu hóa ca đang được phân công.<br>**3.** HR/Admin cấu hình lịch ngày lễ theo toàn công ty hoặc từng cơ sở và ghi nhận ngày nghỉ phép của nhân viên khác (áp dụng nguyên tắc cấm tự ghi nhận nghỉ phép cho chính mình) để phân biệt chính xác ngày nghỉ lễ, ngày nghỉ tuần, ngày nghỉ phép và ngày vắng không phép. |
| **PR-09** | **Đánh giá Chấm công Tự động (Ca thường, Ca qua đêm, Quên chấm công & Tăng ca)**<br>Là **Quản lý Nhân sự**, tôi muốn hệ thống tự động phân loại lượt vào/ra, đối soát đúng ca làm việc và tính phút đi trễ/tăng ca nhất quán. | `P0` | **1.** Hệ thống tự động ghép cặp lượt vào (`CHECK_IN`) và lượt ra (`CHECK_OUT`) theo cửa sổ ca hiệu lực gắn với múi giờ cơ sở phát sinh (hỗ trợ cả ca qua đêm qua mốc 00:00) thay vì xen kẽ máy móc; nếu nhân viên quên chấm công ra ở ngày trước, lượt chấm ngày hôm sau không bị gán nhầm làm lượt ra của ngày cũ.<br>**2.** Khi tiếp nhận lượt chấm ngoại tuyến đồng bộ đến trễ hoặc khi bổ sung/điều chỉnh lượt chấm bị thiếu (kể cả quên chấm vào), hệ thống tự động tái đánh giá toàn bộ chuỗi lượt chấm trong ngày công theo thứ tự thời gian; có quy tắc rõ ràng cho trường hợp phát sinh nhiều hơn 2 lượt chấm trong ngày.<br>**3.** Tự động phân loại đúng giờ, đi trễ (kèm số phút), về sớm, tăng ca (làm tròn xuống theo bội số 15 phút), thiếu lượt ra hoặc bất thường; lịch công và thống kê hiển thị nhất quán `ABSENT`, `REST_DAY`, `HOLIDAY`, `ON_LEAVE`. |
| **PR-10** | **Giám sát Chấm công Thời gian thực & Thông báo Trong ứng dụng**<br>Là **Quản lý Nhân sự**, tôi muốn theo dõi tình hình chấm công tức thì tại các cơ sở và người dùng nhận thông báo quan trọng ngay trong hệ thống. | `P1` | **1.** Bảng điều khiển trực tiếp của HR/Admin cập nhật sự kiện chấm công và chỉ số tổng hợp theo thời gian thực (`<= 200 ms` trên mạng nội bộ) không cần tải lại trang, hỗ trợ lọc theo cơ sở/phòng ban.<br>**2.** Mọi người dùng đã đăng nhập nhận thông báo trong ứng dụng về các sự kiện liên quan (khóa PIN, kết quả giải trình, rút chấp thuận, khóa kỳ lương, cập nhật DSR, thu hồi phiên) kèm bộ đếm chưa đọc và thao tác đánh dấu đã đọc. |
| **PR-11** | **Tự phục vụ Nhân viên, Lịch công Cá nhân & Quy trình Giải trình**<br>Là **Nhân viên (mọi vai trò)**, tôi muốn xem lịch công cá nhân và gửi đơn giải trình khi đi trễ, về sớm, bất thường hoặc quên chấm công để HR xem xét minh bạch. | `P0` | **1.** Mọi nhân sự có mã nhân viên (kể cả HR, DPO, Admin) đều truy cập được không gian tự phục vụ cá nhân để xem lịch công, cài PIN, quản lý chấp thuận và gửi đơn giải trình.<br>**2.** Đơn giải trình hỗ trợ cả hai loại: điều chỉnh bản ghi chấm công hiện có và bổ sung lượt chấm bị thiếu (quên chấm vào/ra hoặc vắng mặt), nộp trong vòng `30 ngày` khi kỳ lương đang mở.<br>**3.** Quản lý Nhân sự (hoặc Quản trị viên trong kịch bản dự phòng có gắn cờ kiểm toán) xem xét phê duyệt (tự động cập nhật hoặc tạo mới bản ghi công và tái đánh giá chuỗi thời gian theo ca) hoặc từ chối kèm lý do bắt buộc; hệ thống chặn tuyệt đối việc tự phê duyệt đơn giải trình của chính mình. |
| **PR-12** | **Điều chỉnh Công Thủ công có Lịch sử Bất biến**<br>Là **Quản lý Nhân sự**, tôi muốn điều chỉnh hoặc bổ sung thủ công bản ghi chấm công trong trường hợp đặc biệt kèm lý do bắt buộc và lưu vết đầy đủ để đối soát khiếu nại. | `P0` | **1.** Quản lý Nhân sự (hoặc Quản trị viên trong kịch bản dự phòng có gắn cờ kiểm toán) có thể điều chỉnh thời gian/trạng thái hoặc bổ sung bản ghi công thủ công khi kỳ lương tương ứng đang mở (không được tự điều chỉnh bản ghi của chính mình).<br>**2.** Mọi thao tác điều chỉnh đều bắt buộc nhập lý do, tự động tính lại chỉ số công liên quan và lưu vào lịch sử chỉnh sửa bất biến kèm nhật ký kiểm toán. |
| **PR-13** | **Khóa Kỳ tính lương Hàng tháng & Xuất Báo cáo An toàn**<br>Là **Quản lý Nhân sự & Quản trị viên**, tôi muốn chỉ khóa kỳ công khi toàn bộ vướng mắc công trong kỳ đã được xử lý dứt điểm trước khi xuất báo cáo sang bộ phận tính lương. | `P0` | **1.** Hệ thống **chặn khóa kỳ lương (`OPEN -> LOCKED`)** nếu trong kỳ đó vẫn còn bất kỳ đơn giải trình trạng thái `PENDING`, bản ghi chấm công trạng thái `INCOMPLETE` hoặc bản ghi lỗi đồng bộ trạng thái `OPEN` chưa giải quyết; thông báo lỗi phải liệt kê chính xác số lượng tồn đọng của từng nhóm.<br>**2.** Khi kỳ lương đạt trạng thái `LOCKED`, hệ thống chặn mọi chấm công mới/đồng bộ, giải trình, điều chỉnh công và sửa/hủy nghỉ phép, ngày lễ, phân ca hồi tố thuộc kỳ đó; chỉ Quản trị viên được mở khóa kèm lý do bắt buộc và ghi kiểm toán.<br>**3.** HR/Admin xuất bảng công đã lọc (theo cơ sở, phòng ban, nhân viên, khoảng ngày, tối đa `5,000` dòng, gồm phút đi trễ và phút tăng ca) ra tệp bảng tính Excel an toàn chống chèn công thức độc hại. |
| **PR-14** | **Vòng đời Nhân sự Độc lập, Tự đặt lại Mật khẩu, Phân quyền RBAC & SoD**<br>Là **Quản trị viên, Quản lý Nhân sự & Nhân viên**, tôi muốn quản lý vòng đời nhân sự độc lập với sinh trắc học, cho phép nhân viên tự đặt lại mật khẩu khi quên và thu hồi phiên/mẫu trong `<= 1 giây` khi có thay đổi bảo mật. | `P0` | **1.** Trạng thái làm việc của nhân viên (`ACTIVE`, `SUSPENDED`, `TERMINATED`) tách biệt hoàn toàn với trạng thái chấp thuận sinh trắc học; nhân viên từ chối sinh trắc học vẫn hoạt động bình thường ở trạng thái `ACTIVE`.<br>**2.** Mọi nhân sự quên mật khẩu đăng nhập có thể tự yêu cầu đặt lại mật khẩu qua email nội bộ (mã/liên kết dùng một lần hiệu lực `15 phút`, giới hạn tần suất tối đa `5` lần/giờ mỗi email/IP, phản hồi trung lập không làm lộ email có tồn tại hay không, thu hồi toàn bộ phiên đang mở trong `<= 1 giây` khi đổi thành công).<br>**3.** Khi nhân viên bị tạm khóa hoặc nghỉ việc (`TERMINATED` là trạng thái kết thúc không thể kích hoạt lại), toàn bộ phiên đăng nhập bị thu hồi trong `<= 1 giây` và mẫu sinh trắc học bị vô hiệu hóa, phát lệnh xóa tới cụm Kiosk trong `<= 5 giây`; cấm tự tạm khóa/chấm dứt tài khoản của chính mình và cấm tạm khóa hoặc chấm dứt Quản trị viên đang hoạt động cuối cùng.<br>**4.** Chỉ Quản trị viên thay đổi vai trò RBAC (chặn hạ cấp Quản trị viên cuối cùng); Quản lý Nhân sự chỉ quản lý vòng đời và đặt lại thông tin xác thực cho tài khoản `EMPLOYEE` (không được đặt lại thông tin xác thực, tạm khóa hoặc chấm dứt tài khoản `ADMIN`, `DPO` hay `HR_MANAGER` khác); phân tách rạch ròi quyền quyết định tuân thủ của DPO với quyền vận hành hệ thống của Quản trị viên và quyền vận hành công/lương của HR. |
| **PR-15** | **Quản lý Đội Thiết bị Kiosk theo Cơ sở & Giám sát Trực tuyến**<br>Là **Quản trị viên**, tôi muốn quản lý tập trung các Kiosk gắn theo từng cơ sở, phát hiện sớm thiết bị mất kết nối và xoay vòng khóa định danh khi cần thiết. | `P1` | **1.** Quản trị viên đăng ký, gắn cơ sở (`Site`), cập nhật vị trí, kích hoạt/vô hiệu hóa và theo dõi trạng thái trực tuyến của từng Kiosk.<br>**2.** Hệ thống tự động cảnh báo ngoại tuyến khi Kiosk mất tín hiệu quá `5 phút`, tách biệt rõ giữa mất kết nối mạng và thiết bị bị vô hiệu hóa.<br>**3.** Quản trị viên có thể xoay vòng thông tin định danh bí mật của Kiosk, vô hiệu hóa khóa cũ trong `<= 1 giây` và ghi nhận kiểm toán. |
| **PR-16** | **Nhật ký Kiểm toán Bất biến Toàn hệ thống**<br>Là **Quản trị viên & DPO**, tôi muốn mọi thay đổi nhạy cảm về bảo mật, nhân sự, dữ liệu công và tuân thủ được ghi nhận bất biến để phục vụ truy vết và thanh tra. | `P0` | **1.** Mọi hành động nhạy cảm (đăng nhập/đổi hoặc tự đặt lại mật khẩu, đổi vai trò, đặt lại thông tin xác thực, thay đổi vòng đời nhân sự, nhập dữ liệu hàng loạt, chấp thuận/rút chấp thuận, xử lý DSR, xóa dữ liệu sinh trắc học, duyệt giải trình, sửa công, khóa/mở khóa kỳ lương, quản trị Kiosk, xử lý lỗi đồng bộ) đều được ghi nhật ký bất biến kèm giá trị trước/sau.<br>**2.** Quản trị viên có quyền tra cứu và lọc nhật ký kiểm toán toàn hệ thống ở chế độ chỉ đọc; DPO chỉ được tra cứu chỉ đọc lát cắt nhật ký thuộc phạm vi tuân thủ; không tồn tại chức năng chỉnh sửa hay xóa nhật ký kiểm toán. |
| **PR-17** | **Nhập hàng loạt Hồ sơ Nhân sự từ Tệp & Khởi tạo Hệ thống Ban đầu**<br>Là **Quản lý Nhân sự & Quản trị viên**, tôi muốn nhập hàng loạt hồ sơ nhân sự từ tệp bảng tính khi triển khai mới hoặc mở rộng cơ sở để tránh nhập tay từng bản ghi. | `P1` | **1.** Hệ thống cung cấp luồng khởi tạo tài khoản `ADMIN` đầu tiên khi triển khai trên cơ sở dữ liệu trống (`0` tài khoản).<br>**2.** `HR_MANAGER`/`ADMIN` có thể tải tệp mẫu chuẩn và nhập hàng loạt hồ sơ nhân sự (`HR_MANAGER` chỉ được nhập vai trò `role == EMPLOYEE` theo SoD) từ tệp `.xlsx`/`.csv` (tối đa `1,000` dòng dữ liệu, dung lượng `<= 5 MB`/tệp).<br>**3.** Hệ thống kiểm tra toàn bộ dòng trước khi lưu theo nguyên tắc tất-cả-hoặc-không (all-or-nothing: chặn trùng mã nhân viên/email, sai cơ sở/phòng ban); nếu có lỗi thì không ghi bán phần và trả báo cáo lỗi chi tiết theo từng số dòng và tên cột; khi nhập thành công ghi nhận `AuditLog` tổng hợp. |

---

## Assumptions

- **Điều kiện lắp đặt Kiosk:** Kiosk được bố trí trong khu vực có mái che với độ rọi ánh sáng ổn định `>= 150 lux`, hạn chế ngược sáng trực tiếp, khoảng cách đứng của nhân viên khoảng `0.4–0.8 m`.
- **Hạ tầng mạng nội bộ:** Mạng nội bộ giữa Kiosk và Dịch vụ Trung tâm duy trì độ trễ điển hình `<= 50 ms` trong điều kiện bình thường; các sự cố gián đoạn tạm thời được hấp thụ bởi hàng đợi ngoại tuyến tại Kiosk.
- **Quy mô tập mẫu trên mỗi cơ sở:** Mỗi cơ sở (`Site`) có tối đa `1,000` nhân viên đang hoạt động sử dụng chung tập mẫu sinh trắc học trên các Kiosk của cơ sở đó (doanh nghiệp nhiều cơ sở phân vùng tập mẫu theo `Site`).
- **Tổ chức nhân sự phê duyệt tối thiểu:** Doanh nghiệp duy trì tối thiểu `2` tài khoản có thẩm quyền phê duyệt công (`HR_MANAGER` hoặc phương án dự phòng có kiểm toán) để tránh bế tắc khi áp dụng nguyên tắc cấm tự phê duyệt (`No Self-Approval`).
- **Đồng bộ thời gian hệ thống:** Các máy chủ và thiết bị Kiosk trong mạng doanh nghiệp có thể đồng bộ đồng hồ chuẩn qua dịch vụ thời gian nội bộ (NTP).

---

## Business Constraints

- **Chạy trên phần cứng CPU phổ thông:** Mọi tác vụ nhận diện khuôn mặt và chống giả mạo tại Kiosk phải vận hành thời gian thực trên máy tính để bàn cấu hình CPU phổ thông, không yêu cầu đầu tư GPU chuyên dụng.
- **Nguyên tắc Zero-Photo-Upload:** Nghiêm cấm lưu trữ ảnh khuôn mặt thô xuống đĩa hoặc truyền ảnh thô qua mạng ở mọi thành phần hệ thống.
- **Tuân thủ Luật 91/2025/QH15 và Nghị định 356/2025/NĐ-CP (`[GIẢ ĐỊNH]` về ngưỡng thời hạn cụ thể):** Bắt buộc thu thập chấp thuận có thông tin trước khi xử lý sinh trắc học, cho phép từ chối/rút chấp thuận không phân biệt đối xử, mã hóa mẫu sinh trắc học, hỗ trợ DSR có hạn xử lý (`72 giờ làm việc` — `[GIẢ ĐỊNH]`) và tự động xóa vĩnh viễn không vượt quá `20 ngày` nghỉ việc / `7 ngày` rút chấp thuận (`[GIẢ ĐỊNH]`).
- **Toàn vẹn mốc thời gian chấm công:** Hệ thống áp dụng giới hạn sai lệch thời gian tương lai chặt chẽ cho dữ liệu chấm công (tối đa `2 phút`) để ngăn gian lận chỉnh giờ thiết bị.

---

## Risks

> [!NOTE]
> Phần này chỉ ghi nhận các rủi ro cấp độ sản phẩm, vận hành và tuân thủ nghiệp vụ; không bao gồm rủi ro kỹ thuật và hạ tầng chi tiết.

| Rủi ro Sản phẩm | Mức độ Ảnh hưởng | Biện pháp Giảm thiểu |
| :--- | :--- | :--- |
| **Tâm lý e ngại hoặc từ chối sinh trắc học:** Nhân viên từ chối ký chấp thuận hoặc rút chấp thuận làm giảm tỷ lệ chấm công bằng khuôn mặt. | Cao | Minh bạch cam kết Zero-Photo-Upload trên màn hình chấp thuận; tách trạng thái sinh trắc học khỏi trạng thái làm việc và đảm bảo chấm công bằng mã PIN dự phòng hoạt động bình đẳng cả trực tuyến lẫn ngoại tuyến. |
| **Ma sát nhận diện do đồ bảo hộ (PPE) và ánh sáng nhà máy:** Khẩu trang, kính bảo hộ hoặc ngược sáng gây tăng tỷ lệ từ chối sai và ùn tắc giờ cao điểm. | Trung bình | Hướng dẫn căn chỉnh trực quan thời gian thực, hỗ trợ đăng ký lại khuôn mặt khi thay đổi ngoại hình và luôn sẵn sàng mã PIN 6 chữ số dự phòng. |
| **Sai lệch công do quên chấm công hoặc ca qua đêm:** Quên chấm công ra hoặc hiểu nhầm ranh giới ca qua đêm dẫn đến tranh chấp cuối tháng. | Cao | Áp dụng cửa sổ ghép cặp ca thông minh (không xen kẽ mù quáng), hiển thị minh bạch lịch công cá nhân, cho phép gửi đơn giải trình bổ sung lượt chấm bị thiếu trong 30 ngày và khóa kỳ lương trước khi xuất bảng công. |
| **Vi phạm thời hạn tuân thủ pháp lý:** Xử lý DSR chậm hạn hoặc lưu giữ mẫu sinh trắc học quá 20 ngày nghỉ việc / 7 ngày rút chấp thuận. | Cao | Trao quyền giám sát và quyết định độc lập cho DPO, tích hợp cảnh báo hạn xử lý DSR và tự động chạy tác vụ xóa cứng định kỳ theo giờ có kiểm toán. |
| **Rủi ro bảo mật thiết bị Kiosk ngoại tuyến kéo dài:** Kiosk bị mất kết nối dài ngày có thể giữ tập mẫu/bản băm PIN cũ của nhân viên đã nghỉ việc hoặc bị xâm nhập vật lý. | Cao | Phân vùng tập mẫu theo cơ sở (`Site`), không lưu tập mẫu sinh trắc học dạng rõ trên đĩa, áp dụng thời hạn hết hạn bộ đệm ngoại tuyến và hỗ trợ vô hiệu hóa/xoay vòng định danh Kiosk tức thì. |
| **Nghẽn đồng bộ giờ cao điểm & tồn đọng bản ghi lỗi:** Nhiều Kiosk đồng loạt đồng bộ sau sự cố mạng hoặc phát sinh bản ghi lỗi không ai xử lý. | Trung bình | Đồng bộ theo lô lũy đẳng có kiểm soát nhịp, cô lập bản ghi lỗi vào danh sách lỗi đồng bộ kèm cảnh báo và quy trình giải tỏa rõ ràng cho Quản trị viên/HR. |

---

## Open Questions

1. **Tích hợp tự động với hệ thống tính lương / ERP (v2.0):** Doanh nghiệp có cần kết nối API hai chiều trực tiếp với phần mềm tính lương và hệ thống quản lý nghỉ phép nội bộ ở giai đoạn sau thay cho luồng xuất/nhập bảng tính hiện tại không?
2. **Chính sách ẩn danh hóa nhật ký kiểm toán dài hạn:** Sau thời hạn lưu trữ hồ sơ lao động/kế toán (ví dụ 5–10 năm), nhật ký kiểm toán có chứa thông tin định danh nhân viên (`email`, bản ghi trước/sau) cần được lưu trữ lạnh nguyên trạng hay ẩn danh hóa trường cá nhân?
3. **[ĐÃ CHỐT MẶC ĐỊNH — `[GIẢ ĐỊNH]`] Ngưỡng thời hạn hết hạn bộ đệm ngoại tuyến trên Kiosk:** Đã khóa giá trị mặc định `Offline Cache TTL = 24 giờ` (cấu hình linh hoạt theo từng Kiosk từ `1` đến `168 giờ`), chờ xác nhận pháp chế chính thức theo SLA mất mạng thực tế của từng nhà máy.
