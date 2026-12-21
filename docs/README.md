---
status: approved
owner: Governance Lead
inputs: []
---

# Trung tâm Tài liệu SDLC

## Overview

- **Phạm vi:** Quản trị hệ thống tài liệu SDLC của Hệ thống Chấm công Khuôn mặt Doanh nghiệp (FAS): yêu cầu sản phẩm, đặc tả yêu cầu phần mềm, kiến trúc, bản ghi quyết định kiến trúc (ADR) và hợp đồng giao tiếp.
- **Độc lập triển khai:** Áp dụng tuyệt đối cho `prd`/`srs` và nghiêm cấm mọi đường dẫn thư mục mã nguồn, tệp mã nguồn (Java, Python, TypeScript/React, QML) hay tên lớp/ký hiệu triển khai nội bộ trên toàn bộ `docs/`. Riêng `architecture` và `ADR` được phép nêu tên thành phần logic và phiên bản stack công nghệ chuẩn (không khóa cứng bản vá cụ thể). Mọi đồng bộ giữa các phân hệ đi qua thư mục hợp đồng `design/contracts/`.
- **Sơ đồ dạng mã:** Mọi sơ đồ dùng khối mã `mermaid` trong Markdown; không lưu tệp ảnh nhị phân.
- **Phạm vi liên kết:** Tài liệu trong `docs/` chỉ liên kết tới tài liệu khác trong `docs/`.

---

## TOC

| Tài liệu | Mục đích | Chủ sở hữu |
| :--- | :--- | :--- |
| [`analysis/prd.md`](analysis/prd.md) | Yêu cầu sản phẩm (`PR`), KPI, chân dung người dùng, phạm vi, giả định, ràng buộc và rủi ro sản phẩm | Product Owner |
| [`analysis/srs.md`](analysis/srs.md) | Đặc tả yêu cầu phần mềm (`FR`, `NFR`), từ điển thuật ngữ, mô hình miền, vòng đời dữ liệu và RBAC | System Analyst |
| [`design/architecture.md`](design/architecture.md) | Kiến trúc hệ thống: góc nhìn logic, kỹ thuật, bảo mật, xuyên suốt và rủi ro kỹ thuật | System Architect |
| [`design/contracts/openapi.yaml`](design/contracts/openapi.yaml) | Hợp đồng REST API giữa Kiosk, Web Portal và Backend | System Architect |
| [`design/contracts/schema.sql`](design/contracts/schema.sql) | Lược đồ vật lý cơ sở dữ liệu quan hệ trung tâm | System Architect |
| [`design/contracts/ui-ux.yaml`](design/contracts/ui-ux.yaml) | Hợp đồng giao diện: luồng màn hình và trạng thái tương tác | System Architect |
| [`design/contracts/stomp-websocket.yaml`](design/contracts/stomp-websocket.yaml) | Biến thể có lý do: hợp đồng thời gian thực WebSocket STOMP 1.2 | System Architect |
| [`design/adr/ADR-0001-zero-photo-upload-multi-pose.md`](design/adr/ADR-0001-zero-photo-upload-multi-pose.md) | Xử lý sinh trắc học tại biên không tải ảnh thô, đăng ký & đăng ký lại đa góc | System Architect |
| [`design/adr/ADR-0002-edge-sqlite-wal-offline-sync.md`](design/adr/ADR-0002-edge-sqlite-wal-offline-sync.md) | Hàng đợi ngoại tuyến SQLite WAL, đồng bộ lô lũy đẳng, DLQ & giới hạn TTL bộ đệm | System Architect |
| [`design/adr/ADR-0003-central-aes-256-gcm-crypto.md`](design/adr/ADR-0003-central-aes-256-gcm-crypto.md) | Mã hóa AES-256-GCM, vòng đời mẫu sinh trắc học & giới hạn tuân thủ | System Architect |
| [`design/adr/ADR-0004-stomp-websocket-realtime-feed.md`](design/adr/ADR-0004-stomp-websocket-realtime-feed.md) | Truyền sự kiện thời gian thực qua WebSocket STOMP 1.2 phân vùng theo cơ sở | System Architect |
| [`design/adr/ADR-0005-pin-fallback-and-lockout.md`](design/adr/ADR-0005-pin-fallback-and-lockout.md) | Chấm công PIN 6 chữ số dự phòng (trực tuyến xuyên cơ sở & ngoại tuyến gắn thiết bị) | System Architect |
| [`design/adr/ADR-0006-timeline-attendance-evaluation-and-incomplete-sweep.md`](design/adr/ADR-0006-timeline-attendance-evaluation-and-incomplete-sweep.md) | Đánh giá công theo trục thời gian, khóa tuần tự, chặn khóa kỳ & quét quá hạn `INCOMPLETE` | System Architect |
| [`design/adr/ADR-0007-decoupled-lifecycle-sod-and-no-self-approval.md`](design/adr/ADR-0007-decoupled-lifecycle-sod-and-no-self-approval.md) | Tách vòng đời nhân sự/sinh trắc học, thực thi SoD & chống tự phê duyệt tại lõi | System Architect |
| [`design/adr/ADR-0008-bulk-import-bootstrap-and-password-reset.md`](design/adr/ADR-0008-bulk-import-bootstrap-and-password-reset.md) | Nhập hàng loạt không mật khẩu sẵn, khởi tạo `ADMIN` qua env & đặt lại mật khẩu SMTP bất đồng bộ | System Architect |

---

## ID

Mã định danh ổn định, duy nhất toàn hệ thống. Chỉ năm họ mã sau được phép tồn tại trong `docs/`; không được tạo họ mã khác.

| Tiền tố | Ý nghĩa | Ví dụ | Định nghĩa tại |
| :--- | :--- | :--- | :--- |
| `PR` | Yêu cầu sản phẩm | `PR-01` | `analysis/prd.md` |
| `FR` | Yêu cầu chức năng | `FR-01` | `analysis/srs.md` |
| `NFR` | Yêu cầu phi chức năng | `NFR-01` | `analysis/srs.md` |
| `ADR` | Bản ghi quyết định kiến trúc | `ADR-0001` | `design/adr/ADR-0001..0008` |
| `UI` | Màn hình giao diện | `UI-01` | `design/contracts/ui-ux.yaml` |

### Traceability Key Convention

Mỗi hợp đồng giao tiếp sử dụng cú pháp khóa truy xuất chuẩn hóa dưới đây để liên kết trực tiếp về mã yêu cầu trong `srs`:

| Hợp đồng | Vị trí & Cú pháp Khóa Truy xuất | Ví dụ |
| :--- | :--- | :--- |
| `openapi.yaml` | Gắn `[FR-xx]` trong trường `summary` của từng operation và tổng hợp phạm vi tại `info.description` | `summary: "Nhập hàng loạt hồ sơ nhân sự [FR-22]"` |
| `schema.sql` | Chú thích SQL dạng `-- ... [FR-xx]` ngay trên định nghĩa bảng liên quan | `-- Bảng nhật ký chấm công [FR-13]` |
| `stomp-websocket.yaml` | Gắn `[FR-xx]` trong mô tả kênh (`destinations.outbound[].summary`) và mô tả header | `summary: "[FR-14] Luồng phát sóng sự kiện điểm danh hợp lệ theo thời gian thực tới Bảng điều khiển Web Portal"` |
| `ui-ux.yaml` | Danh sách mảng khóa `traces: ["[FR-xx]"]` trên từng màn hình | `traces: ["[FR-19]", "[FR-22]"]` |

---

## Frontmatter

Mọi tệp Markdown trong `docs/` bắt đầu bằng khối YAML frontmatter gồm ba khóa:

```yaml
---
status: draft | approved | deprecated      # ADR: proposed | accepted | deprecated | superseded
owner: <vai trò chịu trách nhiệm>
inputs: [<token tài liệu đầu vào>]
---
```

- **`status`:** Tài liệu thường dùng `draft` | `approved` | `deprecated`. ADR dùng `proposed` | `accepted` | `deprecated` | `superseded`.
- **`owner`:** `Product Owner` cho prd, `System Analyst` cho srs, `System Architect` cho architecture, hợp đồng và ADR, `Governance Lead` cho README.
- **`inputs`:** Dùng đúng các token ngắn `prd`, `srs`, `architecture`, `openapi`, `stomp-websocket`, không dùng đường dẫn.

| Tài liệu | `inputs` |
| :--- | :--- |
| prd | `[]` |
| srs | `[prd]` |
| architecture | `[srs, prd]` |
| openapi.yaml, schema.sql, stomp-websocket.yaml | `[srs, architecture]` |
| ui-ux.yaml | `[prd, srs, architecture, openapi, stomp-websocket]` |
| ADR | các tài liệu bị ảnh hưởng (ví dụ `[architecture]`) |
| README | `[]` |

---

## Documentation Rules

### References to inputs only

- Mỗi tài liệu chỉ được trích dẫn các tài liệu đã khai báo trong `inputs` của chính nó. Tài liệu cấp trên không tham chiếu ngược xuống tài liệu cấp dưới.
- Không cho phép kế thừa gián tiếp (`A -> B -> C`); mọi tài liệu phải khai báo trực tiếp toàn bộ nguồn nội dung trong `inputs`.
- Không có ngoại lệ cho ADR: ADR trích dẫn architecture, còn architecture không bao giờ trích dẫn ADR.
- Mọi `FR` và `NFR` truy xuất về `PR`; các hợp đồng truy xuất về srs và architecture theo bảng `inputs` ở trên.

```mermaid
flowchart TD
    prd --> srs
    prd --> architecture
    srs --> architecture
    srs --> openapi["openapi.yaml"]
    architecture --> openapi
    srs --> schema["schema.sql"]
    architecture --> schema
    srs --> stomp["stomp-websocket.yaml"]
    architecture --> stomp
    prd --> uiux["ui-ux.yaml"]
    srs --> uiux
    architecture --> uiux
    openapi --> uiux
    stomp --> uiux
    affected["Các tài liệu bị ảnh hưởng"] --> adr["ADR-0001..0008"]
```

### Ownership

| Vai trò | Trách nhiệm |
| :--- | :--- |
| **Governance Lead** | Cấu trúc `docs/`, quy ước định danh, chuẩn frontmatter, tính nhất quán truy xuất (README) |
| **Product Owner** | Tầm nhìn, KPI, phạm vi, chân dung người dùng, `PR` và rủi ro sản phẩm (prd) |
| **System Analyst** | Thuật ngữ, `FR`/`NFR`, mô hình miền, vòng đời dữ liệu, phân quyền (srs) |
| **System Architect** | Kiến trúc, rủi ro kỹ thuật, ADR và hợp đồng giao tiếp |

### Split Policy

- Mặc định mỗi vai trò một tệp. Khi một tài liệu vượt `30` `FR` hoặc khoảng `800` dòng, tách thành thư mục theo miền nghiệp vụ.
- Khi tách, `inputs` và mã định danh đi theo từng miền, không làm đứt chuỗi truy xuất về prd.

### Contract Variants

| Hợp đồng | Trạng thái | Mục đích |
| :--- | :--- | :--- |
| `openapi.yaml` | Bắt buộc | Hợp đồng REST API |
| `schema.sql` | Bắt buộc | Lược đồ cơ sở dữ liệu |
| `ui-ux.yaml` | Bắt buộc | Hợp đồng giao diện |
| `stomp-websocket.yaml` | Biến thể duy nhất được phép | Hợp đồng thời gian thực kiểu AsyncAPI, vì OpenAPI không mô tả được STOMP |

Ba hợp đồng `openapi.yaml`, `schema.sql`, `ui-ux.yaml` là bắt buộc; `stomp-websocket.yaml` là biến thể duy nhất được phê duyệt. Không cho phép tồn tại `data-contract.json` hay `contracts/README.md`.

### Language and heading rule

- Tiêu đề mục viết bằng tiếng Anh; nội dung viết bằng tiếng Việt.
