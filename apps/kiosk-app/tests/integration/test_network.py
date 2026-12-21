"""Bộ ca kiểm thử hợp đồng Tầng Giao tiếp Mạng & Sync Worker v1.0.

# Implements: FR-02, FR-03, FR-04, FR-05, FR-06, FR-07, FR-19, FR-20
# Ref: ADR-0002, ADR-0004, ADR-0005, openapi.yaml, stomp-websocket.yaml
"""

from __future__ import annotations

import json
import logging
import time
import uuid
from types import SimpleNamespace
from unittest.mock import MagicMock

import httpx
import numpy as np
import pytest

from core.offline.sqlite_manager import SQLiteQueueManager
from core.offline.sync_worker import OfflineSyncWorker
from core.vision.gallery_matcher import GalleryCacheManager
from network.http_client import (
    KioskConflictError,
    KioskCooldownConflict,
    KioskHttpClient,
    KioskNetworkError,
    KioskOtpError,
    KioskPinError,
    KioskUnauthorizedError,
    KioskValidationError,
)
from network.stomp_worker import KioskStompWorker


def _assert_common_headers(request: httpx.Request, kiosk_id: str, secret: str) -> None:
    assert request.headers["X-Kiosk-Id"] == kiosk_id
    assert request.headers["X-Kiosk-Secret"] == secret
    corr = uuid.UUID(request.headers["X-Correlation-Id"])
    assert corr.version == 4


def test_tst_ksk_api_001_send_punch_openapi_headers_and_result():
    """TST-KSK-API-001: POST /kiosk/punch gửi KioskPunchRequest, Correlation-Id & Idempotency-Key."""
    recorded_requests: list[httpx.Request] = []

    def mock_handler(request: httpx.Request) -> httpx.Response:
        recorded_requests.append(request)
        if request.url.path.endswith("/kiosk/punch"):
            body = json.loads(request.content)
            assert body["userId"] == 1042
            assert body["captureSource"] == "KIOSK_FACE"
            assert pytest.approx(body["similarityScore"]) == 0.8924
            assert pytest.approx(body["livenessScore"]) == 0.96
            assert "punchTimestamp" in body
            assert "kioskId" not in body
            return httpx.Response(
                200,
                json={
                    "attendanceLogId": 98231,
                    "userId": 1042,
                    "employeeCode": "EMP-1042",
                    "fullName": "Nguyen Van A",
                    "punchType": "CHECK_IN",
                    "status": "ON_TIME",
                    "punchTimestamp": body["punchTimestamp"],
                    "workDate": "2026-12-07",
                    "siteTimezone": "Asia/Ho_Chi_Minh",
                    "lateMinutes": 0,
                    "overtimeMinutes": 0,
                },
            )
        return httpx.Response(404)

    http_client = KioskHttpClient(
        base_url="http://mock-server:8080/api/v1",
        kiosk_id="KIOSK-HN-01",
        secret_token="ksk_secret_123",
        client=httpx.Client(transport=httpx.MockTransport(mock_handler)),
    )

    t0 = time.perf_counter()
    resp = http_client.send_punch(
        user_id=1042,
        capture_source="KIOSK_FACE",
        similarity_score=0.8924,
        liveness_score=0.96,
    )
    latency_ms = (time.perf_counter() - t0) * 1000.0

    assert resp["attendanceLogId"] == 98231
    assert resp["punchType"] == "CHECK_IN"
    assert latency_ms < 500.0

    assert len(recorded_requests) == 1
    req = recorded_requests[0]
    _assert_common_headers(req, "KIOSK-HN-01", "ksk_secret_123")
    uuid.UUID(req.headers["Idempotency-Key"])
    assert "application/json" in req.headers["Content-Type"]


def test_tst_ksk_api_001_send_punch_conflict_and_problem_detail():
    """Phân tách 409 COOLDOWN_ACTIVE, 409 PERIOD_LOCKED và 400 ProblemDetails.invalidParams."""

    def mock_handler(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content)
        uid = body["userId"]
        if uid == 1042:
            return httpx.Response(
                409,
                json={
                    "status": 409,
                    "code": "COOLDOWN_ACTIVE",
                    "detail": "Bạn vừa điểm danh trong 120s gần nhất",
                    "correlationId": "corr-cooldown-1",
                },
            )
        if uid == 1043:
            return httpx.Response(
                409,
                json={
                    "status": 409,
                    "code": "PERIOD_LOCKED",
                    "detail": "Kỳ công tháng đã khóa",
                },
            )
        if uid == 1044:
            return httpx.Response(
                400,
                json={
                    "status": 400,
                    "code": "VALIDATION_FAILED",
                    "detail": "Dữ liệu không hợp lệ",
                    "invalidParams": [{"field": "similarityScore", "reason": "must be <= 1.0"}],
                },
            )
        return httpx.Response(
            401,
            json={"status": 401, "code": "KIOSK_UNAUTHORIZED", "detail": "Invalid secret"},
        )

    http_client = KioskHttpClient(client=httpx.Client(transport=httpx.MockTransport(mock_handler)))

    with pytest.raises(KioskCooldownConflict) as exc_cd:
        http_client.send_punch(user_id=1042)
    assert exc_cd.value.code == "COOLDOWN_ACTIVE"
    assert exc_cd.value.problem is not None
    assert exc_cd.value.problem.correlation_id == "corr-cooldown-1"

    with pytest.raises(KioskConflictError) as exc_pl:
        http_client.send_punch(user_id=1043)
    assert exc_pl.value.code == "PERIOD_LOCKED"
    assert not isinstance(exc_pl.value, KioskCooldownConflict)

    with pytest.raises(KioskValidationError) as exc_val:
        http_client.send_punch(user_id=1044, similarity_score=1.5)
    assert exc_val.value.code == "VALIDATION_FAILED"
    assert exc_val.value.invalid_params == [
        {"field": "similarityScore", "reason": "must be <= 1.0"}
    ]

    with pytest.raises(KioskUnauthorizedError) as exc_unauth:
        http_client.send_punch(user_id=1045)
    assert exc_unauth.value.code == "KIOSK_UNAUTHORIZED"


def test_tst_ksk_api_002_offline_fallback_on_network_error(tmp_path):
    """TST-KSK-API-002: Khi mạng lỗi, client ném KioskNetworkError để lưu SQLite WAL."""

    def error_handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("Network unreachable")

    http_client = KioskHttpClient(client=httpx.Client(transport=httpx.MockTransport(error_handler)))
    queue_mgr = SQLiteQueueManager(db_path=tmp_path / "offline_test.db")

    with pytest.raises(KioskNetworkError):
        http_client.send_punch(user_id=2001, similarity_score=0.91)

    local_id = queue_mgr.enqueue_punch(
        employee_id=2001,
        punch_type="CHECK_IN",
        capture_source="KIOSK_FACE",
        confidence_score=0.91,
    )
    assert local_id > 0
    assert queue_mgr.get_unsynced_count() == 1


def test_tst_ksk_api_003_sync_batch_openapi_payload_and_failed_items():
    """TST-KSK-API-003: POST /kiosk/sync-batch gửi KioskSyncBatchItem & parse failedLocalIds dict."""
    captured_req: list[httpx.Request] = []

    def mock_handler(request: httpx.Request) -> httpx.Response:
        captured_req.append(request)
        body = json.loads(request.content)
        assert list(body.keys()) == ["records"]
        assert len(body["records"]) == 2
        item0 = body["records"][0]
        assert item0["localRecordId"] == "rec-1"
        assert item0["userId"] == 101
        assert item0["captureSource"] == "KIOSK_FACE"
        assert item0["siteTimezone"] == "Asia/Ho_Chi_Minh"
        assert item0["offlinePinVerified"] is False
        assert item0["clockSkewMs"] == 250

        item1 = body["records"][1]
        assert item1["localRecordId"] == "rec-2"
        assert item1["captureSource"] == "KIOSK_PIN"
        assert item1["offlinePinVerified"] is True
        assert item1["verifierPinUpdatedAt"] == "2026-12-07T07:00:00Z"

        return httpx.Response(
            200,
            json={
                "syncedLocalIds": ["rec-1"],
                "failedLocalIds": [
                    {
                        "localRecordId": "rec-2",
                        "failureCode": "PERIOD_LOCKED",
                        "failureDetail": "Kỳ công tháng đã khóa",
                    }
                ],
            },
        )

    http_client = KioskHttpClient(
        kiosk_id="KSK-01",
        secret_token="sec-01",
        client=httpx.Client(transport=httpx.MockTransport(mock_handler)),
    )

    resp = http_client.sync_batch(
        [
            {
                "local_record_id": "rec-1",
                "idempotency_key": str(uuid.uuid4()),
                "employee_id": 101,
                "punch_timestamp": "2026-12-07T08:00:00+07:00",
                "capture_source": "KIOSK_FACE",
                "clock_skew_ms": 250,
            },
            {
                "local_record_id": "rec-2",
                "idempotency_key": str(uuid.uuid4()),
                "employee_id": 102,
                "punch_timestamp": "2026-12-07T08:05:00+07:00",
                "capture_source": "KIOSK_PIN",
                "offline_pin_verified": True,
                "verifier_pin_updated_at": "2026-12-07T07:00:00Z",
            },
        ]
    )

    assert resp["acceptedCount"] == 1
    assert resp["syncedLocalIds"] == ["rec-1"]
    assert resp["failedRecords"] == [
        {
            "localRecordId": "rec-2",
            "reason": "Kỳ công tháng đã khóa",
            "failureCode": "PERIOD_LOCKED",
            "failureDetail": "Kỳ công tháng đã khóa",
        }
    ]
    _assert_common_headers(captured_req[0], "KSK-01", "sec-01")
    uuid.UUID(captured_req[0].headers["Idempotency-Key"])


def test_all_remaining_kiosk_openapi_endpoints_and_no_plaintext_otp_log(caplog):
    """Kiểm chứng health, ping, gallery, pin-verifiers, dlq-resolutions, verify-otp, enroll-face."""
    seen_paths: list[tuple[str, str, str | None]] = []

    def mock_handler(request: httpx.Request) -> httpx.Response:
        _assert_common_headers(request, "KIOSK-HN-01", "ksk_secret_123")
        seen_paths.append((request.method, request.url.path, request.url.query.decode()))
        path = request.url.path

        if path.endswith("/kiosk/health"):
            return httpx.Response(200, json={"status": "UP", "serverTime": "2026-12-07T08:00:00Z"})

        if path.endswith("/kiosk/ping"):
            body = json.loads(request.content)
            assert body["appVersion"] == "1.2.3"
            assert body["dlqCount"] == 2
            assert body["clockSkewMs"] == -150
            assert body["dlqResolutionCursor"] == "cur-0"
            return httpx.Response(
                200,
                json={
                    "offlineCacheTtlHours": 24,
                    "serverTime": "2026-12-07T08:01:00Z",
                    "resolvedLocalIds": ["rec-10"],
                    "nextDlqCursor": "cur-1",
                },
            )

        if path.endswith("/kiosk/gallery"):
            return httpx.Response(
                200,
                json={
                    "siteId": 7,
                    "watermark": 42,
                    "offlineCacheTtlHours": 24,
                    "templates": [
                        {
                            "userId": 999,
                            "employeeCode": "EMP-999",
                            "fullName": "Test User",
                            "poseType": "FRONTAL",
                            "vector": [1.0] + [0.0] * 511,
                        }
                    ],
                },
            )

        if path.endswith("/kiosk/pin-verifiers"):
            return httpx.Response(
                200,
                json={
                    "siteId": 7,
                    "watermark": 43,
                    "offlineCacheTtlHours": 24,
                    "verifiers": [
                        {
                            "userId": 999,
                            "employeeCode": "EMP-999",
                            "fullName": "Test User",
                            "userPinSalt": "c2FsdDEyMzQ1Njc4OTAxMg==",
                            "kioskVerifier": "a" * 64,
                            "verifierPinUpdatedAt": "2026-12-07T01:00:00Z",
                            "pinLockedUntil": None,
                        }
                    ],
                },
            )

        if path.endswith("/kiosk/dlq-resolutions"):
            assert request.url.params.get("dlqResolutionCursor") == "cur-1"
            return httpx.Response(
                200,
                json={"resolvedLocalIds": ["rec-11"], "nextDlqCursor": "cur-2"},
            )

        if path.endswith("/kiosk/verify-otp"):
            body = json.loads(request.content)
            if body["otp"] == "654321":
                return httpx.Response(
                    200,
                    json={
                        "sessionToken": "tok_xyz",
                        "userId": 999,
                        "employeeCode": "EMP-999",
                        "fullName": "Test User",
                        "enrollmentSessionId": 4091,
                        "sessionPurpose": "INITIAL_ENROLL",
                        "expiresAt": "2026-12-07T08:15:00Z",
                    },
                )
            return httpx.Response(400, json={"code": "OTP_INVALID", "detail": "Sai OTP"})

        if path.endswith("/kiosk/enroll-face"):
            body = json.loads(request.content)
            assert body["sessionToken"] == "tok_xyz"
            assert "otp" not in body
            assert len(body["vectors"]) == 3
            assert [v["poseType"] for v in body["vectors"]] == [
                "FRONTAL",
                "LEFT_TILT",
                "RIGHT_TILT",
            ]
            assert len(body["vectors"][0]["vector"]) == 512
            return httpx.Response(
                200,
                json={
                    "userId": 999,
                    "biometricStatus": "ENROLLED",
                    "templateCount": 3,
                    "poses": ["FRONTAL", "LEFT_TILT", "RIGHT_TILT"],
                    "enrolledAt": "2026-12-07T08:05:00Z",
                },
            )

        return httpx.Response(404)

    http_client = KioskHttpClient(
        base_url="http://mock-server:8080/api/v1",
        kiosk_id="KIOSK-HN-01",
        secret_token="ksk_secret_123",
        client=httpx.Client(transport=httpx.MockTransport(mock_handler)),
    )

    h = http_client.health()
    assert h["status"] == "UP"
    assert http_client.is_healthy() is True

    pong = http_client.ping(
        app_version="1.2.3",
        dlq_count=2,
        clock_skew_ms=-150,
        dlq_resolution_cursor="cur-0",
    )
    assert pong["offlineCacheTtlHours"] == 24
    assert pong["resolvedLocalIds"] == ["rec-10"]
    assert pong["nextDlqCursor"] == "cur-1"

    gal = http_client.fetch_gallery()
    assert gal["siteId"] == 7
    assert gal["watermark"] == 42
    assert len(gal["templates"]) == 1
    assert gal["templates"][0]["userId"] == 999

    pins = http_client.fetch_pin_verifiers()
    assert pins["siteId"] == 7
    assert pins["watermark"] == 43
    assert pins["verifiers"][0]["userId"] == 999

    dlq = http_client.fetch_dlq_resolutions(since="cur-1")
    assert dlq["resolvedLocalIds"] == ["rec-11"]
    assert "nextCursor" not in dlq
    assert dlq["nextDlqCursor"] == "cur-2"

    with pytest.raises(KioskOtpError) as exc_otp:
        http_client.verify_otp("000000")
    assert exc_otp.value.code == "OTP_INVALID"

    with caplog.at_level(logging.INFO):
        otp_res = http_client.verify_otp("654321")
    assert "654321" not in caplog.text
    assert otp_res["sessionToken"] == "tok_xyz"
    assert otp_res["enrollmentSessionId"] == 4091
    assert otp_res["sessionPurpose"] == "INITIAL_ENROLL"

    enroll_res = http_client.enroll_face(
        session_token="tok_xyz",
        vectors=[
            {"poseType": "FRONTAL", "vector": [2.0] + [0.0] * 511},
            {"poseType": "LEFT_TILT", "vector": [0.0, 1.0] + [0.0] * 510},
            {"poseType": "RIGHT_TILT", "vector": [0.0, 0.0, 1.0] + [0.0] * 509},
        ],
    )
    assert enroll_res["biometricStatus"] == "ENROLLED"
    assert enroll_res["templateCount"] == 3


def test_verify_pin_endpoint_all_status_codes():
    """POST /kiosk/verify-pin phân tách 200, 400 PIN_INVALID, 401 KIOSK_UNAUTHORIZED, 409, 423."""
    seen_idem: list[str] = []

    def mock_handler(request: httpx.Request) -> httpx.Response:
        _assert_common_headers(request, "KIOSK-01", "sec-01")
        seen_idem.append(request.headers["Idempotency-Key"])
        body = json.loads(request.content)
        pin = body["pin"]
        assert "punchTimestamp" in body

        if pin == "123456":
            return httpx.Response(
                200,
                json={
                    "attendanceLogId": 77,
                    "userId": 1042,
                    "employeeCode": body["employeeCode"],
                    "fullName": "Nguyen Van A",
                    "punchType": "CHECK_IN",
                    "status": "ON_TIME",
                    "punchTimestamp": body["punchTimestamp"],
                    "workDate": "2026-12-07",
                    "siteTimezone": "Asia/Ho_Chi_Minh",
                },
            )
        if pin == "000000":
            return httpx.Response(400, json={"code": "PIN_INVALID", "detail": "Sai mã PIN"})
        if pin == "111111":
            return httpx.Response(
                401, json={"code": "KIOSK_UNAUTHORIZED", "detail": "Kiosk revoked"}
            )
        if pin == "222222":
            return httpx.Response(409, json={"code": "COOLDOWN_ACTIVE", "detail": "Cooldown 120s"})
        if pin == "333333":
            return httpx.Response(409, json={"code": "PERIOD_LOCKED", "detail": "Kỳ công đã khóa"})
        return httpx.Response(
            423,
            json={
                "code": "PIN_LOCKED",
                "detail": "PIN bị khóa 15 phút",
                "lockedUntil": "2026-12-07T08:30:00Z",
            },
        )

    http_client = KioskHttpClient(
        kiosk_id="KIOSK-01",
        secret_token="sec-01",
        client=httpx.Client(transport=httpx.MockTransport(mock_handler)),
    )

    ok_res = http_client.verify_pin("NV-1042", "123456", punch_timestamp="2026-12-07T08:00:00Z")
    assert ok_res["attendanceLogId"] == 77

    with pytest.raises(KioskPinError) as exc_bad:
        http_client.verify_pin("NV-1042", "000000")
    assert exc_bad.value.code == "PIN_INVALID"

    with pytest.raises(KioskUnauthorizedError) as exc_auth:
        http_client.verify_pin("NV-1042", "111111")
    assert exc_auth.value.code == "KIOSK_UNAUTHORIZED"

    with pytest.raises(KioskCooldownConflict) as exc_cd:
        http_client.verify_pin("NV-1042", "222222")
    assert exc_cd.value.code == "COOLDOWN_ACTIVE"

    with pytest.raises(KioskConflictError) as exc_pl:
        http_client.verify_pin("NV-1042", "333333")
    assert exc_pl.value.code == "PERIOD_LOCKED"

    with pytest.raises(KioskPinError) as exc_locked:
        http_client.verify_pin("NV-1042", "999999")
    assert exc_locked.value.code == "PIN_LOCKED"
    assert exc_locked.value.locked_until == "2026-12-07T08:30:00Z"

    for key in seen_idem:
        uuid.UUID(key)


def test_http_client_deterministic_retry_only_for_transient_errors():
    """Retry có kiểm soát chỉ cho 5xx/network với clock/monotonic tiêm vào; 401/400 không retry."""
    sleep_calls: list[float] = []
    corr_ids: list[str] = []
    attempts = {"count": 0}

    def flaky_handler(request: httpx.Request) -> httpx.Response:
        corr_ids.append(request.headers["X-Correlation-Id"])
        attempts["count"] += 1
        if attempts["count"] < 3:
            return httpx.Response(503, json={"code": "INTERNAL_SERVER_ERROR", "detail": "Busy"})
        return httpx.Response(200, json={"status": "UP", "serverTime": "2026-12-07T08:00:00Z"})

    mono = iter([1.0, 1.1, 2.0, 2.1, 3.0, 3.1])
    http_client = KioskHttpClient(
        client=httpx.Client(transport=httpx.MockTransport(flaky_handler)),
        clock=lambda: 1_765_000_000.0,
        monotonic_fn=lambda: next(mono, 10.0),
        sleep_fn=sleep_calls.append,
        max_retries=2,
        retry_backoff_base=0.5,
    )

    res = http_client.health()
    assert res["status"] == "UP"
    assert attempts["count"] == 3
    assert sleep_calls == [0.5, 1.0]
    assert len(set(corr_ids)) == 3  # Mỗi attempt sinh UUIDv4 mới

    # 401 không bao giờ được retry
    unauth_attempts = {"count": 0}

    def unauth_handler(request: httpx.Request) -> httpx.Response:
        unauth_attempts["count"] += 1
        return httpx.Response(401, json={"code": "KIOSK_UNAUTHORIZED", "detail": "Revoked"})

    http_client_401 = KioskHttpClient(
        client=httpx.Client(transport=httpx.MockTransport(unauth_handler)),
        sleep_fn=sleep_calls.append,
        max_retries=3,
    )
    with pytest.raises(KioskUnauthorizedError):
        http_client_401.health()
    assert unauth_attempts["count"] == 1


def test_stomp_ws_connection_site_topic_gallery_and_pin_events(qapp):
    """STOMP WSConnection kết nối /ws, subscribe /topic/kiosk-gallery/{siteId}, xử lý UPSERT/DELETE/PIN_VERIFIER_*."""
    import stomp

    matcher = GalleryCacheManager(default_threshold=0.50)
    captured_gallery_events: list[tuple[str, int, int, int]] = []
    captured_pin_events: list[tuple[str, int, int, int]] = []

    worker = KioskStompWorker(
        gallery_matcher=matcher,
        ws_url="ws://localhost:8080/ws",
        kiosk_id="KSK-01",
        secret_token="sec-01",
        on_gallery_event=lambda a, u, s, w: captured_gallery_events.append((a, u, s, w)),
        on_pin_verifier_event=lambda a, u, s, w: captured_pin_events.append((a, u, s, w)),
    )

    # Trước khi có site_id -> chưa subscribe topic rác
    mock_conn = MagicMock()
    orig_ws = stomp.WSConnection
    ws_kwargs: dict = {}

    def fake_ws(*args, **kwargs):
        ws_kwargs["args"] = args
        ws_kwargs.update(kwargs)
        return mock_conn

    stomp.WSConnection = fake_ws
    try:
        assert worker._connect_stomp() is True
        assert ws_kwargs["heartbeats"] == (10000, 10000)
        assert ws_kwargs["ws_path"] == "/ws"
        assert ws_kwargs["header"] == {"X-Kiosk-Id": "KSK-01", "X-Kiosk-Secret": "sec-01"}
        mock_conn.subscribe.assert_not_called()

        # Khi biết siteId=7 sau /kiosk/gallery -> subscribe động ngay
        worker.set_site_id(7)
        mock_conn.subscribe.assert_called_once_with(
            destination="/topic/kiosk-gallery/7", id=1, ack="auto"
        )
    finally:
        stomp.WSConnection = orig_ws

    vec_front = [1.0] + [0.0] * 511
    assert (
        worker.process_event(
            {
                "action": "UPSERT_VECTOR",
                "siteId": 7,
                "userId": 1042,
                "employeeCode": "EMP-1042",
                "fullName": "Ngo Van Dung",
                "watermark": 100,
                "templates": [{"poseType": "FRONTAL", "vector": vec_front}],
                "updatedAt": "2026-12-07T08:00:00Z",
            }
        )
        is True
    )
    assert matcher.get_count() == 1
    matched_id, _ = matcher.match(np.array(vec_front, dtype=np.float32))
    assert matched_id == 1042

    # Sự kiện sai siteId bị từ chối
    assert (
        worker.process_event(
            {
                "action": "DELETE_VECTOR",
                "siteId": 999,
                "userId": 1042,
                "watermark": 101,
            }
        )
        is False
    )
    assert matcher.get_count() == 1

    # Watermark cũ hơn bị bỏ qua
    assert (
        worker.process_event(
            {
                "action": "DELETE_VECTOR",
                "siteId": 7,
                "userId": 1042,
                "watermark": 99,
            }
        )
        is False
    )

    # PIN_VERIFIER_INVALIDATED & PIN_VERIFIER_SYNC_REQUIRED truyền siteId + watermark
    assert (
        worker.process_event(
            {
                "action": "PIN_VERIFIER_INVALIDATED",
                "siteId": 7,
                "userId": 1042,
                "watermark": 105,
                "updatedAt": "2026-12-07T08:01:00Z",
            }
        )
        is True
    )
    assert (
        worker.process_event(
            {
                "action": "PIN_VERIFIER_SYNC_REQUIRED",
                "siteId": 7,
                "userId": 1042,
                "watermark": 106,
                "updatedAt": "2026-12-07T08:02:00Z",
            }
        )
        is True
    )
    assert (
        worker.process_event(
            {
                "action": "DELETE_VECTOR",
                "siteId": 7,
                "userId": 1042,
                "watermark": 107,
                "updatedAt": "2026-12-07T08:03:00Z",
            }
        )
        is True
    )
    assert matcher.get_count() == 0

    assert captured_pin_events == [
        ("PIN_VERIFIER_INVALIDATED", 1042, 7, 105),
        ("PIN_VERIFIER_SYNC_REQUIRED", 1042, 7, 106),
    ]
    assert captured_gallery_events[0] == ("UPSERT_VECTOR", 1042, 7, 100)
    assert captured_gallery_events[-1] == ("DELETE_VECTOR", 1042, 7, 107)


@pytest.mark.parametrize(
    "error_code",
    [
        "FORBIDDEN_SITE_SCOPE",
        "KIOSK_DEACTIVATED",
        "KIOSK_SECRET_ROTATED",
        "UNAUTHORIZED_TOPIC",
    ],
)
def test_stomp_error_frame_revocation_halts_reconnect_loop(qapp, error_code):
    """Khung ERROR thu hồi quyền phải phát tín hiệu và chặn vòng lặp tự reconnect."""
    errors: list[tuple[str, str]] = []
    unauths: list[tuple[str, str]] = []

    worker = KioskStompWorker(site_id=1)
    worker.stomp_error_received.connect(lambda c, d: errors.append((c, d)))
    worker.unauthorized_error.connect(lambda c, d: unauths.append((c, d)))

    frame = SimpleNamespace(
        headers={"message": "Revoked"},
        body=json.dumps({"code": error_code, "description": f"Denied: {error_code}"}),
    )
    code, desc = worker.process_error_frame(frame)

    assert code == error_code
    assert desc == f"Denied: {error_code}"
    assert worker.is_revoked is True
    assert errors == [(error_code, f"Denied: {error_code}")]
    assert unauths == [(error_code, f"Denied: {error_code}")]


def test_stomp_worker_enforces_tls_in_production(monkeypatch):
    """F-08: Chặn kết nối STOMP không mã hóa tới máy chủ non-local trong Production."""
    import stomp

    import network.stomp_worker as stomp_mod
    from config.settings import KioskConfig

    prod_settings = KioskConfig(
        app_env="prod",
        kiosk_secret_token="test-prod-secret-2026",
        admin_exit_pin_hash="$argon2id$v=19$m=65536,t=3,p=4$dGVzdHNhbHQxMjM0NTY$dGVzdGRpZ2VzdDEyMzQ1Njc4OTAxMjM0NTY",
    )
    monkeypatch.setattr(stomp_mod, "settings", prod_settings)

    worker_plain = KioskStompWorker(ws_url="ws://api.example.com:8080/ws", site_id=1)
    assert worker_plain._connect_stomp() is False

    mock_conn_instance = MagicMock()
    monkeypatch.setattr(stomp, "WSConnection", lambda *args, **kwargs: mock_conn_instance)
    worker_tls = KioskStompWorker(ws_url="wss://api.example.com/ws", site_id=1)
    assert worker_tls._connect_stomp() is True
    mock_conn_instance.set_ssl.assert_called_once_with(for_hosts=[("api.example.com", 443)])

    mock_conn_local = MagicMock()
    monkeypatch.setattr(stomp, "WSConnection", lambda *args, **kwargs: mock_conn_local)
    worker_local = KioskStompWorker(ws_url="ws://localhost:8080/ws", site_id=1)
    assert worker_local._connect_stomp() is True
    mock_conn_local.set_ssl.assert_not_called()


def test_sync_worker_no_actuator_probe_and_throttles_ping_60s(tmp_path):
    """OfflineSyncWorker không probe /actuator/health, ping mỗi 60s và áp dụng KioskPingResponse."""
    now_mono = 100.0
    paths_called: list[tuple[str, str]] = []

    queue = SQLiteQueueManager(db_path=tmp_path / "ping_60s.db")
    dlq_id = queue.enqueue_punch(
        employee_id=101,
        punch_type="CHECK_IN",
        local_record_id="dlq-rec-1",
    )
    queue.mark_as_failed_dlq([dlq_id], error_reason="PERIOD_LOCKED")
    assert queue.get_dlq_count() == 1

    def mock_handler(request: httpx.Request) -> httpx.Response:
        paths_called.append((request.method, request.url.path))
        assert "/actuator/health" not in request.url.path
        if request.url.path.endswith("/kiosk/ping"):
            body = json.loads(request.content)
            ping_count = sum(1 for _, p in paths_called if p.endswith("/kiosk/ping"))
            assert body["dlqCount"] == (1 if ping_count == 1 else 0)
            return httpx.Response(
                200,
                json={
                    "offlineCacheTtlHours": 12,
                    "serverTime": "2026-12-07T08:00:00Z",
                    "resolvedLocalIds": ["dlq-rec-1"],
                    "nextDlqCursor": "cursor-123",
                },
            )
        if request.url.path.endswith("/kiosk/health"):
            return httpx.Response(200, json={"status": "UP", "serverTime": "2026-12-07T08:00:30Z"})
        return httpx.Response(404)

    worker = OfflineSyncWorker(
        queue_manager=queue,
        client=httpx.Client(transport=httpx.MockTransport(mock_handler)),
        ping_interval_seconds=60.0,
        monotonic_fn=lambda: now_mono,
        clock=lambda: 1_765_000_000.0,
    )

    assert worker.check_health() is True
    assert paths_called[-1] == ("POST", "/api/v1/kiosk/ping")
    assert queue.get_dlq_count() == 0
    assert queue.get_offline_cache_ttl_hours() == 12
    assert queue.get_dlq_resolution_cursor() == "cursor-123"

    now_mono = 120.0
    assert worker.check_health() is True
    assert paths_called[-1] == ("GET", "/api/v1/kiosk/health")

    now_mono = 165.0
    assert worker.check_health() is True
    assert paths_called[-1] == ("POST", "/api/v1/kiosk/ping")


def test_sync_worker_401_halts_backoff_and_emits_unauthorized(tmp_path):
    """401/403 KIOSK_UNAUTHORIZED dừng retry backoff và phát signal unauthorized_detected."""
    queue = SQLiteQueueManager(db_path=tmp_path / "sync_401.db")
    queue.enqueue_punch(employee_id=201, punch_type="CHECK_IN")

    seen_unauth: list[tuple[str, str]] = []
    worker = OfflineSyncWorker(
        queue_manager=queue,
        client=httpx.Client(
            transport=httpx.MockTransport(
                lambda _r: httpx.Response(
                    401,
                    json={"status": 401, "code": "KIOSK_UNAUTHORIZED", "detail": "Kiosk disabled"},
                )
            )
        ),
        on_unauthorized=lambda c, d: seen_unauth.append((c, d)),
    )
    signal_events: list[tuple[str, str]] = []
    worker.unauthorized_detected.connect(lambda c, d: signal_events.append((c, d)))

    assert worker.sync_once() == 0
    assert worker.is_unauthorized is True
    assert worker.fail_count == 0
    assert queue.get_unsynced_punches()[0]["retry_count"] == 0
    assert seen_unauth == [("KIOSK_UNAUTHORIZED", "Kiosk disabled")]
    assert signal_events == [("KIOSK_UNAUTHORIZED", "Kiosk disabled")]


def test_sync_worker_reconcile_20m_and_offline_cache_ttl_and_clock_rollback(tmp_path):
    """Reconcile kéo gallery + pin-verifiers + dlq-resolutions; phát hiện TTL expiry & clock rollback."""
    now_epoch = 1_765_000_000.0
    now_mono = 10.0

    queue = SQLiteQueueManager(db_path=tmp_path / "reconcile.db")
    dlq_id = queue.enqueue_punch(
        employee_id=301,
        punch_type="CHECK_IN",
        local_record_id="dlq-301",
    )
    queue.mark_as_failed_dlq([dlq_id], error_reason="PERIOD_LOCKED")
    matcher = GalleryCacheManager(default_threshold=0.50)

    def mock_handler(request: httpx.Request) -> httpx.Response:
        path = request.url.path
        if path.endswith("/kiosk/gallery"):
            return httpx.Response(
                200,
                json={
                    "siteId": 5,
                    "watermark": 200,
                    "offlineCacheTtlHours": 24,
                    "templates": [
                        {
                            "userId": 301,
                            "employeeCode": "EMP-301",
                            "fullName": "User 301",
                            "poseType": "FRONTAL",
                            "vector": [1.0] + [0.0] * 511,
                        }
                    ],
                },
            )
        if path.endswith("/kiosk/pin-verifiers"):
            return httpx.Response(
                200,
                json={
                    "siteId": 5,
                    "watermark": 201,
                    "offlineCacheTtlHours": 24,
                    "verifiers": [
                        {
                            "userId": 301,
                            "employeeCode": "EMP-301",
                            "fullName": "User 301",
                            "userPinSalt": "c2FsdDMwMTIzNDU2Nzg5MA==",
                            "kioskVerifier": "b" * 64,
                            "verifierPinUpdatedAt": "2026-12-07T01:00:00Z",
                            "pinLockedUntil": None,
                        }
                    ],
                },
            )
        if path.endswith("/kiosk/dlq-resolutions"):
            return httpx.Response(
                200,
                json={"resolvedLocalIds": ["dlq-301"], "nextDlqCursor": "cur-301"},
            )
        return httpx.Response(404)

    expired_reasons: list[str] = []
    worker = OfflineSyncWorker(
        queue_manager=queue,
        gallery_matcher=matcher,
        client=httpx.Client(transport=httpx.MockTransport(mock_handler)),
        clock=lambda: now_epoch,
        monotonic_fn=lambda: now_mono,
        on_cache_expired=expired_reasons.append,
    )

    assert worker.reconcile() is True
    assert queue.get_site_id() == 5
    assert queue.get_watermark() == 201
    assert queue.get_offline_cache_ttl_hours() == 24
    assert queue.get_last_sync_at() is not None
    assert queue.get_pin_verifier("EMP-301") is not None
    assert queue.get_dlq_count() == 0
    assert queue.get_dlq_resolution_cursor() == "cur-301"
    assert matcher.get_count() == 1

    # Chính sách hợp lệ khi vừa đối soát
    ok, reason = worker.check_offline_cache_policy()
    assert (ok, reason) == (True, None)
    assert queue.get_last_seen_utc_epoch() == int(now_epoch)

    # Quá 24 giờ không sync -> OFFLINE_CACHE_EXPIRED & xóa RAM gallery
    now_epoch += 25 * 3600
    ok_ttl, reason_ttl = worker.check_offline_cache_policy()
    assert (ok_ttl, reason_ttl) == (False, "OFFLINE_CACHE_EXPIRED")
    assert worker.is_cache_expired is True
    assert matcher.get_count() == 0

    # Tua ngược đồng hồ > 60s -> CLOCK_ROLLBACK
    now_epoch -= 120
    ok_rb, reason_rb = worker.check_offline_cache_policy()
    assert (ok_rb, reason_rb) == (False, "CLOCK_ROLLBACK")
    assert expired_reasons == ["OFFLINE_CACHE_EXPIRED", "CLOCK_ROLLBACK"]


def test_sync_worker_handles_kiosk_sync_failed_item_dict_without_int_crash(tmp_path):
    """Khắc phục lỗi int(dict) khi backend trả KioskSyncFailedItem object trong failedLocalIds."""
    queue = SQLiteQueueManager(db_path=tmp_path / "sync_failed_item.db")
    queue.enqueue_punch(employee_id=401, punch_type="CHECK_IN", local_record_id="loc-401")
    queue.enqueue_punch(employee_id=402, punch_type="CHECK_IN", local_record_id="loc-402")

    def mock_handler(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content)
        assert body["records"][0]["clockSkewMs"] == 6800
        return httpx.Response(
            200,
            json={
                "syncedLocalIds": ["loc-401"],
                "failedLocalIds": [
                    {
                        "localRecordId": "loc-402",
                        "failureCode": "PERIOD_LOCKED",
                        "failureDetail": "Kỳ công tháng đã khóa",
                    }
                ],
            },
        )

    worker = OfflineSyncWorker(
        queue_manager=queue,
        client=httpx.Client(transport=httpx.MockTransport(mock_handler)),
    )
    worker.clock_drift_offset = 6.8

    assert worker.sync_once() == 2
    assert queue.get_unsynced_count() == 0
    assert queue.get_dlq_count() == 1
    dlq = queue.get_dlq_punches()
    assert dlq[0]["local_record_id"] == "loc-402"
    assert dlq[0]["error_reason"] == "Kỳ công tháng đã khóa"


def test_http_client_enforces_https_in_production(monkeypatch):
    """Production mode yêu cầu https:// cho URL non-localhost."""
    import network.http_client as http_mod
    from config.settings import KioskConfig

    prod_settings = KioskConfig(
        app_env="prod",
        kiosk_secret_token="test-prod-secret-2026",
        admin_exit_pin_hash="$argon2id$v=19$m=65536,t=3,p=4$dGVzdHNhbHQxMjM0NTY$dGVzdGRpZ2VzdDEyMzQ1Njc4OTAxMjM0NTY",
    )
    monkeypatch.setattr(http_mod, "settings", prod_settings)

    with pytest.raises(ValueError, match="https://"):
        KioskHttpClient(base_url="http://api.example.com:8080/api/v1")

    assert (
        KioskHttpClient(base_url="https://api.example.com/api/v1").base_url
        == "https://api.example.com/api/v1"
    )
    assert (
        KioskHttpClient(base_url="http://localhost:8080/api/v1").base_url
        == "http://localhost:8080/api/v1"
    )
