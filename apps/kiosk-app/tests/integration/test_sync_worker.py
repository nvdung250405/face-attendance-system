"""Integration tests for OfflineSyncWorker (SQLite WAL + HTTPX MockTransport).

# Implements: FR-04, FR-05, FR-07, FR-20 | Ref: ADR-0002, ADR-0004, ADR-0005
"""

from __future__ import annotations

import json
import sqlite3
from datetime import UTC, datetime
from typing import Any

import httpx
import pytest

from core.offline.sqlite_manager import SQLiteQueueManager
from core.offline.sync_worker import OfflineSyncWorker


class FakeGalleryMatcher:
    """In-memory stub for GalleryCacheManager to observe gallery loads and wipes."""

    def __init__(self) -> None:
        self.loaded_batches: list[tuple[list[dict[str, Any]], int | None, int | None]] = []
        self.begin_reconcile_calls: int = 0

    def begin_reconcile(self) -> int:
        self.begin_reconcile_calls += 1
        return 10

    def load_gallery(
        self,
        records: list[dict[str, Any]],
        version: int | None = None,
        min_revocation_seq: int | None = None,
    ) -> None:
        self.loaded_batches.append((list(records), version, min_revocation_seq))


class MutableClock:
    """Deterministic controllable clock for epoch and monotonic time."""

    def __init__(self, initial: float = 1_750_000_000.0) -> None:
        self.now = float(initial)

    def __call__(self) -> float:
        return self.now

    def advance(self, seconds: float) -> float:
        self.now += seconds
        return self.now


def _make_worker(
    queue_mgr: SQLiteQueueManager,
    handler: Any,
    *,
    epoch_clock: MutableClock | None = None,
    mono_clock: MutableClock | None = None,
    gallery_matcher: FakeGalleryMatcher | None = None,
    on_unauthorized: Any = None,
    on_cache_expired: Any = None,
    ping_interval_seconds: float = 60.0,
    reconcile_interval_seconds: float = 1200.0,
    batch_size: int = 50,
) -> OfflineSyncWorker:
    transport = httpx.MockTransport(handler)
    client = httpx.Client(transport=transport, base_url="http://localhost:8080/api/v1")
    return OfflineSyncWorker(
        queue_manager=queue_mgr,
        backend_url="http://localhost:8080/api/v1",
        kiosk_id="KIOSK-TEST-01",
        secret_token="Secret_Test_Token_123456",
        interval_seconds=0.05,
        batch_size=batch_size,
        ping_interval_seconds=ping_interval_seconds,
        reconcile_interval_seconds=reconcile_interval_seconds,
        client=client,
        gallery_matcher=gallery_matcher,
        clock=epoch_clock,
        monotonic_fn=mono_clock,
        on_unauthorized=on_unauthorized,
        on_cache_expired=on_cache_expired,
    )


def test_sync_batch_pending_to_synced_explicit_and_fallback(tmp_path, qapp):
    """Verify PENDING -> SYNCED transition for explicit syncedLocalIds and plain 200 OK.

    # Implements: FR-04, FR-05 | Ref: ADR-0002
    """
    queue_mgr = SQLiteQueueManager(db_path=tmp_path / "sync_ok.db")
    id1 = queue_mgr.enqueue_punch(
        employee_id=101,
        punch_type="CHECK_IN",
        verification_method="VERIFICATION_FACE",
        confidence_score=0.95,
    )
    queue_mgr.enqueue_punch(
        employee_id=102,
        punch_type="CHECK_OUT",
        verification_method="VERIFICATION_PIN",
    )
    captured_headers: list[dict[str, str]] = []
    captured_bodies: list[dict[str, Any]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        captured_headers.append(dict(request.headers))
        captured_bodies.append(json.loads(request.content.decode("utf-8")))
        return httpx.Response(
            200,
            json={"syncedLocalIds": [str(id1)], "failedRecords": []},
        )

    worker = _make_worker(queue_mgr, handler, batch_size=1)
    progress_events: list[tuple[int, int]] = []
    worker.sync_progress.connect(lambda synced, rem: progress_events.append((synced, rem)))

    # First batch syncs id1 via explicit syncedLocalIds; swap handler to plain 200 for id2.
    batch1 = queue_mgr.get_unsynced_punches(limit=1)
    ok1 = worker.sync_batch(batch1)

    def plain_ok_handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={"status": "OK"})

    worker._custom_client = httpx.Client(transport=httpx.MockTransport(plain_ok_handler))
    synced_rest = worker.sync_once()

    assert ok1 is True
    assert synced_rest == 1
    assert queue_mgr.get_unsynced_count() == 0
    assert captured_headers[0]["x-kiosk-id"] == "KIOSK-TEST-01"
    assert captured_headers[0]["idempotency-key"]
    assert captured_bodies[0]["batchCount"] == 1
    assert captured_bodies[0]["records"][0]["captureSource"] == "KIOSK_FACE"
    assert progress_events == [(1, 0)]
    worker._close_client()


def test_sync_batch_period_locked_and_400_move_to_failed_dlq(tmp_path):
    """Verify 409 PERIOD_LOCKED, 200 failedRecords, and 400/422 transition records to FAILED_DLQ.

    # Implements: FR-04, FR-05 | Ref: ADR-0002
    """
    db_path = tmp_path / "sync_dlq.db"
    queue_mgr = SQLiteQueueManager(db_path=db_path)
    p_locked = queue_mgr.enqueue_punch(employee_id=201, punch_type="CHECK_IN")
    p_partial = queue_mgr.enqueue_punch(employee_id=202, punch_type="CHECK_IN")
    p_partial_ok = queue_mgr.enqueue_punch(employee_id=203, punch_type="CHECK_IN")
    p_bad = queue_mgr.enqueue_punch(employee_id=204, punch_type="CHECK_IN")

    def handler(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content.decode("utf-8"))
        rec_ids = [r["localRecordId"] for r in body["records"]]
        if str(p_locked) in rec_ids:
            return httpx.Response(
                409,
                json={"code": "PERIOD_LOCKED", "detail": "Payroll period is locked"},
            )
        if str(p_partial) in rec_ids:
            return httpx.Response(
                200,
                json={
                    "syncedLocalIds": [str(p_partial_ok)],
                    "failedRecords": [
                        {"localRecordId": str(p_partial), "reason": "EMPLOYEE_TERMINATED"}
                    ],
                },
            )
        return httpx.Response(
            422,
            json={"code": "VALIDATION_ERROR", "detail": "Invalid punch payload"},
        )

    worker = _make_worker(queue_mgr, handler)
    all_pending = queue_mgr.get_unsynced_punches(limit=10)

    res_locked = worker.sync_batch([all_pending[0]])
    res_partial = worker.sync_batch([all_pending[1], all_pending[2]])
    res_bad = worker.sync_batch([all_pending[3]])

    assert res_locked is True
    assert res_partial is True
    assert res_bad is True
    assert queue_mgr.get_unsynced_count() == 0
    assert queue_mgr.get_dlq_count() == 3

    conn = sqlite3.connect(str(db_path))
    rows = dict(conn.execute("SELECT id, sync_status FROM offline_punches").fetchall())
    conn.close()
    assert rows[p_locked] == "FAILED_DLQ"
    assert rows[p_partial] == "FAILED_DLQ"
    assert rows[p_partial_ok] == "SYNCED"
    assert rows[p_bad] == "FAILED_DLQ"
    worker._close_client()


@pytest.mark.parametrize(
    "conflict_code",
    ["DUPLICATE_PUNCH", "COOLDOWN_ACTIVE", "IDEMPOTENCY_CONFLICT"],
)
def test_sync_batch_idempotent_409_marks_synced_not_dlq(tmp_path, conflict_code: str):
    """Verify idempotent 409 codes mark records SYNCED without creating DLQ entries.

    # Implements: FR-04, FR-05 | Ref: ADR-0002
    """
    db_path = tmp_path / "sync_idem.db"
    queue_mgr = SQLiteQueueManager(db_path=db_path)
    pid = queue_mgr.enqueue_punch(employee_id=301, punch_type="CHECK_IN")

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            409,
            json={"code": conflict_code, "detail": f"Idempotent conflict: {conflict_code}"},
        )

    worker = _make_worker(queue_mgr, handler)
    batch = queue_mgr.get_unsynced_punches(limit=10)

    ok = worker.sync_batch(batch)

    assert ok is True
    assert queue_mgr.get_unsynced_count() == 0
    assert queue_mgr.get_dlq_count() == 0

    conn = sqlite3.connect(str(db_path))
    status = conn.execute(
        "SELECT sync_status FROM offline_punches WHERE id = ?", (pid,)
    ).fetchone()[0]
    conn.close()
    assert status == "SYNCED"
    worker._close_client()


def test_reconcile_syncs_gallery_pin_verifiers_and_dlq_resolutions(tmp_path, qapp):
    """Verify 20m reconcile() fetches gallery, pin-verifiers, and dlq-resolutions.

    # Implements: FR-05, FR-07, FR-20 | Ref: ADR-0004, ADR-0005
    """
    queue_mgr = SQLiteQueueManager(db_path=tmp_path / "reconcile.db")
    dlq_id = queue_mgr.enqueue_punch(employee_id=401, punch_type="CHECK_IN")
    queue_mgr.mark_as_failed_dlq([dlq_id], error_reason="PERIOD_LOCKED")
    assert queue_mgr.get_dlq_count() == 1

    epoch_clock = MutableClock(1_750_000_000.0)
    mono_clock = MutableClock(500.0)
    matcher = FakeGalleryMatcher()
    seen_paths: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen_paths.append(request.url.path)
        if request.url.path.endswith("/kiosk/gallery"):
            return httpx.Response(
                200,
                json={
                    "siteId": 7,
                    "watermark": 42,
                    "offlineCacheTtlHours": 48,
                    "templates": [
                        {
                            "userId": 401,
                            "employeeCode": "NV-401",
                            "fullName": "Nguyen Van A",
                            "poseType": "FRONTAL",
                            "vector": [0.1] * 512,
                        }
                    ],
                },
            )
        if request.url.path.endswith("/kiosk/pin-verifiers"):
            return httpx.Response(
                200,
                json={
                    "siteId": 7,
                    "watermark": 45,
                    "offlineCacheTtlHours": 48,
                    "verifiers": [
                        {
                            "userId": 401,
                            "employeeCode": "NV-401",
                            "fullName": "Nguyen Van A",
                            "userPinSalt": "salt-abc",
                            "kioskVerifier": "hash-xyz",
                            "verifierPinUpdatedAt": "2026-12-07T10:00:00Z",
                        }
                    ],
                },
            )
        if request.url.path.endswith("/kiosk/dlq-resolutions"):
            return httpx.Response(
                200,
                json={
                    "resolvedLocalIds": [str(dlq_id)],
                    "nextDlqCursor": "cursor-99",
                },
            )
        return httpx.Response(404)

    worker = _make_worker(
        queue_mgr,
        handler,
        epoch_clock=epoch_clock,
        mono_clock=mono_clock,
        gallery_matcher=matcher,
    )
    summaries: list[dict[str, Any]] = []
    worker.reconcile_completed.connect(summaries.append)

    ok = worker.reconcile()

    assert ok is True
    assert any(p.endswith("/kiosk/gallery") for p in seen_paths)
    assert any(p.endswith("/kiosk/pin-verifiers") for p in seen_paths)
    assert any(p.endswith("/kiosk/dlq-resolutions") for p in seen_paths)
    assert queue_mgr.get_site_id() == 7
    assert queue_mgr.get_watermark() == 45
    assert queue_mgr.get_offline_cache_ttl_hours() == 48
    assert queue_mgr.get_dlq_resolution_cursor() == "cursor-99"
    assert queue_mgr.get_dlq_count() == 0
    assert queue_mgr.get_last_sync_at() is not None
    assert matcher.begin_reconcile_calls == 1
    assert len(matcher.loaded_batches) == 1
    assert matcher.loaded_batches[0][1] == 42
    assert matcher.loaded_batches[0][2] == 10
    assert summaries == [
        {
            "siteId": 7,
            "watermark": 45,
            "templateCount": 1,
            "verifierCount": 1,
            "resolvedDlqCount": 1,
        }
    ]
    worker._close_client()


def test_send_ping_and_60s_check_health_interval(tmp_path):
    """Verify 60s send_ping() cadence, DLQ resolution application, and /kiosk/health fallback.

    # Implements: FR-05, FR-20 | Ref: ADR-0004
    """
    queue_mgr = SQLiteQueueManager(db_path=tmp_path / "ping.db")
    dlq_id = queue_mgr.enqueue_punch(employee_id=501, punch_type="CHECK_IN")
    queue_mgr.mark_as_failed_dlq([dlq_id], error_reason="PERIOD_LOCKED")
    mono_clock = MutableClock(100.0)
    calls: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        calls.append(request.url.path)
        if request.url.path.endswith("/kiosk/ping"):
            return httpx.Response(
                200,
                json={
                    "offlineCacheTtlHours": 24,
                    "resolvedLocalIds": [str(dlq_id)],
                    "nextDlqCursor": "ping-cursor-2",
                },
            )
        if request.url.path.endswith("/kiosk/health"):
            return httpx.Response(200, json={"status": "UP"})
        return httpx.Response(404)

    worker = _make_worker(queue_mgr, handler, mono_clock=mono_clock, ping_interval_seconds=60.0)

    # t=100s -> triggers /kiosk/ping
    assert worker.check_health() is True
    # t=130s (<60s elapsed) -> uses /kiosk/health instead of /kiosk/ping
    mono_clock.advance(30.0)
    assert worker.check_health() is True
    # t=161s (>=60s elapsed) -> triggers /kiosk/ping again
    mono_clock.advance(31.0)
    assert worker.check_health() is True

    assert [p.rsplit("/", 1)[-1] for p in calls] == ["ping", "health", "ping"]
    assert queue_mgr.get_offline_cache_ttl_hours() == 24
    assert queue_mgr.get_dlq_resolution_cursor() == "ping-cursor-2"
    assert queue_mgr.get_dlq_count() == 0
    worker._close_client()


@pytest.mark.parametrize("status_code", [401, 403])
def test_unauthorized_401_403_halts_immediately_and_emits_signal(tmp_path, qapp, status_code: int):
    """Verify 401/403 halts retries immediately, emits unauthorized_detected, and blocks run().

    # Implements: FR-20 | Ref: ADR-0004
    """
    queue_mgr = SQLiteQueueManager(db_path=tmp_path / f"unauth_{status_code}.db")
    queue_mgr.enqueue_punch(employee_id=601, punch_type="CHECK_IN")
    callback_calls: list[tuple[str, str]] = []
    signal_calls: list[tuple[str, str]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            status_code,
            json={"code": "KIOSK_UNAUTHORIZED", "detail": f"Denied {status_code}"},
        )

    worker = _make_worker(
        queue_mgr,
        handler,
        on_unauthorized=lambda c, d: callback_calls.append((c, d)),
    )
    worker.unauthorized_detected.connect(lambda c, d: signal_calls.append((c, d)))

    synced = worker.sync_once()

    assert synced == 0
    assert worker.is_unauthorized is True
    assert worker.fail_count == 0
    assert len(signal_calls) == 1
    assert signal_calls[0][0] == "KIOSK_UNAUTHORIZED"
    assert callback_calls == signal_calls

    # run() must exit immediately while unauthorized
    worker.run()
    assert worker.is_unauthorized is True

    worker.reset_unauthorized()
    assert worker.is_unauthorized is False
    worker._close_client()


def test_5xx_and_timeout_bounded_retry_and_backoff(tmp_path, qapp):
    """Verify 5xx and httpx.ReadTimeout increment retry_count, fail_count, and mark offline.

    # Implements: FR-04, FR-05 | Ref: ADR-0002
    """
    db_path = tmp_path / "retry.db"
    queue_mgr = SQLiteQueueManager(db_path=db_path)
    pid = queue_mgr.enqueue_punch(employee_id=701, punch_type="CHECK_IN")
    mode = {"type": "503"}

    def handler(request: httpx.Request) -> httpx.Response:
        if mode["type"] == "503":
            return httpx.Response(503, text="Service Unavailable")
        raise httpx.ReadTimeout("Simulated read timeout", request=request)

    worker = _make_worker(queue_mgr, handler)
    net_events: list[tuple[bool, str]] = []
    worker.network_status_changed.connect(lambda online, msg: net_events.append((online, msg)))

    assert worker.sync_once() == 0
    assert worker.fail_count == 1

    mode["type"] = "timeout"
    assert worker.sync_once() == 0
    assert worker.fail_count == 2

    delay = worker.calculate_backoff_delay()
    assert delay > 0.0
    assert net_events[-1][0] is False

    conn = sqlite3.connect(str(db_path))
    retry_count, sync_status = conn.execute(
        "SELECT retry_count, sync_status FROM offline_punches WHERE id = ?", (pid,)
    ).fetchone()
    conn.close()
    assert retry_count == 2
    assert sync_status == "PENDING"
    worker._close_client()


def test_ttl_expiry_and_clock_rollback_wipe_gallery_and_emit(tmp_path, qapp):
    """Verify offline TTL expiry and clock rollback wipe RAM gallery and emit offline_cache_expired.

    # Implements: FR-07, FR-20 | Ref: ADR-0005
    """
    queue_mgr = SQLiteQueueManager(db_path=tmp_path / "ttl.db")
    epoch_clock = MutableClock(1_750_000_000.0)
    matcher = FakeGalleryMatcher()
    expired_reasons: list[str] = []
    callback_reasons: list[str] = []

    worker = _make_worker(
        queue_mgr,
        lambda req: httpx.Response(200, json={}),
        epoch_clock=epoch_clock,
        gallery_matcher=matcher,
        on_cache_expired=callback_reasons.append,
    )
    worker.offline_cache_expired.connect(expired_reasons.append)

    # 1. Seed valid sync time & TTL = 2h -> check passes
    queue_mgr.set_offline_cache_ttl_hours(2)
    queue_mgr.set_last_sync_at(datetime.fromtimestamp(epoch_clock(), tz=UTC).isoformat())
    ok_initial, reason_initial = worker.check_offline_cache_policy()
    assert ok_initial is True
    assert reason_initial is None

    # 2. Advance clock by 3 hours (> 2h TTL) -> OFFLINE_CACHE_EXPIRED + gallery wipe
    epoch_clock.advance(3 * 3600.0)
    ok_ttl, reason_ttl = worker.check_offline_cache_policy()
    assert ok_ttl is False
    assert reason_ttl == "OFFLINE_CACHE_EXPIRED"
    assert worker.is_cache_expired is True
    assert matcher.loaded_batches[-1][0] == []

    # 3. Roll back clock by 120s -> CLOCK_ROLLBACK + gallery wipe
    epoch_clock.advance(-120.0)
    ok_rb, reason_rb = worker.check_offline_cache_policy()
    assert ok_rb is False
    assert reason_rb == "CLOCK_ROLLBACK"
    assert expired_reasons == ["OFFLINE_CACHE_EXPIRED", "CLOCK_ROLLBACK"]
    assert callback_reasons == ["OFFLINE_CACHE_EXPIRED", "CLOCK_ROLLBACK"]
    worker._close_client()


def test_clock_drift_and_20_day_cleanup_and_run_loop_single_cycle(tmp_path):
    """Verify HTTP Date clock drift calculation, 20-day cleanup, and clean single-cycle run().

    # Implements: FR-04, NFR-02 | Ref: ADR-0002
    """
    db_path = tmp_path / "run_cycle.db"
    queue_mgr = SQLiteQueueManager(db_path=db_path)
    old_synced = queue_mgr.enqueue_punch(employee_id=801, punch_type="CHECK_IN")
    queue_mgr.mark_as_synced([old_synced])
    conn = sqlite3.connect(str(db_path))
    conn.execute(
        "UPDATE offline_punches SET created_at = datetime('now', '-25 days') WHERE id = ?",
        (old_synced,),
    )
    conn.commit()
    conn.close()

    epoch_clock = MutableClock(1_750_000_000.0)
    mono_clock = MutableClock(1000.0)
    server_dt = datetime.fromtimestamp(epoch_clock() - 12.0, tz=UTC)
    server_date_hdr = server_dt.strftime("%a, %d %b %Y %H:%M:%S GMT")

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path.endswith("/kiosk/ping"):
            return httpx.Response(200, json={}, headers={"Date": server_date_hdr})
        if request.url.path.endswith("/kiosk/gallery"):
            return httpx.Response(200, json={"siteId": 3, "watermark": 1, "templates": []})
        if request.url.path.endswith("/kiosk/pin-verifiers"):
            return httpx.Response(200, json={"siteId": 3, "watermark": 1, "verifiers": []})
        if request.url.path.endswith("/kiosk/dlq-resolutions"):
            # Stop worker after first full cycle completes
            worker._running = False
            return httpx.Response(200, json={"resolvedLocalIds": []})
        return httpx.Response(200, json={})

    worker = _make_worker(queue_mgr, handler, epoch_clock=epoch_clock, mono_clock=mono_clock)
    worker.run()

    assert worker.clock_drift_offset == pytest.approx(12.0, abs=1.0)
    assert queue_mgr.get_site_id() == 3
    conn = sqlite3.connect(str(db_path))
    remaining = conn.execute("SELECT COUNT(*) FROM offline_punches").fetchone()[0]
    conn.close()
    assert remaining == 0
    worker._close_client()


def test_check_health_and_reconcile_error_branches(tmp_path, qapp):
    """Verify check_health() and reconcile() handle 401/403 and network errors properly.

    # Implements: FR-05, FR-20 | Ref: ADR-0004
    """
    queue_mgr = SQLiteQueueManager(db_path=tmp_path / "health_err.db")
    mono_clock = MutableClock(100.0)
    mode = {"case": "net_fail"}

    def handler(request: httpx.Request) -> httpx.Response:
        if mode["case"] == "net_fail":
            raise httpx.ConnectError("Connection refused", request=request)
        if mode["case"] == "ping_401":
            return httpx.Response(401, json={"code": "KIOSK_UNAUTHORIZED", "detail": "Bad token"})
        if mode["case"] == "health_403":
            if request.url.path.endswith("/kiosk/ping"):
                raise httpx.ConnectError("Ping down", request=request)
            return httpx.Response(403, json={"code": "KIOSK_DEACTIVATED", "detail": "Disabled"})
        if mode["case"] == "reconcile_401":
            return httpx.Response(401, json={"code": "KIOSK_UNAUTHORIZED", "detail": "Revoked"})
        return httpx.Response(200, json={})

    worker = _make_worker(queue_mgr, handler, mono_clock=mono_clock, ping_interval_seconds=60.0)

    # 1. Both ping & health fail with ConnectError -> returns False and resets _last_ping_time
    assert worker.check_health() is False
    assert worker._last_ping_time is None
    assert worker.reconcile() is False

    # 2. Ping returns 401 -> halts unauthorized
    mode["case"] = "ping_401"
    assert worker.check_health() is False
    assert worker.is_unauthorized is True
    worker.reset_unauthorized()

    # 3. Ping network error -> falls back to health which returns 403 -> halts unauthorized
    mode["case"] = "health_403"
    assert worker.check_health() is False
    assert worker.is_unauthorized is True
    worker.reset_unauthorized()

    # 4. Reconcile returns 401 -> halts unauthorized
    mode["case"] = "reconcile_401"
    assert worker.reconcile() is False
    assert worker.is_unauthorized is True
    worker._close_client()


def test_sync_batch_empty_409_partial_and_internal_client_lifecycle(tmp_path):
    """Verify empty batch, 409 partial synced/failedRecords, and internal client stop().

    # Implements: FR-04, FR-05 | Ref: ADR-0002
    """
    queue_mgr = SQLiteQueueManager(db_path=tmp_path / "partial_409.db")
    p_ok = queue_mgr.enqueue_punch(
        employee_id=901,
        punch_type="CHECK_IN",
        punch_timestamp="2026-12-07T08:00:00",
    )
    p_fail = queue_mgr.enqueue_punch(employee_id=902, punch_type="CHECK_OUT")

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            409,
            json={
                "code": "PARTIAL_CONFLICT",
                "detail": "Mixed batch conflict",
                "syncedLocalIds": [str(p_ok)],
                "failedRecords": [{"localRecordId": str(p_fail), "reason": "PERIOD_LOCKED"}],
            },
        )

    worker = _make_worker(queue_mgr, handler)
    assert worker.sync_batch([]) is True

    batch = queue_mgr.get_unsynced_punches(limit=10)
    assert worker.sync_batch(batch) is True
    assert queue_mgr.get_unsynced_count() == 0
    assert queue_mgr.get_dlq_count() == 1

    # Verify internal client creation & stop() cleanup without network calls
    worker_internal = OfflineSyncWorker(
        queue_manager=queue_mgr,
        backend_url="http://localhost:8080/api/v1",
        kiosk_id="KIOSK-TEST-02",
        secret_token="Secret_Test_Token_123456",
    )
    client = worker_internal._get_client()
    assert client is not None
    assert client.is_closed is False
    worker_internal.stop()
    assert client.is_closed is True
    worker._close_client()
