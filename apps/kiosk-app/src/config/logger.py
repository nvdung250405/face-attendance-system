"""Module khởi tạo và quản lý nhật ký hệ thống (Logging) cho Kiosk.

Tuân thủ:
- BP-KIOSK-01 Mục 3.5 (Error handling / logging)
- RotatingFileHandler: 10 MB/tệp, backupCount=5
- Ghi song song ra tệp logs/kiosk/kiosk_runtime.log và console
"""

import logging
import re
import sys
from logging.handlers import RotatingFileHandler

from config.settings import settings

_ARGON2ID_PHC_PATTERN = re.compile(
    r"\$argon2id\$v=\d+\$m=\d+,t=\d+,p=\d+\$[A-Za-z0-9+/=_-]+\$[A-Za-z0-9+/=_-]+"
)
_ARGON2ID_FALLBACK_PATTERN = re.compile(r"\$argon2id\$[^\s'\";,}\]]+")
_BEARER_PATTERN = re.compile(r"(?i)(Bearer\s+)[A-Za-z0-9\-._~+/]+=*")
_SECRET_KV_PATTERN = re.compile(
    r"""(?i)(['"]?(?:x-kiosk-secret|kiosk[_-]?secret|secret[_-]?token|kiosk_secret_token|kiosk[_-]?admin[_-]?exit[_-]?pin[_-]?hash|admin[_-]?exit[_-]?pin[_-]?hash|session[_-]?token|access[_-]?token|refresh[_-]?token)['"]?\s*[:=]\s*['"]?)([^\s'",;}\]]+)(['"]?)"""
)
_OTP_PIN_KV_PATTERN = re.compile(
    r"""(?i)(\b(?:otp|otp[_-]?code|admin[_-]?exit[_-]?pin|pin|pin[_-]?code)\b['"]?\s*[:=]\s*['"]?)([^\s'",;}\]]+)(['"]?)"""
)
_EMAIL_PATTERN = re.compile(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b")


def redact_pii(text: str) -> str:
    """Che giấu OTP, PIN, mã thoát bảo trì, hash Argon2id, X-Kiosk-Secret, Bearer token và email trong chuỗi log."""
    masked = _ARGON2ID_PHC_PATTERN.sub("[REDACTED_HASH]", text)
    masked = _ARGON2ID_FALLBACK_PATTERN.sub("[REDACTED_HASH]", masked)
    masked = _BEARER_PATTERN.sub(r"\1[REDACTED]", masked)
    masked = _SECRET_KV_PATTERN.sub(r"\1[REDACTED]\3", masked)
    masked = _OTP_PIN_KV_PATTERN.sub(r"\1[REDACTED]\3", masked)
    masked = _EMAIL_PATTERN.sub("[REDACTED_EMAIL]", masked)
    return masked


class PiiRedactionFilter(logging.Filter):
    """Bộ lọc logging che giấu PII/OTP/PIN/secret trước khi ghi ra console hoặc tệp."""

    def filter(self, record: logging.LogRecord) -> bool:
        try:
            rendered = record.getMessage()
        except Exception:
            rendered = str(record.msg)
        redacted = redact_pii(rendered)
        if redacted != rendered or record.args:
            record.msg = redacted
            record.args = ()
        return True


def setup_kiosk_logger(log_name: str = "kiosk_app") -> logging.Logger:
    """Khởi tạo và cấu hình bộ ghi log xoay vòng cho Kiosk.

    Args:
        log_name: Tên logger cần lấy.

    Returns:
        logging.Logger: Đối tượng logger đã gắn Handler console và xoay vòng tệp.
    """
    logger = logging.getLogger(log_name)

    if logger.handlers:
        return logger

    logger.setLevel(logging.INFO)
    redaction_filter = PiiRedactionFilter()

    log_format = logging.Formatter(
        fmt="%(asctime)s [%(levelname)s] [%(name)s:%(lineno)d] - %(message)s",
        datefmt="%Y-%m-%d %H:%M:%S",
    )

    # 1. Console Handler (stdout)
    console_handler = logging.StreamHandler(sys.stdout)
    console_handler.setFormatter(log_format)
    console_handler.setLevel(logging.INFO)
    console_handler.addFilter(redaction_filter)
    logger.addHandler(console_handler)

    # 2. Rotating File Handler (10MB x 5 backups)
    logs_dir = settings.logs_dir
    logs_dir.mkdir(parents=True, exist_ok=True)
    log_file_path = logs_dir / "kiosk_runtime.log"

    try:
        file_handler = RotatingFileHandler(
            filename=str(log_file_path),
            maxBytes=10 * 1024 * 1024,  # 10 MB
            backupCount=5,
            encoding="utf-8",
        )
        file_handler.setFormatter(log_format)
        file_handler.setLevel(logging.INFO)
        file_handler.addFilter(redaction_filter)
        logger.addHandler(file_handler)
    except Exception as exc:
        logger.warning("Không thể khởi tạo file log handler tại %s: %s", log_file_path, exc)

    return logger


def get_logger(name: str) -> logging.Logger:
    """Lấy logger con theo tên module.

    Args:
        name: Tên module (__name__).

    Returns:
        logging.Logger: Logger tương ứng.
    """
    setup_kiosk_logger("kiosk_app")
    return logging.getLogger(f"kiosk_app.{name}")
