"""Unit tests for main.py .env runtime configuration, prod isolation, and lockdown filter.

# Implements: FR-05, FR-20, NFR-06, NFR-08 | Ref: ADR-0002, ADR-0005
"""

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
        "admin_exit_pin_hash": (
            "$argon2id$v=19$m=65536,t=3,p=4$dGVzdHNhbHQxMjM0NTY$dGVzdGRpZ2VzdDEyMzQ1Njc4OTAxMjM0NTY"
        ),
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
        "bad_hash",
        [
            "",
            "   ",
            "123456",
            "CHANGE_ME_argon2id_hash_for_prod_maintenance_exit",
            "$bcrypt$2b$12$notargon2id",
        ],
    )
    def test_prod_rejects_missing_or_plaintext_exit_pin_hash(self, bad_hash: str) -> None:
        with pytest.raises(ValueError, match="KIOSK_ADMIN_EXIT_PIN_HASH"):
            _prod_config(admin_exit_pin_hash=bad_hash)

    def test_build_runtime_config_enforces_prod_exit_pin_hash(self) -> None:
        cfg = _prod_config()
        object.__setattr__(cfg, "admin_exit_pin_hash", "")
        with pytest.raises(SystemExit, match="KIOSK_ADMIN_EXIT_PIN_HASH"):
            build_runtime_config(cfg)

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

    def test_prod_rejects_non_local_http_backend_url(self) -> None:
        with pytest.raises(ValueError, match="https://"):
            _prod_config(backend_url="http://api.example.com:8080/api/v1")

    def test_prod_allows_https_and_local_backend_urls(self) -> None:
        cfg_https = _prod_config(backend_url="https://api.example.com/api/v1")
        rc_https = build_runtime_config(cfg_https)
        assert rc_https.is_prod_mode is True

        cfg_local = _prod_config(backend_url="http://127.0.0.1:8080/api/v1")
        rc_local = build_runtime_config(cfg_local)
        assert rc_local.is_prod_mode is True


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

    def test_triggers_maintenance_shortcut_ctrl_shift_alt_x(self) -> None:
        called: list[bool] = []
        target = QObject()
        flt = KioskLockdownEventFilter(
            target_window=target,
            on_maintenance_shortcut=lambda: called.append(True),
        )

        combo = QKeyEvent(
            QEvent.Type.KeyPress,
            Qt.Key.Key_X,
            Qt.KeyboardModifier.ControlModifier
            | Qt.KeyboardModifier.ShiftModifier
            | Qt.KeyboardModifier.AltModifier,
        )
        assert flt.eventFilter(target, combo) is True
        assert combo.isAccepted() is True
        assert called == [True]

        # Ensure ShortcutOverride does not block or double-fire
        override = QKeyEvent(
            QEvent.Type.ShortcutOverride,
            Qt.Key.Key_X,
            Qt.KeyboardModifier.ControlModifier
            | Qt.KeyboardModifier.ShiftModifier
            | Qt.KeyboardModifier.AltModifier,
        )
        assert flt.eventFilter(target, override) is False
        assert called == [True]


class TestSettingsAndPiiRedaction:
    """# Implements: NFR-06, NFR-08 | Ref: ADR-0002, ADR-0005 — Kiểm tra cấu hình TTL/Site và lọc log PII."""

    @pytest.mark.parametrize("bad_ttl", [0, -1, 169, 500])
    def test_offline_cache_ttl_out_of_bounds_raises(self, bad_ttl: int) -> None:
        with pytest.raises(ValueError, match="OFFLINE_CACHE_TTL_HOURS"):
            _dev_config(offline_cache_ttl_hours=bad_ttl)

    def test_offline_cache_ttl_boundaries_and_site_id(self) -> None:
        cfg_min = _dev_config(
            site_id=1, offline_cache_ttl_hours=1, enrollment_liveness_threshold=0.88
        )
        assert cfg_min.site_id == 1
        assert cfg_min.offline_cache_ttl_hours == 1
        assert cfg_min.enrollment_liveness_threshold == pytest.approx(0.88)

        cfg_max = _dev_config(site_id=None, offline_cache_ttl_hours=168)
        assert cfg_max.site_id is None
        assert cfg_max.offline_cache_ttl_hours == 168

    def test_invalid_site_id_raises(self) -> None:
        with pytest.raises(ValueError, match="SITE_ID"):
            _dev_config(site_id=0)

    def test_pii_redaction_filter_masks_sensitive_tokens_and_preserves_safe_names(self) -> None:
        import io
        import logging

        from config.logger import PiiRedactionFilter

        stream = io.StringIO()
        handler = logging.StreamHandler(stream)
        handler.addFilter(PiiRedactionFilter())

        test_logger = logging.getLogger("kiosk_app.test_redaction")
        test_logger.handlers.clear()
        test_logger.addHandler(handler)
        test_logger.setLevel(logging.INFO)
        test_logger.propagate = False

        test_logger.info(
            "Verify otp=%s pin=%s X-Kiosk-Secret=%s Authorization: Bearer %s user=%s table=pin_lockout_state",
            "123456",
            "654321",
            "TopSecretKioskKey!",
            "eyJhbGciOiJIUzI1NiJ9.payload.sig",
            "alice@company.vn",
        )

        output = stream.getvalue()
        assert "123456" not in output
        assert "654321" not in output
        assert "TopSecretKioskKey!" not in output
        assert "eyJhbGciOiJIUzI1NiJ9" not in output
        assert "alice@company.vn" not in output
        assert "otp=[REDACTED]" in output
        assert "pin=[REDACTED]" in output
        assert "X-Kiosk-Secret=[REDACTED]" in output
        assert "Bearer [REDACTED]" in output
        assert "[REDACTED_EMAIL]" in output
        assert "pin_lockout_state" in output


def test_load_gallery_from_backend_401_triggers_kiosk_unauthorized(qapp) -> None:
    """# Implements: FR-20 | Ref: UI-19 — Lỗi 401 khi tải gallery kích hoạt kioskUnauthorized."""
    import httpx

    import main as kiosk_main
    from core.vision.gallery_matcher import GalleryCacheManager
    from network.http_client import KioskHttpClient
    from presentation.viewmodels.kiosk_view_model import KioskViewModel

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            401,
            json={"status": 401, "code": "KIOSK_UNAUTHORIZED", "detail": "Invalid secret"},
        )

    http_client = KioskHttpClient(
        base_url="http://localhost:8080/api/v1",
        kiosk_id="KSK-UNAUTH",
        secret_token="bad-secret",
        client=httpx.Client(transport=httpx.MockTransport(handler)),
    )
    matcher = GalleryCacheManager()
    vm = KioskViewModel()

    loaded = kiosk_main._load_gallery_from_backend(http_client, matcher, vm, run_sync=True)
    assert loaded == 0
    assert vm.kioskUnauthorized is True
    assert "Invalid secret" in vm.kioskUnauthorizedMessage
    vm.shutdown()


@pytest.mark.parametrize(
    ("raw_url", "expected_url"),
    [
        ("http://localhost:8080", "http://localhost:8080/api/v1"),
        ("http://localhost:8080/", "http://localhost:8080/api/v1"),
        ("http://localhost:8080/api/v1", "http://localhost:8080/api/v1"),
        ("https://api.example.com/api/v1", "https://api.example.com/api/v1"),
        ("https://api.example.com/api/v1/", "https://api.example.com/api/v1"),
    ],
)
def test_normalize_backend_api_url_all_variants(raw_url: str, expected_url: str) -> None:
    """Verify _normalize_backend_api_url appends /api/v1 when missing and strips trailing slashes."""
    from config.settings import _normalize_backend_api_url

    assert _normalize_backend_api_url(raw_url) == expected_url
    cfg = _dev_config(backend_url=raw_url)
    assert cfg.backend_url == expected_url


def test_settings_vite_api_base_url_fallback_normalizes_and_validates_prod(monkeypatch) -> None:
    """Verify VITE_API_BASE_URL fallback gets /api/v1 suffix and prod validators still apply."""
    monkeypatch.delenv("KIOSK_BACKEND_URL", raising=False)
    monkeypatch.setenv("VITE_API_BASE_URL", "http://localhost:8080")

    cfg_dev = _dev_config()
    assert cfg_dev.backend_url == "http://localhost:8080/api/v1"

    cfg_prod = KioskConfig(
        app_env="prod",
        backend_url="https://api.example.com",
        kiosk_secret_token="Prod_Secret_Token_2026!",
        admin_exit_pin_hash="$argon2id$v=19$m=65536,t=3,p=4$dGVzdHNhbHQxMjM0NTY$dGVzdGRpZ2VzdDEyMzQ1Njc4OTAxMjM0NTY",
    )
    assert cfg_prod.backend_url == "https://api.example.com/api/v1"
    cfg_prod.validate_production_transport()
    cfg_prod.validate_production_secret()

    with pytest.raises(ValueError, match="https://"):
        KioskConfig(
            app_env="prod",
            backend_url="http://api.example.com",
            kiosk_secret_token="Prod_Secret_Token_2026!",
        )
