"""KioskViewModel: Lớp ViewModel trung gian kết nối lõi AI/Camera với giao diện QML.

# Implements: FR-01, FR-02, FR-03, FR-04, FR-05, FR-07, FR-20 | Ref: UI-19, UI-20, UI-21, UI-22, ADR-0001, ADR-0002, ADR-0004, ADR-0005

Tuân thủ mô hình MVC/MVVM:
- Kế thừa QObject
- Cung cấp @Property kèm Signal notify để QML tự động cập nhật viền oval, thông điệp, banner và kết quả
- Tách rời 100% tính toán AI nặng (InferenceWorker) và I/O SQLite/HTTP (ThreadPoolExecutor) khỏi Qt Main GUI Thread
- Cung cấp @Slot để QML gọi các hành động nghiệp vụ
"""

from __future__ import annotations

import time
import uuid
from collections.abc import Callable
from concurrent.futures import Future, ThreadPoolExecutor
from datetime import UTC, datetime
from typing import Any

import numpy as np
from PySide6.QtCore import Property, QObject, Signal, Slot

from config.logger import get_logger
from config.settings import settings
from core.cooldown.cooldown_tracker import CooldownTracker
from core.offline.sqlite_manager import SQLiteQueueManager
from core.offline.sync_worker import OfflineSyncWorker
from core.vision.face_detector import YuNetFaceDetector
from core.vision.feature_extractor import ArcFaceFeatureExtractor
from core.vision.gallery_matcher import GalleryCacheManager
from core.vision.liveness_gate import MiniFASNetLivenessGate
from network.http_client import (
    KioskConflictError,
    KioskCooldownConflict,
    KioskNetworkError,
    KioskUnauthorizedError,
    KioskValidationError,
)
from presentation.providers.video_image_provider import VideoImageProvider
from presentation.viewmodels.oval_alignment import (
    OvalState,
    evaluate_face_oval_alignment,
)

logger = get_logger("kiosk_view_model")

__all__ = ["KioskViewModel", "OvalState", "evaluate_face_oval_alignment"]


class KioskViewModel(QObject):
    """ViewModel điều phối trạng thái hiển thị và hành động của Kiosk QML View."""

    ovalStateChanged = Signal(str)
    messageChanged = Signal(str)
    isProcessingChanged = Signal(bool)
    pendingSyncCountChanged = Signal(int)
    dlqCountChanged = Signal(int)
    frameReady = Signal()
    openPinDialogRequested = Signal()
    openEnrollmentDialogRequested = Signal()
    lastResultChanged = Signal()
    networkStatusChanged = Signal(bool, str)
    isStandbyChanged = Signal(bool)
    galleryReconcileRequested = Signal()
    siteMetadataChanged = Signal()
    offlineCacheExpiredChanged = Signal(bool, str)
    kioskUnauthorizedChanged = Signal(bool, str)
    kioskRevocationCodeChanged = Signal(str)
    hasOfflinePinVaultChanged = Signal(bool)
    syncingGalleryChanged = Signal(bool)
    cameraStatusChanged = Signal(str)

    _pendingSyncCountFetched = Signal(int)
    _dlqCountFetched = Signal(int)
    _punchFlowCompleted = Signal(dict)
    _offlineVaultCountFetched = Signal(int)

    def __init__(
        self,
        image_provider: VideoImageProvider | None = None,
        detector: YuNetFaceDetector | None = None,
        liveness_gate: MiniFASNetLivenessGate | None = None,
        extractor: ArcFaceFeatureExtractor | None = None,
        gallery_matcher: GalleryCacheManager | None = None,
        cooldown_tracker: CooldownTracker | None = None,
        queue_manager: SQLiteQueueManager | None = None,
        sync_worker: OfflineSyncWorker | None = None,
        stability_threshold: int = 8,
        enrollment_controller: Any = None,
        pin_controller: Any = None,
        is_dev_mode: bool | None = None,
        allow_no_liveness: bool = False,
        demo_mode: bool = False,
        inference_worker: Any = None,
        stomp_worker: Any = None,
        http_client: Any = None,
        clock: Callable[[], float] | None = None,
        monotonic_fn: Callable[[], float] | None = None,
        site_id: int | None = None,
        site_name: str = "",
        organization_name: str = "",
        kiosk_code: str = "",
        station_title: str = "",
        shift_label: str = "",
        site_timezone: str = "Asia/Ho_Chi_Minh",
        parent: QObject | None = None,
    ) -> None:
        """Khởi tạo KioskViewModel."""
        super().__init__(parent)
        self._is_dev_mode: bool = (
            is_dev_mode if is_dev_mode is not None else settings.is_development
        )
        self.allow_no_liveness: bool = allow_no_liveness or demo_mode
        self.image_provider = image_provider
        self.detector = detector
        self.liveness_gate = liveness_gate
        self.extractor = extractor
        self.gallery_matcher = gallery_matcher
        self.cooldown_tracker = cooldown_tracker
        self.queue_manager = queue_manager
        self.sync_worker = sync_worker
        self.http_client = http_client
        self.enrollment_controller = enrollment_controller
        self.pin_controller = pin_controller
        self._clock: Callable[[], float] = clock if clock is not None else time.time
        self._monotonic_fn: Callable[[], float] = (
            monotonic_fn if monotonic_fn is not None else time.monotonic
        )
        self._stability_threshold: int = max(1, stability_threshold)
        self._frame_tick: int = 0

        self._oval_state: str = OvalState.IDLE
        self._message: str = "Vui lòng nhìn vào khung hình để điểm danh"
        self._is_processing: bool = False
        self._pending_sync_count: int = 0
        self._dlq_count: int = 0

        # Metadata trạm/cơ sở động (từ config & server responses)
        self._site_id: int = int(site_id) if site_id is not None else int(settings.site_id or 0)
        self._kiosk_code: str = (kiosk_code or settings.kiosk_id or "KIOSK").strip()
        self._organization_name: str = (organization_name or "").strip() or "FAS Kiosk"
        self._site_name: str = (site_name or "").strip()
        self._station_title: str = (station_title or "").strip()
        self._shift_label: str = (shift_label or "").strip() or "Sẵn sàng chấm công"
        self._site_timezone: str = (site_timezone or "").strip() or "Asia/Ho_Chi_Minh"

        # Kết quả lần điểm danh gần nhất
        self._last_emp_id: int | None = None
        self._last_emp_name: str = ""
        self._last_emp_code: str = ""
        self._last_department: str = ""
        self._last_punch_time: str = ""
        self._last_punch_type: str = ""
        self._last_score: float = 0.0
        self._last_punch_offline_queued: bool = False
        self._last_punch_status_code: str = ""
        self._last_punch_error_code: str = ""
        self._last_punch_type_by_emp: dict[int, str] = {}

        # Trạng thái mạng & bảo mật Kiosk
        self._is_online: bool = True
        self._network_message: str = "Đang kết nối hệ thống"
        self._stomp_connected: bool = False
        self._stomp_worker: Any = None
        self._gallery_loaded: bool = False
        self._offline_cache_expired: bool = False
        self._offline_cache_expired_reason: str = ""
        self._kiosk_unauthorized: bool = False
        self._kiosk_unauthorized_message: str = ""
        self._kiosk_revocation_code: str = ""
        self._has_offline_pin_vault: bool = False
        self._syncing_gallery: bool = False
        self._camera_status: str = "camera_initializing"

        # Khoảng thời gian dừng giữ kết quả thành công/thất bại (Hold duration)
        self._holding_result: bool = False
        self._hold_end_time: float = 0.0

        # Trạng thái Màn hình Chờ Chào mừng (Standby) mặc định khi khởi động
        self._is_standby: bool = True
        self._last_face_time: float = self._monotonic_fn()
        self._standby_timeout: float = 8.0
        self._enrollment_cooldown_until: float = 0.0

        # Executors nền tách biệt SQLite và HTTP khỏi Qt GUI Thread
        self._db_executor = ThreadPoolExecutor(max_workers=1, thread_name_prefix="kiosk-vm-db")
        self._net_executor = ThreadPoolExecutor(max_workers=1, thread_name_prefix="kiosk-vm-net")
        self._pending_db_futures: list[Future[Any]] = []
        self._pendingSyncCountFetched.connect(self._apply_pending_sync_count)
        self._dlqCountFetched.connect(self._apply_dlq_count)
        self._punchFlowCompleted.connect(self._on_punch_flow_completed)
        self._offlineVaultCountFetched.connect(self._on_offline_vault_count_fetched)

        # Gắn kết InferenceWorker nếu được truyền vào
        self._inference_worker: Any = None
        if inference_worker is not None:
            self.set_inference_worker(inference_worker)

        if self.enrollment_controller is not None:
            if hasattr(self.enrollment_controller, "dialogOpenChanged"):

                def _on_enrollment_dialog_open_changed(is_open: bool) -> None:
                    self._last_face_time = self._monotonic_fn()
                    if is_open:
                        self.setStandby(False)
                    if self._inference_worker is not None:
                        self._inference_worker.set_enrollment_active(is_open)
                    if not is_open:
                        cooldown_until = self._clock() + 5.0
                        self._enrollment_cooldown_until = self._monotonic_fn() + 5.0
                        if self._inference_worker is not None:
                            self._inference_worker.set_enrollment_cooldown(cooldown_until)
                        logger.info(
                            "Đã đóng hộp thoại đăng ký -> Kích hoạt Grace Period 5.0s không nhận diện điểm danh"
                        )

                self.enrollment_controller.dialogOpenChanged.connect(
                    _on_enrollment_dialog_open_changed
                )

            if hasattr(self.enrollment_controller, "currentStepChanged"):
                self.enrollment_controller.currentStepChanged.connect(
                    lambda _step: self.reset_activity()
                )
            if hasattr(self.enrollment_controller, "yawChanged"):
                self.enrollment_controller.yawChanged.connect(lambda _yaw: self.reset_activity())
            if hasattr(self.enrollment_controller, "unauthorizedDetected"):
                self.enrollment_controller.unauthorizedDetected.connect(
                    self._on_unauthorized_detected
                )

        if self.pin_controller is not None:
            if hasattr(self.pin_controller, "pinChanged"):
                self.pin_controller.pinChanged.connect(lambda _p: self.reset_activity())
            if hasattr(self.pin_controller, "employeeCodeChanged"):
                self.pin_controller.employeeCodeChanged.connect(lambda _c: self.reset_activity())
            if hasattr(self.pin_controller, "hasOfflinePinVaultChanged"):
                self.pin_controller.hasOfflinePinVaultChanged.connect(
                    self._on_pin_controller_vault_changed
                )
                self._has_offline_pin_vault = bool(
                    getattr(self.pin_controller, "hasOfflinePinVault", False)
                )

        if self.sync_worker is not None:
            if hasattr(self.sync_worker, "network_status_changed"):
                self.sync_worker.network_status_changed.connect(self._on_network_status_changed)
            if hasattr(self.sync_worker, "sync_progress"):
                self.sync_worker.sync_progress.connect(self._on_sync_progress)
            if hasattr(self.sync_worker, "unauthorized_detected"):
                self.sync_worker.unauthorized_detected.connect(self._on_unauthorized_detected)
            if hasattr(self.sync_worker, "offline_cache_expired"):
                self.sync_worker.offline_cache_expired.connect(self._on_cache_expired)
            if hasattr(self.sync_worker, "reconcile_completed"):
                self.sync_worker.reconcile_completed.connect(self._on_reconcile_completed)

        if stomp_worker is not None:
            self.set_stomp_worker(stomp_worker)

        if self.queue_manager is not None:
            self._update_pending_sync_count()
            self._refresh_offline_vault_status()

    # ------------------------------------------------------------------
    # Worker Wiring
    # ------------------------------------------------------------------

    def set_inference_worker(self, worker: Any) -> None:
        """Gắn kết InferenceWorker chạy nền và kết nối các tín hiệu sang Main Thread."""
        if self._inference_worker is not None:
            for sig_name, handler in (
                ("status_updated", self._on_worker_status_updated),
                ("punch_recorded", self._on_worker_punch_recorded),
                ("standby_wake_requested", self._on_worker_standby_wake),
                ("face_detected", self._on_worker_face_detected),
                ("inference_completed", self._on_worker_inference_completed),
                ("cache_expired", self._on_cache_expired),
            ):
                sig = getattr(self._inference_worker, sig_name, None)
                if sig is not None:
                    try:
                        sig.disconnect(handler)
                    except Exception:
                        pass

        self._inference_worker = worker
        if self._inference_worker is not None:
            self._inference_worker.status_updated.connect(self._on_worker_status_updated)
            self._inference_worker.punch_recorded.connect(self._on_worker_punch_recorded)
            self._inference_worker.standby_wake_requested.connect(self._on_worker_standby_wake)
            self._inference_worker.face_detected.connect(self._on_worker_face_detected)
            if hasattr(self._inference_worker, "inference_completed"):
                self._inference_worker.inference_completed.connect(
                    self._on_worker_inference_completed
                )
            if hasattr(self._inference_worker, "cache_expired"):
                self._inference_worker.cache_expired.connect(self._on_cache_expired)
            if hasattr(self._inference_worker, "set_standby"):
                self._inference_worker.set_standby(self._is_standby)
            if hasattr(self._inference_worker, "set_online"):
                self._inference_worker.set_online(self._is_online)

    @property
    def inference_worker(self) -> Any:
        """Lấy đối tượng InferenceWorker đang gắn kết."""
        return self._inference_worker

    @Slot(str, str)
    def _on_worker_status_updated(self, state: str, message: str) -> None:
        """Xử lý tín hiệu cập nhật trạng thái viền oval và thông báo từ InferenceWorker."""
        if self.http_client is not None and str(state) == OvalState.SUCCESS:
            # Khi có http_client, chờ kết quả /kiosk/punch hoặc fallback offline từ _on_worker_inference_completed
            return
        self.set_state(state, message)

    @Slot(int, str, float, str)
    def _on_worker_punch_recorded(
        self, emp_id: int, punch_time: str, score: float, punch_type: str
    ) -> None:
        """Xử lý tín hiệu điểm danh từ InferenceWorker khi không dùng http_client trực tiếp."""
        if self.http_client is not None:
            return
        name, code, dept = self._resolve_employee_metadata(emp_id)
        self._last_emp_id = emp_id
        self._last_emp_name = name
        self._last_emp_code = code
        self._last_department = dept
        self._last_punch_time = punch_time
        self._last_punch_type = punch_type
        self._last_score = score
        self._last_punch_offline_queued = not self._is_online
        self._last_punch_status_code = "OFFLINE_QUEUED" if not self._is_online else "SUCCESS"
        self._last_punch_error_code = ""
        self._last_punch_type_by_emp[emp_id] = punch_type
        self.lastResultChanged.emit()
        self._update_pending_sync_count()

    @Slot(dict)
    def _on_worker_inference_completed(self, payload: dict[str, Any]) -> None:
        """Điều phối gửi POST /api/v1/kiosk/punch trực tuyến hoặc rơi về SQLite WAL ngoài GUI thread."""
        if self.http_client is None or not isinstance(payload, dict):
            return

        emp_id = int(payload.get("employee_id") or payload.get("user_id") or 0)
        if emp_id <= 0:
            return

        score = float(payload.get("score") or 0.0)
        liveness_score = float(payload.get("liveness_score") or 1.0)
        punch_time_display = str(payload.get("punch_time") or datetime.now().strftime("%H:%M:%S"))
        punch_iso = datetime.fromtimestamp(self._clock(), tz=UTC).isoformat()

        if self._kiosk_unauthorized:
            self._set_punch_error(
                "KIOSK_UNAUTHORIZED",
                self._kiosk_unauthorized_message or "KIOSK_UNAUTHORIZED: Trạm bị vô hiệu hóa.",
            )
            return

        if not self._is_online and self._offline_cache_expired:
            self._set_punch_error(
                self._offline_cache_expired_reason or "OFFLINE_CACHE_EXPIRED",
                "OFFLINE_CACHE_EXPIRED: Bộ đệm ngoại tuyến đã quá hạn TTL. Vui lòng kết nối lại máy chủ.",
            )
            return

        self._set_processing(True)
        self.set_state(OvalState.ALIGNING, "Đang ghi nhận điểm danh...")

        http_client = self.http_client
        queue_mgr = self.queue_manager
        kiosk_code = self._kiosk_code
        site_tz = self._site_timezone
        is_online = self._is_online
        cache_expired = self._offline_cache_expired
        gallery_matcher = self.gallery_matcher
        skew_ms = int(round((self._current_clock_drift() or 0.0) * 1000.0))

        def _dispatch_face_punch() -> None:
            if is_online:
                try:
                    result = http_client.send_punch(
                        user_id=emp_id,
                        punch_timestamp=punch_iso,
                        capture_source="KIOSK_FACE",
                        similarity_score=score,
                        liveness_score=liveness_score,
                    )
                    self._punchFlowCompleted.emit(
                        {
                            "ok": True,
                            "offline_queued": False,
                            "status_code": "SUCCESS",
                            "emp_id": emp_id,
                            "score": score,
                            "punch_time_display": punch_time_display,
                            "punch_result": result,
                        }
                    )
                    return
                except KioskCooldownConflict as exc:
                    self._punchFlowCompleted.emit(
                        {
                            "ok": False,
                            "error_code": "COOLDOWN_ACTIVE",
                            "message": str(exc) or "Bạn vừa điểm danh rồi! Vui lòng chờ 120s.",
                        }
                    )
                    return
                except KioskConflictError as exc:
                    self._punchFlowCompleted.emit(
                        {
                            "ok": False,
                            "error_code": exc.code or "PERIOD_LOCKED",
                            "message": str(exc) or "Kỳ chấm công đã bị khóa.",
                        }
                    )
                    return
                except KioskUnauthorizedError as exc:
                    self._punchFlowCompleted.emit(
                        {
                            "ok": False,
                            "error_code": "KIOSK_UNAUTHORIZED",
                            "unauthorized": True,
                            "message": str(exc) or "KIOSK_UNAUTHORIZED",
                        }
                    )
                    return
                except KioskValidationError as exc:
                    self._punchFlowCompleted.emit(
                        {
                            "ok": False,
                            "error_code": exc.code or "VALIDATION_FAILED",
                            "message": str(exc),
                        }
                    )
                    return
                except KioskNetworkError as exc:
                    logger.warning(
                        "send_punch lỗi mạng (%s) -> chuyển sang hàng đợi ngoại tuyến", exc
                    )

            # Offline hoặc lỗi mạng tạm thời -> kiểm tra TTL & ghi SQLite WAL
            ttl_blocked = cache_expired
            if not ttl_blocked and gallery_matcher is not None:
                is_exp_fn = getattr(gallery_matcher, "is_cache_expired", None)
                if callable(is_exp_fn):
                    res_exp = is_exp_fn(self._clock(), is_online=False)
                    if isinstance(res_exp, bool) and res_exp:
                        ttl_blocked = True

            if ttl_blocked:
                self._punchFlowCompleted.emit(
                    {
                        "ok": False,
                        "error_code": "OFFLINE_CACHE_EXPIRED",
                        "cache_expired": True,
                        "message": "OFFLINE_CACHE_EXPIRED: Bộ đệm ngoại tuyến đã quá hạn TTL.",
                    }
                )
                return

            if queue_mgr is None:
                self._punchFlowCompleted.emit(
                    {
                        "ok": False,
                        "error_code": "OFFLINE_QUEUE_UNAVAILABLE",
                        "message": "Không thể kết nối máy chủ và chưa có hàng đợi ngoại tuyến.",
                    }
                )
                return

            try:
                last_p = queue_mgr.get_last_punch_type(emp_id)
                resolved_pt = "CHECK_OUT" if last_p == "CHECK_IN" else "CHECK_IN"
                queue_mgr.enqueue_punch(
                    employee_id=emp_id,
                    punch_type=resolved_pt,
                    capture_source="KIOSK_FACE",
                    confidence_score=score,
                    kiosk_id=kiosk_code,
                    punch_timestamp=punch_iso,
                    local_record_id=str(uuid.uuid4()),
                    site_timezone=site_tz,
                    offline_pin_verified=False,
                    clock_skew_ms=skew_ms,
                )
                unsynced = queue_mgr.get_unsynced_count()
                dlq = queue_mgr.get_dlq_count() if hasattr(queue_mgr, "get_dlq_count") else 0
                self._punchFlowCompleted.emit(
                    {
                        "ok": True,
                        "offline_queued": True,
                        "status_code": "OFFLINE_QUEUED",
                        "emp_id": emp_id,
                        "punch_type": resolved_pt,
                        "score": score,
                        "punch_time_display": punch_time_display,
                        "pending_count": unsynced,
                        "dlq_count": dlq,
                        "network_offline": is_online,
                    }
                )
            except Exception as exc:
                logger.error("Lỗi ghi hàng đợi ngoại tuyến cho emp_id=%d: %s", emp_id, exc)
                self._punchFlowCompleted.emit(
                    {
                        "ok": False,
                        "error_code": "QUEUE_ERROR",
                        "message": "Lỗi lưu lượt điểm danh ngoại tuyến.",
                    }
                )

        future = self._net_executor.submit(_dispatch_face_punch)
        self._pending_db_futures.append(future)

    @Slot(dict)
    def _on_punch_flow_completed(self, outcome: dict[str, Any]) -> None:
        """Áp dụng kết quả điểm danh từ luồng mạng/SQLite lên Qt Main Thread."""
        self._set_processing(False)
        if outcome.get("network_offline"):
            self._on_network_status_changed(False, "Mất kết nối máy chủ — đã lưu ngoại tuyến")

        if outcome.get("unauthorized"):
            self.set_kiosk_unauthorized(True, str(outcome.get("message") or "KIOSK_UNAUTHORIZED"))
            return

        if outcome.get("cache_expired"):
            self.set_offline_cache_expired(
                True, str(outcome.get("error_code") or "OFFLINE_CACHE_EXPIRED")
            )
            return

        if not outcome.get("ok"):
            err_code = str(outcome.get("error_code") or "ERROR")
            err_msg = str(outcome.get("message") or "Điểm danh thất bại")
            self._set_punch_error(err_code, err_msg)
            return

        if outcome.get("offline_queued"):
            emp_id = int(outcome.get("emp_id") or 0)
            punch_type = str(outcome.get("punch_type") or "CHECK_IN")
            score = float(outcome.get("score") or 0.0)
            punch_time = str(
                outcome.get("punch_time_display") or datetime.now().strftime("%H:%M:%S")
            )
            name, code, dept = self._resolve_employee_metadata(emp_id)
            self._last_emp_id = emp_id
            self._last_emp_name = name
            self._last_emp_code = code
            self._last_department = dept
            self._last_punch_time = punch_time
            self._last_punch_type = punch_type
            self._last_score = score
            self._last_punch_offline_queued = True
            self._last_punch_status_code = "OFFLINE_QUEUED"
            self._last_punch_error_code = ""
            self._last_punch_type_by_emp[emp_id] = punch_type
            if "pending_count" in outcome:
                self._apply_pending_sync_count(int(outcome["pending_count"]))
            if "dlq_count" in outcome:
                self._apply_dlq_count(int(outcome["dlq_count"]))
            self.lastResultChanged.emit()
            punch_label = "VÀO CA" if punch_type == "CHECK_IN" else "TAN CA"
            self.set_state(
                OvalState.SUCCESS,
                f"Đã lưu ngoại tuyến {punch_label} ({punch_type}) lúc {punch_time}!\nMã NV: {code}",
            )
            self._trigger_hold(duration_sec=3.0)
            return

        punch_result = outcome.get("punch_result") or {}
        self.recordOnlinePunchResult(
            punch_result,
            capture_source="KIOSK_FACE",
            similarity_score=float(outcome.get("score") or 1.0),
            fallback_punch_time=str(outcome.get("punch_time_display") or ""),
        )

    def _set_punch_error(self, error_code: str, message: str) -> None:
        """Cập nhật trạng thái lỗi điểm danh rõ ràng cho QML (`COOLDOWN_ACTIVE`, `PERIOD_LOCKED`, ...)."""
        self._last_punch_offline_queued = False
        self._last_punch_status_code = error_code
        self._last_punch_error_code = error_code
        self.lastResultChanged.emit()
        display_msg = (
            f"[{error_code}] {message}" if error_code and error_code not in message else message
        )
        self.set_state(OvalState.ERROR, display_msg)
        self._trigger_hold(duration_sec=2.5)

    def _set_processing(self, processing: bool) -> None:
        if self._is_processing != processing:
            self._is_processing = processing
            self.isProcessingChanged.emit(processing)

    @Slot()
    def _on_worker_standby_wake(self) -> None:
        """Đánh thức Kiosk từ Chế độ Chờ khi Worker phát hiện khuôn mặt."""
        self.setStandby(False)

    @Slot(object)
    def _on_worker_face_detected(self, detection: Any) -> None:
        """Cập nhật thời gian phát hiện khuôn mặt gần nhất."""
        if detection is not None:
            self._last_face_time = self._monotonic_fn()

    def set_stomp_worker(self, worker: Any) -> None:
        """Gắn kết KioskStompWorker để đối soát lại Gallery, xử lý STOMP ERROR & PIN verifier."""
        if self._stomp_worker is not None:
            for sig_name, handler in (
                ("connection_status_changed", self._on_stomp_connection_status_changed),
                ("unauthorized_error", self._on_unauthorized_detected),
                ("stomp_error_received", self._on_stomp_error_received),
                ("gallery_event_received", self._on_stomp_gallery_event),
                ("pin_verifier_event", self._on_stomp_pin_verifier_event),
            ):
                sig = getattr(self._stomp_worker, sig_name, None)
                if sig is not None:
                    try:
                        sig.disconnect(handler)
                    except Exception:
                        pass

        self._stomp_worker = worker
        if self._stomp_worker is not None:
            if hasattr(self._stomp_worker, "connection_status_changed"):
                self._stomp_worker.connection_status_changed.connect(
                    self._on_stomp_connection_status_changed
                )
            if hasattr(self._stomp_worker, "unauthorized_error"):
                self._stomp_worker.unauthorized_error.connect(self._on_unauthorized_detected)
            if hasattr(self._stomp_worker, "stomp_error_received"):
                self._stomp_worker.stomp_error_received.connect(self._on_stomp_error_received)
            if hasattr(self._stomp_worker, "gallery_event_received"):
                self._stomp_worker.gallery_event_received.connect(self._on_stomp_gallery_event)
            if hasattr(self._stomp_worker, "pin_verifier_event"):
                self._stomp_worker.pin_verifier_event.connect(self._on_stomp_pin_verifier_event)

    @Slot(bool, str)
    def _on_stomp_connection_status_changed(self, is_connected: bool, message: str) -> None:
        """Đối soát lại Gallery khi STOMP chuyển trạng thái False -> True (reconnect/restart)."""
        was_connected = self._stomp_connected
        self._stomp_connected = is_connected
        if is_connected and not was_connected:
            logger.info(
                "STOMP kết nối/khôi phục (%s): kích hoạt đối soát lại danh mục Gallery",
                message,
            )
            self.galleryReconcileRequested.emit()

    @Slot(str, str)
    def _on_stomp_error_received(self, code: str, description: str) -> None:
        """Ghi nhận lỗi STOMP ERROR frame và kích hoạt banner nếu bị thu hồi."""
        norm_code = (code or "").strip().upper()
        if norm_code in (
            "FORBIDDEN_SITE_SCOPE",
            "KIOSK_DEACTIVATED",
            "KIOSK_SECRET_ROTATED",
            "UNAUTHORIZED_TOPIC",
            "SESSION_REVOKED",
            "KIOSK_UNAUTHORIZED",
        ):
            rev_code = (
                norm_code
                if norm_code in ("KIOSK_DEACTIVATED", "KIOSK_SECRET_ROTATED")
                else "KIOSK_UNAUTHORIZED"
            )
            msg = f"{norm_code}: {description}" if description else norm_code
            self.set_kiosk_unauthorized(True, msg, revocation_code=rev_code)

    @Slot(str, int, int, int)
    def _on_stomp_gallery_event(
        self, action: str, user_id: int, site_id: int, watermark: int
    ) -> None:
        """Cập nhật watermark trong SQLite ngoài GUI thread và kiểm tra gap cần resync."""
        if site_id and self._site_id == 0:
            self.set_site_metadata(site_id=site_id)
        if self.queue_manager is not None and watermark > 0:
            queue_mgr = self.queue_manager

            def _save_wm() -> None:
                try:
                    cur = queue_mgr.get_watermark() if hasattr(queue_mgr, "get_watermark") else 0
                    if watermark > cur and hasattr(queue_mgr, "set_watermark"):
                        queue_mgr.set_watermark(watermark)
                except Exception as exc:
                    logger.debug("Lỗi lưu watermark từ STOMP: %s", exc)

            self._submit_db_task(_save_wm)

        if self.gallery_matcher is not None and getattr(
            self.gallery_matcher, "resync_required", False
        ):
            self.galleryReconcileRequested.emit()

    @Slot(str, int, int, int)
    def _on_stomp_pin_verifier_event(
        self, action: str, user_id: int, site_id: int, watermark: int
    ) -> None:
        """Xử lý PIN_VERIFIER_INVALIDATED và PIN_VERIFIER_SYNC_REQUIRED từ STOMP."""
        norm_action = (action or "").strip().upper()
        if norm_action == "PIN_VERIFIER_INVALIDATED":
            self._refresh_offline_vault_status()
        elif norm_action == "PIN_VERIFIER_SYNC_REQUIRED":
            if self.http_client is not None and self.queue_manager is not None:
                http_client = self.http_client
                queue_mgr = self.queue_manager

                def _pull_pin_verifiers() -> None:
                    try:
                        resp = http_client.fetch_pin_verifiers()
                        verifiers = resp.get("verifiers") or []
                        if hasattr(queue_mgr, "upsert_pin_verifiers"):
                            queue_mgr.upsert_pin_verifiers(verifiers, replace_all=True)
                        self._offlineVaultCountFetched.emit(len(verifiers))
                    except KioskUnauthorizedError as exc:
                        self._punchFlowCompleted.emit(
                            {
                                "ok": False,
                                "unauthorized": True,
                                "error_code": "KIOSK_UNAUTHORIZED",
                                "message": str(exc),
                            }
                        )
                    except Exception as exc:
                        logger.warning("Lỗi đồng bộ PIN verifiers sau STOMP: %s", exc)

                self._net_executor.submit(_pull_pin_verifiers)
            else:
                self.galleryReconcileRequested.emit()

    def set_gallery_loaded(self, loaded: bool) -> None:
        """Đánh dấu đã nạp thành công danh mục Gallery từ Backend."""
        self._gallery_loaded = bool(loaded)

    def _on_network_status_changed(self, is_online: bool, message: str) -> None:
        """Xử lý tín hiệu cập nhật trạng thái mạng từ OfflineSyncWorker."""
        was_online = self._is_online
        self._is_online = is_online
        self._network_message = message
        if self._inference_worker is not None and hasattr(self._inference_worker, "set_online"):
            self._inference_worker.set_online(is_online)
        self.networkStatusChanged.emit(is_online, message)
        if is_online and (not was_online or not self._gallery_loaded):
            logger.info(
                "Khôi phục mạng hoặc Gallery chưa được nạp: kích hoạt đối soát lại Gallery (SEC-03, SYNC-06)"
            )
            self.galleryReconcileRequested.emit()

    def _on_sync_progress(self, synced_count: int, pending_count: int) -> None:
        """Xử lý tín hiệu tiến độ đồng bộ từ OfflineSyncWorker."""
        if pending_count != self._pending_sync_count:
            self._pending_sync_count = pending_count
            self.pendingSyncCountChanged.emit(pending_count)
        if self.queue_manager and hasattr(self.queue_manager, "get_dlq_count"):
            self._update_pending_sync_count()

    @Slot(str, str)
    def _on_unauthorized_detected(self, code: str, detail: str) -> None:
        """Kích hoạt banner KIOSK_UNAUTHORIZED khi nhận 401/403 hoặc STOMP revocation."""
        norm_code = (code or "").strip().upper()
        rev_code = (
            norm_code
            if norm_code in ("KIOSK_DEACTIVATED", "KIOSK_SECRET_ROTATED")
            else "KIOSK_UNAUTHORIZED"
        )
        msg = (
            f"{code}: {detail}" if code and code not in detail else (detail or "KIOSK_UNAUTHORIZED")
        )
        self.set_kiosk_unauthorized(True, msg, revocation_code=rev_code)

    @Slot(str)
    def _on_cache_expired(self, reason: str) -> None:
        """Kích hoạt banner OFFLINE_CACHE_EXPIRED / CLOCK_ROLLBACK và khóa chấm công ngoại tuyến."""
        self.set_offline_cache_expired(True, reason or "OFFLINE_CACHE_EXPIRED")

    @Slot(dict)
    def _on_reconcile_completed(self, summary: dict[str, Any]) -> None:
        """Cập nhật metadata, mở khóa TTL và làm mới đếm DLQ/PIN vault sau reconcile 20m."""
        if not isinstance(summary, dict):
            return
        site_id = summary.get("siteId")
        if site_id is not None:
            self.set_site_metadata(
                site_id=int(site_id),
                site_name=str(summary.get("siteName") or ""),
                organization_name=str(summary.get("organizationName") or ""),
                kiosk_code=str(summary.get("kioskCode") or ""),
                station_title=str(summary.get("stationTitle") or ""),
                shift_label=str(summary.get("shiftLabel") or ""),
                site_timezone=str(summary.get("siteTimezone") or ""),
            )
            if self._stomp_worker is not None and hasattr(self._stomp_worker, "set_site_id"):
                try:
                    self._stomp_worker.set_site_id(int(site_id))
                except Exception as exc:
                    logger.debug("Không thể cập nhật site_id cho StompWorker: %s", exc)
        self._gallery_loaded = True
        self.set_syncing_gallery(False)
        self.set_offline_cache_expired(False, "")
        self.set_kiosk_unauthorized(False, "")
        if "verifierCount" in summary:
            self._on_offline_vault_count_fetched(int(summary["verifierCount"]))
        self._update_pending_sync_count()

    # ------------------------------------------------------------------
    # Site Metadata & Banner Properties
    # ------------------------------------------------------------------

    def set_site_metadata(
        self,
        *,
        site_id: int | None = None,
        site_name: str = "",
        organization_name: str = "",
        kiosk_code: str = "",
        station_title: str = "",
        shift_label: str = "",
        site_timezone: str = "",
    ) -> None:
        """Cập nhật động thông tin trạm/cơ sở/ca làm việc từ config hoặc server response."""
        changed = False
        if site_id is not None and int(site_id) > 0 and self._site_id != int(site_id):
            self._site_id = int(site_id)
            changed = True
        if site_name.strip() and self._site_name != site_name.strip():
            self._site_name = site_name.strip()
            changed = True
        if organization_name.strip() and self._organization_name != organization_name.strip():
            self._organization_name = organization_name.strip()
            changed = True
        if kiosk_code.strip() and self._kiosk_code != kiosk_code.strip():
            self._kiosk_code = kiosk_code.strip()
            changed = True
        if station_title.strip() and self._station_title != station_title.strip():
            self._station_title = station_title.strip()
            changed = True
        if shift_label.strip() and self._shift_label != shift_label.strip():
            self._shift_label = shift_label.strip()
            changed = True
        if site_timezone.strip() and self._site_timezone != site_timezone.strip():
            self._site_timezone = site_timezone.strip()
            changed = True
        if changed:
            self.siteMetadataChanged.emit()

    @Property(int, notify=siteMetadataChanged)
    def siteId(self) -> int:
        return self._site_id

    @Property(str, notify=siteMetadataChanged)
    def siteName(self) -> str:
        if self._site_name:
            return self._site_name
        if self._site_id > 0:
            return f"Cơ sở #{self._site_id}"
        return "Trạm điểm danh"

    @Property(str, notify=siteMetadataChanged)
    def organizationName(self) -> str:
        return self._organization_name

    @Property(str, notify=siteMetadataChanged)
    def kioskCode(self) -> str:
        return self._kiosk_code

    @Property(str, notify=siteMetadataChanged)
    def stationTitle(self) -> str:
        if self._station_title:
            return self._station_title
        if self._site_name:
            return self._site_name
        return f"Trạm {self._kiosk_code}"

    @Property(str, notify=siteMetadataChanged)
    def stationLabel(self) -> str:
        if self._site_name:
            return f"{self._site_name} • {self._kiosk_code}"
        if self._site_id > 0:
            return f"Site #{self._site_id} • {self._kiosk_code}"
        return self._kiosk_code

    @Property(str, notify=siteMetadataChanged)
    def shiftLabel(self) -> str:
        return self._shift_label

    @Property(str, notify=siteMetadataChanged)
    def siteTimezone(self) -> str:
        return self._site_timezone

    def set_offline_cache_expired(self, expired: bool, reason: str = "") -> None:
        """Cập nhật trạng thái OFFLINE_CACHE_EXPIRED / CLOCK_ROLLBACK cho QML và PinController."""
        expired_bool = bool(expired)
        resolved_reason = reason.strip() if expired_bool else ""
        if (
            self._offline_cache_expired != expired_bool
            or self._offline_cache_expired_reason != resolved_reason
        ):
            self._offline_cache_expired = expired_bool
            self._offline_cache_expired_reason = resolved_reason
            self.offlineCacheExpiredChanged.emit(expired_bool, resolved_reason)
            if expired_bool:
                self._refresh_offline_vault_status()
                self.set_state(
                    OvalState.ERROR,
                    f"[{resolved_reason or 'OFFLINE_CACHE_EXPIRED'}] Bộ đệm ngoại tuyến đã quá hạn TTL. Vui lòng kết nối lại máy chủ.",
                )

    @Property(bool, notify=offlineCacheExpiredChanged)
    def offlineCacheExpired(self) -> bool:
        return self._offline_cache_expired

    @Property(str, notify=offlineCacheExpiredChanged)
    def offlineCacheExpiredReason(self) -> str:
        return self._offline_cache_expired_reason

    def set_kiosk_unauthorized(
        self, unauthorized: bool, message: str = "", *, revocation_code: str = ""
    ) -> None:
        """Cập nhật trạng thái KIOSK_UNAUTHORIZED cho QML và tạm dừng nhận diện."""
        unauth_bool = bool(unauthorized)
        resolved_msg = (
            message.strip()
            if unauth_bool and message.strip()
            else (
                "KIOSK_UNAUTHORIZED: Trạm chưa được cấp phép hoặc đã bị thu hồi."
                if unauth_bool
                else ""
            )
        )
        if unauth_bool:
            norm_rev = (revocation_code or "").strip().upper()
            if norm_rev in ("KIOSK_DEACTIVATED", "KIOSK_SECRET_ROTATED", "KIOSK_UNAUTHORIZED"):
                resolved_code = norm_rev
            elif "KIOSK_DEACTIVATED" in resolved_msg:
                resolved_code = "KIOSK_DEACTIVATED"
            elif "KIOSK_SECRET_ROTATED" in resolved_msg:
                resolved_code = "KIOSK_SECRET_ROTATED"
            else:
                resolved_code = "KIOSK_UNAUTHORIZED"
        else:
            resolved_code = ""

        if self._kiosk_revocation_code != resolved_code:
            self._kiosk_revocation_code = resolved_code
            self.kioskRevocationCodeChanged.emit(resolved_code)

        if (
            self._kiosk_unauthorized != unauth_bool
            or self._kiosk_unauthorized_message != resolved_msg
        ):
            self._kiosk_unauthorized = unauth_bool
            self._kiosk_unauthorized_message = resolved_msg
            if self._inference_worker is not None and hasattr(self._inference_worker, "set_paused"):
                self._inference_worker.set_paused(unauth_bool)
            self.kioskUnauthorizedChanged.emit(unauth_bool, resolved_msg)
            if unauth_bool:
                self.set_state(OvalState.ERROR, resolved_msg)

    @Property(bool, notify=kioskUnauthorizedChanged)
    def kioskUnauthorized(self) -> bool:
        return self._kiosk_unauthorized

    @Property(str, notify=kioskUnauthorizedChanged)
    def kioskUnauthorizedMessage(self) -> str:
        return self._kiosk_unauthorized_message

    @Property(str, notify=kioskRevocationCodeChanged)
    def kioskRevocationCode(self) -> str:
        return self._kiosk_revocation_code

    @Property(bool, notify=syncingGalleryChanged)
    def syncingGallery(self) -> bool:
        return self._syncing_gallery

    @Slot(bool)
    def set_syncing_gallery(self, syncing: bool) -> None:
        """Cập nhật trạng thái đang đồng bộ Gallery từ Backend."""
        syncing_bool = bool(syncing)
        if self._syncing_gallery != syncing_bool:
            self._syncing_gallery = syncing_bool
            self.syncingGalleryChanged.emit(syncing_bool)

    @Property(str, notify=cameraStatusChanged)
    def cameraStatus(self) -> str:
        return self._camera_status

    @Slot(str)
    def set_camera_status(self, status: str) -> None:
        """Cập nhật trạng thái phần cứng camera (`camera_initializing` | `ready` | `camera_unavailable`)."""
        normalized = (status or "").strip()
        if normalized not in ("camera_initializing", "ready", "camera_unavailable"):
            return
        if self._camera_status != normalized:
            self._camera_status = normalized
            self.cameraStatusChanged.emit(normalized)

    @Property(bool, notify=hasOfflinePinVaultChanged)
    def hasOfflinePinVault(self) -> bool:
        return self._has_offline_pin_vault

    @Slot(int)
    def _on_offline_vault_count_fetched(self, count: int) -> None:
        has_vault = int(count) > 0
        if self._has_offline_pin_vault != has_vault:
            self._has_offline_pin_vault = has_vault
            self.hasOfflinePinVaultChanged.emit(has_vault)
        if self.pin_controller is not None and hasattr(
            self.pin_controller, "setHasOfflinePinVault"
        ):
            self.pin_controller.setHasOfflinePinVault(has_vault)

    @Slot(bool)
    def _on_pin_controller_vault_changed(self, has_vault: bool) -> None:
        if self._has_offline_pin_vault != bool(has_vault):
            self._has_offline_pin_vault = bool(has_vault)
            self.hasOfflinePinVaultChanged.emit(bool(has_vault))

    def _refresh_offline_vault_status(self) -> None:
        """Kiểm tra số lượng bản ghi `pin_verifiers` trong SQLite ở luồng nền."""
        if self.queue_manager is None:
            return
        queue_mgr = self.queue_manager

        def _count_vault() -> None:
            cnt = 0
            try:
                if hasattr(queue_mgr, "count_pin_verifiers"):
                    cnt = int(queue_mgr.count_pin_verifiers())
                elif hasattr(queue_mgr, "_get_connection") and hasattr(queue_mgr, "_lock"):
                    with queue_mgr._lock:
                        conn = queue_mgr._get_connection()
                        try:
                            cur = conn.cursor()
                            cur.execute("SELECT COUNT(*) FROM pin_verifiers;")
                            row = cur.fetchone()
                            cnt = int(row[0]) if row else 0
                        finally:
                            conn.close()
            except Exception as exc:
                logger.debug("Không thể kiểm tra pin_verifiers: %s", exc)
            self._offlineVaultCountFetched.emit(cnt)

        self._submit_db_task(_count_vault)

    # ------------------------------------------------------------------
    # Existing ViewModel Properties & Slots
    # ------------------------------------------------------------------

    @Property(str, notify=ovalStateChanged)
    def ovalState(self) -> str:
        """Lấy trạng thái viền oval hiện tại."""
        return self._oval_state

    @Property(int, notify=ovalStateChanged)
    def recognitionState(self) -> int:
        """Lấy mã trạng thái số nguyên: 0: IDLE, 1: ALIGNING, 2: SUCCESS, 3: ERROR."""
        mapping = {
            OvalState.IDLE: 0,
            OvalState.ALIGNING: 1,
            OvalState.SUCCESS: 2,
            OvalState.ERROR: 3,
        }
        return mapping.get(OvalState(self._oval_state), 0)

    @Property(bool, notify=isStandbyChanged)
    def isStandby(self) -> bool:
        """Kiểm tra có đang ở trạng thái Standby (Chờ chào mừng) hay không."""
        return self._is_standby

    @Slot(bool)
    def setStandby(self, standby: bool) -> None:
        """Chuyển đổi thủ công hoặc tự động giữa Standby (Chờ chào mừng) và Active (Quét camera)."""
        if self._is_standby != standby:
            self._is_standby = standby
            self._last_face_time = self._monotonic_fn()
            self.isStandbyChanged.emit(standby)
            if self._inference_worker is not None:
                self._inference_worker.set_standby(standby)
            if standby:
                self.set_state(OvalState.IDLE, "Trạm đang ở chế độ chờ chào mừng")
            else:
                self.set_state(OvalState.IDLE, "Vui lòng nhìn vào khung hình để điểm danh")

    @Property(bool, constant=True)
    def isDevMode(self) -> bool:
        """Kiểm tra có đang ở chế độ phát triển/thử nghiệm hay không."""
        return self._is_dev_mode

    @Property(bool, constant=True)
    def isProduction(self) -> bool:
        """Kiểm tra có đang ở chế độ sản xuất chính thức hay không."""
        return not self._is_dev_mode

    @Slot()
    def simulateSuccess(self) -> None:
        """Giả lập điểm danh thành công cho dev testing (bị chặn ở Production)."""
        if not self._is_dev_mode:
            logger.warning("Bỏ qua simulateSuccess vì Kiosk đang chạy ở môi trường Production!")
            return
        punch_time = datetime.now().strftime("%H:%M:%S")
        name, code, dept = self._resolve_employee_metadata(
            1001,
            fallback_name="Nguyễn Minh Anh",
            fallback_code="DEMO-001",
            fallback_dept="Phòng Vận hành",
        )
        self._last_emp_id = 1001
        self._last_emp_name = name
        self._last_emp_code = code
        self._last_department = dept
        self._last_punch_time = punch_time
        self._last_punch_type = "CHECK_IN"
        self._last_score = 0.98
        self._last_punch_offline_queued = False
        self._last_punch_status_code = "SUCCESS"
        self._last_punch_error_code = ""
        self.lastResultChanged.emit()
        self.set_state(
            OvalState.SUCCESS,
            f"Điểm danh thành công lúc {punch_time}!\nMã NV: 1001 (Độ tin cậy: 98%)",
        )
        self._trigger_hold(duration_sec=3.0)

    @Property(int, notify=frameReady)
    def frameTick(self) -> int:
        """Bộ đếm frame tăng dần mỗi khi có khung hình mới để kích hoạt QML reload."""
        return self._frame_tick

    @Property(str, notify=messageChanged)
    def message(self) -> str:
        """Lấy thông điệp tương tác hiện tại."""
        return self._message

    @Property(bool, notify=isProcessingChanged)
    def isProcessing(self) -> bool:
        """Kiểm tra có đang bận xử lý điểm danh hay không."""
        return self._is_processing

    @Property(int, notify=pendingSyncCountChanged)
    def pendingSyncCount(self) -> int:
        """Số lượng bản ghi điểm danh ngoại tuyến chưa đồng bộ."""
        return self._pending_sync_count

    @Property(int, notify=dlqCountChanged)
    def dlqCount(self) -> int:
        """Số lượng bản ghi bị từ chối vĩnh viễn đang nằm trong hàng đợi lỗi FAILED_DLQ."""
        return self._dlq_count

    @Property(str, notify=lastResultChanged)
    def lastEmployeeId(self) -> str:
        """Mã nhân viên vừa điểm danh thành công gần nhất."""
        return str(self._last_emp_id) if self._last_emp_id is not None else ""

    @Property(str, notify=lastResultChanged)
    def lastEmployeeName(self) -> str:
        """Họ tên nhân viên vừa điểm danh gần nhất."""
        return self._last_emp_name

    @Property(str, notify=lastResultChanged)
    def lastEmployeeCode(self) -> str:
        """Mã nhân sự hiển thị của nhân viên vừa điểm danh gần nhất."""
        return self._last_emp_code

    @Property(str, notify=lastResultChanged)
    def lastDepartment(self) -> str:
        """Phòng ban của nhân viên vừa điểm danh gần nhất."""
        return self._last_department

    @Property(str, notify=lastResultChanged)
    def lastPunchType(self) -> str:
        """Loại điểm danh gần nhất ('CHECK_IN' hoặc 'CHECK_OUT')."""
        return self._last_punch_type

    @Property(str, notify=lastResultChanged)
    def lastPunchLabel(self) -> str:
        """Nhãn tiếng Việt của loại điểm danh gần nhất ('VÀO CA' / 'TAN CA')."""
        if self._last_punch_type == "CHECK_IN":
            return "VÀO CA"
        if self._last_punch_type == "CHECK_OUT":
            return "TAN CA"
        return ""

    @Property(str, notify=lastResultChanged)
    def lastPunchTime(self) -> str:
        """Thời gian ghi nhận điểm danh gần nhất."""
        return self._last_punch_time

    @Property(int, notify=lastResultChanged)
    def lastMatchScore(self) -> int:
        """Độ tương đồng Cosine gần nhất (0-100%)."""
        return int(self._last_score * 100)

    @Property(bool, notify=lastResultChanged)
    def lastPunchOfflineQueued(self) -> bool:
        """True nếu lượt điểm danh gần nhất được xếp hàng đợi ngoại tuyến (OFFLINE_QUEUED)."""
        return self._last_punch_offline_queued

    @Property(str, notify=lastResultChanged)
    def lastPunchStatusCode(self) -> str:
        """Mã trạng thái của lượt điểm danh gần nhất (SUCCESS, OFFLINE_QUEUED, ...)."""
        return self._last_punch_status_code

    @Property(str, notify=lastResultChanged)
    def lastPunchErrorCode(self) -> str:
        """Mã lỗi nghiệp vụ gần nhất (COOLDOWN_ACTIVE, PERIOD_LOCKED, OFFLINE_CACHE_EXPIRED, ...)."""
        return self._last_punch_error_code

    @Property(bool, notify=networkStatusChanged)
    def isOnline(self) -> bool:
        """Trạng thái kết nối trực tuyến tới máy chủ trung tâm."""
        return self._is_online

    @Property(str, notify=networkStatusChanged)
    def networkMessage(self) -> str:
        """Thông điệp chi tiết trạng thái kết nối mạng."""
        return self._network_message

    @Property(str, constant=True)
    def kioskId(self) -> str:
        """Mã định danh phần cứng của trạm Kiosk."""
        return self._kiosk_code

    @Slot(int)
    def _apply_pending_sync_count(self, cnt: int) -> None:
        """Cập nhật pendingSyncCount trên Qt Main Thread sau khi đọc SQLite ở nền."""
        if cnt != self._pending_sync_count:
            self._pending_sync_count = cnt
            self.pendingSyncCountChanged.emit(cnt)

    @Slot(int)
    def _apply_dlq_count(self, cnt: int) -> None:
        """Cập nhật dlqCount trên Qt Main Thread sau khi đọc SQLite ở nền."""
        if cnt != self._dlq_count:
            self._dlq_count = cnt
            self.dlqCountChanged.emit(cnt)

    def _submit_db_task(self, fn: Any) -> Future[Any]:
        """Gửi tác vụ SQLite vào executor nền và dọn dẹp danh sách future đã xong."""
        self._pending_db_futures = [f for f in self._pending_db_futures if not f.done()]
        future = self._db_executor.submit(fn)
        self._pending_db_futures.append(future)
        return future

    def wait_for_db_tasks(self, timeout: float = 5.0) -> None:
        """Chờ các tác vụ SQLite/HTTP nền hoàn tất (dùng cho shutdown hoặc kiểm thử)."""
        for future in list(self._pending_db_futures):
            try:
                future.result(timeout=timeout)
            except Exception as exc:
                logger.warning("Lỗi trong tác vụ nền: %s", exc)
        self._pending_db_futures.clear()

    def shutdown(self) -> None:
        """Đóng executor SQLite và HTTP nền an toàn khi thoát ứng dụng."""
        self.wait_for_db_tasks(timeout=2.0)
        self._db_executor.shutdown(wait=False)
        self._net_executor.shutdown(wait=False)

    def _current_clock_drift(self) -> float | None:
        """Lấy độ lệch đồng hồ mới nhất từ sync_worker hoặc http_client."""
        if self.sync_worker is not None and hasattr(self.sync_worker, "clock_drift_offset"):
            return float(self.sync_worker.clock_drift_offset)
        if self.http_client is not None and hasattr(self.http_client, "clock_drift_offset"):
            return float(self.http_client.clock_drift_offset)
        return None

    def _update_pending_sync_count(self, *, sync: bool = False) -> None:
        """Cập nhật số bản ghi chưa đồng bộ và DLQ từ SQLite WAL (mặc định chạy ngoài GUI thread)."""
        if not self.queue_manager:
            return
        if sync:
            try:
                cnt = self.queue_manager.get_unsynced_count()
                self._apply_pending_sync_count(cnt)
                if hasattr(self.queue_manager, "get_dlq_count"):
                    self._apply_dlq_count(self.queue_manager.get_dlq_count())
            except Exception as exc:
                logger.warning("Lỗi truy vấn số bản ghi chờ đồng bộ: %s", exc)
            return

        queue_mgr = self.queue_manager

        def _fetch() -> None:
            try:
                cnt = queue_mgr.get_unsynced_count()
                self._pendingSyncCountFetched.emit(cnt)
                if hasattr(queue_mgr, "get_dlq_count"):
                    self._dlqCountFetched.emit(queue_mgr.get_dlq_count())
            except Exception as exc:
                logger.warning("Lỗi truy vấn số bản ghi chờ đồng bộ (async): %s", exc)

        self._submit_db_task(_fetch)

    def set_state(self, state: OvalState | str, message: str = "") -> None:
        """Cập nhật trạng thái màu viền oval và thông điệp cho QML."""
        state_str = str(state)
        changed = False
        if self._oval_state != state_str:
            self._oval_state = state_str
            self.ovalStateChanged.emit(state_str)
            changed = True
        if message and self._message != message:
            self._message = message
            self.messageChanged.emit(message)
            changed = True
        if changed:
            logger.debug(
                "Trạng thái oval cập nhật: state=%s, message=%s", self._oval_state, self._message
            )

    def _trigger_hold(self, duration_sec: float = 2.5) -> None:
        """Kích hoạt khoảng thời gian giữ kết quả trước khi tiếp tục quét."""
        self._holding_result = True
        self._hold_end_time = self._monotonic_fn() + duration_sec

    @Slot()
    def reset_activity(self) -> None:
        """Làm mới mốc thời gian hoạt động để tránh nhảy về Standby khi người dùng đang thao tác."""
        self._last_face_time = self._monotonic_fn()

    def _is_user_interacting(self, current_mono: float) -> bool:
        """Kiểm tra người dùng có đang thao tác chủ động (Đăng ký, PIN, hoặc căn chỉnh khuôn mặt)."""
        if self.enrollment_controller is not None:
            if (
                getattr(self.enrollment_controller, "isDialogOpen", False)
                or getattr(self.enrollment_controller, "isEnrolling", False)
                or getattr(self.enrollment_controller, "currentStep", 0) > 1
            ):
                return True
        if self.pin_controller is not None:
            if getattr(self.pin_controller, "isDialogOpen", False) or bool(
                getattr(self.pin_controller, "currentPin", "")
            ):
                return True
        if self._oval_state != OvalState.IDLE or self._holding_result:
            return True
        if current_mono < self._enrollment_cooldown_until:
            return True
        return False

    @Slot(object)
    def process_camera_frame(self, frame: np.ndarray | None) -> None:
        """Nhận khung hình từ CameraWorker, cập nhật VideoImageProvider và đẩy sang InferenceWorker.

        Không bao giờ thực thi suy luận AI hoặc SQLite đồng bộ trên Qt Main GUI Thread.
        """
        if frame is None or frame.size == 0:
            return

        if self._camera_status != "ready":
            self.set_camera_status("ready")

        if self.image_provider is not None:
            self.image_provider.update_frame(frame)
            self._frame_tick += 1
            self.frameReady.emit()

        current_mono = self._monotonic_fn()

        if self._is_user_interacting(current_mono):
            self._last_face_time = current_mono
        elif not self._is_standby and (
            current_mono - self._last_face_time >= self._standby_timeout
        ):
            logger.info(
                "Không phát hiện người dùng trong %.1fs -> Tự động chuyển sang Standby",
                self._standby_timeout,
            )
            self.setStandby(True)

        enrollment_active = self.enrollment_controller is not None and (
            getattr(self.enrollment_controller, "isDialogOpen", False)
            or getattr(self.enrollment_controller, "isEnrolling", False)
            or getattr(self.enrollment_controller, "currentStep", 0) > 1
        )
        pin_active = self.pin_controller is not None and getattr(
            self.pin_controller, "isDialogOpen", False
        )
        in_grace_period = current_mono < self._enrollment_cooldown_until
        if (
            self._inference_worker is not None
            and self._inference_worker.isRunning()
            and not self._kiosk_unauthorized
            and not enrollment_active
            and not pin_active
            and not in_grace_period
        ):
            self._inference_worker.enqueue_frame(frame)

    def _check_and_handle_cooldown(self, emp_id: int) -> bool:
        """Kiểm tra Cooldown 120s; trả về True nếu đang bị chặn và đã cập nhật trạng thái ERROR."""
        if not self.cooldown_tracker:
            return False
        status = self.cooldown_tracker.check_cooldown(emp_id)
        if status.is_in_cooldown:
            self._set_punch_error(
                "COOLDOWN_ACTIVE",
                f"Bạn vừa điểm danh rồi! Vui lòng chờ {status.remaining_seconds}s",
            )
            return True
        return False

    def _resolve_employee_metadata(
        self,
        emp_id: int,
        *,
        fallback_name: str = "",
        fallback_code: str = "",
        fallback_dept: str = "",
    ) -> tuple[str, str, str]:
        """Tra cứu họ tên, mã nhân viên và phòng ban từ GalleryCacheManager."""
        if self.gallery_matcher is not None and hasattr(self.gallery_matcher, "get_metadata"):
            meta = self.gallery_matcher.get_metadata(emp_id)
            if isinstance(meta, dict):
                name = str(meta.get("name") or "").strip()
                code = str(meta.get("code") or "").strip()
                dept = str(meta.get("dept") or "").strip()
                return (
                    name or fallback_name or f"Nhân viên {emp_id}",
                    code or fallback_code or f"NV-{emp_id}",
                    dept or fallback_dept,
                )
        return (
            fallback_name or f"Nhân viên {emp_id}",
            fallback_code or f"NV-{emp_id}",
            fallback_dept,
        )

    def recordOnlinePunchResult(
        self,
        punch_result: dict[str, Any],
        *,
        capture_source: str = "KIOSK_FACE",
        similarity_score: float = 1.0,
        fallback_punch_time: str = "",
    ) -> None:
        """Ghi nhận kết quả `PunchResult` đã xác thực trực tuyến trên backend (KHÔNG enqueue vào SQLite)."""
        emp_id = int(punch_result.get("userId") or punch_result.get("employeeId") or 0)
        emp_name = str(punch_result.get("fullName") or "")
        emp_code = str(punch_result.get("employeeCode") or "")
        emp_dept = str(punch_result.get("department") or "")
        punch_type = str(punch_result.get("punchType") or "CHECK_IN").upper()
        raw_ts = str(punch_result.get("punchTimestamp") or "").strip()
        punch_time = fallback_punch_time or datetime.now().strftime("%H:%M:%S")
        if raw_ts:
            try:
                dt = datetime.fromisoformat(raw_ts.replace("Z", "+00:00"))
                punch_time = dt.astimezone().strftime("%H:%M:%S")
            except ValueError:
                pass
        if punch_result.get("siteTimezone"):
            self.set_site_metadata(site_timezone=str(punch_result["siteTimezone"]))

        if self.cooldown_tracker and emp_id > 0:
            self.cooldown_tracker.record_punch(emp_id)

        name, code, dept = self._resolve_employee_metadata(
            emp_id,
            fallback_name=emp_name,
            fallback_code=emp_code,
            fallback_dept=emp_dept,
        )
        self._last_emp_id = emp_id
        self._last_emp_name = name
        self._last_emp_code = code
        self._last_department = dept
        self._last_punch_time = punch_time
        self._last_punch_type = punch_type
        self._last_score = similarity_score
        self._last_punch_offline_queued = False
        self._last_punch_status_code = "SUCCESS"
        self._last_punch_error_code = ""
        if emp_id > 0:
            self._last_punch_type_by_emp[emp_id] = punch_type
        self.lastResultChanged.emit()

        punch_label = "VÀO CA" if punch_type == "CHECK_IN" else "TAN CA"
        if capture_source == "KIOSK_PIN":
            success_msg = (
                f"Điểm danh {punch_label} ({punch_type}) mã PIN thành công lúc {punch_time}!\n"
                f"Mã NV: {code}"
            )
        else:
            success_msg = (
                f"Điểm danh {punch_label} ({punch_type}) thành công lúc {punch_time}!\n"
                f"Mã NV: {code} (Độ tin cậy: {int(similarity_score * 100)}%)"
            )
        self.set_state(OvalState.SUCCESS, success_msg)
        self._trigger_hold(duration_sec=3.0)

    def displayOfflineQueuedPunchResult(
        self,
        *,
        employee_id: int,
        employee_name: str = "",
        employee_code: str = "",
        department: str = "",
        punch_type: str = "CHECK_IN",
        punch_time: str = "",
        confidence_score: float = 1.0,
        pending_count: int | None = None,
        dlq_count: int | None = None,
    ) -> None:
        """Hiển thị kết quả đã xếp hàng đợi ngoại tuyến (`OFFLINE_QUEUED`) mà không double-enqueue."""
        emp_id = int(employee_id)
        if self.cooldown_tracker and emp_id > 0:
            self.cooldown_tracker.record_punch(emp_id)

        resolved_time = punch_time or datetime.now().strftime("%H:%M:%S")
        name, code, dept = self._resolve_employee_metadata(
            emp_id,
            fallback_name=employee_name,
            fallback_code=employee_code,
            fallback_dept=department,
        )
        self._last_emp_id = emp_id
        self._last_emp_name = name
        self._last_emp_code = code
        self._last_department = dept
        self._last_punch_time = resolved_time
        self._last_punch_type = punch_type
        self._last_score = confidence_score
        self._last_punch_offline_queued = True
        self._last_punch_status_code = "OFFLINE_QUEUED"
        self._last_punch_error_code = ""
        if emp_id > 0:
            self._last_punch_type_by_emp[emp_id] = punch_type
        if pending_count is not None:
            self._apply_pending_sync_count(int(pending_count))
        if dlq_count is not None:
            self._apply_dlq_count(int(dlq_count))
        self.lastResultChanged.emit()

        punch_label = "VÀO CA" if punch_type == "CHECK_IN" else "TAN CA"
        self.set_state(
            OvalState.SUCCESS,
            f"Đã lưu ngoại tuyến {punch_label} ({punch_type}) lúc {resolved_time}!\nMã NV: {code}",
        )
        self._trigger_hold(duration_sec=3.0)

    def _record_attendance_punch(
        self,
        emp_id: int,
        verification_method: str,
        confidence_score: float,
        *,
        async_db: bool,
        liveness_score: float = 1.0,
        employee_name: str = "",
        employee_code: str = "",
        department: str = "",
        enqueue_offline: bool = True,
        punch_type: str = "",
        capture_source: str | None = None,
        offline_pin_verified: bool = False,
        verifier_pin_updated_at: str | None = None,
        local_record_id: str | None = None,
        site_timezone: str | None = None,
        clock_skew_ms: int | None = None,
    ) -> None:
        """Ghi nhận điểm danh vào Cooldown, SQLite WAL (ngoài GUI thread) và cập nhật trạng thái UI."""
        punch_time = datetime.now().strftime("%H:%M:%S")
        clock_drift = self._current_clock_drift()
        is_pin = verification_method == "VERIFICATION_PIN" or capture_source == "KIOSK_PIN"
        resolved_source = capture_source or ("KIOSK_PIN" if is_pin else "KIOSK_FACE")

        if self.cooldown_tracker:
            self.cooldown_tracker.record_punch(emp_id)

        if punch_type:
            resolved_punch_type = punch_type
        else:
            prev_cached = self._last_punch_type_by_emp.get(emp_id)
            resolved_punch_type = "CHECK_OUT" if prev_cached == "CHECK_IN" else "CHECK_IN"

        if self.queue_manager and enqueue_offline:
            queue_mgr = self.queue_manager
            iso_now = datetime.fromtimestamp(self._clock(), tz=UTC).isoformat()
            resolved_tz = site_timezone or self._site_timezone
            skew_val = (
                int(clock_skew_ms)
                if clock_skew_ms is not None
                else int(round((clock_drift or 0.0) * 1000.0))
            )

            def _persist_async() -> None:
                try:
                    actual_pt = resolved_punch_type
                    if not punch_type and hasattr(queue_mgr, "get_last_punch_type"):
                        last_db = queue_mgr.get_last_punch_type(emp_id)
                        actual_pt = "CHECK_OUT" if last_db == "CHECK_IN" else "CHECK_IN"
                    queue_mgr.enqueue_punch(
                        employee_id=emp_id,
                        punch_type=actual_pt,
                        verification_method=verification_method,
                        capture_source=resolved_source,
                        confidence_score=confidence_score,
                        kiosk_id=self._kiosk_code,
                        punch_timestamp=iso_now,
                        clock_drift_offset=clock_drift,
                        local_record_id=local_record_id or str(uuid.uuid4()),
                        site_timezone=resolved_tz,
                        offline_pin_verified=offline_pin_verified,
                        verifier_pin_updated_at=verifier_pin_updated_at,
                        clock_skew_ms=skew_val,
                    )
                    cnt = queue_mgr.get_unsynced_count()
                    self._pendingSyncCountFetched.emit(cnt)
                    if hasattr(queue_mgr, "get_dlq_count"):
                        self._dlqCountFetched.emit(queue_mgr.get_dlq_count())
                except Exception as exc:
                    logger.error("Lỗi ghi SQLite nền cho emp_id=%d: %s", emp_id, exc)

            if async_db:
                self._submit_db_task(_persist_async)
            else:
                self._submit_db_task(_persist_async)

        name, code, dept = self._resolve_employee_metadata(
            emp_id,
            fallback_name=employee_name,
            fallback_code=employee_code,
            fallback_dept=department,
        )
        self._last_emp_id = emp_id
        self._last_emp_name = name
        self._last_emp_code = code
        self._last_department = dept
        self._last_punch_time = punch_time
        self._last_punch_type = resolved_punch_type
        self._last_score = confidence_score
        self._last_punch_offline_queued = bool(enqueue_offline)
        self._last_punch_status_code = "OFFLINE_QUEUED" if enqueue_offline else "SUCCESS"
        self._last_punch_error_code = ""
        self._last_punch_type_by_emp[emp_id] = resolved_punch_type
        self.lastResultChanged.emit()

        punch_label = "VÀO CA" if resolved_punch_type == "CHECK_IN" else "TAN CA"
        if is_pin:
            success_msg = (
                f"Điểm danh {punch_label} ({resolved_punch_type}) mã PIN thành công lúc {punch_time}!\n"
                f"Mã NV: {code}"
            )
            logger.info("Điểm danh mã PIN %s THÀNH CÔNG cho emp_id=%d", resolved_punch_type, emp_id)
        else:
            success_msg = (
                f"Điểm danh {punch_label} ({resolved_punch_type}) thành công lúc {punch_time}!\n"
                f"Mã NV: {code} (Độ tin cậy: {int(confidence_score * 100)}%)"
            )
            logger.info(
                "Điểm danh %s THÀNH CÔNG nhân viên %d [score=%.3f, liveness=%.3f]",
                resolved_punch_type,
                emp_id,
                confidence_score,
                liveness_score,
            )

        self.set_state(OvalState.SUCCESS, success_msg)
        self._trigger_hold(duration_sec=3.0)

    @Slot()
    def requestPinFallback(self) -> None:
        """Slot được gọi từ QML khi người dùng bấm nút Quẹt PIN dự phòng."""
        self.set_state(OvalState.ALIGNING, "Vui lòng nhập mã PIN trên bàn phím ảo...")
        self.openPinDialogRequested.emit()

    @Slot()
    def requestEnrollment(self) -> None:
        """Slot được gọi từ QML khi người dùng bấm Đăng ký nhân viên mới."""
        self.set_state(OvalState.ALIGNING, "Vui lòng nhập mã OTP để tiếp tục đăng ký...")
        self.openEnrollmentDialogRequested.emit()

    @Slot(int)
    def recordVerifiedPinPunch(
        self,
        employee_id: int,
        employee_name: str = "",
        employee_code: str = "",
        department: str = "",
        *,
        enqueue_offline: bool | None = None,
        punch_type: str = "",
        offline_pin_verified: bool = False,
        verifier_pin_updated_at: str | None = None,
        local_record_id: str | None = None,
        site_timezone: str | None = None,
        clock_skew_ms: int | None = None,
    ) -> None:
        """Ghi nhận điểm danh PIN cho nhân viên đã xác thực (chỉ enqueue khi offline/fallback)."""
        emp_id = int(employee_id)
        if self._kiosk_unauthorized:
            self._set_punch_error(
                "KIOSK_UNAUTHORIZED",
                self._kiosk_unauthorized_message or "KIOSK_UNAUTHORIZED",
            )
            return

        should_enqueue = True if enqueue_offline is None else bool(enqueue_offline)
        if should_enqueue and self._offline_cache_expired:
            self._set_punch_error(
                self._offline_cache_expired_reason or "OFFLINE_CACHE_EXPIRED",
                "OFFLINE_CACHE_EXPIRED: Bộ đệm ngoại tuyến đã quá hạn TTL.",
            )
            return

        if self._check_and_handle_cooldown(emp_id):
            return

        self._record_attendance_punch(
            emp_id=emp_id,
            verification_method="VERIFICATION_PIN",
            confidence_score=1.0,
            async_db=True,
            employee_name=employee_name,
            employee_code=employee_code,
            department=department,
            enqueue_offline=should_enqueue,
            punch_type=punch_type,
            capture_source="KIOSK_PIN",
            offline_pin_verified=offline_pin_verified,
            verifier_pin_updated_at=verifier_pin_updated_at,
            local_record_id=local_record_id,
            site_timezone=site_timezone,
            clock_skew_ms=clock_skew_ms,
        )
