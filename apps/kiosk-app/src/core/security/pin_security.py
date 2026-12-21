"""Core Security: Quản lý bảo mật mã PIN, Offline Vault (HKDF + Argon2id) và chống brute-force (ADR-0005)."""

import base64
import binascii
import hashlib
import hmac
import math
import re
import time
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from argon2.low_level import Type, hash_secret_raw

from config.logger import get_logger
from config.settings import settings

logger = get_logger("pin_security")

OFFLINE_PIN_HKDF_INFO = b"fas-offline-pin-v1"
ARGON2_MEMORY_KIB = 19 * 1024  # 19 MiB (19456 KiB) per ADR-0005
ARGON2_TIME_COST = 2
ARGON2_PARALLELISM = 1
ARGON2_HASH_LEN = 32
_SIX_DIGIT_PIN_RE = re.compile(r"^\d{6}$")
_HEX_SHA256_RE = re.compile(r"^[0-9a-fA-F]{64}$")


def derive_offline_pin_device_key(kiosk_secret: str, kiosk_id: str) -> bytes:
    """Dẫn xuất khóa thiết bị 32-byte bằng RFC 5869 HKDF-SHA256 (khớp BiometricCryptoService).

    Args:
        kiosk_secret: Giá trị `X-Kiosk-Secret` của trạm.
        kiosk_id: Mã định danh trạm `X-Kiosk-Id` dùng làm salt.

    Returns:
        bytes: Khóa đối xứng 32-byte gắn với thiết bị.
    """
    if not kiosk_secret or not kiosk_secret.strip():
        raise ValueError("kiosk_secret must not be blank")
    if not kiosk_id or not kiosk_id.strip():
        raise ValueError("kiosk_id must not be blank")

    ikm = kiosk_secret.encode("utf-8")
    salt = kiosk_id.encode("utf-8")
    # HKDF-Extract
    prk = hmac.new(salt, ikm, hashlib.sha256).digest()
    # HKDF-Expand (32 bytes = 1 block SHA-256)
    okm = hmac.new(prk, OFFLINE_PIN_HKDF_INFO + b"\x01", hashlib.sha256).digest()
    return okm[:32]


def derive_pin_base_kdf(pin: str, salt: bytes) -> bytes:
    """Tính khóa dẫn xuất gốc Argon2id (`m=19MiB, t=2, p=1, len=32`) cho mã PIN 6 số."""
    if not pin:
        raise ValueError("PIN must not be empty")
    if not salt or len(salt) < 16:
        raise ValueError("PIN salt must be at least 16 bytes")
    return hash_secret_raw(
        secret=pin.encode("utf-8"),
        salt=salt,
        time_cost=ARGON2_TIME_COST,
        memory_cost=ARGON2_MEMORY_KIB,
        parallelism=ARGON2_PARALLELISM,
        hash_len=ARGON2_HASH_LEN,
        type=Type.ID,
    )


def _decode_verifier_digest(raw_verifier: str) -> bytes:
    """Giải mã `kioskVerifier` từ hex 64 ký tự hoặc Base64 sang bytes thô."""
    cleaned = raw_verifier.strip()
    if _HEX_SHA256_RE.match(cleaned):
        return bytes.fromhex(cleaned)
    return base64.b64decode(cleaned, validate=True)


def _parse_iso_epoch(raw_ts: str | None) -> float | None:
    """Chuyển chuỗi thời gian ISO-8601 sang UTC epoch giây."""
    if not raw_ts or not str(raw_ts).strip():
        return None
    normalized = str(raw_ts).strip()
    if normalized.endswith("Z"):
        normalized = normalized[:-1] + "+00:00"
    try:
        dt = datetime.fromisoformat(normalized)
    except ValueError:
        return None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=UTC)
    return dt.timestamp()


@dataclass(frozen=True)
class PinLockoutStatus:
    """Trạng thái khóa bàn phím do nhập sai mã PIN liên tiếp."""

    is_locked: bool
    remaining_seconds: int
    failed_attempts: int


@dataclass(frozen=True)
class OfflinePinVerifyResult:
    """Kết quả xác thực mã PIN ngoại tuyến qua Device-Bound PIN Vault (ADR-0005)."""

    verified: bool
    status_code: str
    message: str
    user_id: int | None = None
    employee_code: str | None = None
    full_name: str | None = None
    verifier_pin_updated_at: str | None = None
    lockout_status: PinLockoutStatus | None = None


class PinSecurityManager:
    """Quản lý xác thực PIN ngoại tuyến (HKDF + Argon2id) và khóa brute-force theo từng nhân viên."""

    GLOBAL_USER_KEY = "__GLOBAL__"

    def __init__(
        self,
        max_attempts: int | None = None,
        lockout_minutes: int | None = None,
        sqlite_manager: Any | None = None,
        queue_manager: Any | None = None,
        db_path: Path | str | None = None,
        clock: Callable[[], float] | None = None,
    ) -> None:
        """Khởi tạo PinSecurityManager."""
        self.max_attempts: int = (
            max_attempts if max_attempts is not None else settings.max_pin_attempts
        )
        self.lockout_duration_sec: int = (
            lockout_minutes if lockout_minutes is not None else settings.pin_lockout_minutes
        ) * 60
        self._clock: Callable[[], float] = clock if clock is not None else (lambda: time.time())

        mgr = sqlite_manager or queue_manager
        if mgr is None and db_path is not None:
            from core.offline.sqlite_manager import SQLiteQueueManager

            mgr = SQLiteQueueManager(db_path=Path(db_path))
        elif mgr is None:
            from core.offline.sqlite_manager import SQLiteQueueManager

            mgr = SQLiteQueueManager()
        elif isinstance(mgr, (str, Path)):
            from core.offline.sqlite_manager import SQLiteQueueManager

            mgr = SQLiteQueueManager(db_path=Path(mgr))

        self.sqlite_manager: Any | None = mgr
        self.failed_attempts: int = 0
        self.lockout_until_timestamp: float | None = None
        self._memory_lockout_state: dict[str, tuple[int, float | None]] = {}

        if self.sqlite_manager is not None:
            self._load_from_sqlite()

    @classmethod
    def _resolve_user_key(cls, user_key: str | None) -> str:
        cleaned = (user_key or "").strip()
        return cleaned if cleaned else cls.GLOBAL_USER_KEY

    def _load_state(self, user_key: str | None = None) -> tuple[int, float | None]:
        """Đọc trạng thái `(failed_attempts, lockout_until_timestamp)` cho `user_key`."""
        resolved = self._resolve_user_key(user_key)
        if self.sqlite_manager is None:
            if resolved == self.GLOBAL_USER_KEY:
                return self.failed_attempts, self.lockout_until_timestamp
            return self._memory_lockout_state.get(resolved, (0, None))

        try:
            if hasattr(self.sqlite_manager, "get_lockout_state"):
                attempts, lockout_ts = self.sqlite_manager.get_lockout_state(resolved)
            elif resolved == self.GLOBAL_USER_KEY:
                attempts, lockout_ts = self.sqlite_manager.get_pin_lockout_state()
            else:
                return self._memory_lockout_state.get(resolved, (0, None))
            parsed_attempts = int(attempts)
            parsed_ts = float(lockout_ts) if lockout_ts is not None else None
            if resolved == self.GLOBAL_USER_KEY:
                self.failed_attempts = parsed_attempts
                self.lockout_until_timestamp = parsed_ts
            return parsed_attempts, parsed_ts
        except Exception as exc:
            logger.warning("Không thể nạp trạng thái PIN lockout từ SQLite (%s): %s", resolved, exc)
            if resolved == self.GLOBAL_USER_KEY:
                return self.failed_attempts, self.lockout_until_timestamp
            return self._memory_lockout_state.get(resolved, (0, None))

    def _save_state(
        self,
        failed_attempts: int,
        lockout_until_timestamp: float | None,
        user_key: str | None = None,
    ) -> None:
        """Lưu trạng thái `(failed_attempts, lockout_until_timestamp)` cho `user_key`."""
        resolved = self._resolve_user_key(user_key)
        if resolved == self.GLOBAL_USER_KEY:
            self.failed_attempts = failed_attempts
            self.lockout_until_timestamp = lockout_until_timestamp
        else:
            self._memory_lockout_state[resolved] = (failed_attempts, lockout_until_timestamp)

        if self.sqlite_manager is None:
            return
        try:
            if hasattr(self.sqlite_manager, "save_lockout_state"):
                self.sqlite_manager.save_lockout_state(
                    failed_attempts,
                    lockout_until_timestamp,
                    user_key=resolved,
                )
            elif resolved == self.GLOBAL_USER_KEY:
                self.sqlite_manager.save_pin_lockout_state(
                    failed_attempts,
                    lockout_until_timestamp,
                )
        except Exception as exc:
            logger.warning(
                "Không thể lưu trạng thái PIN lockout vào SQLite (%s): %s", resolved, exc
            )

    def _load_from_sqlite(self) -> None:
        """Nạp trạng thái lockout mặc định (`__GLOBAL__`) từ SQLite."""
        self.failed_attempts, self.lockout_until_timestamp = self._load_state(self.GLOBAL_USER_KEY)

    def _save_to_sqlite(self) -> None:
        """Lưu trạng thái lockout mặc định (`__GLOBAL__`) vào SQLite."""
        self._save_state(self.failed_attempts, self.lockout_until_timestamp, self.GLOBAL_USER_KEY)

    def get_status(
        self,
        current_time: float | None = None,
        user_key: str | None = None,
    ) -> PinLockoutStatus:
        """Lấy trạng thái khóa hiện thời (toàn cục hoặc theo từng `user_key`)."""
        now = current_time if current_time is not None else self._clock()
        resolved = self._resolve_user_key(user_key)
        failed_attempts, lockout_until = self._load_state(resolved)

        if lockout_until is not None:
            if now < lockout_until:
                remaining = int(math.ceil(lockout_until - now))
                return PinLockoutStatus(
                    is_locked=True,
                    remaining_seconds=max(1, remaining),
                    failed_attempts=failed_attempts,
                )
            # Hết thời hạn khóa -> tự động mở khóa và reset số lần sai
            self._save_state(0, None, user_key=resolved)
            failed_attempts = 0

        return PinLockoutStatus(
            is_locked=False,
            remaining_seconds=0,
            failed_attempts=failed_attempts,
        )

    def record_failure(
        self,
        current_time: float | None = None,
        user_key: str | None = None,
    ) -> PinLockoutStatus:
        """Ghi nhận một lần nhập sai mã PIN và kích hoạt khóa 15 phút nếu đạt ngưỡng."""
        now = current_time if current_time is not None else self._clock()
        resolved = self._resolve_user_key(user_key)
        failed_attempts, lockout_until = self._load_state(resolved)

        if lockout_until is not None and now >= lockout_until:
            failed_attempts = 0
            lockout_until = None

        failed_attempts += 1
        logger.warning(
            "Nhập sai mã PIN (%s) lần thứ %d/%d",
            resolved,
            failed_attempts,
            self.max_attempts,
        )

        if failed_attempts >= self.max_attempts:
            lockout_until = now + self.lockout_duration_sec
            logger.error(
                "Đã khóa PIN (%s) trong %d phút do nhập sai quá %d lần!",
                resolved,
                self.lockout_duration_sec // 60,
                self.max_attempts,
            )

        self._save_state(failed_attempts, lockout_until, user_key=resolved)
        return self.get_status(current_time=now, user_key=resolved)

    def sync_backend_lockout(
        self,
        locked_until: str | float | int | None = None,
        current_time: float | None = None,
        user_key: str | None = None,
    ) -> PinLockoutStatus:
        """Đồng bộ trạng thái khóa PIN từ máy chủ (HTTP 423 PIN_LOCKED) không làm lệch bộ đếm cục bộ."""
        now = current_time if current_time is not None else self._clock()
        resolved = self._resolve_user_key(user_key)
        failed_attempts, existing_lockout = self._load_state(resolved)
        target_ts: float | None = None

        if isinstance(locked_until, (int, float)):
            target_ts = float(locked_until)
        elif isinstance(locked_until, str) and locked_until.strip():
            target_ts = _parse_iso_epoch(locked_until)

        if target_ts is None or target_ts <= now:
            target_ts = now + self.lockout_duration_sec

        if existing_lockout is not None and existing_lockout > target_ts:
            target_ts = existing_lockout

        self._save_state(
            max(failed_attempts, self.max_attempts),
            target_ts,
            user_key=resolved,
        )
        return self.get_status(current_time=now, user_key=resolved)

    def record_success(self, user_key: str | None = None) -> None:
        """Ghi nhận nhập mã PIN thành công, reset lại số lần sai về 0."""
        resolved = self._resolve_user_key(user_key)
        self._save_state(0, None, user_key=resolved)
        logger.info("Xác thực PIN thành công (%s), đã reset bộ đếm lỗi về 0.", resolved)

    def reset(self, user_key: str | None = None) -> None:
        """Reset khẩn cấp trạng thái khóa."""
        resolved = self._resolve_user_key(user_key)
        self._save_state(0, None, user_key=resolved)

    def verify_offline_pin(
        self,
        employee_code: str,
        pin: str,
        kiosk_secret: str,
        kiosk_id: str,
        current_time: float | None = None,
        offline_cache_expired: bool = False,
    ) -> OfflinePinVerifyResult:
        """Xác thực mã PIN 6 số ngoại tuyến qua Device-Bound PIN Vault (`ADR-0005`).

        Thực thi đầy đủ:
        - Kiểm tra TTL bộ đệm ngoại tuyến (`OFFLINE_CACHE_EXPIRED`)
        - Chống tua ngược đồng hồ UTC (`advance_last_seen_utc`, ngưỡng 60s)
        - Đồng bộ `pin_locked_until` từ server (bỏ qua nếu mốc đã hết hạn/cũ)
        - Dẫn xuất `HKDF-SHA256(kiosk_secret, salt=kiosk_id, info="fas-offline-pin-v1")`
        - Băm `Argon2id(m=19MiB, t=2, p=1, len=32)` + so sánh hằng thời gian `HMAC-SHA256`
        - Khóa cục bộ 15 phút theo từng nhân viên sau 5 lần nhập sai liên tiếp
        """
        emp_code = (employee_code or "").strip()
        if not emp_code or not _SIX_DIGIT_PIN_RE.match(pin or ""):
            return OfflinePinVerifyResult(
                verified=False,
                status_code="INVALID_INPUT",
                message="Mã nhân viên hoặc mã PIN 6 chữ số không hợp lệ.",
                employee_code=emp_code or None,
            )

        if not kiosk_secret or not kiosk_secret.strip() or not kiosk_id or not kiosk_id.strip():
            return OfflinePinVerifyResult(
                verified=False,
                status_code="INVALID_DEVICE_CREDENTIALS",
                message="Thiếu thông tin xác thực thiết bị Kiosk.",
                employee_code=emp_code,
            )

        if self.sqlite_manager is None:
            return OfflinePinVerifyResult(
                verified=False,
                status_code="VAULT_UNAVAILABLE",
                message="Kho PIN ngoại tuyến chưa được khởi tạo.",
                employee_code=emp_code,
            )

        now = current_time if current_time is not None else self._clock()

        if offline_cache_expired:
            return OfflinePinVerifyResult(
                verified=False,
                status_code="OFFLINE_CACHE_EXPIRED",
                message="Bộ đệm ngoại tuyến đã quá hạn TTL. Vui lòng kết nối lại máy chủ.",
                employee_code=emp_code,
            )

        if hasattr(self.sqlite_manager, "get_last_sync_at"):
            last_sync_iso = self.sqlite_manager.get_last_sync_at()
            last_sync_epoch = _parse_iso_epoch(last_sync_iso)
            if last_sync_epoch is not None:
                ttl_hours = self.sqlite_manager.get_offline_cache_ttl_hours()
                if (now - last_sync_epoch) > (ttl_hours * 3600):
                    return OfflinePinVerifyResult(
                        verified=False,
                        status_code="OFFLINE_CACHE_EXPIRED",
                        message="Bộ đệm ngoại tuyến đã vượt quá giới hạn TTL. Cần đồng bộ lại với máy chủ.",
                        employee_code=emp_code,
                    )

        if hasattr(self.sqlite_manager, "advance_last_seen_utc"):
            if not self.sqlite_manager.advance_last_seen_utc(now):
                return OfflinePinVerifyResult(
                    verified=False,
                    status_code="CLOCK_ROLLBACK",
                    message="Phát hiện đồng hồ hệ thống bị tua ngược. Khóa xác thực PIN ngoại tuyến.",
                    employee_code=emp_code,
                )

        verifier = self.sqlite_manager.get_pin_verifier(emp_code)
        if not verifier:
            return OfflinePinVerifyResult(
                verified=False,
                status_code="VERIFIER_NOT_FOUND",
                message="Nhân viên chưa có bộ xác thực PIN ngoại tuyến trên trạm này.",
                employee_code=emp_code,
            )

        user_id = int(verifier["user_id"])
        resolved_code = str(verifier.get("employee_code") or emp_code).strip()
        full_name = str(verifier.get("full_name") or "").strip() or None
        verifier_pin_updated_at = str(verifier.get("verifier_pin_updated_at") or "").strip()
        user_key = resolved_code or f"user:{user_id}"

        # Kiểm tra pin_locked_until đồng bộ từ server (bỏ qua nếu mốc đã hết hạn/stale)
        server_locked_ts = _parse_iso_epoch(verifier.get("pin_locked_until"))
        if server_locked_ts is not None and server_locked_ts > now:
            lock_status = self.sync_backend_lockout(
                locked_until=server_locked_ts,
                current_time=now,
                user_key=user_key,
            )
            return OfflinePinVerifyResult(
                verified=False,
                status_code="PIN_LOCKED",
                message=f"Mã PIN của nhân viên đang bị khóa. Vui lòng thử lại sau {lock_status.remaining_seconds}s.",
                user_id=user_id,
                employee_code=resolved_code,
                full_name=full_name,
                verifier_pin_updated_at=verifier_pin_updated_at,
                lockout_status=lock_status,
            )

        lock_status = self.get_status(current_time=now, user_key=user_key)
        if lock_status.is_locked:
            return OfflinePinVerifyResult(
                verified=False,
                status_code="PIN_LOCKED",
                message=f"Đã khóa PIN do nhập sai quá {self.max_attempts} lần. Thử lại sau {lock_status.remaining_seconds}s.",
                user_id=user_id,
                employee_code=resolved_code,
                full_name=full_name,
                verifier_pin_updated_at=verifier_pin_updated_at,
                lockout_status=lock_status,
            )

        try:
            device_key = derive_offline_pin_device_key(kiosk_secret, kiosk_id)
            salt = base64.b64decode(str(verifier["user_pin_salt"]).strip(), validate=True)
            expected_digest = _decode_verifier_digest(str(verifier["kiosk_verifier"]))
            base_kdf = derive_pin_base_kdf(pin, salt)
            computed_digest = hmac.new(device_key, base_kdf, hashlib.sha256).digest()
            is_match = hmac.compare_digest(computed_digest, expected_digest)
        except (ValueError, binascii.Error) as exc:
            logger.warning("Verifier PIN ngoại tuyến không hợp lệ cho user_id=%d: %s", user_id, exc)
            is_match = False

        if is_match:
            self.record_success(user_key=user_key)
            return OfflinePinVerifyResult(
                verified=True,
                status_code="OK",
                message="Xác thực PIN ngoại tuyến thành công.",
                user_id=user_id,
                employee_code=resolved_code,
                full_name=full_name,
                verifier_pin_updated_at=verifier_pin_updated_at,
                lockout_status=PinLockoutStatus(
                    is_locked=False,
                    remaining_seconds=0,
                    failed_attempts=0,
                ),
            )

        fail_status = self.record_failure(current_time=now, user_key=user_key)
        if fail_status.is_locked:
            return OfflinePinVerifyResult(
                verified=False,
                status_code="PIN_LOCKED",
                message=f"Đã khóa PIN trong {self.lockout_duration_sec // 60} phút do nhập sai quá {self.max_attempts} lần.",
                user_id=user_id,
                employee_code=resolved_code,
                full_name=full_name,
                verifier_pin_updated_at=verifier_pin_updated_at,
                lockout_status=fail_status,
            )

        remaining_tries = max(0, self.max_attempts - fail_status.failed_attempts)
        return OfflinePinVerifyResult(
            verified=False,
            status_code="INVALID_PIN",
            message=f"Sai mã PIN! Còn lại {remaining_tries} lần thử.",
            user_id=user_id,
            employee_code=resolved_code,
            full_name=full_name,
            verifier_pin_updated_at=verifier_pin_updated_at,
            lockout_status=fail_status,
        )
