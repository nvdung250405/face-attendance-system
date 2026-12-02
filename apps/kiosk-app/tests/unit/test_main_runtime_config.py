"""Unit tests for main.py .env runtime configuration, prod isolation, and lockdown filter."""

import sys
from pathlib import Path

import pytest
from PySide6.QtCore import QEvent, QObject, Qt
from PySide6.QtGui import QCloseEvent, QKeyEvent

# Ensure kiosk-app root and src/ are importable
KIOSK_ROOT = Path(__file__).resolve().parent.parent.parent
if str(KIOSK_ROOT) not in sys.path:
    sys.path.insert(0, str(KIOSK_ROOT))
SRC_DIR = KIOSK_ROOT / "src"
if str(SRC_DIR) not in sys.path:
    sys.path.insert(0, str(SRC_DIR))

from config.settings import KioskConfig  # noqa: E402
from main import (  # noqa: E402
    KioskLockdownEventFilter,
    build_runtime_config,
)


def _dev_config(**overrides) -> KioskConfig:
    defaults = {
        "app_env": "dev",
        "kiosk_secret_token": KioskConfig.DEFAULT_SECRET_TOKEN,
        "no_camera": False,
        "no_liveness": False,
        "demo_mode": False,
        "demo_enroll_id": None,
    }
    defaults.update(overrides)
    return KioskConfig(**defaults)


def _prod_config(**overrides) -> KioskConfig:
    defaults = {
        "app_env": "prod",
        "kiosk_secret_token": "Super_Secure_Production_Token_2026!",
        "no_camera": False,
        "no_liveness": False,
        "demo_mode": False,
        "demo_enroll_id": None,
    }
    defaults.update(overrides)
    return KioskConfig(**defaults)


class TestBuildRuntimeConfigProdIsolation:
    """Verify strict APP_ENV=prod isolation and secret validation."""

    def test_prod_rejects_default_secret(self) -> None:
        with pytest.raises(ValueError, match="KIOSK_SECRET_TOKEN"):
            _prod_config(kiosk_secret_token=KioskConfig.DEFAULT_SECRET_TOKEN)

    @pytest.mark.parametrize(
        "flag_overrides",
        [
            {"no_liveness": True},
            {"demo_mode": True},
            {"demo_enroll_id": 1001},
        ],
    )
    def test_settings_is_production_rejects_bypass_env_flags(self, flag_overrides: dict) -> None:
        cfg = _prod_config(**flag_overrides)

        with pytest.raises(SystemExit, match="forbidden in production"):
            build_runtime_config(cfg)

    def test_prod_with_valid_secret_forces_clean_runtime(self) -> None:
        cfg = _prod_config(liveness_threshold=0.90)

        rc = build_runtime_config(cfg)
        assert rc.is_prod_mode is True
        assert rc.is_dev_mode is False
        assert rc.allow_no_liveness is False
        assert rc.demo_mode is False
        assert rc.liveness_threshold == pytest.approx(0.90)

    def test_env_production_alias_enforces_prod_isolation(self) -> None:
        cfg = _prod_config(app_env="production", demo_mode=True)

        with pytest.raises(SystemExit, match="forbidden in production"):
            build_runtime_config(cfg)


class TestBuildRuntimeConfigDevAndDemo:
    """Verify .env dev, demo, no_liveness, no_camera, and liveness_threshold resolution."""

    def test_dev_mode_alone_keeps_liveness_enabled(self) -> None:
        cfg = _dev_config()

        rc = build_runtime_config(cfg)
        assert rc.is_prod_mode is False
        assert rc.is_dev_mode is True
        assert rc.allow_no_liveness is False
        assert rc.demo_mode is False
        assert rc.liveness_threshold == pytest.approx(cfg.liveness_threshold)

    def test_dev_with_no_liveness_forwards_allow_no_liveness_only(self) -> None:
        cfg = _dev_config(no_liveness=True)

        rc = build_runtime_config(cfg)
        assert rc.is_prod_mode is False
        assert rc.is_dev_mode is True
        assert rc.allow_no_liveness is True
        assert rc.demo_mode is False

    def test_demo_mode_sets_dev_and_allow_no_liveness_and_demo_mode(self) -> None:
        cfg = _dev_config(app_env="staging", demo_mode=True)

        rc = build_runtime_config(cfg)
        assert rc.is_prod_mode is False
        assert rc.is_dev_mode is True
        assert rc.allow_no_liveness is True
        assert rc.demo_mode is True

    def test_no_camera_and_liveness_threshold_from_config(self) -> None:
        cfg = _dev_config(no_camera=True, liveness_threshold=0.72)

        rc = build_runtime_config(cfg)
        assert rc.no_camera is True
        assert rc.liveness_threshold == pytest.approx(0.72)


class TestKioskLockdownEventFilter:
    """Verify Qt event filter blocks close and OS exit shortcuts in prod."""

    def test_blocks_close_event_until_shutdown_allowed(self) -> None:
        target = QObject()
        flt = KioskLockdownEventFilter(target_window=target)

        close_ev = QCloseEvent()
        assert flt.eventFilter(target, close_ev) is True
        assert close_ev.isAccepted() is False

        flt.allow_shutdown()
        close_ev_after = QCloseEvent()
        assert flt.eventFilter(target, close_ev_after) is False

    def test_blocks_alt_f4_and_meta_shortcuts(self) -> None:
        target = QObject()
        flt = KioskLockdownEventFilter(target_window=target)

        alt_f4 = QKeyEvent(
            QEvent.Type.KeyPress,
            Qt.Key.Key_F4,
            Qt.KeyboardModifier.AltModifier,
        )
        assert flt.eventFilter(target, alt_f4) is True

        meta_d = QKeyEvent(
            QEvent.Type.KeyPress,
            Qt.Key.Key_D,
            Qt.KeyboardModifier.MetaModifier,
        )
        assert flt.eventFilter(target, meta_d) is True

        normal_key = QKeyEvent(
            QEvent.Type.KeyPress,
            Qt.Key.Key_A,
            Qt.KeyboardModifier.NoModifier,
        )
        assert flt.eventFilter(target, normal_key) is False
