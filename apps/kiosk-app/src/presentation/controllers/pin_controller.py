"""PinController: Điều phối logic nhập mã PIN (trực tuyến & Offline PIN Vault) và chống brute-force cho QML.

# Implements: FR-03, FR-05, FR-13 | Ref: UI-21, ADR-0005
"""

from __future__ import annotations

import threading
from concurrent.futures import ThreadPoolExecutor
from typing import Any

from PySide6.QtCore import Property, QObject, QTimer, Signal, Slot

from config.logger import get_logger
from config.settings import settings
from core.security.pin_security import PinLockoutStatus, PinSecurityManager

logger = get_logger("pin_controller")


class PinController(QObject):
    """Controller phụ trách tương tác giữa VirtualKeypad QML và nghiệp vụ xác thực PIN."""

    pinChanged = Signal(str)
    isLockedChanged = Signal(bool)
    isVerifyingChanged = Signal(bool)
    dialogOpenChanged = Signal(bool)
    remainingSecondsChanged = Signal(int)
    statusMessageChanged = Signal(str)
    employeeCodeChanged = Signal(str)
    errorCodeChanged = Signal(str)
    hasOfflinePinVaultChanged = Signal(bool)
    pinSubmitted = Signal(str, str)  # employee_code, pin_code
    verificationSucceeded = Signal()

    _vaultCountFetched = Signal(int)

    def __init__(
        self,
        security_manager: PinSecurityManager | None = None,
        sqlite_manager: Any | None = None,
        parent: QObject | None = None,
    ) -> None:
        """Khởi tạo PinController."""
        super().__init__(parent)
        self.security_manager = security_manager or PinSecurityManager(
            sqlite_manager=sqlite_manager
        )
        self._sqlite_manager = sqlite_manager or getattr(
            self.security_manager, "sqlite_manager", None
        )
        self._employee_code: str = ""
        self._pin: str = ""
        self._is_locked: bool = False
        self._is_verifying: bool = False
        self._is_dialog_open: bool = False
        self._verify_lock = threading.Lock()
        self._remaining_seconds: int = 0
        self._error_code: str = ""
        self._has_offline_pin_vault: bool = False
        self._active_lockout_user_key: str | None = None
        self._status_message: str = "Vui lòng nhập mã PIN cá nhân (6 chữ số)"

        self._db_executor = ThreadPoolExecutor(max_workers=1, thread_name_prefix="kiosk-pin-db")
        self._vaultCountFetched.connect(self._apply_vault_count)

        self._lockout_timer = QTimer(self)
        self._lockout_timer.setInterval(1000)
        self._lockout_timer.timeout.connect(self._check_lockout_status)

        self._check_lockout_status()
        if self._sqlite_manager is not None:
            self.refresh_offline_vault_status(sync=False)

    @Property(str, notify=pinChanged)
    def currentPin(self) -> str:
        """Lấy chuỗi PIN hiện tại."""
        return self._pin

    @Property(bool, notify=isLockedChanged)
    def isLocked(self) -> bool:
        """Kiểm tra bàn phím/nhân viên hiện tại có đang bị khóa hay không."""
        return self._is_locked

    @Property(bool, notify=isVerifyingChanged)
    def isVerifying(self) -> bool:
        """Kiểm tra đang có yêu cầu xác thực PIN nào đang chạy hay không."""
        return self._is_verifying

    @Property(bool, notify=dialogOpenChanged)
    def isDialogOpen(self) -> bool:
        """Kiểm tra hộp thoại PIN có đang mở trên giao diện hay không."""
        return self._is_dialog_open

    @Slot(bool)
    def setDialogOpen(self, open_state: bool) -> None:
        """Cập nhật trạng thái đóng/mở hộp thoại PIN từ QML."""
        open_bool = bool(open_state)
        if self._is_dialog_open != open_bool:
            self._is_dialog_open = open_bool
            if open_bool and self._sqlite_manager is not None:
                self.refresh_offline_vault_status(sync=False)
            self.dialogOpenChanged.emit(open_bool)

    @Property(int, notify=remainingSecondsChanged)
    def remainingSeconds(self) -> int:
        """Số giây khóa còn lại nếu bị lockout."""
        return self._remaining_seconds

    @Property(str, notify=statusMessageChanged)
    def statusMessage(self) -> str:
        """Lấy thông điệp hướng dẫn hoặc lỗi PIN."""
        return self._status_message

    @Property(str, notify=errorCodeChanged)
    def errorCode(self) -> str:
        """Mã lỗi hiện tại (`PIN_INVALID`, `PIN_LOCKED`, `COOLDOWN_ACTIVE`, ...)."""
        return self._error_code

    @Property(bool, notify=hasOfflinePinVaultChanged)
    def hasOfflinePinVault(self) -> bool:
        """True nếu SQLite cục bộ đang có bộ xác thực PIN ngoại tuyến hợp lệ."""
        return self._has_offline_pin_vault

    @Slot(bool)
    def setHasOfflinePinVault(self, has_vault: bool) -> None:
        """Cập nhật trạng thái khả dụng của Offline PIN Vault."""
        val = bool(has_vault)
        if self._has_offline_pin_vault != val:
            self._has_offline_pin_vault = val
            self.hasOfflinePinVaultChanged.emit(val)

    @Slot(int)
    def _apply_vault_count(self, count: int) -> None:
        self.setHasOfflinePinVault(int(count) > 0)

    def refresh_offline_vault_status(self, *, sync: bool = False) -> None:
        """Đọc số lượng `pin_verifiers` từ SQLite (ngoài GUI thread theo mặc định)."""
        mgr = self._sqlite_manager
        if mgr is None:
            self.setHasOfflinePinVault(False)
            return

        def _read_count() -> int:
            try:
                if hasattr(mgr, "count_pin_verifiers"):
                    return int(mgr.count_pin_verifiers())
                if hasattr(mgr, "_get_connection") and hasattr(mgr, "_lock"):
                    with mgr._lock:
                        conn = mgr._get_connection()
                        try:
                            cur = conn.cursor()
                            cur.execute("SELECT COUNT(*) FROM pin_verifiers;")
                            row = cur.fetchone()
                            return int(row[0]) if row else 0
                        finally:
                            conn.close()
            except Exception as exc:
                logger.debug("Không thể đọc số lượng pin_verifiers: %s", exc)
            return 0

        if sync:
            self.setHasOfflinePinVault(_read_count() > 0)
            return

        self._db_executor.submit(lambda: self._vaultCountFetched.emit(_read_count()))

    @Property(str, notify=employeeCodeChanged)
    def employeeCode(self) -> str:
        """Mã nhân viên cần xác thực PIN."""
        return self._employee_code

    @employeeCode.setter
    def employeeCode(self, code: str) -> None:
        self.set_employee_code(code)

    @Slot(str)
    def setEmployeeCode(self, code: str) -> None:
        """Slot cho QML gán mã nhân viên trước khi nhập PIN."""
        self.set_employee_code(code)

    def set_employee_code(self, code: str) -> None:
        """Gán mã nhân viên trước khi nhập PIN và kiểm tra trạng thái lockout theo nhân viên."""
        code = code or ""
        if self._employee_code != code:
            self._employee_code = code
            self._active_lockout_user_key = code.strip() or None
            if self._error_code:
                self._set_error_code("")
            self.employeeCodeChanged.emit(self._employee_code)
            self._check_lockout_status()

    def _set_error_code(self, code: str) -> None:
        cleaned = (code or "").strip()
        if self._error_code != cleaned:
            self._error_code = cleaned
            self.errorCodeChanged.emit(cleaned)

    def set_status_message(self, message: str) -> None:
        """Cập nhật thông điệp trạng thái cho bàn phím PIN."""
        if self._status_message != message:
            self._status_message = message
            self.statusMessageChanged.emit(self._status_message)

    def _get_effective_lockout_status(self) -> PinLockoutStatus:
        """Đọc trạng thái lockout cho nhân viên đang nhập (kèm fallback `__GLOBAL__` nếu có)."""
        emp_key = (self._active_lockout_user_key or self._employee_code or "").strip()
        if emp_key:
            user_status = self.security_manager.get_status(user_key=emp_key)
            if user_status.is_locked:
                return user_status
        return self.security_manager.get_status()

    def _apply_lockout_status(
        self,
        status: PinLockoutStatus,
        *,
        custom_locked_message: str | None = None,
    ) -> None:
        """Đồng bộ các Qt Properties từ `PinLockoutStatus`."""
        if status.is_locked != self._is_locked:
            self._is_locked = status.is_locked
            self.isLockedChanged.emit(self._is_locked)

        if status.remaining_seconds != self._remaining_seconds:
            self._remaining_seconds = status.remaining_seconds
            self.remainingSecondsChanged.emit(self._remaining_seconds)

        if status.is_locked:
            self._set_error_code("PIN_LOCKED")
            if not self._lockout_timer.isActive():
                self._lockout_timer.start()
            mins, secs = divmod(max(0, status.remaining_seconds), 60)
            msg = custom_locked_message or (
                f"Đã khóa bàn phím do nhập sai quá {self.security_manager.max_attempts} lần! "
                f"Thử lại sau {mins:02d}:{secs:02d} ({status.remaining_seconds}s)"
            )
            self.set_status_message(msg)
        else:
            if self._lockout_timer.isActive():
                self._lockout_timer.stop()
            if self._error_code == "PIN_LOCKED":
                self._set_error_code("")
            if not self._pin and not self._error_code:
                self.set_status_message("Vui lòng nhập mã PIN cá nhân (6 chữ số)")

    def _check_lockout_status(self) -> None:
        """Kiểm tra và cập nhật trạng thái khóa bàn phím theo thời gian thực."""
        status = self._get_effective_lockout_status()
        self._apply_lockout_status(status)

    @Slot(str)
    def appendDigit(self, digit: str) -> None:
        """Thêm 1 chữ số khi bấm phím trên bàn phím ảo QML."""
        self._check_lockout_status()
        if self._is_locked or len(self._pin) >= 6:
            return
        self._pin += digit
        if self._error_code:
            self._set_error_code("")
        self.pinChanged.emit(self._pin)

    @Slot()
    def backspace(self) -> None:
        """Xóa 1 ký tự cuối cùng."""
        self._check_lockout_status()
        if self._is_locked or not self._pin:
            return
        self._pin = self._pin[:-1]
        self.pinChanged.emit(self._pin)

    @Slot()
    def clear(self) -> None:
        """Xóa trắng mã PIN, mã nhân viên và giải phóng trạng thái đang xác thực."""
        with self._verify_lock:
            if self._is_verifying:
                self._is_verifying = False
                self.isVerifyingChanged.emit(False)
        if self._pin:
            self._pin = ""
            self.pinChanged.emit(self._pin)
        if self._employee_code:
            self._employee_code = ""
            self._active_lockout_user_key = None
            self.employeeCodeChanged.emit(self._employee_code)
        if self._error_code:
            self._set_error_code("")
        self._check_lockout_status()

    @Slot()
    def submitPin(self) -> None:
        """Xác nhận nộp mã PIN để xác thực."""
        with self._verify_lock:
            if self._is_verifying:
                logger.warning(
                    "PinController: Bỏ qua yêu cầu submitPin() song song khi đang xác thực."
                )
                return

            self._check_lockout_status()
            if self._is_locked:
                return

            if not self._employee_code.strip():
                self._set_error_code("VALIDATION_FAILED")
                self.set_status_message("Vui lòng nhập mã số nhân viên!")
                return

            if len(self._pin) < 6:
                self._set_error_code("VALIDATION_FAILED")
                self.set_status_message("Mã PIN phải có đúng 6 chữ số!")
                return

            self._is_verifying = True
            self._set_error_code("")
            self.isVerifyingChanged.emit(True)

        logger.info("PinController nộp mã PIN cho mã NV: %s", self._employee_code)
        self.pinSubmitted.emit(self._employee_code, self._pin)

    def on_verification_failure(
        self,
        user_key: str | None = None,
        message: str | None = None,
        error_code: str = "PIN_INVALID",
    ) -> None:
        """Được gọi khi Backend hoặc hệ thống phản hồi sai mã PIN."""
        with self._verify_lock:
            if self._is_verifying:
                self._is_verifying = False
                self.isVerifyingChanged.emit(False)
        if user_key:
            self._active_lockout_user_key = user_key.strip()
        status = self.security_manager.record_failure(user_key=user_key)
        if self._pin:
            self._pin = ""
            self.pinChanged.emit(self._pin)
        self._apply_lockout_status(status)
        if not status.is_locked:
            self._set_error_code(error_code or "PIN_INVALID")
            remaining = max(0, settings.max_pin_attempts - status.failed_attempts)
            self.set_status_message(message or f"Sai mã PIN! Còn lại {remaining} lần thử.")

    def on_offline_verification_failure(
        self,
        *,
        status: PinLockoutStatus | None = None,
        message: str = "",
        user_key: str | None = None,
        error_code: str = "PIN_INVALID",
    ) -> None:
        """Cập nhật UI khi `verify_offline_pin` đã tự ghi nhận thất bại vào SQLite (tránh đếm trùng)."""
        with self._verify_lock:
            if self._is_verifying:
                self._is_verifying = False
                self.isVerifyingChanged.emit(False)
        if user_key:
            self._active_lockout_user_key = user_key.strip()
        if self._pin:
            self._pin = ""
            self.pinChanged.emit(self._pin)

        resolved_status = status or self._get_effective_lockout_status()
        self._apply_lockout_status(resolved_status)
        if not resolved_status.is_locked:
            self._set_error_code(error_code)
            self.set_status_message(message or "Sai mã PIN!")

    def on_backend_lockout(
        self,
        locked_until: str | None = None,
        message: str | None = None,
        user_key: str | None = None,
    ) -> None:
        """Đồng bộ trạng thái khóa PIN từ Backend (423 PIN_LOCKED) hoặc Offline Vault."""
        with self._verify_lock:
            if self._is_verifying:
                self._is_verifying = False
                self.isVerifyingChanged.emit(False)
        if self._pin:
            self._pin = ""
            self.pinChanged.emit(self._pin)
        if user_key:
            self._active_lockout_user_key = user_key.strip()
        status = self.security_manager.sync_backend_lockout(
            locked_until=locked_until,
            user_key=user_key,
        )
        custom_msg = None
        if locked_until:
            custom_msg = f"Mã PIN đang bị khóa đến {locked_until} (còn {status.remaining_seconds}s)"
        elif message:
            custom_msg = message
        self._apply_lockout_status(status, custom_locked_message=custom_msg)

    def on_verification_error(self, message: str, error_code: str = "") -> None:
        """Được gọi khi gặp lỗi nghiệp vụ/hệ thống (`COOLDOWN_ACTIVE`, `PERIOD_LOCKED`, `OFFLINE_CACHE_EXPIRED`, `PIN_NOT_CONFIGURED`, ...)."""
        with self._verify_lock:
            if self._is_verifying:
                self._is_verifying = False
                self.isVerifyingChanged.emit(False)
        self._set_error_code(error_code)
        self.set_status_message(message)

    def on_verification_success(self, user_key: str | None = None) -> None:
        """Được gọi khi xác thực mã PIN thành công."""
        with self._verify_lock:
            if self._is_verifying:
                self._is_verifying = False
                self.isVerifyingChanged.emit(False)
        resolved_key = user_key or (self._employee_code.strip() or None)
        self.security_manager.record_success(user_key=resolved_key)
        self.clear()
        self.set_status_message("Xác thực mã PIN thành công!")
        self.verificationSucceeded.emit()

    def shutdown(self) -> None:
        """Đóng executor đọc vault nền khi tắt ứng dụng."""
        self._db_executor.shutdown(wait=False)
