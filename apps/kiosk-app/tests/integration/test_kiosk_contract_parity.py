"""Kiểm định hợp đồng tự động cho Edge Kiosk (OpenAPI + STOMP WebSocket + QML Hygiene).

# Implements: FR-02, FR-03, FR-04, FR-05, FR-06, FR-07, FR-13, FR-19, FR-20
# Ref: docs/design/contracts/openapi.yaml, stomp-websocket.yaml, ui-ux.yaml
"""

from __future__ import annotations

import json
import re
import uuid
from pathlib import Path
from typing import Any

import httpx
import pytest
import yaml

from config.settings import KioskConfig
from network.http_client import (
    KioskConflictError,
    KioskCooldownConflict,
    KioskHttpClient,
    KioskOtpError,
    KioskPinError,
    KioskUnauthorizedError,
    KioskValidationError,
)
from network.stomp_worker import REVOCATION_ERROR_CODES, KioskStompWorker

KIOSK_ROOT = Path(__file__).resolve().parents[2]
MONOREPO_ROOT = KIOSK_ROOT.parent.parent
CONTRACTS_DIR = MONOREPO_ROOT / "docs" / "design" / "contracts"
QML_DIR = KIOSK_ROOT / "resources" / "qml"

OPENAPI_PATH = CONTRACTS_DIR / "openapi.yaml"
STOMP_CONTRACT_PATH = CONTRACTS_DIR / "stomp-websocket.yaml"
UIUX_CONTRACT_PATH = CONTRACTS_DIR / "ui-ux.yaml"


def _load_yaml(path: Path) -> dict[str, Any]:
    with path.open("r", encoding="utf-8") as fh:
        data = yaml.safe_load(fh)
    assert isinstance(data, dict), f"Contract file must parse to dict: {path}"
    return data


def _resolve_ref(spec: dict[str, Any], node: Any) -> Any:
    """Resolve local JSON pointer `$ref` inside a YAML contract."""
    seen: set[str] = set()
    current = node
    while isinstance(current, dict) and "$ref" in current:
        ref = current["$ref"]
        if ref in seen:
            raise AssertionError(f"Circular $ref detected: {ref}")
        seen.add(ref)
        assert ref.startswith("#/"), f"Unsupported external $ref: {ref}"
        target: Any = spec
        for part in ref[2:].split("/"):
            target = target[part]
        current = target
    return current


def _validate_object_against_schema(
    spec: dict[str, Any],
    payload: Any,
    schema_or_ref: dict[str, Any],
    context: str,
) -> None:
    """Strictly validate request JSON payload against OpenAPI schema (required + no extra fields)."""
    schema = _resolve_ref(spec, schema_or_ref)
    assert isinstance(payload, dict), (
        f"{context}: expected dict payload, got {type(payload).__name__}"
    )

    required = set(schema.get("required") or [])
    properties = schema.get("properties") or {}

    missing = required - set(payload.keys())
    assert not missing, f"{context}: missing required OpenAPI fields: {sorted(missing)}"

    extra = set(payload.keys()) - set(properties.keys())
    assert not extra, f"{context}: unexpected non-contract fields sent: {sorted(extra)}"

    for key, val in payload.items():
        prop_schema = _resolve_ref(spec, properties[key])
        if prop_schema.get("type") == "array" and val is not None:
            assert isinstance(val, list), f"{context}.{key}: expected list"
            item_schema = _resolve_ref(spec, prop_schema["items"])
            if item_schema.get("type") == "object":
                for idx, item in enumerate(val):
                    _validate_object_against_schema(
                        spec,
                        item,
                        item_schema,
                        f"{context}.{key}[{idx}]",
                    )


def _extract_kiosk_openapi_operations(
    spec: dict[str, Any],
) -> dict[tuple[str, str], dict[str, Any]]:
    """Collect all `(path, METHOD)` operations under `/api/v1/kiosk/*` from openapi.yaml."""
    ops: dict[tuple[str, str], dict[str, Any]] = {}
    for path, path_item in (spec.get("paths") or {}).items():
        if not str(path).startswith("/api/v1/kiosk/"):
            continue
        for method in ("get", "post", "put", "patch", "delete"):
            if method in path_item:
                ops[(str(path), method.upper())] = path_item[method]
    return ops


def _operation_requires_idempotency_key(spec: dict[str, Any], op: dict[str, Any]) -> bool:
    for param_ref in op.get("parameters") or []:
        param = _resolve_ref(spec, param_ref)
        if param.get("in") == "header" and param.get("name") == "Idempotency-Key":
            return bool(param.get("required", False))
    return False


# ------------------------------------------------------------------------------
# 1. OpenAPI REST Parity (10/10 endpoints /api/v1/kiosk/*)
# ------------------------------------------------------------------------------


def test_kiosk_openapi_all_10_endpoints_method_path_headers_and_schemas():
    """Verify KioskHttpClient matches all 10 /api/v1/kiosk/* endpoints in openapi.yaml."""
    spec = _load_yaml(OPENAPI_PATH)
    kiosk_ops = _extract_kiosk_openapi_operations(spec)

    expected_method_map: dict[tuple[str, str], str] = {
        ("/api/v1/kiosk/health", "GET"): "health",
        ("/api/v1/kiosk/ping", "POST"): "ping",
        ("/api/v1/kiosk/gallery", "GET"): "fetch_gallery",
        ("/api/v1/kiosk/pin-verifiers", "GET"): "fetch_pin_verifiers",
        ("/api/v1/kiosk/dlq-resolutions", "GET"): "fetch_dlq_resolutions",
        ("/api/v1/kiosk/punch", "POST"): "send_punch",
        ("/api/v1/kiosk/sync-batch", "POST"): "sync_batch",
        ("/api/v1/kiosk/verify-pin", "POST"): "verify_pin",
        ("/api/v1/kiosk/verify-otp", "POST"): "verify_otp",
        ("/api/v1/kiosk/enroll-face", "POST"): "enroll_face",
    }
    assert set(kiosk_ops.keys()) == set(expected_method_map.keys())
    assert len(kiosk_ops) == 10

    captured: list[httpx.Request] = []
    sample_vec = [1.0] + [0.0] * 511

    canned_responses: dict[tuple[str, str], tuple[int, dict[str, Any]]] = {
        ("/api/v1/kiosk/health", "GET"): (
            200,
            {"status": "UP", "serverTime": "2026-12-16T08:00:00Z"},
        ),
        ("/api/v1/kiosk/ping", "POST"): (
            200,
            {
                "offlineCacheTtlHours": 24,
                "serverTime": "2026-12-16T08:00:00Z",
                "resolvedLocalIds": ["loc-10"],
                "nextDlqCursor": "cursor-10",
            },
        ),
        ("/api/v1/kiosk/gallery", "GET"): (
            200,
            {
                "siteId": 7,
                "watermark": 101,
                "offlineCacheTtlHours": 24,
                "templates": [
                    {
                        "userId": 501,
                        "employeeCode": "EMP-0501",
                        "fullName": "Nguyen Van A",
                        "departmentName": "Ky thuat",
                        "poseType": "FRONTAL",
                        "vector": sample_vec,
                    }
                ],
            },
        ),
        ("/api/v1/kiosk/pin-verifiers", "GET"): (
            200,
            {
                "siteId": 7,
                "watermark": 102,
                "offlineCacheTtlHours": 24,
                "verifiers": [
                    {
                        "userId": 501,
                        "employeeCode": "EMP-0501",
                        "fullName": "Nguyen Van A",
                        "departmentName": "Ky thuat",
                        "userPinSalt": "c2FsdA==",
                        "kioskVerifier": "deadbeef",
                        "verifierPinUpdatedAt": "2026-12-16T07:00:00Z",
                        "pinLockedUntil": None,
                    }
                ],
            },
        ),
        ("/api/v1/kiosk/dlq-resolutions", "GET"): (
            200,
            {"resolvedLocalIds": ["loc-11"], "nextDlqCursor": "cursor-11"},
        ),
        ("/api/v1/kiosk/punch", "POST"): (
            200,
            {
                "attendanceLogId": 9001,
                "userId": 501,
                "employeeCode": "EMP-0501",
                "fullName": "Nguyen Van A",
                "departmentName": "Ky thuat",
                "punchType": "CHECK_IN",
                "status": "ON_TIME",
                "punchTimestamp": "2026-12-16T08:00:00+07:00",
                "workDate": "2026-12-16",
                "siteTimezone": "Asia/Ho_Chi_Minh",
                "lateMinutes": 0,
                "overtimeMinutes": 0,
            },
        ),
        ("/api/v1/kiosk/sync-batch", "POST"): (
            200,
            {
                "syncedLocalIds": ["loc-20"],
                "failedLocalIds": [
                    {
                        "localRecordId": "loc-21",
                        "failureCode": "PERIOD_LOCKED",
                        "failureDetail": "Ky cong da khoa",
                    }
                ],
            },
        ),
        ("/api/v1/kiosk/verify-pin", "POST"): (
            200,
            {
                "attendanceLogId": 9002,
                "userId": 501,
                "employeeCode": "EMP-0501",
                "fullName": "Nguyen Van A",
                "punchType": "CHECK_IN",
                "status": "ON_TIME",
                "punchTimestamp": "2026-12-16T08:01:00+07:00",
                "workDate": "2026-12-16",
                "siteTimezone": "Asia/Ho_Chi_Minh",
            },
        ),
        ("/api/v1/kiosk/verify-otp", "POST"): (
            200,
            {
                "sessionToken": "sess-tok-12345678",
                "expiresAt": "2026-12-16T08:15:00Z",
                "enrollmentSessionId": 4091,
                "userId": 501,
                "employeeCode": "EMP-0501",
                "fullName": "Nguyen Van A",
                "sessionPurpose": "INITIAL_ENROLL",
            },
        ),
        ("/api/v1/kiosk/enroll-face", "POST"): (
            200,
            {
                "userId": 501,
                "biometricStatus": "ENROLLED",
                "enrolledAt": "2026-12-16T08:02:00Z",
            },
        ),
    }

    def transport_handler(request: httpx.Request) -> httpx.Response:
        captured.append(request)
        key = (request.url.path, request.method.upper())
        status_code, body = canned_responses[key]
        return httpx.Response(
            status_code, json=body, headers={"Date": "Wed, 16 Dec 2026 08:00:00 GMT"}
        )

    client = KioskHttpClient(
        base_url="http://localhost:8080/api/v1",
        kiosk_id="KSK-HCM-01",
        secret_token="ksk_contract_secret_2026",
        client=httpx.Client(transport=httpx.MockTransport(transport_handler)),
    )

    for method_name in expected_method_map.values():
        assert callable(getattr(client, method_name)), (
            f"Missing method KioskHttpClient.{method_name}"
        )

    health_res = client.health()
    ping_res = client.ping(
        app_version="1.0.0",
        dlq_count=1,
        clock_skew_ms=12,
        dlq_resolution_cursor="cursor-09",
    )
    gallery_res = client.fetch_gallery()
    pin_verifiers_res = client.fetch_pin_verifiers()
    dlq_res = client.fetch_dlq_resolutions(dlq_resolution_cursor="cursor-10")
    punch_res = client.send_punch(
        user_id=501,
        punch_timestamp="2026-12-16T08:00:00+07:00",
        capture_source="KIOSK_FACE",
        similarity_score=0.91,
        liveness_score=0.97,
    )
    sync_res = client.sync_batch(
        [
            {
                "localRecordId": "loc-20",
                "idempotencyKey": str(uuid.uuid4()),
                "userId": 501,
                "punchTimestamp": "2026-12-16T07:55:00+07:00",
                "captureSource": "KIOSK_FACE",
                "siteTimezone": "Asia/Ho_Chi_Minh",
            }
        ]
    )
    verify_pin_res = client.verify_pin(
        employee_code="EMP-0501",
        pin="135790",
        punch_timestamp="2026-12-16T08:01:00+07:00",
    )
    verify_otp_res = client.verify_otp("482619")
    enroll_res = client.enroll_face(
        session_token="sess-tok-12345678",
        vectors=[
            {"poseType": "FRONTAL", "vector": sample_vec},
            {"poseType": "LEFT_TILT", "vector": sample_vec},
            {"poseType": "RIGHT_TILT", "vector": sample_vec},
        ],
    )

    assert len(captured) == 10
    seen_pairs: set[tuple[str, str]] = set()
    forbidden_legacy_keys = {
        "vector512",
        "employeeId",
        "confidenceScore",
        "verificationMethod",
    }

    for req in captured:
        pair = (req.url.path, req.method.upper())
        assert pair in kiosk_ops, f"Unexpected request {pair}"
        seen_pairs.add(pair)
        op = kiosk_ops[pair]

        # Standard security & correlation headers
        assert req.headers["X-Kiosk-Id"] == "KSK-HCM-01"
        assert req.headers["X-Kiosk-Secret"] == "ksk_contract_secret_2026"
        assert uuid.UUID(req.headers["X-Correlation-Id"]).version == 4

        # Idempotency-Key header check from openapi.yaml
        requires_idem = _operation_requires_idempotency_key(spec, op)
        if requires_idem:
            assert req.headers.get("Idempotency-Key"), f"{pair}: missing required Idempotency-Key"
        if pair in (
            ("/api/v1/kiosk/punch", "POST"),
            ("/api/v1/kiosk/sync-batch", "POST"),
            ("/api/v1/kiosk/verify-pin", "POST"),
        ):
            assert requires_idem is True

        # Query params check for dlq-resolutions
        if pair == ("/api/v1/kiosk/dlq-resolutions", "GET"):
            contract_q = {
                _resolve_ref(spec, p).get("name")
                for p in (op.get("parameters") or [])
                if _resolve_ref(spec, p).get("in") == "query"
            }
            assert "dlqResolutionCursor" in contract_q
            assert dict(req.url.params) == {"dlqResolutionCursor": "cursor-10"}

        # JSON body validation against OpenAPI schema + legacy key ban
        if "requestBody" in op:
            body_schema = op["requestBody"]["content"]["application/json"]["schema"]
            body_json = json.loads(req.content.decode("utf-8"))
            _validate_object_against_schema(spec, body_json, body_schema, f"{pair[1]} {pair[0]}")

            raw_dump = json.dumps(body_json)
            for legacy_key in forbidden_legacy_keys:
                assert f'"{legacy_key}"' not in raw_dump, (
                    f"{pair}: forbidden legacy key {legacy_key}"
                )
            if pair != ("/api/v1/kiosk/verify-otp", "POST"):
                assert '"otp"' not in raw_dump, f"{pair}: forbidden otp field in payload"

    assert seen_pairs == set(kiosk_ops.keys())

    # Response parsing assertions against OpenAPI response schemas
    assert health_res == {"status": "UP", "serverTime": "2026-12-16T08:00:00Z"}
    assert ping_res["offlineCacheTtlHours"] == 24
    assert ping_res["resolvedLocalIds"] == ["loc-10"]
    assert ping_res["nextDlqCursor"] == "cursor-10"
    assert gallery_res["siteId"] == 7
    assert gallery_res["watermark"] == 101
    assert gallery_res["templates"][0]["userId"] == 501
    assert len(gallery_res["templates"][0]["vector"]) == 512
    assert pin_verifiers_res["verifiers"][0]["userId"] == 501
    assert dlq_res["resolvedLocalIds"] == ["loc-11"]
    assert dlq_res["nextDlqCursor"] == "cursor-11"
    assert "nextCursor" not in dlq_res
    assert punch_res["attendanceLogId"] == 9001
    assert sync_res["syncedLocalIds"] == ["loc-20"]
    assert sync_res["failedLocalIds"][0]["failureCode"] == "PERIOD_LOCKED"
    assert verify_pin_res["attendanceLogId"] == 9002
    assert verify_otp_res["sessionPurpose"] == "INITIAL_ENROLL"
    assert enroll_res["biometricStatus"] == "ENROLLED"


@pytest.mark.parametrize(
    ("action_fn", "status_code", "body", "exc_cls", "expected_code"),
    [
        (
            lambda c: c.verify_otp("000000"),
            400,
            {"status": 400, "code": "OTP_INVALID", "detail": "OTP invalid"},
            KioskOtpError,
            "OTP_INVALID",
        ),
        (
            lambda c: c.verify_pin("EMP-01", "111111"),
            400,
            {"status": 400, "code": "PIN_INVALID", "detail": "PIN invalid"},
            KioskPinError,
            "PIN_INVALID",
        ),
        (
            lambda c: c.health(),
            401,
            {"status": 401, "code": "KIOSK_UNAUTHORIZED", "detail": "Bad secret"},
            KioskUnauthorizedError,
            "KIOSK_UNAUTHORIZED",
        ),
        (
            lambda c: c.health(),
            403,
            {"status": 403, "code": "KIOSK_DEACTIVATED", "detail": "Deactivated"},
            KioskUnauthorizedError,
            "KIOSK_DEACTIVATED",
        ),
        (
            lambda c: c.send_punch(user_id=10, capture_source="KIOSK_FACE"),
            409,
            {"status": 409, "code": "COOLDOWN_ACTIVE", "detail": "Cooldown 120s"},
            KioskCooldownConflict,
            "COOLDOWN_ACTIVE",
        ),
        (
            lambda c: c.send_punch(user_id=10, capture_source="KIOSK_FACE"),
            409,
            {"status": 409, "code": "PERIOD_LOCKED", "detail": "Period locked"},
            KioskConflictError,
            "PERIOD_LOCKED",
        ),
        (
            lambda c: c.verify_pin("EMP-01", "111111"),
            423,
            {
                "status": 423,
                "code": "PIN_LOCKED",
                "detail": "Locked 15m",
                "lockedUntil": "2026-12-16T08:15:00Z",
            },
            KioskPinError,
            "PIN_LOCKED",
        ),
        (
            lambda c: c.enroll_face(
                "tok", [{"poseType": "FRONTAL", "vector": [1.0] + [0.0] * 511}] * 3
            ),
            400,
            {
                "status": 400,
                "code": "INVALID_TEMPLATE_SET",
                "detail": "Duplicate poses",
                "invalidParams": [{"field": "vectors", "reason": "Must have 3 distinct poses"}],
            },
            KioskValidationError,
            "INVALID_TEMPLATE_SET",
        ),
    ],
)
def test_kiosk_openapi_rfc9457_problem_detail_handling(
    action_fn, status_code: int, body: dict[str, Any], exc_cls: type[Exception], expected_code: str
):
    """Verify KioskHttpClient translates RFC 9457 ProblemDetails across 400/401/403/409/423."""

    def handler(_request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            status_code,
            json=body,
            headers={"Content-Type": "application/problem+json"},
        )

    client = KioskHttpClient(
        base_url="http://localhost:8080/api/v1",
        kiosk_id="KSK-01",
        secret_token="sec-01",
        client=httpx.Client(transport=httpx.MockTransport(handler)),
    )

    with pytest.raises(exc_cls) as exc_info:
        action_fn(client)

    exc = exc_info.value
    assert getattr(exc, "code", None) == expected_code
    assert exc.problem.status == status_code
    assert exc.problem.code == expected_code
    if status_code == 423:
        assert getattr(exc, "locked_until", None) == "2026-12-16T08:15:00Z"


def test_kiosk_config_normalizes_vite_api_base_url_fallback():
    """KioskConfig must normalize base URL without /api/v1 (e.g. VITE_API_BASE_URL=http://localhost:8080)."""
    cfg = KioskConfig(
        app_env="dev",
        backend_url="http://localhost:8080",
        kiosk_secret_token=KioskConfig.DEFAULT_SECRET_TOKEN,
    )
    assert cfg.backend_url == "http://localhost:8080/api/v1"


def test_sync_worker_reconcile_emits_clean_v2_records_without_legacy_keys(tmp_path, qapp):
    """OfflineSyncWorker.reconcile() must pass clean v2 keys (`userId`, `vector`) to gallery_matcher."""
    from core.offline.sqlite_manager import SQLiteQueueManager
    from core.offline.sync_worker import OfflineSyncWorker

    queue_mgr = SQLiteQueueManager(db_path=tmp_path / "parity_reconcile.db")
    queue_mgr.set_dlq_resolution_cursor("cur-init")

    class RecordingGalleryMatcher:
        def __init__(self) -> None:
            self.batches: list[list[dict[str, Any]]] = []

        def begin_reconcile(self) -> int:
            return 1

        def load_gallery(self, records, version=None, min_revocation_seq=None) -> None:
            self.batches.append(list(records))

    matcher = RecordingGalleryMatcher()
    seen_queries: list[dict[str, str]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path.endswith("/kiosk/gallery"):
            return httpx.Response(
                200,
                json={
                    "siteId": 7,
                    "watermark": 10,
                    "offlineCacheTtlHours": 24,
                    "templates": [
                        {
                            "userId": 88,
                            "employeeCode": "EMP-088",
                            "fullName": "Le Van C",
                            "poseType": "FRONTAL",
                            "vector": [1.0] + [0.0] * 511,
                        }
                    ],
                },
            )
        if request.url.path.endswith("/kiosk/pin-verifiers"):
            return httpx.Response(
                200,
                json={"siteId": 7, "watermark": 11, "offlineCacheTtlHours": 24, "verifiers": []},
            )
        if request.url.path.endswith("/kiosk/dlq-resolutions"):
            seen_queries.append(dict(request.url.params))
            return httpx.Response(
                200,
                json={"resolvedLocalIds": [], "nextDlqCursor": "cur-next"},
            )
        return httpx.Response(404)

    worker = OfflineSyncWorker(
        queue_manager=queue_mgr,
        backend_url="http://localhost:8080",
        kiosk_id="KSK-PARITY-01",
        secret_token="sec-parity-01",
        client=httpx.Client(transport=httpx.MockTransport(handler)),
        gallery_matcher=matcher,
    )
    assert worker.backend_url == "http://localhost:8080/api/v1"
    assert worker.reconcile() is True
    assert len(matcher.batches) == 1
    rec = matcher.batches[0][0]
    assert rec["userId"] == 88
    assert "employeeId" not in rec
    assert "vector512" not in rec
    assert seen_queries == [{"dlqResolutionCursor": "cur-init"}]
    assert queue_mgr.get_dlq_resolution_cursor() == "cur-next"
    worker._close_client()


# ------------------------------------------------------------------------------
# 2. STOMP WebSocket Parity (stomp-websocket.yaml)
# ------------------------------------------------------------------------------


def test_stomp_worker_contract_parity(monkeypatch, qapp):
    """Verify endpoint /ws, topic, headers, heartbeat, revocation codes & no-PIN-hash rule."""
    import stomp

    stomp_spec = _load_yaml(STOMP_CONTRACT_PATH)

    kiosk_endpoints = [ep for ep in stomp_spec["endpoints"] if "Kiosk" in str(ep.get("client", ""))]
    assert len(kiosk_endpoints) == 1
    assert kiosk_endpoints[0]["path"] == "/ws"

    hb = stomp_spec["connection"]["heartbeat"]
    expected_hb = (int(hb["client_send_interval_ms"]), int(hb["server_send_interval_ms"]))
    assert expected_hb == (10000, 10000)

    kiosk_topic_spec = next(
        d
        for d in stomp_spec["destinations"]["outbound"]
        if d["address"] == "/topic/kiosk-gallery/{siteId}"
    )
    assert kiosk_topic_spec["ack_mode"] == "auto"

    captured_conns: list[Any] = []

    class RecordingWSConnection:
        def __init__(self, hosts, heartbeats=(0, 0), ws_path="/ws", header=None) -> None:
            self.hosts = hosts
            self.heartbeats = heartbeats
            self.ws_path = ws_path
            self.ws_headers = header or {}
            self.connect_headers: dict[str, str] = {}
            self.subscribes: list[dict[str, Any]] = []
            captured_conns.append(self)

        def set_ssl(self, for_hosts) -> None:
            pass

        def set_listener(self, name, listener) -> None:
            pass

        def connect(self, wait=True, timeout=3.0, headers=None) -> None:
            self.connect_headers = dict(headers or {})

        def subscribe(self, destination: str, id: int, ack: str = "auto") -> None:
            self.subscribes.append({"destination": destination, "id": id, "ack": ack})

        def unsubscribe(self, id: int) -> None:
            pass

        def disconnect(self) -> None:
            pass

    monkeypatch.setattr(stomp, "WSConnection", RecordingWSConnection)

    class RecordingMatcher:
        def __init__(self) -> None:
            self.employee_batches: list[tuple[int, list[dict[str, Any]], dict[str, Any]]] = []

        def add_or_update_employee(self, user_id, templates, metadata=None) -> None:
            self.employee_batches.append((user_id, templates, metadata or {}))

        def remove(self, user_id: int) -> None:
            pass

    matcher = RecordingMatcher()
    worker = KioskStompWorker(
        gallery_matcher=matcher,
        ws_url="ws://localhost:8080/ws",
        site_id=14,
        kiosk_id="KSK-STOMP-01",
        secret_token="stomp-secret-2026",
    )
    assert worker._connect_stomp() is True
    assert len(captured_conns) == 1
    conn = captured_conns[0]
    assert conn.ws_path == "/ws"
    assert conn.heartbeats == expected_hb
    assert conn.ws_headers["X-Kiosk-Id"] == "KSK-STOMP-01"
    assert conn.ws_headers["X-Kiosk-Secret"] == "stomp-secret-2026"
    assert conn.connect_headers["X-Kiosk-Id"] == "KSK-STOMP-01"
    assert conn.connect_headers["X-Kiosk-Secret"] == "stomp-secret-2026"
    assert conn.subscribes == [{"destination": "/topic/kiosk-gallery/14", "id": 1, "ack": "auto"}]

    # Revocation error codes parity
    stomp_error_codes = set(
        stomp_spec["components"]["schemas"]["StompErrorPayload"]["properties"]["code"]["enum"]
    )
    kiosk_expected_revocations = {
        "KIOSK_DEACTIVATED",
        "KIOSK_SECRET_ROTATED",
        "FORBIDDEN_SITE_SCOPE",
        "UNAUTHORIZED_TOPIC",
        "SESSION_REVOKED",
    }
    assert kiosk_expected_revocations.issubset(stomp_error_codes)
    assert kiosk_expected_revocations.issubset(REVOCATION_ERROR_CODES)

    # GalleryUpdateEvent must emit clean v2 keys (no vector512) & never store PIN hashes from STOMP
    vec = [1.0] + [0.0] * 511
    applied = worker.process_event(
        {
            "action": "UPSERT_VECTOR",
            "siteId": 14,
            "userId": 77,
            "watermark": 500,
            "employeeCode": "EMP-077",
            "fullName": "Tran Van B",
            "departmentName": "San xuat",
            "templates": [{"poseType": "FRONTAL", "vector": vec}],
            "kioskVerifier": "should_never_be_stored",
            "userPinSalt": "should_never_be_stored",
        }
    )
    assert applied is True
    assert len(matcher.employee_batches) == 1
    uid, templates, meta = matcher.employee_batches[0]
    assert uid == 77
    assert meta["dept"] == "San xuat"
    assert list(templates[0].keys()) == ["poseType", "vector"]
    assert "vector512" not in templates[0]
    assert "kioskVerifier" not in meta
    assert "userPinSalt" not in meta

    pin_signals: list[tuple[str, int, int, int]] = []
    worker.pin_verifier_event.connect(lambda a, u, s, w: pin_signals.append((a, u, s, w)))
    assert (
        worker.process_event(
            {
                "action": "PIN_VERIFIER_SYNC_REQUIRED",
                "siteId": 14,
                "userId": 77,
                "watermark": 501,
            }
        )
        is True
    )
    assert pin_signals == [("PIN_VERIFIER_SYNC_REQUIRED", 77, 14, 501)]
    worker._disconnect_stomp()


# ------------------------------------------------------------------------------
# 3. QML Hygiene & UI-19..UI-23 Static Check (ui-ux.yaml)
# ------------------------------------------------------------------------------


def test_qml_hygiene_and_ui19_23_contract_parity():
    """Scan all QML files for 0 forbidden strings and verify UI-19..UI-23 contracts."""
    uiux_spec = _load_yaml(UIUX_CONTRACT_PATH)
    screens = {s["id"]: s for s in (uiux_spec.get("screens") or []) if "id" in s}
    for screen_id in ("UI-19", "UI-20", "UI-21", "UI-22", "UI-23"):
        assert screen_id in screens, f"Missing {screen_id} in ui-ux.yaml"
        assert screens[screen_id]["template"] == "KIOSK_LOCKDOWN_SHELL_TEMPLATE"

    qml_files = sorted(QML_DIR.rglob("*.qml"))
    assert len(qml_files) >= 10, "Expected Kiosk QML screens and components"

    forbidden_patterns = [
        r"Nghị định 13",
        r"NĐ 13",
        r"quẹt thẻ",
        r"Quẹt thẻ",
        r"Kiosk Face",
        r"Kiosk PIN",
        r"\bNVD\b",
        r"\bTODO\b",
        r"\bFIXME\b",
        r"console\.log\s*\(",
    ]
    combined_regex = re.compile("|".join(forbidden_patterns))

    violations: list[str] = []
    combined_qml_text = ""
    for qml_file in qml_files:
        text = qml_file.read_text(encoding="utf-8")
        combined_qml_text += "\n" + text
        for line_no, line in enumerate(text.splitlines(), start=1):
            match = combined_regex.search(line)
            if match:
                rel = qml_file.relative_to(KIOSK_ROOT)
                violations.append(f"{rel}:{line_no}: matched '{match.group(0)}'")

    assert not violations, "QML hygiene violations found:\n" + "\n".join(violations)

    required_status_codes = (
        "OFFLINE_QUEUED",
        "COOLDOWN_ACTIVE",
        "PERIOD_LOCKED",
        "OFFLINE_CACHE_EXPIRED",
        "PIN_LOCKED",
        "PIN_NOT_CONFIGURED",
        "KIOSK_DEACTIVATED",
        "KIOSK_SECRET_ROTATED",
    )
    for code in required_status_codes:
        assert code in combined_qml_text, f"Missing required status/error code in QML: {code}"
