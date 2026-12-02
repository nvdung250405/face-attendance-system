# Phân Hệ Trạm Điểm Danh Kiosk Desktop (`kiosk-app`)

> **Cấp độ không gian:** Cấp 2 (Service Workspace)  
> **Không gian cha:** [`README.md`](../../README.md) (Thư mục Gốc)  
> **Công nghệ cốt lõi:** Python 3.12, PySide6 (Qt Quick / QML), OpenCV, ONNX Runtime (CPU / DirectML), SQLite WAL.  
> **Mô hình Edge AI:** YuNet (Face Detect), MiniFASNet (Liveness $\ge 0.85$), ArcFace MobileFaceNet (512D Embeddings).

---

## 1. Cấu Trúc Mã Nguồn Nội Bộ (Internal Layout)

| Thư mục / Tệp | Loại tài nguyên | Trách nhiệm chi tiết |
| :--- | :--- | :--- |
| [`main.py`](main.py) | Entrypoint | Khởi tạo QML Engine, kết nối luồng Camera, pipeline AI, hàng đợi SQLite và hiển thị cửa sổ dọc |
| [`src/core/`](src/core/) | Core Logic | Thuật toán AI (`vision/`), Cooldown Tracker (`cooldown/`), Hàng đợi Offline (`offline/`), Mã PIN (`security/`) |
| [`src/presentation/`](src/presentation/) | Presentation | ViewModels (`kiosk_view_model.py`), Controllers (`pin_controller.py`, `enrollment_controller.py`) |
| [`src/network/`](src/network/) | Network Layer | HTTP REST Client (`http_client.py`), WebSocket STOMP Worker (`stomp_worker.py`) |
| [`resources/qml/`](resources/qml/) | QML UI | Giao diện QML đứng 9:16: `main.qml`, `theme/Theme.qml`, `components/`, `dialogs/` |
| [`resources/assets/models/`](resources/assets/models/) | AI Weights | 3 tệp trọng số ONNX: `yunet.onnx`, `minifasnet.onnx`, `arcface_mobilefacenet.onnx` |
| [`tests/`](tests/) | Unit Test Suite | Bộ 200+ Unit tests in-process chạy không cần webcam vật lý |

---

## 2. Bảng Tra Cứu Nghiệp Vụ Kiosk (Domain-to-File Index)

Agent tra cứu trực tiếp file xử lý mà không cần tìm kiếm:

| Nghiệp vụ Kiosk | File xử lý logic chính | Controller / QML View liên quan |
| :--- | :--- | :--- |
| **Nhận diện khuôn mặt & Liveness** | `src/core/vision/face_detector.py` | `src/presentation/viewmodels/kiosk_view_model.py` |
| **Đối sánh Cosine trong RAM** | `src/core/vision/gallery_matcher.py` | `resources/qml/main.qml` |
| **Chống quẹt trùng (Cooldown 120s)** | `src/core/cooldown/cooldown_tracker.py` | `src/presentation/viewmodels/kiosk_view_model.py` |
| **Hàng đợi lưu đệm Offline** | `src/core/offline/sqlite_manager.py` | `src/core/offline/sync_worker.py` |
| **Bàn phím số PIN ảo (Fallback)** | `src/core/security/pin_security.py` | `src/presentation/controllers/pin_controller.py`, `resources/qml/dialogs/PinDialog.qml` |
| **Đăng ký khuôn mặt 3 tư thế (OTP)** | `src/presentation/controllers/enrollment_controller.py` | `resources/qml/dialogs/EnrollmentDialog.qml` |

---

## 3. Lệnh Khởi Chạy & Tham Số Dòng Lệnh

```bash
# 1. Khởi chạy chế độ phát triển (Dev Mode: Cửa sổ 9:16, bật phím tắt mô phỏng Space, 0, 1)
python apps/kiosk-app/main.py --dev

# 2. Khởi chạy không cần camera (Mô phỏng ảnh chụp bằng phím Space)
python apps/kiosk-app/main.py --dev --no-camera

# 3. Khởi chạy môi trường sản xuất (Production Lockdown: Frameless FullScreen, bắt buộc KIOSK_SECRET_TOKEN riêng)
python apps/kiosk-app/main.py --prod

# 4. Chạy toàn bộ Unit Tests (Bắt buộc)
cd apps/kiosk-app && pytest

# 5. Kiểm tra lỗi cú pháp và lint mã nguồn (Bắt buộc)
cd apps/kiosk-app && ruff check .
```

### Bảng Tham Số CLI (`main.py`)

| Cờ dòng lệnh | Mô tả | Chế độ áp dụng |
| :--- | :--- | :--- |
| `--prod` | Bật chế độ Production Lockdown: toàn màn hình không viền (`FullScreen`, `WindowStaysOnTopHint`), khóa phím tắt thoát hệ điều hành, bắt buộc cấu hình `KIOSK_SECRET_TOKEN` khác mặc định và từ chối mọi cờ bypass. | Production |
| `--dev` | Bật chế độ Development: hiển thị cửa sổ dọc 9:16 và kích hoạt các phím tắt kiểm thử (`Space`, `0`, `1`). | Development |
| `--demo` | Bật chế độ Demo Development: tự động bật `--dev` và cho phép bỏ qua kiểm tra thực thể sống (`allow_no_liveness=True`) cùng các fallback mô phỏng nhanh. Bị từ chối khi chạy `--prod` hoặc `APP_ENV=prod`. | Development Only |
| `--no-liveness` | Bỏ qua cổng kiểm tra thực thể sống MiniFASNet (`allow_no_liveness=True`) để kiểm thử nhanh trên máy phát triển. Bị từ chối khi chạy `--prod` hoặc `APP_ENV=prod`. | Development Only |
| `--demo-enroll <EMP_ID>` | Tự động chụp và nạp khuôn mặt trước camera vào RAM Gallery cho mã nhân viên `EMP_ID` để kiểm thử nhận diện. Bị từ chối khi chạy `--prod` hoặc `APP_ENV=prod`. | Development Only |
| `--liveness-threshold <FLOAT>` | Ghi đè ngưỡng điểm thực thể sống MiniFASNet (mặc định `0.85`). | Dev / Prod |
| `--no-camera` | Không mở webcam vật lý (dùng để kiểm thử giao diện QML). | Dev / Prod |

* **Phím tắt nhanh chế độ Dev:** `F1` (Trợ giúp), `F2` (Mở PIN Pad), `F3` (Đăng ký OTP), `Space` (Mô phỏng quét mặt thành công).
