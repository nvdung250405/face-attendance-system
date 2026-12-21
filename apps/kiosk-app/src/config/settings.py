"""Cấu hình tham số hoạt động cho Phân hệ Kiosk Desktop.

Tài liệu tham chiếu:
- BP-KIOSK-01 (Mục 2.4 - Cấu hình môi trường)
- DDS.md (Mục 2.1 & Quyết định DEC-02, DEC-04)
"""

import logging
import os
from dataclasses import dataclass, field
from pathlib import Path
from urllib.parse import urlparse

from dotenv import load_dotenv

logger = logging.getLogger("config.settings")

# Xác định đường dẫn thư mục gốc của kiosk-app và monorepo
KIOSK_DIR = Path(__file__).resolve().parent.parent.parent
MONOREPO_ROOT = KIOSK_DIR.parent.parent

# Cơ chế nạp biến môi trường phân tầng (Hierarchical Cascading):
# 1. Nạp Global .env từ Monorepo Root (làm giá trị mặc định chung)
# 2. Nạp Local .env từ kiosk-app với override=True (ghi đè cấu hình riêng cho dev/máy trạm)
local_env = KIOSK_DIR / ".env"
root_env = MONOREPO_ROOT / ".env"

if root_env.exists():
    load_dotenv(root_env, override=False)
if local_env.exists():
    load_dotenv(local_env, override=True)
if not root_env.exists() and not local_env.exists():
    load_dotenv()


def _env_bool(name: str, default: bool = False) -> bool:
    raw = os.getenv(name)
    if raw is None:
        return default
    return raw.strip().lower() in ("1", "true", "yes", "on")


def _env_optional_int(name: str) -> int | None:
    raw = os.getenv(name)
    if raw is None or not raw.strip():
        return None
    return int(raw.strip())


def _normalize_backend_api_url(url: str) -> str:
    """Chuẩn hóa URL gốc backend API về dạng không dấu `/` cuối và có hậu tố `/api/v1`."""
    cleaned = str(url or "").strip().rstrip("/")
    if not cleaned:
        return "http://localhost:8080/api/v1"
    if not cleaned.endswith("/api/v1"):
        return f"{cleaned}/api/v1"
    return cleaned


def _resolve_backend_api_url_from_env() -> str:
    """Đọc `KIOSK_BACKEND_URL` (hoặc fallback `VITE_API_BASE_URL`) và chuẩn hóa hậu tố `/api/v1`."""
    raw = os.getenv(
        "KIOSK_BACKEND_URL",
        os.getenv("VITE_API_BASE_URL", "http://localhost:8080/api/v1"),
    )
    return _normalize_backend_api_url(raw)


def validate_https_backend_url(url: str, is_production: bool) -> None:
    """Enforce https:// for non-localhost backend URLs when running in production."""
    if not is_production:
        return
    parsed = urlparse(url)
    scheme = (parsed.scheme or "").lower()
    host = (parsed.hostname or "").lower()
    is_local = host in ("localhost", "127.0.0.1", "::1")
    if not is_local and scheme != "https":
        raise ValueError(
            f"SECURITY ERROR: Non-local HTTP backend_url in production requires TLS (https://), got '{url}'"
        )


@dataclass(frozen=True)
class KioskConfig:
    """Tập hợp các tham số cấu hình tĩnh và động của trạm Kiosk."""

    # 0. Môi trường vận hành: 'dev', 'staging', 'prod' (hỗ trợ tương thích ngược 'development', 'production')
    app_env: str = os.getenv("APP_ENV", os.getenv("KIOSK_ENV", "dev")).strip().lower()
    no_camera: bool = _env_bool("KIOSK_NO_CAMERA", False)
    no_liveness: bool = _env_bool("KIOSK_NO_LIVENESS", False)
    demo_mode: bool = _env_bool("KIOSK_DEMO_MODE", False)
    demo_enroll_id: int | None = _env_optional_int("KIOSK_DEMO_ENROLL_ID")

    # 1. Định danh & Kết nối máy chủ
    kiosk_id: str = os.getenv("KIOSK_ID", "KIOSK-LOBBY-01")
    site_id: int | None = _env_optional_int("SITE_ID")
    backend_url: str = field(default_factory=_resolve_backend_api_url_from_env)
    stomp_ws_url: str = os.getenv(
        "KIOSK_WS_URL",
        os.getenv("VITE_WS_BASE_URL", "ws://localhost:8080/ws"),
    )
    DEFAULT_SECRET_TOKEN: str = "Kiosk_Internal_Secret_Token_2026"
    kiosk_secret_token: str = os.getenv("KIOSK_SECRET_TOKEN", "Kiosk_Internal_Secret_Token_2026")
    admin_exit_pin_hash: str = os.getenv("KIOSK_ADMIN_EXIT_PIN_HASH", "").strip()

    # 2. Cấu hình Camera vật lý
    camera_device_index: int = int(os.getenv("CAMERA_DEVICE_INDEX", "0"))
    camera_frame_width: int = int(os.getenv("CAMERA_FRAME_WIDTH", "1280"))
    camera_frame_height: int = int(os.getenv("CAMERA_FRAME_HEIGHT", "720"))
    camera_fps: int = int(os.getenv("CAMERA_FPS", "30"))

    # 3. Ngưỡng AI & Nghiệp vụ điểm danh
    liveness_threshold: float = float(os.getenv("LIVENESS_THRESHOLD", "0.85"))
    enrollment_liveness_threshold: float = float(os.getenv("ENROLLMENT_LIVENESS_THRESHOLD", "0.85"))
    cosine_similarity_threshold: float = float(os.getenv("COSINE_SIMILARITY_THRESHOLD", "0.65"))
    stability_seconds: float = float(os.getenv("STABILITY_SECONDS", "0.60"))
    cooldown_seconds: int = int(os.getenv("COOLDOWN_SECONDS", "120"))
    max_pin_attempts: int = int(os.getenv("MAX_PIN_ATTEMPTS", "5"))
    pin_lockout_minutes: int = int(os.getenv("PIN_LOCKOUT_MINUTES", "15"))

    # 4. Lưu trữ SQLite ngoại tuyến & Offline Cache TTL (ADR-0002)
    db_path: Path = KIOSK_DIR / "kiosk_local.db"
    sync_batch_size: int = int(os.getenv("SYNC_BATCH_SIZE", "50"))
    sync_interval_seconds: int = int(os.getenv("SYNC_INTERVAL_SECONDS", "10"))
    offline_cache_ttl_hours: int = int(os.getenv("OFFLINE_CACHE_TTL_HOURS", "24"))

    # 5. Đường dẫn thư mục tài nguyên & mô hình AI
    resources_dir: Path = KIOSK_DIR / "resources"
    assets_dir: Path = KIOSK_DIR / "resources" / "assets"
    models_dir: Path = KIOSK_DIR / "resources" / "assets" / "models"
    icons_dir: Path = KIOSK_DIR / "resources" / "assets" / "icons"
    sounds_dir: Path = KIOSK_DIR / "resources" / "assets" / "sounds"
    qml_dir: Path = KIOSK_DIR / "resources" / "qml"
    logs_dir: Path = KIOSK_DIR / "logs"

    # 6. Đường dẫn tệp trọng số mô hình ONNX
    yunet_model_path: Path = (
        (KIOSK_DIR / "resources" / "assets" / "models" / "yunet.onnx")
        if (KIOSK_DIR / "resources" / "assets" / "models" / "yunet.onnx").exists()
        else (KIOSK_DIR / "assets" / "models" / "yunet.onnx")
    )
    minifasnet_model_path: Path = (
        (KIOSK_DIR / "resources" / "assets" / "models" / "minifasnet.onnx")
        if (KIOSK_DIR / "resources" / "assets" / "models" / "minifasnet.onnx").exists()
        else (KIOSK_DIR / "assets" / "models" / "minifasnet.onnx")
    )
    arcface_model_path: Path = (
        (KIOSK_DIR / "resources" / "assets" / "models" / "arcface_mobilefacenet.onnx")
        if (KIOSK_DIR / "resources" / "assets" / "models" / "arcface_mobilefacenet.onnx").exists()
        else (KIOSK_DIR / "assets" / "models" / "arcface_mobilefacenet.onnx")
    )

    # 7. Đường dẫn âm thanh phản hồi
    beep_success_path: Path = KIOSK_DIR / "resources" / "assets" / "sounds" / "beep_success.wav"
    beep_error_path: Path = KIOSK_DIR / "resources" / "assets" / "sounds" / "beep_error.wav"

    # 8. Đường dẫn biểu tượng giao diện
    logo_path: Path = KIOSK_DIR / "resources" / "assets" / "icons" / "logo.png"
    online_icon_path: Path = KIOSK_DIR / "resources" / "assets" / "icons" / "online.png"
    offline_icon_path: Path = KIOSK_DIR / "resources" / "assets" / "icons" / "offline.png"

    def __post_init__(self) -> None:
        """Kiểm tra cấu hình bảo mật và giới hạn tham số Offline Cache TTL (ADR-0002)."""
        object.__setattr__(self, "backend_url", _normalize_backend_api_url(self.backend_url))
        self.validate_offline_cache_ttl()
        self.validate_site_id()
        self.validate_production_secret(force_prod=False)
        self.validate_production_transport(force_prod=False)
        self.validate_production_exit_pin(force_prod=False)

    def validate_offline_cache_ttl(self) -> None:
        """Đảm bảo OFFLINE_CACHE_TTL_HOURS nằm trong [1, 168] giờ theo ADR-0002."""
        if not (1 <= self.offline_cache_ttl_hours <= 168):
            raise ValueError(
                f"OFFLINE_CACHE_TTL_HOURS must be between 1 and 168 hours, got {self.offline_cache_ttl_hours}"
            )

    def validate_site_id(self) -> None:
        """Đảm bảo SITE_ID (nếu được cấu hình) là số nguyên dương."""
        if self.site_id is not None and self.site_id <= 0:
            raise ValueError(f"SITE_ID must be a positive integer when set, got {self.site_id}")

    def validate_production_transport(self, force_prod: bool = False) -> None:
        """Xác thực backend_url non-localhost bắt buộc dùng HTTPS ở môi trường Production."""
        validate_https_backend_url(self.backend_url, self.is_production or force_prod)

    def validate_production_exit_pin(self, force_prod: bool = False) -> None:
        """Xác thực KIOSK_ADMIN_EXIT_PIN_HASH là mã băm Argon2id hợp lệ ở môi trường Production."""
        if not (self.is_production or force_prod):
            return
        pin_hash = (self.admin_exit_pin_hash or "").strip()
        if (
            not pin_hash
            or pin_hash.startswith("CHANGE_ME_")
            or not pin_hash.startswith("$argon2id$")
        ):
            raise ValueError(
                "CRITICAL SECURITY ERROR: KIOSK_ADMIN_EXIT_PIN_HASH must be a valid Argon2id hash "
                "($argon2id$...) in production mode!"
            )

    def validate_production_secret(self, force_prod: bool = False) -> None:
        """Xác thực KIOSK_SECRET_TOKEN không dùng giá trị mặc định/rỗng ở môi trường Production."""
        if not self.kiosk_secret_token or self.is_default_secret:
            if self.is_production or force_prod:
                raise ValueError(
                    "CRITICAL SECURITY ERROR (SEC-04): KIOSK_SECRET_TOKEN cannot use DEFAULT_SECRET_TOKEN "
                    "or empty token in production mode!"
                )
            logger.warning(
                "CẢNH BÁO BẢO MẬT (FIND-SEC-004): KIOSK_SECRET_TOKEN chưa được thiết lập hoặc đang sử dụng "
                "DEFAULT_SECRET_TOKEN mặc định! Yêu cầu cấu hình KIOSK_SECRET_TOKEN an toàn cho môi trường Production."
            )

    @property
    def is_default_secret(self) -> bool:
        """Kiểm tra trạm có đang dùng token bí mật mặc định hay không."""
        return self.kiosk_secret_token == self.DEFAULT_SECRET_TOKEN

    @property
    def is_production(self) -> bool:
        """Kiểm tra môi trường hiện tại có phải là Production chuẩn hay không."""
        return self.app_env in ("prod", "production")

    @property
    def is_staging(self) -> bool:
        """Kiểm tra môi trường hiện tại có phải là Staging hay không."""
        return self.app_env in ("staging", "stg")

    @property
    def is_development(self) -> bool:
        """Kiểm tra môi trường hiện tại có phải là Dev / Thử nghiệm hay không."""
        return self.app_env in ("dev", "development") or (
            not self.is_production and not self.is_staging
        )


# Biến cấu hình toàn cục dùng trực tiếp
settings = KioskConfig()


def get_settings() -> KioskConfig:
    """Lấy đối tượng cấu hình KioskConfig hiện hành.

    Returns:
        KioskConfig: Đối tượng cấu hình chứa đầy đủ tham số hệ thống.
    """
    return settings
