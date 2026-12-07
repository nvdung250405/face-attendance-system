"""Luồng nền OfflineSyncWorker đồng bộ lô ngoại tuyến, đối soát 20m, Ping 60s & TTL Guard.

# Implements: FR-04, FR-05, FR-07, FR-20 | Ref: ADR-0002, ADR-0004, ADR-0005
"""

from __future__ import annotations

import email.utils
import random
import time
import uuid
from collections.abc import Callable
from datetime import UTC, datetime
from typing import Any

import httpx
from PySide6.QtCore import QObject, QThread, Signal

from config.logger import get_logger
from config.settings import settings, validate_https_backend_url
from core.offline.sqlite_manager import SQLiteQueueManager
from network.http_client import (
    KioskHttpClient,
    KioskNetworkError,
    KioskUnauthorizedError,
    parse_problem_detail,
    parse_sync_batch_response,
)

logger = get_logger("sync_worker")


def _parse_iso_epoch(raw_ts: str | None) -> float | None:
    """Chuyển chuỗi ISO-8601 sang epoch UTC giây."""
    if not raw_ts or not str(raw_ts).strip():
        return None
    normalized = str(raw_ts).strip()
    if normalized.endswith("Z"):
        normalized = normalized[:-1] + "+00:00"
    try:
        dt = datetime.fromisoformat(normalized)
    except ValueError:
        return None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=UTC)
    return dt.timestamp()


class OfflineSyncWorker(QThread):
    """Worker QThread định kỳ quét SQLite WAL, ping 60s, đối soát 20m và kiểm tra Offline Cache TTL."""

    # Tín hiệu thông báo tiến độ đồng bộ: (số bản ghi vừa đồng bộ, số bản ghi còn tồn đọng)
    sync_progress = Signal(int, int)

    # Tín hiệu thay đổi trạng thái kết nối mạng: (is_online, thông điệp chi tiết)
    network_status_changed = Signal(bool, str)

    # Tín hiệu khi backend trả về 401/403 KIOSK_UNAUTHORIZED: (code, detail)
    unauthorized_detected = Signal(str, str)

    # Tín hiệu khi hết hạn Offline Cache TTL hoặc phát hiện tua ngược đồng hồ: (reason_code)
    offline_cache_expired = Signal(str)

    # Tín hiệu sau mỗi chu kỳ đối soát 20m thành công: (summary dict)
    reconcile_completed = Signal(dict)

    def __init__(
        self,
        queue_manager: SQLiteQueueManager | None = None,
        backend_url: str | None = None,
        kiosk_id: str | None = None,
        secret_token: str | None = None,
        interval_seconds: float | None = None,
        batch_size: int | None = None,
        ping_interval_seconds: float = 60.0,
        reconcile_interval_seconds: float = 1200.0,
        app_version: str = "1.0.0",
        client: httpx.Client | None = None,
        http_client: KioskHttpClient | None = None,
        gallery_matcher: Any | None = None,
        clock: Callable[[], float] | None = None,
        monotonic_fn: Callable[[], float] | None = None,
        on_unauthorized: Callable[[str, str], None] | None = None,
        on_cache_expired: Callable[[str], None] | None = None,
        parent: QObject | None = None,
    ) -> None:
        """Khởi tạo OfflineSyncWorker với tùy chọn tiêm `clock` và `monotonic_fn`."""
        super().__init__(parent)
        self.queue_manager: SQLiteQueueManager = queue_manager or SQLiteQueueManager()
        self.backend_url: str = (backend_url or settings.backend_url).rstrip("/")
        validate_https_backend_url(self.backend_url, settings.is_production)
        self.kiosk_id: str = kiosk_id or settings.kiosk_id
        self.secret_token: str = secret_token or settings.kiosk_secret_token
        self.interval_seconds: float = (
            interval_seconds
            if interval_seconds is not None
            else float(settings.sync_interval_seconds)
        )
        self.batch_size: int = batch_size or settings.sync_batch_size
        self.ping_interval_seconds: float = max(0.0, float(ping_interval_seconds))
        self.reconcile_interval_seconds: float = max(1.0, float(reconcile_interval_seconds))
        self.app_version: str = app_version

        self._clock_fn = clock
        self._monotonic_fn = monotonic_fn
        self._on_unauthorized = on_unauthorized
        self._on_cache_expired = on_cache_expired
        self.gallery_matcher = gallery_matcher

        self._last_ping_time: float | None = None
        self._last_reconcile_time: float | None = None
        self._last_cleanup_time: float = 0.0
        self._cleanup_interval_seconds: float = 86400.0  # 24 giờ một lần
        self._fail_count: int = 0
        self.clock_drift_offset: float = 0.0

        self._custom_client = client
        self._internal_client: httpx.Client | None = None
        self._http_client: KioskHttpClient = http_client or KioskHttpClient(
            base_url=self.backend_url,
            kiosk_id=self.kiosk_id,
            secret_token=self.secret_token,
            client=client,
            clock=self._now_epoch,
            monotonic_fn=self._now_monotonic,
        )

        self._running: bool = False
        self._is_online: bool | None = None
        self._is_unauthorized: bool = False
        self._offline_cache_expired: bool = False

    def _now_epoch(self) -> float:
        """Lấy UTC epoch hiện tại thông qua `clock` tiêm vào (hoặc `time.time()`)."""
        if self._clock_fn is not None:
            return float(self._clock_fn())
        return float(time.time())

    def _now_monotonic(self) -> float:
        """Lấy monotonic clock thông qua `monotonic_fn` tiêm vào (hoặc `time.monotonic()`)."""
        if self._monotonic_fn is not None:
            return float(self._monotonic_fn())
        return float(time.monotonic())

    @property
    def is_unauthorized(self) -> bool:
        """Trả về True nếu trạm Kiosk bị từ chối xác thực (401/403)."""
        return self._is_unauthorized

    @property
    def is_cache_expired(self) -> bool:
        """Trả về True nếu bộ đệm ngoại tuyến đã quá hạn TTL hoặc tụt đồng hồ."""
        return self._offline_cache_expired

    def reset_unauthorized(self) -> None:
        """Đặt lại cờ unauthorized sau khi cập nhật lại secret/trạng thái Kiosk."""
        self._is_unauthorized = False
        self._fail_count = 0

    def _handle_unauthorized(self, code: str, detail: str) -> None:
        """Dừng backoff retries và phát tín hiệu `KIOSK_UNAUTHORIZED` rõ ràng."""
        self._is_unauthorized = True
        self._fail_count = 0
        self._running = False
        logger.error("Dừng đồng bộ do lỗi xác thực Kiosk [%s]: %s", code, detail)
        self.unauthorized_detected.emit(code, detail)
        if self._on_unauthorized is not None:
            try:
                self._on_unauthorized(code, detail)
            except Exception as exc:
                logger.warning("Lỗi callback on_unauthorized: %s", exc)

    def _handle_cache_expired(self, reason: str) -> None:
        """Xóa RAM Gallery và phát tín hiệu `OFFLINE_CACHE_EXPIRED` / `CLOCK_ROLLBACK`."""
        self._offline_cache_expired = True
        if self.gallery_matcher is not None:
            try:
                self.gallery_matcher.load_gallery([])
            except Exception as exc:
                logger.warning("Lỗi xóa RAM gallery khi hết hạn TTL: %s", exc)
        logger.warning("Vô hiệu hóa bộ đệm ngoại tuyến (%s)", reason)
        self.offline_cache_expired.emit(reason)
        if self._on_cache_expired is not None:
            try:
                self._on_cache_expired(reason)
            except Exception as exc:
                logger.warning("Lỗi callback on_cache_expired: %s", exc)

    def _get_client(self) -> httpx.Client:
        """Lấy hoặc tạo HTTP client phục vụ gửi request mạng."""
        if self._custom_client is not None:
            return self._custom_client
        if self._internal_client is None or self._internal_client.is_closed:
            self._internal_client = httpx.Client(
                timeout=10.0,
                headers={
                    "X-Kiosk-Secret": self.secret_token,
                    "X-Kiosk-Id": self.kiosk_id,
                    "Content-Type": "application/json",
                },
            )
        return self._internal_client

    @property
    def fail_count(self) -> int:
        """Số lần đồng bộ thất bại liên tiếp."""
        return self._fail_count

    def calculate_backoff_delay(self, fail_count: int | None = None) -> float:
        """Tính toán thời gian chờ theo hàm mũ kèm jitter ngẫu nhiên khi đồng bộ thất bại."""
        fc = self._fail_count if fail_count is None else fail_count
        base = min(self.interval_seconds * (2 ** min(fc, 5)), 60.0)
        return float(base * random.uniform(0.8, 1.2))

    def cleanup_old_punches(self, retention_days: int = 20) -> int:
        """Dọn dẹp các bản ghi đã đồng bộ quá hạn lưu trữ 20 ngày (Nghị định 356/2025/NĐ-CP)."""
        if hasattr(self.queue_manager, "cleanup_synced_punches"):
            try:
                return self.queue_manager.cleanup_synced_punches(retention_days=retention_days)
            except Exception as exc:
                logger.debug("Lỗi khi dọn dẹp bản ghi điểm danh cũ: %s", exc)
        return 0

    def _check_clock_drift(self, response: httpx.Response) -> None:
        """Phân tích HTTP Date header để cảnh báo độ lệch đồng hồ (clock drift)."""
        date_header = response.headers.get("Date") if hasattr(response, "headers") else None
        if not date_header:
            return
        try:
            server_time = email.utils.parsedate_to_datetime(date_header)
            if server_time.tzinfo is None:
                server_time = server_time.replace(tzinfo=UTC)
            local_time = datetime.fromtimestamp(self._now_epoch(), tz=UTC)
            drift = (local_time - server_time).total_seconds()
            self.clock_drift_offset = drift
            if hasattr(self.queue_manager, "set_clock_drift_offset"):
                self.queue_manager.set_clock_drift_offset(drift)
            if abs(drift) > 5.0:
                logger.warning(
                    "CẢNH BÁO: Lệch đồng hồ Kiosk và Server vượt ngưỡng 5.0s (độ lệch: %.2fs). "
                    "Kiosk UTC: %s, Server UTC: %s",
                    drift,
                    local_time.isoformat(),
                    server_time.isoformat(),
                )
        except Exception as exc:
            logger.debug("Lỗi phân tích cú pháp HTTP Date header: %s", exc)

    def _sync_drift_from_http_client(self) -> None:
        """Đồng bộ độ lệch đồng hồ từ `KioskHttpClient` sang worker và `SQLiteQueueManager`."""
        self.clock_drift_offset = float(self._http_client.clock_drift_offset)
        if hasattr(self.queue_manager, "set_clock_drift_offset"):
            self.queue_manager.set_clock_drift_offset(self.clock_drift_offset)

    def _close_client(self) -> None:
        """Đóng kết nối client nội bộ nếu có."""
        self._http_client.close()
        if self._internal_client is not None and not self._internal_client.is_closed:
            try:
                self._internal_client.close()
            except Exception as exc:
                logger.debug("Lỗi khi đóng client HTTP nội bộ: %s", exc)
            self._internal_client = None

    def check_offline_cache_policy(self) -> tuple[bool, str | None]:
        """Cập nhật `last_seen_utc_epoch` và kiểm tra tua ngược đồng hồ + Offline Cache TTL."""
        now_epoch = int(self._now_epoch())
        if hasattr(self.queue_manager, "advance_last_seen_utc"):
            clock_ok = self.queue_manager.advance_last_seen_utc(now_epoch)
            if not clock_ok:
                self._handle_cache_expired("CLOCK_ROLLBACK")
                return False, "CLOCK_ROLLBACK"

        if hasattr(self.queue_manager, "get_last_sync_at"):
            last_sync_iso = self.queue_manager.get_last_sync_at()
            last_sync_epoch = _parse_iso_epoch(last_sync_iso)
            if last_sync_epoch is not None:
                ttl_hours = (
                    self.queue_manager.get_offline_cache_ttl_hours()
                    if hasattr(self.queue_manager, "get_offline_cache_ttl_hours")
                    else settings.offline_cache_ttl_hours
                )
                if (now_epoch - last_sync_epoch) > (ttl_hours * 3600):
                    self._handle_cache_expired("OFFLINE_CACHE_EXPIRED")
                    return False, "OFFLINE_CACHE_EXPIRED"

        return True, None

    def send_ping(self) -> dict[str, Any]:
        """Gửi `POST /api/v1/kiosk/ping` và áp dụng `KioskPingResponse` vào SQLite WAL."""
        dlq_count = (
            self.queue_manager.get_dlq_count()
            if hasattr(self.queue_manager, "get_dlq_count")
            else 0
        )
        cursor = (
            self.queue_manager.get_dlq_resolution_cursor()
            if hasattr(self.queue_manager, "get_dlq_resolution_cursor")
            else None
        )
        skew_ms = int(round(self.clock_drift_offset * 1000.0))

        resp = self._http_client.ping(
            app_version=self.app_version,
            dlq_count=dlq_count,
            clock_skew_ms=skew_ms,
            dlq_resolution_cursor=cursor,
        )
        self._sync_drift_from_http_client()

        ttl = resp.get("offlineCacheTtlHours")
        if ttl is not None and hasattr(self.queue_manager, "set_offline_cache_ttl_hours"):
            self.queue_manager.set_offline_cache_ttl_hours(int(ttl))

        resolved_ids = resp.get("resolvedLocalIds") or []
        if resolved_ids and hasattr(self.queue_manager, "resolve_dlq_records"):
            self.queue_manager.resolve_dlq_records(resolved_ids)

        next_cursor = resp.get("nextDlqCursor")
        if next_cursor is not None and hasattr(self.queue_manager, "set_dlq_resolution_cursor"):
            self.queue_manager.set_dlq_resolution_cursor(str(next_cursor))

        return resp

    def check_health(self) -> bool:
        """Kiểm tra độ sẵn sàng kết nối qua `/kiosk/ping` (mỗi 60s) và `/kiosk/health`."""
        now = self._now_monotonic()
        should_ping = (
            self._last_ping_time is None
            or (now - self._last_ping_time) >= self.ping_interval_seconds
        )
        if should_ping:
            try:
                self.send_ping()
                self._last_ping_time = now
                self._update_network_status(
                    True, f"Máy chủ hoạt động bình thường ({self.backend_url}/kiosk/ping)"
                )
                return True
            except KioskUnauthorizedError as exc:
                self._handle_unauthorized(exc.code, str(exc))
                return False
            except KioskNetworkError as exc:
                logger.debug("Ping kiểm tra máy chủ thất bại: %s", exc)

        health_url = f"{self.backend_url}/kiosk/health"
        try:
            self._http_client.health()
            self._sync_drift_from_http_client()
            self._update_network_status(True, f"Máy chủ hoạt động bình thường ({health_url})")
            return True
        except KioskUnauthorizedError as exc:
            self._handle_unauthorized(exc.code, str(exc))
            return False
        except KioskNetworkError as exc:
            logger.debug("Kiểm tra /kiosk/health thất bại: %s", exc)

        self._last_ping_time = None
        self._update_network_status(False, "Không thể kết nối đến máy chủ backend")
        return False

    def reconcile(self) -> bool:
        """Đối soát toàn phần mỗi 20 phút: `gallery` + `pin-verifiers` + `dlq-resolutions`."""
        try:
            gallery_resp = self._http_client.fetch_gallery()
            self._sync_drift_from_http_client()

            site_id = gallery_resp.get("siteId")
            if site_id is not None and hasattr(self.queue_manager, "set_site_id"):
                self.queue_manager.set_site_id(int(site_id))

            gallery_wm = int(gallery_resp.get("watermark") or 0)
            current_wm = (
                self.queue_manager.get_watermark()
                if hasattr(self.queue_manager, "get_watermark")
                else 0
            )
            if hasattr(self.queue_manager, "set_watermark"):
                self.queue_manager.set_watermark(max(current_wm, gallery_wm))

            ttl_hours = gallery_resp.get("offlineCacheTtlHours")
            if ttl_hours is not None and hasattr(self.queue_manager, "set_offline_cache_ttl_hours"):
                self.queue_manager.set_offline_cache_ttl_hours(int(ttl_hours))

            if self.gallery_matcher is not None:
                min_seq = (
                    self.gallery_matcher.begin_reconcile()
                    if hasattr(self.gallery_matcher, "begin_reconcile")
                    else None
                )
                mapped_records = []
                for tmpl in gallery_resp.get("templates") or []:
                    uid = int(tmpl.get("userId") or 0)
                    mapped_records.append(
                        {
                            "userId": uid,
                            "employeeId": uid,
                            "employeeCode": tmpl.get("employeeCode", f"NV-{uid}"),
                            "fullName": tmpl.get("fullName", ""),
                            "poseType": tmpl.get("poseType", "FRONTAL"),
                            "vector": tmpl.get("vector") or [],
                            "vector512": tmpl.get("vector") or [],
                        }
                    )
                self.gallery_matcher.load_gallery(
                    mapped_records,
                    version=gallery_wm or None,
                    min_revocation_seq=min_seq,
                )

            pin_resp = self._http_client.fetch_pin_verifiers()
            verifiers = pin_resp.get("verifiers") or []
            if hasattr(self.queue_manager, "upsert_pin_verifiers"):
                self.queue_manager.upsert_pin_verifiers(verifiers, replace_all=True)

            pin_wm = int(pin_resp.get("watermark") or 0)
            if hasattr(self.queue_manager, "get_watermark") and hasattr(
                self.queue_manager, "set_watermark"
            ):
                self.queue_manager.set_watermark(max(self.queue_manager.get_watermark(), pin_wm))

            pin_ttl = pin_resp.get("offlineCacheTtlHours")
            if pin_ttl is not None and hasattr(self.queue_manager, "set_offline_cache_ttl_hours"):
                self.queue_manager.set_offline_cache_ttl_hours(int(pin_ttl))

            cursor = (
                self.queue_manager.get_dlq_resolution_cursor()
                if hasattr(self.queue_manager, "get_dlq_resolution_cursor")
                else None
            )
            dlq_resp = self._http_client.fetch_dlq_resolutions(since=cursor)
            resolved_ids = dlq_resp.get("resolvedLocalIds") or []
            if resolved_ids and hasattr(self.queue_manager, "resolve_dlq_records"):
                self.queue_manager.resolve_dlq_records(resolved_ids)

            next_cursor = dlq_resp.get("nextDlqCursor") or dlq_resp.get("nextCursor")
            if next_cursor is not None and hasattr(self.queue_manager, "set_dlq_resolution_cursor"):
                self.queue_manager.set_dlq_resolution_cursor(str(next_cursor))

            if hasattr(self.queue_manager, "set_last_sync_at"):
                now_iso = datetime.fromtimestamp(self._now_epoch(), tz=UTC).isoformat()
                self.queue_manager.set_last_sync_at(now_iso)

            self._offline_cache_expired = False
            self._last_reconcile_time = self._now_monotonic()
            self._update_network_status(True, "Đối soát dữ liệu trạm Kiosk thành công")
            self.reconcile_completed.emit(
                {
                    "siteId": site_id,
                    "watermark": max(gallery_wm, pin_wm),
                    "templateCount": len(gallery_resp.get("templates") or []),
                    "verifierCount": len(verifiers),
                    "resolvedDlqCount": len(resolved_ids),
                }
            )
            return True
        except KioskUnauthorizedError as exc:
            self._handle_unauthorized(exc.code, str(exc))
            return False
        except KioskNetworkError as exc:
            logger.warning("Đối soát định kỳ thất bại: %s", exc)
            self._update_network_status(False, str(exc))
            return False

    def _update_network_status(self, is_online: bool, message: str) -> None:
        """Cập nhật và phát tín hiệu thay đổi trạng thái mạng khi có biến động."""
        if self._is_online != is_online:
            self._is_online = is_online
            self.network_status_changed.emit(is_online, message)
            logger.info("Trạng thái mạng Kiosk thay đổi: online=%s (%s)", is_online, message)

    def _apply_failed_dlq_items(
        self,
        failed_records: list[dict[str, str]],
        fallback_reason: str = "REJECTED_BY_BACKEND",
    ) -> None:
        """Chuyển các bản ghi bị từ chối vĩnh viễn sang `FAILED_DLQ` kèm lý do chi tiết."""
        if not failed_records:
            return
        if hasattr(self.queue_manager, "mark_as_failed_dlq"):
            for entry in failed_records:
                rec_id = entry.get("localRecordId")
                if not rec_id:
                    continue
                reason = entry.get("reason") or entry.get("failureDetail") or fallback_reason
                self.queue_manager.mark_as_failed_dlq([rec_id], error_reason=str(reason))
        else:
            ids = [entry["localRecordId"] for entry in failed_records if entry.get("localRecordId")]
            if ids:
                self.queue_manager.mark_as_synced(ids)

    def sync_batch(self, punches: list[dict[str, Any]]) -> bool:
        """Gửi một lô bản ghi điểm danh ngoại tuyến lên `/api/v1/kiosk/sync-batch`."""
        if not punches:
            return True

        url = f"{self.backend_url}/kiosk/sync-batch"
        records_payload = []
        default_iso_now = datetime.fromtimestamp(self._now_epoch(), tz=UTC).isoformat()

        for p in punches:
            raw_time = p.get("punch_timestamp") or p.get("punchTimestamp") or p.get("punch_time")
            if isinstance(raw_time, str) and not raw_time.endswith("Z") and "+" not in raw_time:
                try:
                    dt = datetime.fromisoformat(raw_time).astimezone()
                    iso_time = dt.isoformat()
                except Exception as exc:
                    logger.debug("Lỗi phân tích iso_time (%s): %s", raw_time, exc)
                    iso_time = default_iso_now
            elif isinstance(raw_time, datetime):
                iso_time = raw_time.isoformat()
            else:
                iso_time = str(raw_time) if raw_time else default_iso_now

            raw_source = str(
                p.get("capture_source")
                or p.get("captureSource")
                or p.get("verification_method")
                or p.get("verificationMethod")
                or "KIOSK_FACE"
            ).upper()
            capture_source = (
                "KIOSK_PIN"
                if raw_source in ("KIOSK_PIN", "VERIFICATION_PIN", "PIN")
                else "KIOSK_FACE"
            )

            raw_skew = (
                p.get("clock_skew_ms")
                if p.get("clock_skew_ms") is not None
                else p.get("clockSkewMs")
            )
            if raw_skew is not None and int(raw_skew) != 0:
                skew_ms = int(raw_skew)
            else:
                drift = float(p.get("clock_drift_offset", 0.0) or self.clock_drift_offset or 0.0)
                skew_ms = int(round(drift * 1000.0))

            uid = (
                p.get("user_id")
                if p.get("user_id") is not None
                else p.get("userId")
                if p.get("userId") is not None
                else p.get("employee_id")
                if p.get("employee_id") is not None
                else p.get("employeeId")
            )
            local_rec_id = (
                p.get("local_record_id")
                or p.get("localRecordId")
                or p.get("id")
                or p.get("localQueueId")
            )
            idem_key = str(p.get("idempotency_key") or p.get("idempotencyKey") or uuid.uuid4())

            rec = {
                "localRecordId": str(local_rec_id if local_rec_id is not None else ""),
                "idempotencyKey": idem_key,
                "userId": int(uid) if uid is not None else 0,
                "punchTimestamp": iso_time,
                "captureSource": capture_source,
                "siteTimezone": str(
                    p.get("site_timezone") or p.get("siteTimezone") or "Asia/Ho_Chi_Minh"
                ),
                "offlinePinVerified": bool(
                    p.get("offline_pin_verified")
                    if "offline_pin_verified" in p
                    else p.get("offlinePinVerified", False)
                ),
                "verifierPinUpdatedAt": p.get("verifier_pin_updated_at")
                or p.get("verifierPinUpdatedAt"),
                "clockSkewMs": skew_ms,
            }
            records_payload.append(rec)

        if len(records_payload) == 1:
            batch_idempotency_key = records_payload[0]["idempotencyKey"]
        else:
            joined_keys = ",".join(r["idempotencyKey"] for r in records_payload)
            batch_idempotency_key = str(uuid.uuid5(uuid.NAMESPACE_OID, joined_keys))

        payload = {
            "batchCount": len(records_payload),
            "records": records_payload,
        }

        client = self._get_client()
        try:
            response = client.post(
                url,
                json=payload,
                headers={
                    "X-Kiosk-Secret": self.secret_token,
                    "X-Kiosk-Id": self.kiosk_id,
                    "X-Correlation-Id": str(uuid.uuid4()),
                    "Content-Type": "application/json",
                    "Idempotency-Key": batch_idempotency_key,
                },
                timeout=15.0,
            )
            self._check_clock_drift(response)

            all_ids = [
                str(p.get("local_record_id") or p.get("id"))
                for p in punches
                if p.get("local_record_id") is not None or p.get("id") is not None
            ]

            if response.status_code == 200:
                try:
                    body = response.json()
                    if not isinstance(body, dict):
                        body = {}
                except Exception as exc:
                    logger.debug("Phản hồi sync-batch không phải JSON: %s", exc)
                    body = {}

                nested = body.get("data") if isinstance(body.get("data"), dict) else {}
                has_explicit_lists = any(
                    k in body or k in nested
                    for k in ("syncedLocalIds", "failedLocalIds", "failedRecords")
                )
                parsed = parse_sync_batch_response(body)
                synced_ids = parsed["syncedLocalIds"]
                failed_records = parsed["failedRecords"]

                if has_explicit_lists:
                    if synced_ids:
                        self.queue_manager.mark_as_synced(synced_ids)
                    if failed_records:
                        logger.warning(
                            "Backend từ chối vĩnh viễn %d bản ghi; chuyển sang FAILED_DLQ",
                            len(failed_records),
                        )
                        self._apply_failed_dlq_items(failed_records)
                else:
                    self.queue_manager.mark_as_synced(all_ids)

                self._update_network_status(True, "Đồng bộ lô ngoại tuyến thành công")
                logger.info(
                    "Đồng bộ thành công lô %d bản ghi lên backend %s",
                    len(punches),
                    url,
                )
                return True

            if response.status_code == 409:
                try:
                    err_body = response.json()
                    if not isinstance(err_body, dict):
                        err_body = {}
                except Exception:
                    err_body = {}
                problem = parse_problem_detail(response, "HTTP_409")
                parsed = parse_sync_batch_response(err_body)
                synced_ids = parsed["syncedLocalIds"]
                failed_records = parsed["failedRecords"]
                code = problem.code.upper()
                detail = problem.detail

                if synced_ids or failed_records:
                    if synced_ids:
                        self.queue_manager.mark_as_synced(synced_ids)
                    if failed_records:
                        self._apply_failed_dlq_items(failed_records, fallback_reason=detail)
                elif code == "PERIOD_LOCKED" or (
                    code
                    and code not in ("DUPLICATE_PUNCH", "COOLDOWN_ACTIVE", "IDEMPOTENCY_CONFLICT")
                ):
                    if all_ids:
                        if hasattr(self.queue_manager, "mark_as_failed_dlq"):
                            self.queue_manager.mark_as_failed_dlq(all_ids, error_reason=detail)
                        else:
                            self.queue_manager.mark_as_synced(all_ids)
                else:
                    if all_ids:
                        self.queue_manager.mark_as_synced(all_ids)

                self._update_network_status(True, f"Phản hồi 409 từ máy chủ: {detail}")
                return True

            if response.status_code in (400, 422):
                problem = parse_problem_detail(response, f"HTTP_{response.status_code}")
                if all_ids:
                    if hasattr(self.queue_manager, "mark_as_failed_dlq"):
                        self.queue_manager.mark_as_failed_dlq(all_ids, error_reason=problem.detail)
                    else:
                        self.queue_manager.mark_as_synced(all_ids)
                self._update_network_status(True, "Kết nối máy chủ ổn định")
                logger.warning(
                    "Lô %d bản ghi bị từ chối vĩnh viễn (HTTP %d: %s); chuyển sang FAILED_DLQ",
                    len(punches),
                    response.status_code,
                    problem.detail,
                )
                return True

            if response.status_code in (401, 403):
                problem = parse_problem_detail(
                    response,
                    f"Lỗi xác thực Kiosk (HTTP {response.status_code}): Vui lòng kiểm tra cấu hình Kiosk ID/Secret",
                )
                self._update_network_status(True, problem.detail)
                self._handle_unauthorized(
                    problem.code or "KIOSK_UNAUTHORIZED",
                    problem.detail,
                )
                return False

            msg = f"Máy chủ trả về mã lỗi HTTP {response.status_code}: {response.text}"
            logger.warning(msg)
            if all_ids and hasattr(self.queue_manager, "increment_retry_count"):
                self.queue_manager.increment_retry_count(all_ids, error_reason=msg)
            self._update_network_status(False, msg)
            return False

        except httpx.RequestError as exc:
            all_ids = [
                str(p.get("local_record_id") or p.get("id"))
                for p in punches
                if p.get("local_record_id") is not None or p.get("id") is not None
            ]
            msg = f"Lỗi mạng khi gửi lô đồng bộ: {exc}"
            logger.warning(msg)
            if all_ids and hasattr(self.queue_manager, "increment_retry_count"):
                self.queue_manager.increment_retry_count(all_ids, error_reason=msg)
            self._update_network_status(False, msg)
            return False

    def sync_once(self) -> int:
        """Thực hiện một chu kỳ đồng bộ toàn bộ các lô tồn đọng trong CSDL cục bộ."""
        total_synced = 0
        sync_failed = False

        while True:
            batch = self.queue_manager.get_unsynced_punches(limit=self.batch_size)
            if not batch:
                break

            success = self.sync_batch(batch)
            if not success:
                sync_failed = True
                break

            batch_count = len(batch)
            total_synced += batch_count
            remaining = self.queue_manager.get_unsynced_count()
            self.sync_progress.emit(batch_count, remaining)

        if self._is_unauthorized:
            self._fail_count = 0
        elif sync_failed:
            self._fail_count += 1
        else:
            self._fail_count = 0

        return total_synced

    def run(self) -> None:
        """Vòng lặp thực thi của QThread: TTL/Clock guard, batch sync, ping 60s, reconcile 20m."""
        if self._is_unauthorized:
            logger.warning("OfflineSyncWorker không chạy do đang ở trạng thái KIOSK_UNAUTHORIZED.")
            return

        self._running = True
        logger.info("OfflineSyncWorker bắt đầu chạy (chu kỳ %.1f giây)", self.interval_seconds)

        while self._running and not self._is_unauthorized:
            self.check_offline_cache_policy()

            now_epoch = self._now_epoch()
            if now_epoch - self._last_cleanup_time >= self._cleanup_interval_seconds:
                cleaned = self.cleanup_old_punches(retention_days=20)
                if cleaned > 0:
                    logger.info("Đã dọn dẹp %d bản ghi đã đồng bộ quá hạn 20 ngày", cleaned)
                self._last_cleanup_time = now_epoch

            try:
                unsynced_count = self.queue_manager.get_unsynced_count()
                if unsynced_count > 0:
                    self.sync_once()
                else:
                    healthy = self.check_health()
                    if self._is_unauthorized:
                        break
                    if healthy:
                        self._fail_count = 0
                    else:
                        self._fail_count += 1

                if self._is_unauthorized:
                    break

                mono_now = self._now_monotonic()
                should_reconcile = (
                    self._last_reconcile_time is None
                    or (mono_now - self._last_reconcile_time) >= self.reconcile_interval_seconds
                )
                if should_reconcile and self._is_online is not False:
                    self.reconcile()
            except Exception as exc:
                self._fail_count += 1
                logger.error("Lỗi ngoại lệ trong vòng lặp OfflineSyncWorker: %s", exc)
                self._update_network_status(False, str(exc))

            if self._is_unauthorized or not self._running:
                break

            if self._fail_count > 0:
                delay = self.calculate_backoff_delay(self._fail_count)
                logger.debug(
                    "Đồng bộ lỗi (lần %d), chờ lui hàm mũ: %.2fs",
                    self._fail_count,
                    delay,
                )
            else:
                delay = self.interval_seconds

            sleep_slices = max(1, int(delay * 10))
            for _ in range(sleep_slices):
                if not self._running or self._is_unauthorized:
                    break
                self.msleep(100)

        self._close_client()
        logger.info("OfflineSyncWorker đã dừng an toàn.")

    def stop(self) -> None:
        """Dừng luồng nền một cách an toàn và chờ kết thúc."""
        self._running = False
        self.wait(5000)
        self._close_client()
