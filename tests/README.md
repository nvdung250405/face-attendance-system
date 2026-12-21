# Trung Tâm Kiểm Thử Hệ Thống & Đa Phân Hệ (`tests/`)

> **Cấp độ không gian:** Cấp 2 (Testing Hub)  
> **Không gian cha:** [`README.md`](../README.md) (Thư mục Gốc)  
> **Trách nhiệm cốt lõi:** Quản lý và điều phối toàn bộ các tầng kiểm thử cấp hệ thống độc lập với Unit Tests nội bộ của từng service: kiểm thử tích hợp xuyên suốt 3 hệ thống (System API), kiểm thử tự động hóa trạm Kiosk (Desktop FlaUI & QML Visual), và kiểm thử đầu-cuối Cổng Web (Playwright E2E Mock, Live & Visual).

---

## 1. Kim Tự Tháp Kiểm Thử Cấp Hệ Thống

```mermaid
flowchart TD
    T3["Tầng 3: Web Portal E2E Mock, Live & Visual (tests/web-portal/)"]
    T2["Tầng 2: Desktop Kiosk Automation & QML Visual (tests/desktop-kiosk/)"]
    T1["Tầng 1: Cross-Service API & RBAC Pytest (tests/system-api/)"]

    T3 --> T2 --> T1
```

---

## 2. Bản Đồ Điều Hướng Không Gian Kiểm Thử (Domain-to-File Index)

Hệ thống tuân thủ mô hình **Metadata 2 Cấp (Flat Two-Tier)** với cơ chế truy xuất 1-hop (Zero-Hop Indexing). Toàn bộ kịch bản và tệp điều phối kiểm thử được định vị trực tiếp dưới đây:

### 2.1. Tầng 1: System API & Cross-System Integration (`tests/system-api/`)

| Tệp kiểm thử | Phạm vi kiểm định | Công nghệ & Giao thức | Lệnh thực thi |
| :--- | :--- | :--- | :--- |
| [**`test_cross_system_flows.py`**](system-api/test_cross_system_flows.py) | 4 luồng tích hợp xuyên tầng trên Docker thật (0 mock): tự cấp mã `SITE`/`DEPT`/`SHF`/`EMP`/`KSK` qua Nginx, `KioskHttpClient` tải Gallery/PIN Vault & chấm công trực tuyến idempotent, hàng đợi `SQLiteQueueManager` ngoại tuyến & `sync-batch`, thu hồi tức thì qua STOMP `/ws` khi xoay vòng `kioskSecret` | Pytest, `KioskHttpClient`, `KioskStompWorker`, `SQLiteQueueManager`, `httpx` | `docker compose -f docker-compose.e2e.yml run --rm kiosk-e2e-runner` |
| [**`test_rbac_matrix.py`**](system-api/test_rbac_matrix.py) | Ma trận phân quyền 4 vai trò (`ADMIN`, `HR_MANAGER`, `DPO`, `EMPLOYEE`) + `UNAUTHENTICATED` trên các endpoint OpenAPI, khẳng định `200`/`401`/`403` và `application/problem+json` (RFC 9457) | Pytest, `httpx`, OpenAPI RBAC Matrix | `docker compose -f docker-compose.e2e.yml run --rm kiosk-e2e-runner` |

### 2.2. Tầng 2: Desktop Kiosk Automation & Visual Regression (`tests/desktop-kiosk/`)

| Tệp kiểm thử | Phạm vi kiểm định | Công nghệ & Giao thức | Lệnh thực thi |
| :--- | :--- | :--- | :--- |
| [**`config.py`**](desktop-kiosk/config.py) | Cấu hình trung tâm (đường dẫn `tests/reports/kiosk-app/`, DPI baselines, ngưỡng sai khác visual) | Python 3, Pathlib | N/A (Module cấu hình) |
| [**`conftest.py`**](desktop-kiosk/conftest.py) | Pytest fixtures & hook dọn dẹp cache đảm bảo Zero Root Pollution | Pytest Hooks | N/A (Fixture tự động) |
| [**`automation/run_flaui_e2e.py`**](desktop-kiosk/automation/run_flaui_e2e.py) | Tự động hóa giao diện Windows FlaUI UIA3 cho ứng dụng PySide6/QML | Python 3, FlaUI UIA3 | `python tests/desktop-kiosk/automation/run_flaui_e2e.py` |
| [**`visual/test_scaling_matrix.py`**](desktop-kiosk/visual/test_scaling_matrix.py) | Kiểm thử ma trận co giãn 9:16, ngân sách chiều cao và vùng chạm PIN đọc trực tiếp từ `Theme.qml` & `VirtualKeypad.qml` | Pytest | `cd apps/kiosk-app && pytest ../../tests/desktop-kiosk/visual/test_scaling_matrix.py -v` |
| [**`visual/test_visual_regression.py`**](desktop-kiosk/visual/test_visual_regression.py) | Kiểm thử hồi quy giao diện QML (Face Oval 4 trạng thái, PIN pad `72px`); tự `skip` kèm hướng dẫn khi thiếu baseline cục bộ (hoặc fail cứng nếu đặt `KIOSK_REQUIRE_BASELINES=1`) | Pytest, Visual Snapshot Diff | `cd apps/kiosk-app && pytest ../../tests/desktop-kiosk/visual/test_visual_regression.py -v` |
| [**`visual/run_snapshot_review.py`**](desktop-kiosk/visual/run_snapshot_review.py) | Trình xuất báo cáo so sánh ảnh chụp màn hình dạng HTML Visual Gallery | Python 3, HTML Template Generator | `python tests/desktop-kiosk/visual/run_snapshot_review.py` |

### 2.3. Tầng 3: Web Portal E2E & Visual Testing (`tests/web-portal/`)

| Tệp kiểm thử | Phạm vi kiểm định | Công nghệ & Giao thức | Lệnh thực thi |
| :--- | :--- | :--- | :--- |
| [**`playwright.config.ts`**](web-portal/playwright.config.ts) | Cấu hình Playwright E2E cho chế độ Mock API trên `desktop-chrome` & `mobile-chrome` | Playwright Test Runner | N/A (Tệp cấu hình) |
| [**`playwright.live.config.ts`**](web-portal/playwright.live.config.ts) | Cấu hình Playwright Live E2E (0 mock API) kết nối trực tiếp tới Nginx/Backend | Playwright Test Runner | N/A (Tệp cấu hình) |
| [**`playwright.visual.config.ts`**](web-portal/playwright.visual.config.ts) | Cấu hình Playwright cho kiểm thử trực quan responsive | Playwright Test Runner | N/A (Tệp cấu hình) |
| [**`runner-e2e.mjs`**](web-portal/runner-e2e.mjs) | Wrapper điều phối thực thi kịch bản E2E từ repo root | Node.js ESM | `node tests/web-portal/runner-e2e.mjs --config tests/web-portal/playwright.config.ts` |
| [**`e2e/01-auth-rbac.spec.ts`**](web-portal/e2e/01-auth-rbac.spec.ts) | Đăng nhập 4 vai trò (`ADMIN`, `HR_MANAGER`, `DPO`, `EMPLOYEE`), điều hướng phân quyền, bảo vệ route (Mock API) | Playwright, TypeScript | `node tests/web-portal/runner-e2e.mjs --config tests/web-portal/playwright.config.ts tests/web-portal/e2e/01-auth-rbac.spec.ts` |
| [**`e2e/02-privacy-consent.spec.ts`**](web-portal/e2e/02-privacy-consent.spec.ts) | Quy trình đồng thuận sinh trắc học theo Luật 91/2025/QH15 & Nghị định 356/2025/NĐ-CP, chính sách xóa dữ liệu 20 ngày | Playwright, TypeScript | `node tests/web-portal/runner-e2e.mjs --config tests/web-portal/playwright.config.ts tests/web-portal/e2e/02-privacy-consent.spec.ts` |
| [**`e2e/03-live-dashboard.spec.ts`**](web-portal/e2e/03-live-dashboard.spec.ts) | Bảng giám sát quân số thời gian thực, KPI thẻ điểm, kết nối STOMP WebSocket | Playwright, TypeScript | `node tests/web-portal/runner-e2e.mjs --config tests/web-portal/playwright.config.ts tests/web-portal/e2e/03-live-dashboard.spec.ts` |
| [**`e2e/04-shift-operations.spec.ts`**](web-portal/e2e/04-shift-operations.spec.ts) | Quản trị danh mục ca, gán ca nhân viên, phát hiện xung đột 409, bảo vệ ca khóa | Playwright, TypeScript | `node tests/web-portal/runner-e2e.mjs --config tests/web-portal/playwright.config.ts tests/web-portal/e2e/04-shift-operations.spec.ts` |
| [**`e2e/05-excuse-payroll.spec.ts`**](web-portal/e2e/05-excuse-payroll.spec.ts) | Duyệt đơn giải trình kèm ghi chú kiểm toán, chống trùng lặp 409, chốt/mở bảng lương có lý do | Playwright, TypeScript | `node tests/web-portal/runner-e2e.mjs --config tests/web-portal/playwright.config.ts tests/web-portal/e2e/05-excuse-payroll.spec.ts` |
| [**`e2e-live/web-live.spec.ts`**](web-portal/e2e-live/web-live.spec.ts) | Kịch bản trình duyệt thật 0 mock API: đăng nhập Admin, tạo cơ sở tự cấp mã `SITE-*` trên `/admin/sites`, kiểm tra dữ liệu chấm công thật từ Kiosk & `SearchableCombobox` trên `/admin/attendance` | Playwright, TypeScript | `docker compose -f docker-compose.e2e.yml run --rm web-e2e-runner` |
| [**`fixtures/mockApi.ts`**](web-portal/fixtures/mockApi.ts) | Giả lập Backend REST APIs phục vụ chạy CI nhanh không cần container | TypeScript, Playwright Route Mocking | N/A (Fixture dữ liệu) |
| [**`helpers/inTestAudit.ts`**](web-portal/helpers/inTestAudit.ts) | Thu thập chỉ số kiểm toán và đo lường thời gian đáp ứng giao diện trong test | TypeScript | N/A (Helper) |
| [**`visual/visual-responsive.spec.ts`**](web-portal/visual/visual-responsive.spec.ts) | Kiểm thử tương thích responsive đa kích thước màn hình (`1440x900`, `1920x1080`, `375x812`) | Playwright Visual Compare | `node tests/web-portal/runner-e2e.mjs --config tests/web-portal/playwright.visual.config.ts` |

### 2.4. Tầng 4: Performance Testing & Load Model (`tests/performance/`)

| Tệp kiểm thử | Phạm vi kiểm định | Công nghệ & Giao thức | Lệnh thực thi |
| :--- | :--- | :--- | :--- |
| [**`load_test.py`**](performance/load_test.py) | Bộ sinh tải thuần Python `asyncio` + `httpx` hỗ trợ 4 chế độ (`pipe-clean`, `volume`, `stress`, `soak`), tự khởi tạo dữ liệu sạch qua Admin API và kiểm tra SLA `p95`/`error_rate` | Python 3, `asyncio`, `httpx` (trong `kiosk-e2e-runner`) | `docker compose -f docker-compose.e2e.yml run --rm --no-deps -v "${PWD}/tests/performance:/tests/performance:ro" kiosk-e2e-runner python /tests/performance/load_test.py --mode pipe-clean --duration 15 --users 2` |
| [**`README.md`**](performance/README.md) | Tài liệu Load Model, cấu hình 4 chế độ, hướng dẫn chạy 1 lệnh và KPI hạ tầng (`docker stats`, HikariCP, `/actuator/prometheus`) | Markdown | N/A (Tài liệu) |

### 2.5. Tầng 5: Exploratory Testing Charters — SBTM (`tests/exploratory/`)

| Tệp tài liệu | Phạm vi | Định dạng |
| :--- | :--- | :--- |
| [**`README.md`**](exploratory/README.md) | Quy trình phiên kiểm thử khám phá SBTM 45 phút, mẫu ghi chú phiên (*session notes*) và quy tắc debrief trước release/UAT | Markdown |
| [**`charters.md`**](exploratory/charters.md) | 6 Charter rủi ro cao (`Kiosk Offline + Secret Rotation`, `Overnight Shift vs Payroll Lock`, `Consent Withdrawal + Offline Gallery`, `Concurrency`, `Trust Boundaries`, `Network Resilience`) | Markdown |

### 2.6. Chốt Chặn Chất Lượng Nội Bộ & Nightly Quality Pipeline

- **Web Portal Consumer Contract Parity (`PDCT`) & Global Store Teardown:**
  - `apps/web-portal/tests/setup.ts` (đăng ký trong `vitest.config.ts`) tự động gọi `cleanup()`, dọn `safeLocalStorage`/`safeSessionStorage` và reset toàn bộ 7 Zustand stores sau mỗi test.
  - `apps/web-portal/tests/integration/webContractParity.test.ts` đối chiếu fixtures nội bộ và `tests/web-portal/fixtures/mockApi.ts` trực tiếp với `docs/design/contracts/openapi.yaml` (chạy tự động trong `web-portal-ci`).
- **Backend Selective Mutation Testing (`PITest`):**
  - Profile `-Pmutation` trong `apps/backend-service/pom.xml` chạy trên 3 lớp lõi (`TimelineEngine`, `OfflineBatchSyncService`, `PayrollPeriodService`), xuất báo cáo vào `apps/backend-service/target/pit-reports/`.
  - Lệnh cục bộ: `cd apps/backend-service && .\mvnw.cmd -Pmutation test-compile org.pitest:pitest-maven:mutationCoverage`.
- **Kiosk Property-Based Testing (`Hypothesis`):**
  - `apps/kiosk-app/tests/unit/test_property_invariants.py` kiểm chứng bất biến toán học/trạng thái cho `GalleryCacheManager` và `CooldownTracker` với dữ liệu ngẫu nhiên (chạy tự động trong `kiosk-app-ci`).
- **Workflow định kỳ (`.github/workflows/quality-nightly.yml`):**
  - Tách riêng khỏi PR CI để giữ tốc độ phản hồi nhanh; chạy hàng tuần (`0 2 * * 0` UTC) hoặc kích hoạt thủ công (`workflow_dispatch` chọn `all` / `mutation` / `performance`).

---

## 3. Quy Chuẩn Báo Cáo Cục Bộ (Local-Only Artifacts Policy)

Toàn bộ kết quả kiểm thử được tự động phân loại và lưu trữ theo từng phân hệ trong thư mục [**`reports/`**](reports/):

* [**`reports/system-api/`**](reports/system-api/): Kết quả thực thi Pytest tích hợp hệ thống & ma trận RBAC.
* [**`reports/kiosk-app/`**](reports/kiosk-app/): Ảnh chụp snapshot visual regression, ảnh sai khác (diff) ma trận tỷ lệ DPI, báo cáo FlaUI automation.
* [**`reports/web-portal/`**](reports/web-portal/): Báo cáo Playwright (`test-results.json`, `live-results.json`, `raw_results.json`, traces, screenshots khi lỗi).
* [**`reports/backend-service/`**](reports/backend-service/): Báo cáo kiểm định tích hợp tầng dịch vụ Java Spring Boot.

> [!IMPORTANT]
> **Chính sách Không Đưa Báo Cáo Lên Kho Mã Nguồn:**
> * Toàn bộ thư mục `tests/reports/` được loại trừ bởi `.gitignore` (ngoại trừ tệp giữ thư mục `.gitkeep`).
> * Tuyệt đối không commit tệp nhị phân (`.png`, `.webm`), bộ nhớ cache hoặc báo cáo HTML/JSON tạm thời lên Git repository.
> * Trên môi trường CI/CD (GitHub Actions), các kết quả kiểm thử khi thất bại được lưu trữ dưới dạng Artifacts hoặc log container.

---

## 4. Hướng Dẫn Thực Thi Kiểm Thử (Execution Guide)

### 4.1. Docker Full-Stack E2E (PostgreSQL 16 + Backend + Web Portal + Kiosk Headless)
Chạy toàn trình 3 hệ thống trên mạng nội bộ `fas-e2e-net` bằng 4 lệnh từ thư mục gốc repository:

```bash
docker compose -f docker-compose.e2e.yml up -d --build fas-postgres fas-backend fas-web --wait
docker compose -f docker-compose.e2e.yml run --rm kiosk-e2e-runner
docker compose -f docker-compose.e2e.yml run --rm web-e2e-runner
docker compose -f docker-compose.e2e.yml down -v --remove-orphans
```

### 4.2. Kiểm thử Trạm Kiosk Desktop (`apps/kiosk-app`)
> [!IMPORTANT]
> **Rào chắn Không Gian Thực Thi:** Tuân thủ nguyên tắc Subspace CWD Invariant để ngăn chặn ô nhiễm tệp rác `.pytest_cache` tại thư mục gốc.

```bash
# Chạy kiểm thử ma trận co giãn 9:16 và hồi quy Visual từ không gian apps/kiosk-app
cd apps/kiosk-app && pytest ../../tests/desktop-kiosk/visual/ -v

# Chạy kiểm thử tự động hóa giao diện FlaUI UIA3 (yêu cầu môi trường Windows desktop)
python tests/desktop-kiosk/automation/run_flaui_e2e.py

# Xuất bộ sưu tập ảnh kiểm tra visual snapshot dạng HTML
python tests/desktop-kiosk/visual/run_snapshot_review.py
```

### 4.3. Kiểm thử Cổng Web Quản Trị (`apps/web-portal`)

```bash
# Chạy bộ Playwright E2E với Mock API (CI nhanh không cần container)
USE_MOCK=true node tests/web-portal/runner-e2e.mjs --config tests/web-portal/playwright.config.ts

# Chạy Playwright Live E2E (0 mock API) vào stack đang chạy
cd apps/web-portal && npm run test:staging:global

# Chạy kiểm thử hồi quy trực quan Responsive
node tests/web-portal/runner-e2e.mjs --config tests/web-portal/playwright.visual.config.ts
```

---

## 5. Rào Chắn An Toàn & Chuẩn Mực Bất Biến (Quality & Security Invariants)

1. **Zero Root Pollution:** Tuyệt đối không để phát sinh tệp rác, thư mục cache (`.pytest_cache/`, `.eslintcache/`) hoặc log tạm tại thư mục gốc của repository.
2. **Zero-Photo-Upload Philosophy:** Tuyệt đối không lưu trữ hoặc truyền tải dữ liệu ảnh khuôn mặt thô qua mạng hoặc vào thư mục lưu trữ vĩnh viễn. Mọi bài kiểm thử chỉ sử dụng vector toán học 512D ArcFace.
3. **Mã Hóa Sinh Trắc Học AES-256-GCM:** Mọi mẫu sinh trắc trong cơ sở dữ liệu phải được mã hóa bằng khóa bảo mật chuyên dụng trước khi lưu trữ.
4. **Quy Tắc Xóa Dữ Liệu Theo Luật 91/2025/QH15 & Nghị Định 356/2025/NĐ-CP:** Xác minh định kỳ việc tự động xóa vĩnh viễn dữ liệu sinh trắc học sau 20 ngày kể từ ngày `TERMINATED`, sau 7 ngày khi rút đồng thuận (`ConsentWithdrawal`), và xóa tức thì khi có yêu cầu `ERASURE`.
5. **Anti-Spoofing & Cooldown Chống Chấm Công Lặp:** Bắt buộc vượt qua cổng kiểm tra liveness MiniFASNet và áp dụng bộ đệm chống chấm công lặp 120 giây trên trạm Kiosk và authoritative trong PostgreSQL dưới `pg_advisory_xact_lock`.
