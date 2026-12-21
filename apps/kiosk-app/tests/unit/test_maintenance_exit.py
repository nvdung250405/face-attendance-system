"""Unit tests for MaintenanceExitController and Argon2id/PIN log redaction.

# Implements: NFR-06, NFR-07 | Ref: ADR-0005
"""

import io
import logging
import sys
from pathlib import Path

from argon2 import PasswordHasher

KIOSK_ROOT = Path(__file__).resolve().parent.parent.parent
if str(KIOSK_ROOT) not in sys.path:
    sys.path.insert(0, str(KIOSK_ROOT))
SRC_DIR = KIOSK_ROOT / "src"
if str(SRC_DIR) not in sys.path:
    sys.path.insert(0, str(SRC_DIR))

from config.logger import PiiRedactionFilter  # noqa: E402
from presentation.controllers.maintenance_controller import (  # noqa: E402
    MaintenanceExitController,
)


class _FakeClock:
    def __init__(self, initial: float = 100.0) -> None:
        self.now = initial

    def __call__(self) -> float:
        return self.now

    def advance(self, seconds: float) -> None:
        self.now += seconds


def test_prod_valid_pin_authorizes_exit() -> None:
    hasher = PasswordHasher()
    pin_hash = hasher.hash("987654")
    ctrl = MaintenanceExitController(exit_pin_hash=pin_hash, is_prod_mode=True)

    emitted: list[bool] = []
    ctrl.exitAuthorized.connect(lambda: emitted.append(True))

    assert ctrl.verify_and_request_exit("987654") is True
    assert emitted == [True]
    assert ctrl.isLockedOut is False
    assert ctrl.statusMessage == ""


def test_prod_five_failures_lockout_300s_then_recover_and_exit() -> None:
    hasher = PasswordHasher()
    pin_hash = hasher.hash("246810")
    clock = _FakeClock(1000.0)
    ctrl = MaintenanceExitController(
        exit_pin_hash=pin_hash,
        is_prod_mode=True,
        max_attempts=5,
        lockout_seconds=300,
        clock=clock,
    )

    emitted: list[bool] = []
    ctrl.exitAuthorized.connect(lambda: emitted.append(True))

    for attempt in range(4):
        assert ctrl.verify_and_request_exit("000000") is False
        assert ctrl.isLockedOut is False, f"unexpected lockout on attempt {attempt + 1}"

    assert ctrl.verify_and_request_exit("000000") is False
    assert ctrl.isLockedOut is True
    assert ctrl.remainingLockoutSeconds == 300
    assert emitted == []

    # Even the correct PIN is rejected while locked out
    clock.advance(120.0)
    assert ctrl.verify_and_request_exit("246810") is False
    assert ctrl.isLockedOut is True
    assert ctrl.remainingLockoutSeconds == 180
    assert emitted == []

    # After 300s total elapsed, lockout clears and valid PIN succeeds
    clock.advance(180.0)
    assert ctrl.verify_and_request_exit("246810") is True
    assert ctrl.isLockedOut is False
    assert ctrl.remainingLockoutSeconds == 0
    assert emitted == [True]


def test_non_prod_without_hash_allows_exit_directly() -> None:
    ctrl = MaintenanceExitController(exit_pin_hash="", is_prod_mode=False)
    emitted: list[bool] = []
    ctrl.exitAuthorized.connect(lambda: emitted.append(True))

    assert ctrl.verify_and_request_exit("") is True
    assert emitted == [True]


def test_prod_rejects_empty_or_invalid_hash_fail_closed() -> None:
    ctrl_empty = MaintenanceExitController(exit_pin_hash="", is_prod_mode=True)
    assert ctrl_empty.verify_and_request_exit("anything") is False

    ctrl_bad = MaintenanceExitController(exit_pin_hash="not-a-valid-hash", is_prod_mode=True)
    assert ctrl_bad.verify_and_request_exit("anything") is False


def test_pii_redaction_filter_masks_argon2id_and_admin_exit_pin() -> None:
    sample_hash = PasswordHasher().hash("135790")
    stream = io.StringIO()
    handler = logging.StreamHandler(stream)
    handler.addFilter(PiiRedactionFilter())

    test_logger = logging.getLogger("kiosk_app.test_maintenance_redaction")
    test_logger.handlers.clear()
    test_logger.addHandler(handler)
    test_logger.setLevel(logging.INFO)
    test_logger.propagate = False

    test_logger.info(
        "Config kiosk_admin_exit_pin_hash=%s admin_exit_pin=%s raw=%s",
        sample_hash,
        "135790",
        sample_hash,
    )

    output = stream.getvalue()
    assert sample_hash not in output
    assert "$argon2id$" not in output
    assert "135790" not in output
    assert "admin_exit_pin=[REDACTED]" in output
