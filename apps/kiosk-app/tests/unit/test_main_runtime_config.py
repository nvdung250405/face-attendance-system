"""Unit tests for main.py runtime configuration, --prod isolation, and lockdown filter."""

import argparse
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
    parse_arguments,
)


def _make_args(**overrides) -> argparse.Namespace:
    defaults = {
        "no_camera": False,
        "demo_enroll": None,
        "no_liveness": False,
        "liveness_threshold": None,
        "dev": False,
        "prod": False,
        "env": None,
        "demo": False,
    }
    defaults.update(overrides)
    return argparse.Namespace(**defaults)


def _dev_config(secret: str = KioskConfig.DEFAULT_SECRET_TOKEN) -> KioskConfig:
    return KioskConfig(app_env="dev", kiosk_secret_token=secret)


def _prod_config(secret: str = "Super_Secure_Production_Token_2026!") -> KioskConfig:
    return KioskConfig(app_env="prod", kiosk_secret_token=secret)


class TestBuildRuntimeConfigProdIsolation:
    """Verify strict --prod isolation and secret validation."""

    def test_prod_flag_rejects_default_secret_even_when_app_env_is_dev(self) -> None:
        args = _make_args(prod=True)
        cfg = _dev_config(secret=KioskConfig.DEFAULT_SECRET_TOKEN)

        with pytest.raises(SystemExit, match="KIOSK_SECRET_TOKEN"):
            build_runtime_config(args, cfg)

    @pytest.mark.parametrize(
        "flag_overrides",
        [
            {"no_liveness": True},
            {"demo": True},
            {"demo_enroll": 1001},
        ],
    )
    def test_prod_flag_rejects_bypass_flags(self, flag_overrides: dict) -> None:
        args = _make_args(prod=True, **flag_overrides)
        cfg = _dev_config(secret="Custom_Prod_Secret_Token_999!")

        with pytest.raises(SystemExit, match="forbidden in production"):
            build_runtime_config(args, cfg)

    @pytest.mark.parametrize(
        "flag_overrides",
        [
            {"no_liveness": True},
            {"demo": True},
            {"demo_enroll": 1001},
        ],
    )
    def test_settings_is_production_rejects_bypass_flags_without_prod_cli(
        self, flag_overrides: dict
    ) -> None:
        args = _make_args(**flag_overrides)
        cfg = _prod_config()

        with pytest.raises(SystemExit, match="forbidden in production"):
            build_runtime_config(args, cfg)

    def test_prod_with_valid_secret_forces_clean_runtime(self) -> None:
        args = _make_args(prod=True, dev=True, liveness_threshold=0.90)
        cfg = _dev_config(secret="Custom_Prod_Secret_Token_999!")

        rc = build_runtime_config(args, cfg)
        assert rc.is_prod_mode is True
        assert rc.is_dev_mode is False
        assert rc.allow_no_liveness is False
        assert rc.demo_mode is False
        assert rc.liveness_threshold == pytest.approx(0.90)

    def test_env_prod_enforces_prod_isolation(self) -> None:
        args = _make_args(env="production", demo=True)
        cfg = _dev_config(secret="Custom_Prod_Secret_Token_999!")

        with pytest.raises(SystemExit, match="forbidden in production"):
            build_runtime_config(args, cfg)


class TestBuildRuntimeConfigDevAndDemo:
    """Verify --dev, --demo, --no-liveness, and --liveness-threshold resolution."""

    def test_dev_mode_alone_keeps_liveness_enabled(self) -> None:
        args = _make_args(dev=True)
        cfg = _dev_config()

        rc = build_runtime_config(args, cfg)
        assert rc.is_prod_mode is False
        assert rc.is_dev_mode is True
        assert rc.allow_no_liveness is False
        assert rc.demo_mode is False
        assert rc.liveness_threshold == pytest.approx(cfg.liveness_threshold)

    def test_dev_with_no_liveness_forwards_allow_no_liveness_only(self) -> None:
        args = _make_args(dev=True, no_liveness=True)
        cfg = _dev_config()

        rc = build_runtime_config(args, cfg)
        assert rc.is_prod_mode is False
        assert rc.is_dev_mode is True
        assert rc.allow_no_liveness is True
        assert rc.demo_mode is False

    def test_demo_flag_sets_dev_and_allow_no_liveness_and_demo_mode(self) -> None:
        args = _make_args(demo=True)
        cfg = _dev_config()

        rc = build_runtime_config(args, cfg)
        assert rc.is_prod_mode is False
        assert rc.is_dev_mode is True
        assert rc.allow_no_liveness is True
        assert rc.demo_mode is True

    def test_liveness_threshold_cli_override_takes_precedence(self) -> None:
        args = _make_args(dev=True, liveness_threshold=0.72)
        cfg = _dev_config()

        rc = build_runtime_config(args, cfg)
        assert rc.liveness_threshold == pytest.approx(0.72)

    def test_parse_arguments_parses_cli_flags(self) -> None:
        parsed = parse_arguments(["--dev", "--no-liveness", "--liveness-threshold", "0.75"])
        assert parsed.dev is True
        assert parsed.no_liveness is True
        assert parsed.liveness_threshold == pytest.approx(0.75)


class TestKioskLockdownEventFilter:
    """Verify Qt event filter blocks close and OS exit shortcuts in --prod."""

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
