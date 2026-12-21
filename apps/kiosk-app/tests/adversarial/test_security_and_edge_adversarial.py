"""Consolidated adversarial security and edge-case test suite for Kiosk.

# Implements: FR-02, FR-04, FR-05, FR-07, FR-20 | Ref: ADR-0001, ADR-0002, ADR-0004, ADR-0005

Covers:
1. 1-frame spoof spike vs 3-frame MiniFASNet consensus
2. Clock rollback (< last_seen - 60s) locking both gallery & PIN vault
3. Cross-site gallery/STOMP rejection + watermark gap resync
4. OTP/Idempotency-Key replay & HTTP 409 non-retry
5. Production vs Development mode isolation
"""

import base64
import hashlib
import hmac
import json
from datetime import UTC, datetime
from unittest.mock import MagicMock

import httpx
import numpy as np
import pytest

from config.settings import KioskConfig
from core.offline.sqlite_manager import SQLiteQueueManager
from core.security.pin_security import (
    PinSecurityManager,
    derive_offline_pin_device_key,
    derive_pin_base_kdf,
)
from core.vision.gallery_matcher import GalleryCacheManager
from network.http_client import KioskCooldownConflict, KioskHttpClient, KioskOtpError
from network.stomp_worker import KioskStompWorker
from presentation.viewmodels.kiosk_view_model import OvalState
from presentation.workers.inference_worker import InferenceWorker


def _unit_vec(seed: int) -> np.ndarray:
    rng = np.random.default_rng(seed)
    v = rng.standard_normal(512).astype(np.float32)
    return v / np.linalg.norm(v)


def _build_pin_entry(
    *,
    user_id: int,
    employee_code: str,
    pin: str,
    kiosk_secret: str,
    kiosk_id: str,
) -> dict:
    salt = b"0123456789abcdef"
    device_key = derive_offline_pin_device_key(kiosk_secret, kiosk_id)
    base_kdf = derive_pin_base_kdf(pin, salt)
    verifier_hex = hmac.new(device_key, base_kdf, hashlib.sha256).hexdigest()
    return {
        "userId": user_id,
        "employeeCode": employee_code,
        "fullName": f"User {employee_code}",
        "userPinSalt": base64.b64encode(salt).decode("ascii"),
        "kioskVerifier": verifier_hex,
        "verifierPinUpdatedAt": "2026-12-07T08:00:00Z",
        "pinLockedUntil": None,
    }


def test_adversarial_one_frame_spoof_spike_vs_three_frame_consensus(qapp, monkeypatch):
    """# Implements: FR-02 | Ref: ADR-0001 — 1 spoof frame blocks ArcFace; 3 live frames pass consensus."""
    # Arrange
    monkeypatch.setattr(
        "presentation.workers.inference_worker.evaluate_face_oval_alignment",
        lambda _shape, _bbox: (True, "OK"),
    )
    fake_detection = MagicMock(
        is_tilted=False, bbox=(500, 180, 280, 360), landmarks=np.zeros((5, 2))
    )
    detector = MagicMock()
    detector.detect_face.return_value = fake_detection

    liveness_gate = MagicMock()
    liveness_gate.threshold = 0.85
    # 1-frame spoof spike (0.95, 0.92, 0.15) then 2+ spoof frames (0.95, 0.10, 0.20)
    liveness_gate.predict.side_effect = [0.95, 0.92, 0.15, 0.95, 0.10, 0.20]

    extractor = MagicMock()
    gallery = MagicMock()
    gallery.is_cache_expired.return_value = False
    now = 1_000.0
    worker = InferenceWorker(
        detector=detector,
        liveness_gate=liveness_gate,
        extractor=extractor,
        gallery_matcher=gallery,
        stability_threshold=1,
        liveness_smoothing_window=3,
        clock=lambda: now,
        monotonic_fn=lambda: now,
    )
    statuses: list[OvalState] = []
    worker.status_updated.connect(lambda state, _msg: statuses.append(state))
    frame = np.zeros((720, 1280, 3), dtype=np.uint8)

    # Act: 3 frames with 1-frame spoof spike -> stays ALIGNING, no feature extraction
    for _ in range(3):
        worker._process_frame(frame)

    # Assert: blocked by consensus
    assert extractor.extract_vector.call_count == 0
    assert gallery.match.call_count == 0
    assert statuses[-1] == OvalState.ALIGNING

    # Act: 3 frames with 2 spoof frames -> triggers ERROR hold, still no extraction
    worker._liveness_scores.clear()
    for _ in range(3):
        worker._process_frame(frame)
    assert extractor.extract_vector.call_count == 0
    assert statuses[-1] == OvalState.ERROR

    # Act: advance past hold and send 3 consecutive LIVE frames
    now += 3.0
    worker._liveness_scores.clear()
    liveness_gate.predict.side_effect = [0.92, 0.90, 0.94]
    extractor.align_face.return_value = np.zeros((112, 112, 3), dtype=np.uint8)
    extractor.extract_vector.return_value = _unit_vec(1)
    gallery.match.return_value = (None, 0.2)
    for _ in range(3):
        worker._process_frame(frame)

    # Assert: 3-frame consensus passed and reached ArcFace + Gallery
    assert extractor.extract_vector.call_count == 1
    assert gallery.match.call_count == 1


def test_adversarial_clock_rollback_locks_both_gallery_and_pin_vault(tmp_path):
    """# Implements: FR-05, FR-20 | Ref: ADR-0002, ADR-0005 — Rollback < last_seen - 60s locks gallery & PIN."""
    # Arrange
    t0 = 1_765_300_000.0
    now = t0
    queue_mgr = SQLiteQueueManager(db_path=tmp_path / "rollback_vault.db")
    kiosk_secret = "Secret_Rollback_Test!"
    kiosk_id = "KIOSK-RB-01"
    queue_mgr.upsert_pin_verifiers(
        [
            _build_pin_entry(
                user_id=501,
                employee_code="NV501",
                pin="135790",
                kiosk_secret=kiosk_secret,
                kiosk_id=kiosk_id,
            )
        ]
    )
    queue_mgr.set_offline_cache_ttl_hours(24)
    queue_mgr.set_last_sync_at(datetime.fromtimestamp(t0, tz=UTC).isoformat())

    pin_mgr = PinSecurityManager(sqlite_manager=queue_mgr, clock=lambda: now)
    gallery = GalleryCacheManager(offline_cache_ttl_hours=24, clock=lambda: now)
    vec = _unit_vec(501)
    gallery.load_gallery(
        [{"employee_id": 501, "templates": [{"pose_type": "FRONTAL", "vector": vec}]}]
    )
    gallery.mark_synced(sync_utc_epoch=t0)

    # Baseline at t0 succeeds
    assert pin_mgr.verify_offline_pin("NV501", "135790", kiosk_secret, kiosk_id).verified is True
    assert gallery.is_cache_expired(now_epoch=t0, is_online=False) is False

    # Act: roll clock back by 61s (< last_seen - 60s)
    now = t0 - 61.0
    pin_res = pin_mgr.verify_offline_pin("NV501", "135790", kiosk_secret, kiosk_id)
    gallery_expired = gallery.is_cache_expired(now_epoch=now, is_online=False)
    wiped = gallery.wipe_on_ttl_expiry()

    # Assert: both vaults locked & gallery wiped
    assert pin_res.verified is False
    assert pin_res.status_code == "CLOCK_ROLLBACK"
    assert gallery_expired is True
    assert gallery.clock_rollback_detected is True
    assert wiped == 1
    assert gallery.get_count() == 0


def test_adversarial_cross_site_gallery_stomp_rejection_and_watermark_gap():
    """# Implements: FR-07, FR-20 | Ref: ADR-0004 — Reject wrong siteId and flag watermark gaps."""
    # Arrange
    gallery = GalleryCacheManager(site_id=10)
    stomp_worker = KioskStompWorker(gallery_matcher=gallery, site_id=10, kiosk_id="KIOSK-S10")
    vec = _unit_vec(101).tolist()

    # Act: cross-site gallery watermark event (siteId=20 != 10)
    cross_site_gallery_res = gallery.apply_watermark_event(
        event_watermark=1,
        action="UPSERT_VECTOR",
        user_id=101,
        site_id=20,
        templates=[{"userId": 101, "poseType": "FRONTAL", "vector": vec}],
    )
    # Act: cross-site STOMP event (siteId=20 != 10)
    cross_site_stomp_ok = stomp_worker.process_event(
        {
            "action": "UPSERT_VECTOR",
            "userId": 101,
            "siteId": 20,
            "watermark": 1,
            "templates": [{"userId": 101, "poseType": "FRONTAL", "vector": vec}],
        }
    )

    # Assert: both cross-site events rejected
    assert cross_site_gallery_res.applied is False
    assert cross_site_gallery_res.ignored is True
    assert cross_site_gallery_res.reason == "SITE_MISMATCH"
    assert cross_site_stomp_ok is False
    assert gallery.get_count() == 0

    # Act: valid watermark=1 followed by gapped watermark=4
    wm1_res = gallery.apply_watermark_event(
        event_watermark=1,
        action="UPSERT_VECTOR",
        user_id=101,
        site_id=10,
        templates=[{"userId": 101, "poseType": "FRONTAL", "vector": vec}],
    )
    wm4_res = gallery.apply_watermark_event(
        event_watermark=4,
        action="DELETE_VECTOR",
        user_id=999,
        site_id=10,
    )

    # Assert: gap triggers resync_needed without losing monotonic tracking
    assert wm1_res.applied is True
    assert wm1_res.resync_needed is False
    assert wm4_res.resync_needed is True
    assert gallery.resync_required is True


def test_adversarial_otp_and_idempotency_replay_409_never_retries():
    """# Implements: FR-04, FR-05 | Ref: ADR-0002 — HTTP 409 on OTP/punch replay raises immediately without retry."""
    # Arrange
    recorded_requests: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        recorded_requests.append(request)
        if request.url.path.endswith("/kiosk/verify-otp"):
            return httpx.Response(
                409,
                json={"code": "OTP_ALREADY_USED", "detail": "OTP already consumed"},
            )
        return httpx.Response(
            409,
            json={"code": "COOLDOWN_ACTIVE", "detail": "Duplicate punch within 120s"},
        )

    transport = httpx.MockTransport(handler)
    client = KioskHttpClient(
        base_url="http://localhost:8080/api/v1",
        kiosk_id="KIOSK-ADV-01",
        secret_token="secret-adv-01",
        max_retries=3,
        client=httpx.Client(transport=transport),
    )

    # Act & Assert: OTP replay 409 -> exact 1 request, no retry
    with pytest.raises(KioskOtpError) as otp_exc:
        client.verify_otp(otp="482910")
    assert otp_exc.value.code == "OTP_ALREADY_USED"
    assert len(recorded_requests) == 1

    # Act & Assert: Punch Idempotency-Key replay 409 -> exact 1 request, preserves header, no retry
    with pytest.raises(KioskCooldownConflict) as punch_exc:
        client.send_punch(
            user_id=101,
            similarity_score=0.91,
            liveness_score=0.95,
            idempotency_key="idem-replay-key-001",
        )
    assert punch_exc.value.code == "COOLDOWN_ACTIVE"
    assert len(recorded_requests) == 2
    assert recorded_requests[1].headers.get("Idempotency-Key") == "idem-replay-key-001"
    assert json.loads(recorded_requests[1].content.decode("utf-8"))["userId"] == 101


def test_adversarial_production_vs_development_mode_isolation():
    """# Implements: NFR-07 | Ref: ADR-0001 — Prod blocks non-HTTPS & default secret; dev allows local testing."""
    # Arrange & Act & Assert: Production rejects non-local HTTP URL
    with pytest.raises(ValueError, match="TLS"):
        KioskConfig(
            app_env="prod",
            backend_url="http://kiosk-api.internal/api/v1",
            kiosk_secret_token="Strong_Prod_Secret_2026!",
        )

    # Arrange & Act & Assert: Production rejects DEFAULT_SECRET_TOKEN
    with pytest.raises(ValueError, match="KIOSK_SECRET_TOKEN"):
        KioskConfig(
            app_env="production",
            backend_url="https://kiosk-api.internal/api/v1",
            kiosk_secret_token=KioskConfig.DEFAULT_SECRET_TOKEN,
        )

    # Arrange & Act: Development permits non-HTTPS & default secret for local testing
    dev_cfg = KioskConfig(
        app_env="dev",
        backend_url="http://kiosk-api.internal/api/v1",
        kiosk_secret_token=KioskConfig.DEFAULT_SECRET_TOKEN,
    )

    # Assert
    assert dev_cfg.is_development is True
    assert dev_cfg.is_production is False
