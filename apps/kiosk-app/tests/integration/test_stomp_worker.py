"""Integration tests for KioskStompWorker (STOMP 1.2 over WebSocket /ws).

# Implements: FR-07, FR-19, FR-20 | Ref: ADR-0004, stomp-websocket.yaml
"""

from __future__ import annotations

import json
from types import SimpleNamespace
from typing import Any

import pytest

from network.stomp_worker import REVOCATION_ERROR_CODES, KioskStompWorker


class FakeStompGalleryMatcher:
    """In-memory stub for GalleryCacheManager to verify STOMP vector mutations."""

    def __init__(self) -> None:
        self.upserted_employees: list[tuple[int, list[dict[str, Any]], dict[str, Any]]] = []
        self.upserted_single: list[tuple[int, int, str, dict[str, Any]]] = []
        self.removed_users: list[int] = []

    def add_or_update_employee(
        self,
        user_id: int,
        templates: list[dict[str, Any]],
        metadata: dict[str, Any] | None = None,
    ) -> None:
        self.upserted_employees.append((user_id, templates, metadata or {}))

    def add_or_update(
        self,
        user_id: int,
        vector: Any,
        pose_type: str = "FRONTAL",
        metadata: dict[str, Any] | None = None,
    ) -> None:
        self.upserted_single.append((user_id, len(vector), pose_type, metadata or {}))

    def remove(self, user_id: int) -> None:
        self.removed_users.append(user_id)


class FakeSqliteVerifierStore:
    """Stub for SQLiteQueueManager to observe PIN verifier invalidation."""

    def __init__(self) -> None:
        self.invalidated_users: list[int] = []

    def invalidate_pin_verifier(self, user_id: int) -> None:
        self.invalidated_users.append(user_id)


class FakeWSConnection:
    """Fake stomp.WSConnection capturing constructor args, headers, and subscriptions."""

    instances: list[FakeWSConnection] = []

    def __init__(
        self,
        host_and_ports: list[tuple[str, int]],
        heartbeats: tuple[int, int] = (0, 0),
        ws_path: str = "/ws",
        header: dict[str, str] | None = None,
    ) -> None:
        self.host_and_ports = host_and_ports
        self.heartbeats = heartbeats
        self.ws_path = ws_path
        self.ws_headers = header or {}
        self.ssl_hosts: list[tuple[str, int]] = []
        self.listeners: dict[str, Any] = {}
        self.connect_calls: list[dict[str, Any]] = []
        self.subscribe_calls: list[dict[str, Any]] = []
        self.unsubscribe_calls: list[dict[str, Any]] = []
        self.disconnected = False
        FakeWSConnection.instances.append(self)

    def set_ssl(self, for_hosts: list[tuple[str, int]]) -> None:
        self.ssl_hosts = list(for_hosts)

    def set_listener(self, name: str, listener: Any) -> None:
        self.listeners[name] = listener

    def connect(
        self, wait: bool = True, timeout: float = 3.0, headers: dict[str, str] | None = None
    ) -> None:
        self.connect_calls.append({"wait": wait, "timeout": timeout, "headers": headers or {}})

    def subscribe(self, destination: str, id: int, ack: str = "auto") -> None:
        self.subscribe_calls.append({"destination": destination, "id": id, "ack": ack})

    def unsubscribe(self, id: int) -> None:
        self.unsubscribe_calls.append({"id": id})

    def disconnect(self) -> None:
        self.disconnected = True


def test_ws_connection_headers_heartbeats_tls_and_topic_subscription(monkeypatch, qapp):
    """Verify WSConnection /ws headers, 10s/10s heartbeats, WSS TLS, and topic subscribe.

    # Implements: FR-07, FR-20 | Ref: ADR-0004, stomp-websocket.yaml
    """
    import stomp

    FakeWSConnection.instances.clear()
    monkeypatch.setattr(stomp, "WSConnection", FakeWSConnection)

    status_events: list[tuple[bool, str]] = []
    worker = KioskStompWorker(
        ws_url="wss://kiosk.example.com:8443/ws?token=abc",
        site_id=12,
        kiosk_id="KIOSK-WS-01",
        secret_token="Secret_WS_Token_123",
    )
    worker.connection_status_changed.connect(lambda ok, msg: status_events.append((ok, msg)))

    connected = worker._connect_stomp()

    assert connected is True
    assert len(FakeWSConnection.instances) == 1
    conn = FakeWSConnection.instances[0]
    assert conn.host_and_ports == [("kiosk.example.com", 8443)]
    assert conn.heartbeats == (10000, 10000)
    assert conn.ws_path == "/ws?token=abc"
    assert conn.ws_headers == {
        "X-Kiosk-Id": "KIOSK-WS-01",
        "X-Kiosk-Secret": "Secret_WS_Token_123",
    }
    assert conn.ssl_hosts == [("kiosk.example.com", 8443)]
    assert conn.connect_calls[0]["headers"] == {
        "X-Kiosk-Id": "KIOSK-WS-01",
        "X-Kiosk-Secret": "Secret_WS_Token_123",
    }
    assert conn.subscribe_calls == [
        {"destination": "/topic/kiosk-gallery/12", "id": 1, "ack": "auto"}
    ]
    assert status_events[-1][0] is True
    worker._disconnect_stomp()


def test_production_non_tls_ws_rejected_and_dynamic_set_site_id_resubscribes(monkeypatch, qapp):
    """Verify production ws:// non-local fails and set_site_id() unsubscribes/resubscribes.

    # Implements: FR-07, FR-20 | Ref: ADR-0004
    """
    import stomp

    from config.settings import settings

    FakeWSConnection.instances.clear()
    monkeypatch.setattr(stomp, "WSConnection", FakeWSConnection)

    # 1. Production mode rejects non-local ws://
    original_env = settings.app_env
    object.__setattr__(settings, "app_env", "production")
    try:
        prod_worker = KioskStompWorker(
            ws_url="ws://api.example.com:8080/ws",
            site_id=5,
            kiosk_id="KIOSK-PROD-01",
            secret_token="Secret_Prod_Token_123",
        )
        assert prod_worker._connect_stomp() is False
    finally:
        object.__setattr__(settings, "app_env", original_env)

    # 2. Connect without site_id, then setSiteId(9) -> subscribes, then set_site_id(15) -> unsubscribes + resubscribes
    worker = KioskStompWorker(
        ws_url="ws://localhost:8080/ws",
        site_id=None,
        kiosk_id="KIOSK-DYN-01",
        secret_token="Secret_Dyn_Token_123",
    )
    assert worker.topic == ""
    assert worker._connect_stomp() is True
    conn = FakeWSConnection.instances[-1]
    assert conn.subscribe_calls == []

    worker.setSiteId(9)
    assert worker.topic == "/topic/kiosk-gallery/9"
    assert conn.subscribe_calls[-1]["destination"] == "/topic/kiosk-gallery/9"

    worker.set_site_id(15)
    assert worker.topic == "/topic/kiosk-gallery/15"
    assert conn.unsubscribe_calls == [{"id": 1}]
    assert conn.subscribe_calls[-1]["destination"] == "/topic/kiosk-gallery/15"

    with pytest.raises(ValueError, match="positive"):
        worker.set_site_id(0)

    worker._disconnect_stomp()


def test_process_event_routes_gallery_pin_and_rejects_cross_site_or_stale_watermark(qapp):
    """Verify UPSERT_VECTOR, DELETE_VECTOR, PIN_VERIFIER_* routing, cross-site & watermark guards.

    # Implements: FR-07, FR-19 | Ref: ADR-0004, stomp-websocket.yaml
    """
    matcher = FakeStompGalleryMatcher()
    sqlite_store = FakeSqliteVerifierStore()
    gallery_cb_events: list[tuple[str, int, int, int]] = []
    pin_cb_events: list[tuple[str, int, int, int]] = []
    gallery_sig_events: list[tuple[str, int, int, int]] = []
    pin_sig_events: list[tuple[str, int, int, int]] = []
    legacy_sig_events: list[tuple[str, int]] = []

    worker = KioskStompWorker(
        gallery_matcher=matcher,
        sqlite_manager=sqlite_store,
        site_id=3,
        on_gallery_event=lambda a, u, s, w: gallery_cb_events.append((a, u, s, w)),
        on_pin_verifier_event=lambda a, u, s, w: pin_cb_events.append((a, u, s, w)),
    )
    worker.gallery_updated.connect(lambda a, u: legacy_sig_events.append((a, u)))
    worker.gallery_event_received.connect(
        lambda a, u, s, w: gallery_sig_events.append((a, u, s, w))
    )
    worker.pin_verifier_event.connect(lambda a, u, s, w: pin_sig_events.append((a, u, s, w)))

    # 1. Cross-site event is ignored
    assert (
        worker.process_event(
            {
                "action": "UPSERT_VECTOR",
                "userId": 10,
                "siteId": 99,
                "watermark": 100,
                "vector": [0.1] * 512,
            }
        )
        is False
    )

    # 2. UPSERT_VECTOR with multi-pose templates list
    assert (
        worker.process_event(
            {
                "action": "UPSERT_VECTOR",
                "userId": 10,
                "siteId": 3,
                "watermark": 10,
                "fullName": "Tran Thi B",
                "employeeCode": "NV-010",
                "templates": [{"poseType": "FRONTAL", "vector": [0.2] * 512}],
            }
        )
        is True
    )
    assert len(matcher.upserted_employees) == 1
    assert worker.last_watermark == 10

    # 3. Stale watermark (<= 10) is ignored
    assert (
        worker.process_event(
            {
                "action": "DELETE_VECTOR",
                "userId": 10,
                "siteId": 3,
                "watermark": 10,
            }
        )
        is False
    )

    # 4. Flat ADD_VECTOR with 512D vector
    assert (
        worker.process_event(
            {
                "action": "ADD_VECTOR",
                "userId": 11,
                "siteId": 3,
                "watermark": 11,
                "vector512": [0.3] * 512,
            }
        )
        is True
    )
    assert matcher.upserted_single[0][:2] == (11, 512)

    # 5. Invalid 128D vector rejected
    assert (
        worker.process_event(
            {
                "action": "UPSERT_VECTOR",
                "userId": 12,
                "siteId": 3,
                "watermark": 12,
                "vector": [0.1] * 128,
            }
        )
        is False
    )

    # 6. DELETE_VECTOR removes user
    assert (
        worker.process_event(
            {"action": "DELETE_VECTOR", "userId": 10, "siteId": 3, "watermark": 13}
        )
        is True
    )
    assert matcher.removed_users == [10]

    # 7. PIN_VERIFIER_INVALIDATED & PIN_VERIFIER_SYNC_REQUIRED
    assert (
        worker.process_event(
            {"action": "PIN_VERIFIER_INVALIDATED", "userId": 11, "siteId": 3, "watermark": 14}
        )
        is True
    )
    assert sqlite_store.invalidated_users == [11]

    assert (
        worker.process_event(
            {"action": "PIN_VERIFIER_SYNC_REQUIRED", "userId": 11, "siteId": 3, "watermark": 15}
        )
        is True
    )

    # 8. Unknown action & malformed payload return False
    assert worker.process_event({"action": "UNKNOWN_OP", "userId": 11, "siteId": 3}) is False
    assert worker.process_event({"action": ""}) is False

    assert len(pin_sig_events) == 2
    assert pin_cb_events == pin_sig_events
    assert len(gallery_sig_events) == 5
    assert gallery_cb_events == gallery_sig_events
    assert len(legacy_sig_events) == 3
    assert worker.last_watermark == 15


@pytest.mark.parametrize("revocation_code", sorted(REVOCATION_ERROR_CODES))
def test_stomp_error_revocation_frames_halt_reconnect_and_emit_signals(
    monkeypatch, qapp, revocation_code: str
):
    """Verify STOMP ERROR revocation frames halt reconnect and emit unauthorized_error.

    # Implements: FR-20 | Ref: ADR-0004, stomp-websocket.yaml
    """
    import stomp

    FakeWSConnection.instances.clear()
    monkeypatch.setattr(stomp, "WSConnection", FakeWSConnection)

    err_signals: list[tuple[str, str]] = []
    unauth_signals: list[tuple[str, str]] = []
    err_callbacks: list[tuple[str, str]] = []

    worker = KioskStompWorker(
        ws_url="ws://localhost:8080/ws",
        site_id=1,
        on_error=lambda c, d: err_callbacks.append((c, d)),
    )
    worker.stomp_error_received.connect(lambda c, d: err_signals.append((c, d)))
    worker.unauthorized_error.connect(lambda c, d: unauth_signals.append((c, d)))

    assert worker._connect_stomp() is True
    conn = FakeWSConnection.instances[-1]
    listener = conn.listeners["kiosk_listener"]

    # Deliver STOMP ERROR frame through listener.on_error
    frame = SimpleNamespace(
        body=json.dumps({"code": revocation_code, "description": f"Revoked: {revocation_code}"}),
        headers={"message": "Revoked"},
    )
    listener.on_error(frame)

    assert worker.is_revoked is True
    assert worker._is_running is False
    assert conn.disconnected is True
    assert err_signals == [(revocation_code, f"Revoked: {revocation_code}")]
    assert unauth_signals == [(revocation_code, f"Revoked: {revocation_code}")]
    assert err_callbacks == err_signals

    # run() must not reconnect while revoked
    worker.run()
    assert len(FakeWSConnection.instances) == 1

    worker.reset_revocation()
    assert worker.is_revoked is False


def test_stomp_non_revocation_error_listener_message_disconnect_and_backoff(monkeypatch, qapp):
    """Verify non-revocation ERROR frames, listener on_message/on_disconnected, and backoff.

    # Implements: FR-07, FR-20 | Ref: ADR-0004
    """
    import stomp

    FakeWSConnection.instances.clear()
    monkeypatch.setattr(stomp, "WSConnection", FakeWSConnection)

    matcher = FakeStompGalleryMatcher()
    worker = KioskStompWorker(
        gallery_matcher=matcher,
        ws_url="ws://localhost:8080/ws",
        site_id=2,
    )
    assert worker._connect_stomp() is True
    conn = FakeWSConnection.instances[-1]
    listener = conn.listeners["kiosk_listener"]

    # 1. Non-revocation ERROR does not revoke worker
    code, desc = worker.process_error_frame(
        json.dumps({"code": "TRANSIENT_BROKER_ERROR", "description": "Temporary hiccup"})
    )
    assert code == "TRANSIENT_BROKER_ERROR"
    assert desc == "Temporary hiccup"
    assert worker.is_revoked is False

    # 2. Listener on_message dispatches JSON body to process_event
    msg_frame = SimpleNamespace(
        body=json.dumps({"action": "DELETE_VECTOR", "userId": 55, "siteId": 2, "watermark": 5})
    )
    listener.on_message(msg_frame)
    assert matcher.removed_users == [55]

    # 3. Listener on_disconnected marks connection closed without revoking
    listener.on_disconnected()
    assert conn.disconnected is True
    assert worker.is_revoked is False

    # 4. Backoff calculation is bounded
    delay = worker.calculate_reconnect_delay(10)
    assert 24.0 <= delay <= 36.0
    worker.stop()
