"""Module luồng nền STOMP 1.2 WebSocket Subscriber (KioskStompWorker).

# Implements: FR-07, FR-19, FR-20 | Ref: ADR-0004, stomp-websocket.yaml
"""

from __future__ import annotations

import json
import random
from collections.abc import Callable
from typing import Any
from urllib.parse import urlparse

import numpy as np
from PySide6.QtCore import QObject, QThread, Signal, Slot

from config.logger import get_logger
from config.settings import settings
from core.vision.gallery_matcher import GalleryCacheManager

logger = get_logger("stomp_worker")

REVOCATION_ERROR_CODES = frozenset(
    {
        "FORBIDDEN_SITE_SCOPE",
        "KIOSK_DEACTIVATED",
        "KIOSK_SECRET_ROTATED",
        "UNAUTHORIZED_TOPIC",
        "SESSION_REVOKED",
    }
)


class KioskStompWorker(QThread):
    """QThread duy trì kết nối STOMP 1.2 qua WebSocket `/ws`, lắng nghe `/topic/kiosk-gallery/{siteId}`."""

    # Tín hiệu tương thích ngược: (action: str, user_id: int)
    gallery_updated = Signal(str, int)

    # Tín hiệu đầy đủ v1.0: (action: str, user_id: int, site_id: int, watermark: int)
    gallery_event_received = Signal(str, int, int, int)

    # Tín hiệu vòng đời PIN verifier: (action: str, user_id: int, site_id: int, watermark: int)
    pin_verifier_event = Signal(str, int, int, int)

    # Tín hiệu cập nhật trạng thái kết nối STOMP: (is_connected: bool, message: str)
    connection_status_changed = Signal(bool, str)

    # Tín hiệu lỗi khung STOMP ERROR: (code: str, description: str)
    stomp_error_received = Signal(str, str)

    # Tín hiệu thu hồi/từ chối truy cập: (code: str, description: str)
    unauthorized_error = Signal(str, str)

    def __init__(
        self,
        gallery_matcher: GalleryCacheManager | None = None,
        ws_url: str | None = None,
        topic: str | None = None,
        site_id: int | None = None,
        kiosk_id: str | None = None,
        secret_token: str | None = None,
        sqlite_manager: Any | None = None,
        on_gallery_event: Callable[[str, int, int, int], None] | None = None,
        on_pin_verifier_event: Callable[[str, int, int, int], None] | None = None,
        on_error: Callable[[str, str], None] | None = None,
        parent: QObject | None = None,
    ) -> None:
        """Khởi tạo KioskStompWorker với kết nối WebSocket `/ws` và topic phân vùng `{siteId}`."""
        super().__init__(parent)
        self.gallery_matcher: GalleryCacheManager | None = gallery_matcher
        self.ws_url: str = ws_url or settings.stomp_ws_url
        self.kiosk_id: str = kiosk_id or settings.kiosk_id
        self.secret_token: str = secret_token or settings.kiosk_secret_token
        self.sqlite_manager: Any | None = sqlite_manager

        self.site_id: int | None = (
            int(site_id)
            if site_id is not None
            else (int(settings.site_id) if settings.site_id is not None else None)
        )
        self._explicit_topic: str | None = topic
        self.topic: str = self._resolve_topic(topic, self.site_id)

        self._on_gallery_event = on_gallery_event
        self._on_pin_verifier_event = on_pin_verifier_event
        self._on_error = on_error

        self._is_running: bool = False
        self._is_connected: bool = False
        self._revoked: bool = False
        self._revocation_code: str | None = None
        self._revocation_reason: str | None = None
        self._subscribed_topic: str | None = None
        self._last_watermark: int = 0
        self._conn: Any = None

    @staticmethod
    def _resolve_topic(explicit_topic: str | None, site_id: int | None) -> str:
        """Xác định topic STOMP chuẩn `/topic/kiosk-gallery/{siteId}`."""
        if explicit_topic is not None:
            if "{siteId}" in explicit_topic and site_id is not None:
                return explicit_topic.replace("{siteId}", str(site_id))
            return explicit_topic
        if site_id is not None:
            return f"/topic/kiosk-gallery/{site_id}"
        return ""

    @property
    def is_revoked(self) -> bool:
        """Kiểm tra kết nối STOMP có bị thu hồi cưỡng bức không."""
        return self._revoked

    @property
    def last_watermark(self) -> int:
        """Mốc watermark đơn điệu mới nhất đã xử lý."""
        return self._last_watermark

    def reset_revocation(self) -> None:
        """Xóa cờ thu hồi sau khi đã cập nhật lại thông tin xác thực/Site."""
        self._revoked = False
        self._revocation_code = None
        self._revocation_reason = None

    @Slot(int)
    def setSiteId(self, site_id: int) -> None:
        """Qt Slot cập nhật `siteId` động sau lần đồng bộ `/kiosk/gallery` đầu tiên."""
        self.set_site_id(site_id)

    def set_site_id(self, site_id: int) -> None:
        """Cập nhật `siteId` và đăng ký `/topic/kiosk-gallery/{siteId}` ngay nếu đã kết nối."""
        resolved_site = int(site_id)
        if resolved_site <= 0:
            raise ValueError(f"site_id must be positive, got {site_id}")
        self.site_id = resolved_site
        new_topic = self._resolve_topic(self._explicit_topic, self.site_id)
        if new_topic != self.topic:
            self.topic = new_topic
            if self._conn is not None and self._is_connected and self.topic:
                self._subscribe_active_topic(self._conn)

    def _subscribe_active_topic(self, conn: Any) -> None:
        """Đăng ký topic hiện hành (hủy topic cũ nếu vừa đổi `siteId`)."""
        if not self.topic or "{siteId}" in self.topic:
            return
        if self._subscribed_topic and self._subscribed_topic != self.topic:
            try:
                conn.unsubscribe(id=1)
            except Exception as exc:
                logger.debug("Lỗi hủy subscribe topic cũ %s: %s", self._subscribed_topic, exc)
        conn.subscribe(destination=self.topic, id=1, ack="auto")
        self._subscribed_topic = self.topic
        logger.info("Đã đăng ký STOMP topic: %s", self.topic)

    def _emit_gallery_callbacks(
        self, action: str, user_id: int, site_id: int, watermark: int
    ) -> None:
        """Phát tín hiệu và gọi callback cho sự kiện Gallery."""
        self.gallery_event_received.emit(action, user_id, site_id, watermark)
        if self._on_gallery_event is not None:
            try:
                self._on_gallery_event(action, user_id, site_id, watermark)
            except Exception as exc:
                logger.warning("Lỗi callback on_gallery_event: %s", exc)

    def _emit_pin_verifier_callbacks(
        self, action: str, user_id: int, site_id: int, watermark: int
    ) -> None:
        """Phát tín hiệu và gọi callback cho sự kiện PIN verifier."""
        self.pin_verifier_event.emit(action, user_id, site_id, watermark)
        if self._on_pin_verifier_event is not None:
            try:
                self._on_pin_verifier_event(action, user_id, site_id, watermark)
            except Exception as exc:
                logger.warning("Lỗi callback on_pin_verifier_event: %s", exc)

    def process_event(self, data: dict[str, Any]) -> bool:
        """Xử lý trực tiếp một sự kiện `GalleryUpdateEvent` theo `stomp-websocket.yaml`."""
        if not isinstance(data, dict):
            return False

        action = str(data.get("action") or "").strip().upper()
        raw_uid = data.get("userId") if data.get("userId") is not None else data.get("employeeId")
        if not action or raw_uid is None:
            logger.warning("Nhận bản tin STOMP không hợp lệ: %s", data)
            return False

        user_id = int(raw_uid)
        raw_site = data.get("siteId")
        event_site_id = int(raw_site) if raw_site is not None else (self.site_id or 0)

        if self.site_id is not None and raw_site is not None and event_site_id != self.site_id:
            logger.warning(
                "Bỏ qua sự kiện STOMP sai phân vùng Site (expected=%d, got=%d, action=%s)",
                self.site_id,
                event_site_id,
                action,
            )
            return False

        raw_wm = data.get("watermark")
        watermark = int(raw_wm) if raw_wm is not None else 0
        if raw_wm is not None and self._last_watermark > 0 and watermark <= self._last_watermark:
            logger.debug(
                "Bỏ qua sự kiện STOMP watermark cũ/trùng (watermark=%d <= last=%d)",
                watermark,
                self._last_watermark,
            )
            return False

        if action in ("UPSERT_VECTOR", "ADD_VECTOR"):
            meta = {
                "name": data.get("fullName", ""),
                "code": data.get("employeeCode", f"NV-{user_id}"),
                "dept": data.get("department", ""),
            }

            templates = data.get("templates")
            if templates and isinstance(templates, list):
                valid_templates = []
                for tmpl in templates:
                    if not isinstance(tmpl, dict):
                        continue
                    raw_vec = (
                        tmpl.get("vector")
                        if tmpl.get("vector") is not None
                        else tmpl.get("vector512")
                    )
                    if raw_vec is None:
                        continue
                    arr = np.asarray(raw_vec, dtype=np.float32).flatten()
                    if arr.shape[0] != 512:
                        continue
                    valid_templates.append(
                        {
                            "poseType": str(
                                tmpl.get("poseType") or tmpl.get("pose_type") or "FRONTAL"
                            ).upper(),
                            "vector": arr.tolist(),
                            "vector512": arr.tolist(),
                        }
                    )

                if not valid_templates:
                    logger.warning(
                        "%s thiếu vector 512D hợp lệ trong templates cho userId=%d",
                        action,
                        user_id,
                    )
                    return False

                if self.gallery_matcher is not None:
                    self.gallery_matcher.add_or_update_employee(
                        user_id, valid_templates, metadata=meta
                    )
                if raw_wm is not None:
                    self._last_watermark = max(self._last_watermark, watermark)
                self.gallery_updated.emit(action, user_id)
                self._emit_gallery_callbacks(action, user_id, event_site_id, watermark)
                return True

            raw_vec = (
                data.get("vector") if data.get("vector") is not None else data.get("vector512")
            )
            if not raw_vec:
                logger.warning(
                    "%s thiếu trường templates hoặc vector cho userId=%d", action, user_id
                )
                return False

            vec = np.asarray(raw_vec, dtype=np.float32).flatten()
            if vec.shape[0] != 512:
                logger.warning("Vector không đúng 512D (%dD) cho userId=%d", vec.shape[0], user_id)
                return False

            pose = str(data.get("poseType") or data.get("pose_type") or "FRONTAL").upper()
            if self.gallery_matcher is not None:
                self.gallery_matcher.add_or_update(user_id, vec, pose_type=pose, metadata=meta)
            if raw_wm is not None:
                self._last_watermark = max(self._last_watermark, watermark)
            self.gallery_updated.emit(action, user_id)
            self._emit_gallery_callbacks(action, user_id, event_site_id, watermark)
            return True

        if action == "DELETE_VECTOR":
            if self.gallery_matcher is not None:
                self.gallery_matcher.remove(user_id)
            if raw_wm is not None:
                self._last_watermark = max(self._last_watermark, watermark)
            self.gallery_updated.emit("DELETE_VECTOR", user_id)
            self._emit_gallery_callbacks("DELETE_VECTOR", user_id, event_site_id, watermark)
            return True

        if action == "PIN_VERIFIER_INVALIDATED":
            if self.sqlite_manager is not None and hasattr(
                self.sqlite_manager, "invalidate_pin_verifier"
            ):
                try:
                    self.sqlite_manager.invalidate_pin_verifier(user_id)
                except Exception as exc:
                    logger.warning("Lỗi xóa PIN verifier user_id=%d: %s", user_id, exc)
            if raw_wm is not None:
                self._last_watermark = max(self._last_watermark, watermark)
            self._emit_pin_verifier_callbacks(action, user_id, event_site_id, watermark)
            self._emit_gallery_callbacks(action, user_id, event_site_id, watermark)
            return True

        if action == "PIN_VERIFIER_SYNC_REQUIRED":
            if raw_wm is not None:
                self._last_watermark = max(self._last_watermark, watermark)
            self._emit_pin_verifier_callbacks(action, user_id, event_site_id, watermark)
            self._emit_gallery_callbacks(action, user_id, event_site_id, watermark)
            return True

        logger.warning("Bỏ qua hành động STOMP không hỗ trợ: %s", action)
        return False

    def process_error_frame(
        self,
        frame_or_body: Any,
        headers: dict[str, Any] | None = None,
    ) -> tuple[str, str]:
        """Phân tích khung STOMP `ERROR` (`StompErrorPayload`) và dừng reconnect khi bị thu hồi."""
        if isinstance(frame_or_body, dict):
            payload = frame_or_body
            hdrs = headers or {}
        elif isinstance(frame_or_body, str):
            hdrs = headers or {}
            try:
                parsed = json.loads(frame_or_body) if frame_or_body.strip() else {}
                payload = parsed if isinstance(parsed, dict) else {}
            except Exception:
                payload = {"description": frame_or_body}
        else:
            body_text = str(getattr(frame_or_body, "body", "") or "")
            hdrs = dict(getattr(frame_or_body, "headers", None) or headers or {})
            try:
                parsed = json.loads(body_text) if body_text.strip() else {}
                payload = parsed if isinstance(parsed, dict) else {}
            except Exception:
                payload = {"description": body_text}

        code = str(payload.get("code") or hdrs.get("code") or "STOMP_ERROR").strip().upper()
        description = str(
            payload.get("description") or hdrs.get("message") or payload.get("detail") or code
        ).strip()

        logger.error("Nhận khung STOMP ERROR [%s]: %s", code, description)
        self.stomp_error_received.emit(code, description)
        if self._on_error is not None:
            try:
                self._on_error(code, description)
            except Exception as exc:
                logger.warning("Lỗi callback on_error: %s", exc)

        if code in REVOCATION_ERROR_CODES:
            self._revoked = True
            self._revocation_code = code
            self._revocation_reason = description
            self._is_running = False
            self._disconnect_stomp()
            self._update_status(False, f"{code}: {description}")
            self.unauthorized_error.emit(code, description)

        return code, description

    def _connect_stomp(self) -> bool:
        """Khởi tạo kết nối STOMP 1.2 qua WebSocket (`stomp.WSConnection`) tới `/ws`."""
        self._disconnect_stomp()
        try:
            import stomp

            parsed = urlparse(self.ws_url)
            scheme = (parsed.scheme or "ws").lower()
            host = parsed.hostname or "localhost"
            is_tls = scheme in ("wss", "stomp+ssl", "ssl", "https")
            port = parsed.port or (443 if is_tls else 8080)
            is_local = host.lower() in ("localhost", "127.0.0.1", "::1")

            if settings.is_production and not is_local and not is_tls:
                raise ValueError(
                    f"SECURITY ERROR: Non-local STOMP connection in production requires TLS (wss://), got '{self.ws_url}'"
                )

            ws_path = parsed.path or "/ws"
            if parsed.query:
                ws_path = f"{ws_path}?{parsed.query}"

            ws_headers = {
                "X-Kiosk-Id": self.kiosk_id,
                "X-Kiosk-Secret": self.secret_token,
            }

            conn = stomp.WSConnection(
                [(host, port)],
                heartbeats=(10000, 10000),
                ws_path=ws_path,
                header=ws_headers,
            )
            if is_tls:
                conn.set_ssl(for_hosts=[(host, port)])

            class StompMsgListener(stomp.ConnectionListener):
                def __init__(self, worker_ref: KioskStompWorker) -> None:
                    self.worker = worker_ref

                def on_message(self, frame: object) -> None:
                    try:
                        body_text = getattr(frame, "body", "")
                        body_data = json.loads(body_text)
                        self.worker.process_event(body_data)
                    except Exception as exc:
                        logger.error("Lỗi phân tích cú pháp bản tin STOMP: %s", exc)

                def on_error(self, frame: object) -> None:
                    self.worker.process_error_frame(frame)

                def on_disconnected(self) -> None:
                    self.worker._disconnect_stomp()
                    if self.worker._revoked:
                        return
                    self.worker._update_status(False, "Mất kết nối tới STOMP Broker")

            conn.set_listener("kiosk_listener", StompMsgListener(self))
            conn.connect(
                wait=True,
                timeout=3.0,
                headers={
                    "X-Kiosk-Id": self.kiosk_id,
                    "X-Kiosk-Secret": self.secret_token,
                },
            )
            self._conn = conn
            if self.topic:
                self._subscribe_active_topic(conn)

            self._update_status(True, f"Đã kết nối STOMP ({self.topic or 'chờ siteId'})")
            return True
        except Exception as exc:
            self._update_status(False, f"Lỗi kết nối STOMP: {exc}")
            return False

    def _update_status(self, is_connected: bool, message: str) -> None:
        """Cập nhật trạng thái và phát tín hiệu."""
        if self._is_connected != is_connected:
            self._is_connected = is_connected
            self.connection_status_changed.emit(is_connected, message)
            logger.info("Trạng thái STOMP: connected=%s (%s)", is_connected, message)

    def calculate_reconnect_delay(self, attempt: int) -> float:
        """Tính toán thời gian chờ kết nối lại STOMP theo hàm mũ kèm jitter ngẫu nhiên."""
        base = min(2 ** min(attempt, 5), 30.0)
        return float(base * random.uniform(0.8, 1.2))

    def run(self) -> None:
        """Vòng lặp thực thi của QThread duy trì kết nối với Exponential Backoff (dừng khi thu hồi)."""
        if self._revoked:
            logger.warning(
                "KioskStompWorker không khởi động lại do đang ở trạng thái thu hồi (%s).",
                self._revocation_code,
            )
            return

        self._is_running = True
        logger.info("KioskStompWorker bắt đầu chạy [topic=%s]", self.topic or "<pending-siteId>")

        attempt = 0
        while self._is_running and not self._revoked:
            if not self._is_connected:
                success = self._connect_stomp()
                if self._revoked:
                    break
                if success:
                    attempt = 0
                else:
                    attempt += 1
                    delay = self.calculate_reconnect_delay(attempt)
                    logger.debug("Thử kết nối lại STOMP sau %.1fs (lần thứ %d)...", delay, attempt)
                    for _ in range(int(delay * 10)):
                        if not self._is_running or self._revoked:
                            break
                        self.msleep(100)
            else:
                self.msleep(1000)

        self._disconnect_stomp()
        logger.info("KioskStompWorker đã dừng an toàn.")

    def _disconnect_stomp(self) -> None:
        """Ngắt kết nối STOMP an toàn."""
        if self._conn is not None:
            try:
                self._conn.disconnect()
            except Exception as exc:
                logger.debug("Lỗi khi ngắt kết nối STOMP: %s", exc)
            self._conn = None
        self._subscribed_topic = None
        self._is_connected = False

    def stop(self) -> None:
        """Dừng luồng nền an toàn."""
        self._is_running = False
        self._disconnect_stomp()
        self.wait(3000)
