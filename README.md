# Enterprise Face Attendance System (FAS)

Hệ thống chấm công nhận diện khuôn mặt phân tán 3 tầng dành cho doanh nghiệp, thiết kế theo các nguyên tắc bảo mật và quyền riêng tư sinh trắc học (Luật 91/2025/QH15 & Nghị định 356/2025/NĐ-CP):

- **Zero-Photo-Upload:** Không truyền tải qua mạng và không lưu trữ ảnh chụp hay khung hình camera thô. Trạm Kiosk chỉ trích xuất vector đặc trưng 512 chiều (ArcFace) ngay tại biên.
- **Anti-Spoofing & Anti-Replay:** Kiểm tra thực thể sống (MiniFASNet Liveness) trước khi trích xuất đặc trưng; áp dụng bộ đệm chống điểm danh lặp 120 giây tại Kiosk RAM và máy chủ trung tâm.
- **Mã hóa & Lưu trữ có thời hạn:** Toàn bộ mẫu sinh trắc học trong cơ sở dữ liệu được mã hóa AES-256-GCM và tự động xóa vĩnh viễn sau 20 ngày kể từ khi nhân sự nghỉ việc.

---

## Kiến Trúc Hệ Thống

```mermaid
flowchart LR
    Kiosk["1. Kiosk Desktop App<br/>(Python / PySide6 / ONNX)<br/>• YuNet Face Detection<br/>• MiniFASNet Liveness<br/>• ArcFace 512D Embedding<br/>• SQLite WAL Offline Queue"]

    BE["2. Backend Service<br/>(Java 21 / Spring Boot 4.1)<br/>• REST APIs & JWT Auth<br/>• Shift Engine & 120s Cooldown<br/>• AES-256-GCM Encryption<br/>• STOMP WebSocket Broker"]

    Web["3. Web Portal<br/>(React 19 / TS / Tailwind v4)<br/>• Live Attendance & Kiosk Status<br/>• Consent & OTP Onboarding<br/>• Shift, Excuse & DPO Portal"]

    DB[("PostgreSQL 16<br/>(Flyway V1–V14)")]

    Kiosk -->|"REST: POST /api/v1/kiosk/punch"| BE
    BE -->|"STOMP: /topic/kiosk-gallery/{siteId}"| Kiosk
    BE -->|"STOMP: /topic/live-attendance, /topic/kiosk-status"| Web
    Web -->|"REST: /api/v1/*"| BE
    BE <--> DB
```

---

## Cấu Trúc Kho Mã Nguồn

| Thư mục | Vai trò | Công nghệ chính |
| :--- | :--- | :--- |
| [`apps/backend-service/`](apps/backend-service/README.md) | Máy chủ nghiệp vụ trung tâm & STOMP broker | Java 21, Spring Boot 4.1.1, PostgreSQL 16, Flyway (V1–V14) |
| [`apps/kiosk-app/`](apps/kiosk-app/README.md) | Ứng dụng trạm điểm danh biên (Edge HMI) | Python 3.11+, PySide6 (QML), OpenCV, ONNX Runtime, SQLite |
| [`apps/web-portal/`](apps/web-portal/README.md) | Cổng quản trị HR/DPO & tự phục vụ nhân viên | React 19, TypeScript, Vite, Tailwind CSS v4, Zustand |
| [`docs/design/contracts/`](docs/design/contracts/) | Hợp đồng giao tiếp liên phân hệ | OpenAPI 3.0.3 (`openapi.yaml`), STOMP 1.2 (`stomp-websocket.yaml`) |
| [`database/`](database/README.md) | Dữ liệu mẫu (seeds) & kịch bản vận hành CSDL | PostgreSQL 16 SQL |
| [`docs/`](docs/README.md) | Tài liệu phân tích, thiết kế & đặc tả tính năng | Markdown, Mermaid |
| [`scripts/`](scripts/README.md) | Tải mô hình ONNX & kiểm tra hợp đồng/tài liệu | Python 3 |
| [`tests/`](tests/README.md) | Bộ kiểm thử tích hợp & E2E liên phân hệ | Pytest, Playwright |

---

## Khởi Chạy Nhanh (Quickstart)

### 1. Khởi động cụm dịch vụ Backend, Web Portal & PostgreSQL

Sao chép tệp cấu hình môi trường (nếu chưa có `.env`) và khởi chạy qua Docker Compose:

```bash
cp .env.example .env
docker compose up -d --build
```

(Tùy chọn) Nạp bộ dữ liệu mẫu Staging:

```bash
docker exec -i fas-postgres psql -U fas_admin -d fas_db < database/seeds/seed-staging-data.sql
```

**Địa chỉ truy cập (Docker):**
- **Web Portal (Nginx):** [http://localhost:3000](http://localhost:3000)
- **Backend Swagger UI:** [http://localhost:8080/swagger-ui.html](http://localhost:8080/swagger-ui.html)
- **Backend Health:** [http://localhost:8080/actuator/health](http://localhost:8080/actuator/health)
- **PostgreSQL:** `localhost:5432` (`fas_db` / `fas_admin`)

Các tệp Docker Compose hiện có: `docker-compose.yml` (dev), `docker-compose.staging.yml` (staging), `docker-compose.prod.yml` (production) và `docker-compose.e2e.yml` (full-stack E2E).

**Tài khoản mặc định:**
- Quản trị viên khởi tạo (bootstrap): cấu hình qua `BOOTSTRAP_ADMIN_EMAIL` và `BOOTSTRAP_ADMIN_PASSWORD` trong `.env` (không còn mật khẩu mặc định cứng trong `docker-compose.yml`).
- Sau khi nạp `seed-staging-data.sql`: `staging-admin@fas.company.com` / `Staging@FAS2026!`

### 2. Chạy Web Portal ở chế độ Phát triển (Local Dev)

```bash
cd apps/web-portal
npm install
# Đặt VITE_ENABLE_MOCK=true trong apps/web-portal/.env để chạy độc lập với Mock Server
# hoặc VITE_ENABLE_MOCK=false để kết nối Backend thực tại :8080
npm run dev
```

### 3. Khởi chạy Trạm Kiosk Desktop

Tải trọng số các mô hình ONNX (lần đầu), cấu hình `apps/kiosk-app/.env` (`APP_ENV=dev|staging|prod`, xem [`apps/kiosk-app/README.md`](apps/kiosk-app/README.md)) và khởi chạy:

```bash
python scripts/setup/download_kiosk_models.py
cd apps/kiosk-app
python main.py
```

---

## Kiểm Thử & Kiểm Tra Chất Lượng

Mỗi phân hệ sử dụng chuỗi công cụ kiểm định độc lập tại thư mục con tương ứng (xem thêm [`tests/README.md`](tests/README.md)):

```bash
# Backend Service (thêm clean verify -B để chạy full IT + JaCoCo)
cd apps/backend-service && ./mvnw test && ./mvnw checkstyle:check
# hoặc:
cd apps/backend-service && ./mvnw clean verify -B

# Kiosk Desktop App
cd apps/kiosk-app && pytest && ruff check .

# Web Portal
cd apps/web-portal && npm test && npm run lint && npm run build
```
