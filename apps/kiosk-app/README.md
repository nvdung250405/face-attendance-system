# Phân Hệ Trạm Điểm Danh Kiosk Desktop (`kiosk-app`)

> **Cấp độ không gian:** Cấp 2 (Service Workspace)
> **Không gian cha:** [`README.md`](../../README.md) (Thư mục Gốc)
> **Công nghệ cốt lõi:** Python 3.11+, PySide6 (Qt Quick / QML), OpenCV, ONNX Runtime (CPU / DirectML), SQLite WAL.
> **Mô hình Edge AI:** YuNet (Face Detect), MiniFASNet (Liveness $\ge 0.85$), ArcFace MobileFaceNet (512D Embeddings).

---

## 1. Cấu Trúc Mã Nguồn Nội Bộ (Internal Layout)

| Thư mục / Tệp                                          | Loại tài nguyên | Trách nhiệm chi tiết                                                                                           |
| :----------------------------------------------------- | :-------------- | :------------------------------------------------------------------------------------------------------------- |
| [`main.py`](main.py)                                   | Entrypoint      | Khởi tạo QML Engine, kết nối luồng Camera, pipeline AI, hàng đợi SQLite và hiển thị cửa sổ dọc                 |
| [`src/core/`](src/core/)                               | Core Logic      | Thuật toán AI (`vision/`), Cooldown Tracker (`cooldown/`), Hàng đợi Offline (`offline/`), Mã PIN (`security/`) |
| [`src/presentation/`](src/presentation/)               | Presentation    | ViewModels (`kiosk_view_model.py`), Controllers (`pin_controller.py`, `enrollment_controller.py`, `maintenance_controller.py`) |
| [`src/network/`](src/network/)                         | Network Layer   | HTTP REST Client (`http_client.py`), WebSocket STOMP Worker (`stomp_worker.py`)                                |
| [`resources/qml/`](resources/qml/)                     | QML UI          | Giao diện QML đứng 9:16: `main.qml`, `theme/Theme.qml`, `components/`, `dialogs/`                              |
| [`resources/assets/models/`](resources/assets/models/) | AI Weights      | 3 tệp trọng số ONNX: `yunet.onnx`, `minifasnet.onnx`, `arcface_mobilefacenet.onnx`                             |
| [`tests/`](tests/)                                     | Test Suite      | Bộ 430+ tests (unit, integration, AI, Qt, adversarial, Hypothesis property & contract parity)                  |

---

## 2. Bảng Tra Cứu Nghiệp Vụ Kiosk (Domain-to-File Index)

Agent tra cứu trực tiếp file xử lý mà không cần tìm kiếm:

| Nghiệp vụ Kiosk                      | File xử lý logic chính                                  | Controller / QML View liên quan                                                         |
| :----------------------------------- | :------------------------------------------------------ | :-------------------------------------------------------------------------------------- |
| **Nhận diện khuôn mặt & Liveness**   | `src/core/vision/face_detector.py`                      | `src/presentation/viewmodels/kiosk_view_model.py`                                       |
| **Đối sánh Cosine trong RAM**        | `src/core/vision/gallery_matcher.py`                    | `resources/qml/main.qml`                                                                |
| **Chống quẹt trùng (Cooldown 120s)** | `src/core/cooldown/cooldown_tracker.py`                 | `src/presentation/viewmodels/kiosk_view_model.py`                                       |
| **Hàng đợi lưu đệm Offline**         | `src/core/offline/sqlite_manager.py`                    | `src/core/offline/sync_worker.py`                                                       |
| **Bàn phím số PIN ảo (Fallback)**    | `src/core/security/pin_security.py`                     | `src/presentation/controllers/pin_controller.py`, `resources/qml/dialogs/PinDialog.qml` |
| **Đăng ký khuôn mặt 3 tư thế (OTP)** | `src/presentation/controllers/enrollment_controller.py` | `resources/qml/dialogs/EnrollmentDialog.qml`                                            |

---

## 3. Lệnh Khởi Chạy & Cấu Hình Môi Trường (`.env`)

Ứng dụng cấu hình hoàn toàn qua tệp `.env` (hoặc biến môi trường hệ thống), không cần truyền cờ dòng lệnh khi khởi chạy:

```bash
# 1. Khởi chạy Kiosk Desktop (đọc cấu hình từ apps/kiosk-app/.env)
cd apps/kiosk-app && .\.venv\Scripts\python.exe main.py

# 2. Chạy toàn bộ Unit Tests (Bắt buộc)
cd apps/kiosk-app && pytest

# 3. Kiểm tra lỗi cú pháp và lint mã nguồn (Bắt buộc)
cd apps/kiosk-app && ruff check .
```

### Bảng Biến Môi Trường Vận Hành (`.env`)

| Biến `.env`            | Giá trị mặc định | Mô tả                                                                                                                                                                                             | Chế độ áp dụng   |
| :--------------------- | :--------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :--------------- |
| `APP_ENV`              | `dev`            | `prod`/`production` bật chế độ Production Lockdown (toàn màn hình không viền `FullScreen`, `WindowStaysOnTopHint`, khóa phím tắt thoát, bắt buộc `KIOSK_SECRET_TOKEN` khác mặc định, chặn bypass). | Dev / Staging / Prod |
| `KIOSK_NO_LIVENESS`    | `false`          | Đặt `true` để bỏ qua cổng kiểm tra thực thể sống MiniFASNet (`allow_no_liveness=True`) khi test nhanh. Bị từ chối nếu `APP_ENV=prod`.                                                             | Dev / Staging    |
| `KIOSK_DEMO_MODE`      | `false`          | Đặt `true` để bật chế độ Demo Development (tự động bật `is_dev_mode=True` và `allow_no_liveness=True`). Bị từ chối nếu `APP_ENV=prod`.                                                           | Dev / Staging    |
| `KIOSK_DEMO_ENROLL_ID` | *(trống)*        | Đặt mã nhân viên (ví dụ `1001`) để tự động chụp và nạp khuôn mặt vào RAM Gallery khi khởi chạy. Bị từ chối nếu `APP_ENV=prod`.                                                                   | Dev / Staging    |
| `LIVENESS_THRESHOLD`   | `0.85`           | Ngưỡng điểm thực thể sống MiniFASNet.                                                                                                                                                             | Dev / Prod       |
| `KIOSK_NO_CAMERA`      | `false`          | Đặt `true` để không mở webcam vật lý (dùng để kiểm thử giao diện QML).                                                                                                                            | Dev / Prod       |
| `KIOSK_ADMIN_EXIT_PIN_HASH` | *(trống)* | Bắt buộc ở `APP_ENV=prod`: chuỗi băm Argon2id (`$argon2id$...`) để mở khóa lối thoát bảo trì sạch tài nguyên. Không dùng PIN bản rõ hay giá trị placeholder `CHANGE_ME_*`. | Prod (tùy chọn Dev) |

- **Phím tắt nhanh chế độ Dev:** `F1` (Trợ giúp), `F2` (Mở PIN Pad), `F3` (Đăng ký OTP), `Space` (Mô phỏng quét mặt thành công).

### Tạo `KIOSK_ADMIN_EXIT_PIN_HASH` và Thoát Bảo Trì Ở `APP_ENV=prod`

1. Sinh chuỗi băm Argon2id bằng `argon2-cffi` (đã cài sẵn trong `requirements.txt`):

```bash
cd apps/kiosk-app && .\.venv\Scripts\python.exe -c "from argon2 import PasswordHasher; print(PasswordHasher().hash('THAY_BANG_MA_BAO_TRI_CUA_BAN'))"
```

2. Gán giá trị `$argon2id$...` thu được vào biến môi trường `KIOSK_ADMIN_EXIT_PIN_HASH` (trong tệp `.env` trên máy trạm Kiosk).
3. Mở hộp thoại **Thoát bảo trì trạm Kiosk** bằng 1 trong 2 cách:
   - Bàn phím: nhấn tổ hợp **`Ctrl + Shift + Alt + X`**.
   - Màn hình cảm ứng (không bàn phím): **chạm liên tiếp 5 lần vào logo `"AI"`** ở góc trái trên trong vòng 3 giây.
4. Nhập mã bảo trì và nhấn **Xác nhận thoát** để ứng dụng mở khóa đóng cửa sổ và dọn sạch tài nguyên (camera, inference, STOMP, SQLite WAL, HTTP client). Nhập sai 5 lần liên tiếp sẽ tạm khóa hộp thoại trong 5 phút (300 giây).
