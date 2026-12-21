"""MaintenanceExitController: Xác thực Argon2id cho lối thoát bảo trì Kiosk Production.

# Implements: NFR-06, NFR-07 | Ref: ADR-0005
"""

from __future__ import annotations

import math
import time
from collections.abc import Callable

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError, VerifyMismatchError
from PySide6.QtCore import Property, QObject, Signal, Slot

from config.logger import get_logger

logger = get_logger("maintenance_controller")


class MaintenanceExitController(QObject):
    """Điều phối xác thực mã thoát bảo trì và giới hạn brute-force cho trạm Kiosk."""

    exitAuthorized = Signal()
    dialogOpenRequested = Signal()
    statusChanged = Signal()
    lockoutChanged = Signal()

    def __init__(
        self,
        exit_pin_hash: str = "",
        is_prod_mode: bool = False,
        max_attempts: int = 5,
        lockout_seconds: int = 300,
        clock: Callable[[], float] = time.monotonic,
        parent: QObject | None = None,
    ) -> None:
        super().__init__(parent)
        self._exit_pin_hash = (exit_pin_hash or "").strip()
        self._is_prod_mode = bool(is_prod_mode)
        self._max_attempts = max(1, int(max_attempts))
        self._lockout_seconds = max(1, int(lockout_seconds))
        self._clock = clock
        self._hasher = PasswordHasher()

        self._failed_attempts: int = 0
        self._locked_until: float = 0.0
        self._is_locked_out: bool = False
        self._remaining_lockout_seconds: int = 0
        self._status_message: str = ""

    @Property(str, notify=statusChanged)
    def statusMessage(self) -> str:
        """Thông điệp trạng thái/lỗi hiển thị trong hộp thoại thoát bảo trì."""
        return self._status_message

    @Property(bool, notify=lockoutChanged)
    def isLockedOut(self) -> bool:
        """True nếu lối thoát bảo trì đang bị tạm khóa do nhập sai quá số lần cho phép."""
        return self._is_locked_out

    @Property(int, notify=lockoutChanged)
    def remainingLockoutSeconds(self) -> int:
        """Số giây còn lại của trạng thái tạm khóa."""
        return self._remaining_lockout_seconds

    def _set_status_message(self, message: str) -> None:
        if self._status_message != message:
            self._status_message = message
            self.statusChanged.emit()

    def _refresh_lockout_state(self) -> bool:
        now = float(self._clock())
        remaining = max(0, math.ceil(self._locked_until - now)) if self._locked_until > now else 0
        locked = remaining > 0

        changed = (locked != self._is_locked_out) or (remaining != self._remaining_lockout_seconds)
        if not locked and self._is_locked_out:
            self._locked_until = 0.0
            self._failed_attempts = 0
            self._set_status_message("")

        self._is_locked_out = locked
        self._remaining_lockout_seconds = remaining
        if changed:
            self.lockoutChanged.emit()
        return locked

    @Slot()
    def requestOpenDialog(self) -> None:
        """Phát tín hiệu yêu cầu QML mở hộp thoại thoát bảo trì."""
        self.refreshStatus()
        self.dialogOpenRequested.emit()

    @Slot()
    def refreshStatus(self) -> None:
        """Cập nhật lại trạng thái tạm khóa theo đồng hồ monotonic hiện tại."""
        if self._refresh_lockout_state():
            self._set_status_message(
                f"Đã tạm khóa do nhập sai quá {self._max_attempts} lần. "
                f"Vui lòng thử lại sau {self._remaining_lockout_seconds} giây."
            )

    @Slot(str, result=bool)
    def verify_and_request_exit(self, candidate_pin: str) -> bool:
        """Xác thực mã bảo trì bằng Argon2id và phát `exitAuthorized` khi hợp lệ."""
        if self._refresh_lockout_state():
            self._set_status_message(
                f"Đã tạm khóa do nhập sai quá {self._max_attempts} lần. "
                f"Vui lòng thử lại sau {self._remaining_lockout_seconds} giây."
            )
            return False

        # Chế độ non-prod không cấu hình hash -> cho phép thoát trực tiếp để thuận tiện kiểm thử.
        if not self._is_prod_mode and not self._exit_pin_hash:
            self._failed_attempts = 0
            self._set_status_message("")
            logger.info(
                "Maintenance exit authorized in non-production mode; initiating clean Kiosk shutdown."
            )
            self.exitAuthorized.emit()
            return True

        verified = False
        if self._exit_pin_hash and candidate_pin:
            try:
                verified = bool(self._hasher.verify(self._exit_pin_hash, candidate_pin))
            except (VerifyMismatchError, InvalidHashError, VerificationError):
                verified = False

        if verified:
            self._failed_attempts = 0
            self._locked_until = 0.0
            self._refresh_lockout_state()
            self._set_status_message("")
            logger.info("Maintenance exit authorized; initiating clean Kiosk shutdown.")
            self.exitAuthorized.emit()
            return True

        self._failed_attempts += 1
        if self._failed_attempts >= self._max_attempts:
            self._locked_until = float(self._clock()) + self._lockout_seconds
            self._refresh_lockout_state()
            logger.warning(
                "Maintenance exit locked out for %d seconds after %d failed attempts.",
                self._lockout_seconds,
                self._failed_attempts,
            )
            self._set_status_message(
                f"Nhập sai quá {self._max_attempts} lần. Đã tạm khóa {self._remaining_lockout_seconds} giây."
            )
            return False

        remaining_attempts = self._max_attempts - self._failed_attempts
        logger.warning(
            "Maintenance exit verification failed (%d/%d).",
            self._failed_attempts,
            self._max_attempts,
        )
        self._set_status_message(f"Mã bảo trì không đúng. Còn {remaining_attempts} lần thử.")
        return False
