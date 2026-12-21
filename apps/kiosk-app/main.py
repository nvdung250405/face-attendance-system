"""Điểm khởi động chính của Phân hệ Trạm Điểm danh Kiosk Desktop (FAS Kiosk).

# Implements: FR-01..FR-07, FR-13, FR-19, FR-20 | Ref: UI-19..UI-23, ADR-0001..0005

Tuân thủ kiến trúc MVC/MVVM:
- QML View: resources/qml/main.qml (nạp qua QQmlApplicationEngine)
- Controller: KioskViewModel, PinController, EnrollmentController
- Hardware Acceleration: QQuickImageProvider truyền luồng camera DirectShow/OpenCV vào QML Canvas
- Model: YuNetFaceDetector, MiniFASNetLivenessGate, ArcFace, CooldownTracker, SQLiteQueueManager
"""

import platform
import sys
import threading
import uuid
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

# Thêm thư mục src vào sys.path để hỗ trợ src-layout
src_dir = Path(__file__).resolve().parent / "src"
if str(src_dir) not in sys.path:
    sys.path.insert(0, str(src_dir))

import cv2
import numpy as np
from PySide6.QtCore import QEvent, QObject, QSize, Qt, QTimer, Slot
from PySide6.QtGui import QGuiApplication
from PySide6.QtQml import QQmlApplicationEngine

from config.logger import get_logger
from config.settings import KioskConfig, settings
from core.cooldown.cooldown_tracker import CooldownTracker
from core.offline.sqlite_manager import SQLiteQueueManager
from core.offline.sync_worker import OfflineSyncWorker
from core.vision.camera_worker import CameraWorker
from core.vision.face_detector import YuNetFaceDetector
from core.vision.feature_extractor import ArcFaceFeatureExtractor
from core.vision.gallery_matcher import GalleryCacheManager
from core.vision.liveness_gate import MiniFASNetLivenessGate
from network.http_client import (
    KioskConflictError,
    KioskCooldownConflict,
    KioskHttpClient,
    KioskNetworkError,
    KioskPinError,
    KioskUnauthorizedError,
    KioskValidationError,
)
from network.stomp_worker import KioskStompWorker
from presentation.controllers.enrollment_controller import EnrollmentController
from presentation.controllers.maintenance_controller import MaintenanceExitController
from presentation.controllers.pin_controller import PinController
from presentation.providers.video_image_provider import VideoImageProvider
from presentation.viewmodels.kiosk_view_model import (
    KioskViewModel,
    evaluate_face_oval_alignment,
)
from presentation.workers.inference_worker import InferenceWorker

logger = get_logger("main")


def _dispatch_ui(fn: Callable[[], None], *, run_sync: bool = False) -> None:
    """Thực thi callback trên Qt Main Thread (hoặc đồng bộ trong test không có event loop)."""
    if run_sync or QGuiApplication.instance() is None:
        fn()
        return
    QTimer.singleShot(0, fn)


def _count_cached_pin_verifiers(sqlite_manager: Any | None) -> int:
    """Đếm số bộ xác thực PIN ngoại tuyến đang lưu trong `pin_verifiers`."""
    if sqlite_manager is None:
        return 0
    if hasattr(sqlite_manager, "count_pin_verifiers"):
        return int(sqlite_manager.count_pin_verifiers())
    if hasattr(sqlite_manager, "_get_connection") and hasattr(sqlite_manager, "_lock"):
        with sqlite_manager._lock:
            conn = sqlite_manager._get_connection()
            try:
                cur = conn.cursor()
                cur.execute("SELECT COUNT(*) FROM pin_verifiers;")
                row = cur.fetchone()
                return int(row[0]) if row else 0
            finally:
                conn.close()
    return 0


def _load_gallery_from_backend(
    http_client: KioskHttpClient,
    gallery_matcher: GalleryCacheManager,
    kiosk_view_model: KioskViewModel | None = None,
    sqlite_manager: SQLiteQueueManager | None = None,
    stomp_worker: KioskStompWorker | None = None,
    *,
    run_sync: bool = False,
) -> int:
    """Tải danh mục vector ArcFace & PIN verifiers từ Backend v1.0 khi khởi động/đối soát.

    Trả về số lượng nhân viên đã nạp (0 khi offline hoặc thất bại — không crash khởi động).
    """
    if kiosk_view_model is not None and hasattr(kiosk_view_model, "set_syncing_gallery"):
        _dispatch_ui(lambda: kiosk_view_model.set_syncing_gallery(True), run_sync=run_sync)

    try:
        rev_seq = (
            gallery_matcher.begin_reconcile()
            if hasattr(gallery_matcher, "begin_reconcile")
            else None
        )
        gallery_resp = http_client.fetch_gallery()
        count = gallery_matcher.load_gallery(gallery_resp, min_revocation_seq=rev_seq)

        site_id = gallery_resp.get("siteId")
        watermark = int(gallery_resp.get("watermark") or 0)
        ttl_hours = gallery_resp.get("offlineCacheTtlHours")

        if sqlite_manager is not None:
            if site_id is not None and hasattr(sqlite_manager, "set_site_id"):
                sqlite_manager.set_site_id(int(site_id))
            if hasattr(sqlite_manager, "set_watermark"):
                cur_wm = (
                    sqlite_manager.get_watermark()
                    if hasattr(sqlite_manager, "get_watermark")
                    else 0
                )
                sqlite_manager.set_watermark(max(cur_wm, watermark))
            if ttl_hours is not None and hasattr(sqlite_manager, "set_offline_cache_ttl_hours"):
                sqlite_manager.set_offline_cache_ttl_hours(int(ttl_hours))

        verifier_count: int | None = None
        if sqlite_manager is not None and hasattr(http_client, "fetch_pin_verifiers"):
            try:
                pin_resp = http_client.fetch_pin_verifiers()
                verifiers = pin_resp.get("verifiers") or []
                if hasattr(sqlite_manager, "upsert_pin_verifiers"):
                    sqlite_manager.upsert_pin_verifiers(verifiers, replace_all=True)
                verifier_count = len(verifiers)
                if hasattr(sqlite_manager, "set_last_sync_at"):
                    sqlite_manager.set_last_sync_at(datetime.now(UTC).isoformat())
            except KioskUnauthorizedError:
                raise
            except Exception as pin_exc:
                logger.warning("Không thể đồng bộ PIN verifiers lúc khởi động: %s", pin_exc)

        if (
            stomp_worker is not None
            and site_id is not None
            and hasattr(stomp_worker, "set_site_id")
        ):
            try:
                stomp_worker.set_site_id(int(site_id))
            except Exception as stomp_exc:
                logger.debug("Không thể cập nhật siteId cho StompWorker: %s", stomp_exc)

        if kiosk_view_model is not None:

            def _apply_vm() -> None:
                if hasattr(kiosk_view_model, "set_gallery_loaded"):
                    kiosk_view_model.set_gallery_loaded(True)
                if hasattr(kiosk_view_model, "set_site_metadata"):
                    kiosk_view_model.set_site_metadata(
                        site_id=int(site_id) if site_id is not None else None,
                        site_name=str(gallery_resp.get("siteName") or ""),
                        organization_name=str(gallery_resp.get("organizationName") or ""),
                        kiosk_code=str(gallery_resp.get("kioskCode") or ""),
                        station_title=str(gallery_resp.get("stationTitle") or ""),
                        shift_label=str(gallery_resp.get("shiftLabel") or ""),
                        site_timezone=str(gallery_resp.get("siteTimezone") or ""),
                    )
                if hasattr(kiosk_view_model, "set_offline_cache_expired"):
                    kiosk_view_model.set_offline_cache_expired(False, "")
                if hasattr(kiosk_view_model, "set_kiosk_unauthorized"):
                    kiosk_view_model.set_kiosk_unauthorized(False, "")
                if verifier_count is not None and hasattr(
                    kiosk_view_model, "_on_offline_vault_count_fetched"
                ):
                    kiosk_view_model._on_offline_vault_count_fetched(verifier_count)

            _dispatch_ui(_apply_vm, run_sync=run_sync)

        logger.info(
            "Đã nạp Gallery RAM từ Backend: %d nhân viên (siteId=%s, watermark=%s)",
            count,
            site_id,
            watermark,
        )
        return count
    except KioskUnauthorizedError as exc:
        logger.error("Từ chối truy cập Kiosk khi tải gallery [%s]: %s", exc.code, exc)
        if kiosk_view_model is not None:
            _dispatch_ui(
                lambda m=str(exc): kiosk_view_model.set_kiosk_unauthorized(True, m),
                run_sync=run_sync,
            )
        return 0
    except Exception as exc:
        logger.warning("Không thể tải gallery từ Backend lúc khởi động (offline?): %s", exc)
        return 0
    finally:
        if kiosk_view_model is not None and hasattr(kiosk_view_model, "set_syncing_gallery"):
            _dispatch_ui(lambda: kiosk_view_model.set_syncing_gallery(False), run_sync=run_sync)


def _handle_pin_submission(
    http_client: KioskHttpClient | None,
    pin_controller: PinController,
    kiosk_view_model: KioskViewModel,
    employee_code: str,
    pin: str,
    *,
    sqlite_manager: SQLiteQueueManager | None = None,
    config: KioskConfig = settings,
    run_sync: bool = False,
) -> None:
    """Xử lý xác thực PIN dự phòng trực tuyến (`/kiosk/verify-pin`) hoặc Offline PIN Vault (`ADR-0005`).

    - Khi online `/verify-pin` thành công: KHÔNG double-enqueue vào `offline_punches`.
    - Khi offline hoặc lỗi mạng thực sự: xác thực bằng `pin_security.verify_offline_pin` và lưu
      `offline_punches` với `capture_source="KIOSK_PIN"`, `offline_pin_verified=True`.
    - Chạy hoàn toàn ngoài Qt Main GUI Thread để Argon2id và SQLite I/O không làm đơ UI.
    """
    if getattr(kiosk_view_model, "kioskUnauthorized", False):
        _dispatch_ui(
            lambda: pin_controller.on_verification_error(
                getattr(kiosk_view_model, "kioskUnauthorizedMessage", "")
                or "KIOSK_UNAUTHORIZED: Trạm Kiosk chưa được cấp phép.",
                error_code="KIOSK_UNAUTHORIZED",
            ),
            run_sync=run_sync,
        )
        return

    is_online = bool(getattr(kiosk_view_model, "isOnline", True)) and http_client is not None
    pin_controller.set_status_message(
        "Đang xác thực mã PIN qua máy chủ..."
        if is_online
        else "Đang xác thực mã PIN qua kho ngoại tuyến..."
    )

    resolved_sqlite = (
        sqlite_manager
        or getattr(pin_controller, "_sqlite_manager", None)
        or getattr(pin_controller.security_manager, "sqlite_manager", None)
        or getattr(kiosk_view_model, "queue_manager", None)
    )

    def _run_offline_pin_vault() -> None:
        if getattr(kiosk_view_model, "offlineCacheExpired", False):
            _dispatch_ui(
                lambda: pin_controller.on_verification_error(
                    "OFFLINE_CACHE_EXPIRED: Bộ đệm ngoại tuyến đã quá hạn TTL. Vui lòng kết nối lại máy chủ.",
                    error_code="OFFLINE_CACHE_EXPIRED",
                ),
                run_sync=run_sync,
            )
            return

        if resolved_sqlite is None or _count_cached_pin_verifiers(resolved_sqlite) == 0:
            _dispatch_ui(
                lambda: pin_controller.on_verification_error(
                    "Trạm đang ngoại tuyến và chưa có kho xác thực PIN cục bộ.",
                    error_code="OFFLINE_PIN_UNAVAILABLE",
                ),
                run_sync=run_sync,
            )
            return

        verify_fn = getattr(pin_controller.security_manager, "verify_offline_pin", None)
        if not callable(verify_fn):
            _dispatch_ui(
                lambda: pin_controller.on_verification_error(
                    "Kho xác thực PIN ngoại tuyến không khả dụng.",
                    error_code="VAULT_UNAVAILABLE",
                ),
                run_sync=run_sync,
            )
            return

        res = verify_fn(
            employee_code=employee_code,
            pin=pin,
            kiosk_secret=config.kiosk_secret_token,
            kiosk_id=config.kiosk_id,
            offline_cache_expired=bool(getattr(kiosk_view_model, "offlineCacheExpired", False)),
        )

        if res.status_code in ("OFFLINE_CACHE_EXPIRED", "CLOCK_ROLLBACK"):
            _dispatch_ui(
                lambda code=res.status_code, msg=res.message: (
                    kiosk_view_model.set_offline_cache_expired(True, code),
                    pin_controller.on_verification_error(msg, error_code=code),
                ),
                run_sync=run_sync,
            )
            return

        if res.status_code == "PIN_LOCKED":
            _dispatch_ui(
                lambda msg=res.message, uk=res.employee_code or employee_code: (
                    pin_controller.on_backend_lockout(locked_until=None, message=msg, user_key=uk)
                ),
                run_sync=run_sync,
            )
            return

        if res.status_code == "INVALID_PIN":
            _dispatch_ui(
                lambda st=res.lockout_status, msg=res.message, uk=res.employee_code or employee_code: (
                    pin_controller.on_offline_verification_failure(
                        status=st, message=msg, user_key=uk, error_code="PIN_INVALID"
                    )
                ),
                run_sync=run_sync,
            )
            return

        if res.status_code == "VERIFIER_NOT_FOUND":
            _dispatch_ui(
                lambda msg=res.message: pin_controller.on_verification_error(
                    msg, error_code="PIN_NOT_CONFIGURED"
                ),
                run_sync=run_sync,
            )
            return

        if not res.verified or res.user_id is None:
            _dispatch_ui(
                lambda msg=res.message, code=res.status_code: pin_controller.on_verification_error(
                    msg, error_code=code
                ),
                run_sync=run_sync,
            )
            return

        cooldown_tracker = getattr(kiosk_view_model, "cooldown_tracker", None)
        if cooldown_tracker is not None:
            cd_status = cooldown_tracker.check_cooldown(res.user_id)
            if cd_status.is_in_cooldown:
                _dispatch_ui(
                    lambda sec=cd_status.remaining_seconds: pin_controller.on_verification_error(
                        f"Bạn vừa điểm danh rồi! Vui lòng chờ {sec}s",
                        error_code="COOLDOWN_ACTIVE",
                    ),
                    run_sync=run_sync,
                )
                return

        last_p = (
            resolved_sqlite.get_last_punch_type(res.user_id)
            if hasattr(resolved_sqlite, "get_last_punch_type")
            else None
        )
        resolved_pt = "CHECK_OUT" if last_p == "CHECK_IN" else "CHECK_IN"
        local_rec_id = str(uuid.uuid4())
        punch_iso = datetime.now(UTC).isoformat()
        drift_sec = float(getattr(http_client, "clock_drift_offset", 0.0) if http_client else 0.0)
        skew_ms = int(round(drift_sec * 1000.0))
        site_tz = getattr(kiosk_view_model, "siteTimezone", "Asia/Ho_Chi_Minh")

        resolved_sqlite.enqueue_punch(
            employee_id=res.user_id,
            punch_type=resolved_pt,
            verification_method="VERIFICATION_PIN",
            capture_source="KIOSK_PIN",
            confidence_score=1.0,
            kiosk_id=config.kiosk_id,
            punch_timestamp=punch_iso,
            local_record_id=local_rec_id,
            site_timezone=site_tz,
            offline_pin_verified=True,
            verifier_pin_updated_at=res.verifier_pin_updated_at,
            clock_skew_ms=skew_ms,
        )
        unsynced = (
            resolved_sqlite.get_unsynced_count()
            if hasattr(resolved_sqlite, "get_unsynced_count")
            else None
        )
        dlq = resolved_sqlite.get_dlq_count() if hasattr(resolved_sqlite, "get_dlq_count") else None

        def _on_offline_ok() -> None:
            pin_controller.on_verification_success(user_key=res.employee_code or employee_code)
            kiosk_view_model.displayOfflineQueuedPunchResult(
                employee_id=res.user_id,
                employee_name=res.full_name or "",
                employee_code=res.employee_code or employee_code,
                punch_type=resolved_pt,
                pending_count=unsynced,
                dlq_count=dlq,
            )

        _dispatch_ui(_on_offline_ok, run_sync=run_sync)

    def _worker() -> None:
        if not is_online:
            _run_offline_pin_vault()
            return

        try:
            idem_key = str(uuid.uuid4())
            punch_iso = datetime.now(UTC).isoformat()
            raw = http_client.verify_pin(
                employee_code,
                pin,
                punch_timestamp=punch_iso,
                idempotency_key=idem_key,
            )
            data = raw.get("data", raw) if isinstance(raw, dict) else {}
            user_id = int(data.get("userId") or data.get("employeeId") or 0)
            if user_id <= 0:
                _dispatch_ui(
                    lambda: pin_controller.on_verification_error(
                        "Không xác định được nhân viên từ phản hồi máy chủ.",
                        error_code="VALIDATION_FAILED",
                    ),
                    run_sync=run_sync,
                )
                return

            def _on_online_success() -> None:
                pin_controller.on_verification_success(user_key=employee_code)
                kiosk_view_model.recordOnlinePunchResult(data, capture_source="KIOSK_PIN")

            _dispatch_ui(_on_online_success, run_sync=run_sync)
        except KioskPinError as exc:
            err_code = str(getattr(exc, "code", "") or "PIN_INVALID")
            locked_until = exc.locked_until
            err_msg = str(exc)

            def _on_pin_err(
                code: str = err_code,
                locked: str | None = locked_until,
                msg: str = err_msg,
            ) -> None:
                if code == "PIN_LOCKED" or locked:
                    pin_controller.on_backend_lockout(
                        locked_until=locked, message=msg, user_key=employee_code
                    )
                elif code == "PIN_NOT_CONFIGURED":
                    pin_controller.on_verification_error(msg, error_code="PIN_NOT_CONFIGURED")
                else:
                    pin_controller.on_verification_failure(
                        user_key=employee_code, message=msg, error_code=code
                    )

            _dispatch_ui(_on_pin_err, run_sync=run_sync)
        except KioskCooldownConflict as exc:
            msg = str(exc) or "Bạn vừa điểm danh rồi! Vui lòng chờ hết cooldown 120s."
            _dispatch_ui(
                lambda m=msg: pin_controller.on_verification_error(m, error_code="COOLDOWN_ACTIVE"),
                run_sync=run_sync,
            )
        except KioskConflictError as exc:
            code = str(getattr(exc, "code", "") or "PERIOD_LOCKED")
            msg = str(exc) or "Kỳ chấm công đã bị khóa."
            _dispatch_ui(
                lambda m=msg, c=code: pin_controller.on_verification_error(m, error_code=c),
                run_sync=run_sync,
            )
        except KioskUnauthorizedError as exc:
            msg = str(exc) or "KIOSK_UNAUTHORIZED"
            _dispatch_ui(
                lambda m=msg: (
                    kiosk_view_model.set_kiosk_unauthorized(True, m),
                    pin_controller.on_verification_error(m, error_code="KIOSK_UNAUTHORIZED"),
                ),
                run_sync=run_sync,
            )
        except KioskValidationError as exc:
            code = str(getattr(exc, "code", "") or "VALIDATION_FAILED")
            msg = str(exc)
            _dispatch_ui(
                lambda m=msg, c=code: pin_controller.on_verification_error(m, error_code=c),
                run_sync=run_sync,
            )
        except KioskNetworkError as exc:
            logger.warning("verify_pin lỗi mạng (%s) -> thử fallback Offline PIN Vault", exc)
            _dispatch_ui(
                lambda m=str(exc): kiosk_view_model._on_network_status_changed(False, m),
                run_sync=run_sync,
            )
            if resolved_sqlite is not None and _count_cached_pin_verifiers(resolved_sqlite) > 0:
                _run_offline_pin_vault()
            else:
                msg = f"Không thể kết nối máy chủ xác thực PIN: {exc}"
                _dispatch_ui(
                    lambda m=msg: pin_controller.on_verification_error(
                        m, error_code="NETWORK_ERROR"
                    ),
                    run_sync=run_sync,
                )
        except Exception as exc:
            logger.warning("Lỗi xử lý xác thực PIN: %s", exc)
            _dispatch_ui(
                lambda: pin_controller.on_verification_error(
                    "Đã xảy ra lỗi khi xác thực PIN. Vui lòng thử lại.",
                    error_code="SYSTEM_ERROR",
                ),
                run_sync=run_sync,
            )

    if run_sync:
        _worker()
    else:
        threading.Thread(target=_worker, daemon=True, name="pin-verify-worker").start()


class DemoEnrollHandler(QObject):
    """QObject sống ở main thread để xử lý --demo-enroll qua queued connection."""

    def __init__(
        self,
        detector: YuNetFaceDetector,
        extractor: ArcFaceFeatureExtractor,
        gallery_matcher: GalleryCacheManager,
        employee_id: int,
        parent: QObject | None = None,
    ) -> None:
        super().__init__(parent)
        self._detector = detector
        self._extractor = extractor
        self._gallery_matcher = gallery_matcher
        self._employee_id = employee_id
        self._done = False
        self._stable_count = 0
        self._target_frames = 8
        self._best_aligned = None
        self._best_sharpness = 0.0

    @Slot(object)
    def handle_frame(self, frame: np.ndarray | None) -> None:
        """Xử lý một khung hình camera để tự động ghi nhận khuôn mặt demo."""
        if self._done or frame is None or frame.size == 0:
            return
        try:
            det = self._detector.detect_face(frame)
            if det is None or det.is_tilted or not det.is_valid_size:
                self._stable_count = 0
                return

            is_aligned, _ = evaluate_face_oval_alignment(frame.shape, det.bbox)
            if not is_aligned:
                self._stable_count = 0
                return

            fh, fw = frame.shape[:2]
            x, y, w, h = det.bbox
            roi = frame[max(0, y) : min(fh, y + h), max(0, x) : min(fw, x + w)]
            if roi.size > 0:
                gray_roi = cv2.cvtColor(roi, cv2.COLOR_BGR2GRAY)
                sharpness = float(cv2.Laplacian(gray_roi, cv2.CV_64F).var())
            else:
                sharpness = 0.0

            aligned = self._extractor.align_face(frame, det.landmarks)
            self._stable_count += 1
            cnt = self._stable_count

            if sharpness > self._best_sharpness:
                self._best_sharpness = sharpness
                self._best_aligned = aligned

            if cnt % 3 == 0 and cnt < self._target_frames:
                logger.info(
                    "[DEMO-ENROLL] Đang giữ yên khuôn mặt để lấy nét... (%d/%d frames)",
                    cnt,
                    self._target_frames,
                )

            if cnt >= self._target_frames:
                best_crop = self._best_aligned if self._best_aligned is not None else aligned
                vec = self._extractor.extract_vector(best_crop)
                self._gallery_matcher.add_or_update_employee(self._employee_id, vec)
                self._done = True
                logger.info(
                    "[DEMO-ENROLL] Đã lấy nét thành công! Đã lưu khuôn mặt vào RAM Gallery cho Mã NV: %d!",
                    self._employee_id,
                )
        except Exception as exc:
            logger.warning("Lỗi trong quá trình demo-enroll: %s", exc)


@dataclass(frozen=True)
class RuntimeConfig:
    """Cấu hình thực thi sau khi phân giải CLI args và KioskConfig."""

    is_prod_mode: bool
    is_dev_mode: bool
    allow_no_liveness: bool
    demo_mode: bool
    liveness_threshold: float
    demo_enroll_id: int | None
    no_camera: bool


def build_runtime_config(config: KioskConfig = settings) -> RuntimeConfig:
    """Phân giải cấu hình thực thi từ KioskConfig (.env) và thực thi cô lập nghiêm ngặt cho Production."""
    is_prod_mode = bool(config.is_production)

    if is_prod_mode:
        if config.no_liveness or config.demo_mode or config.demo_enroll_id is not None:
            raise SystemExit(
                "SECURITY ERROR: KIOSK_NO_LIVENESS, KIOSK_DEMO_MODE, and KIOSK_DEMO_ENROLL_ID "
                "are forbidden in production mode!"
            )
        try:
            config.validate_production_secret(force_prod=True)
            config.validate_production_transport(force_prod=True)
            config.validate_production_exit_pin(force_prod=True)
        except ValueError as exc:
            raise SystemExit(f"SECURITY ERROR: {exc}") from exc

        is_dev_mode = False
        allow_no_liveness = False
        demo_effective = False
    else:
        is_dev_mode = bool(config.is_development or config.demo_mode)
        allow_no_liveness = bool(config.no_liveness or config.demo_mode)
        demo_effective = bool(config.demo_mode)

    return RuntimeConfig(
        is_prod_mode=is_prod_mode,
        is_dev_mode=is_dev_mode,
        allow_no_liveness=allow_no_liveness,
        demo_mode=demo_effective,
        liveness_threshold=float(config.liveness_threshold),
        demo_enroll_id=config.demo_enroll_id,
        no_camera=bool(config.no_camera),
    )


class KioskLockdownEventFilter(QObject):
    """Bộ lọc sự kiện Qt nhằm khóa phím tắt hệ điều hành và ngăn đóng cửa sổ ở chế độ --prod."""

    def __init__(
        self,
        target_window: QObject,
        parent: QObject | None = None,
        on_maintenance_shortcut: Callable[[], None] | None = None,
    ) -> None:
        super().__init__(parent)
        self._target_window = target_window
        self._allow_close = False
        self._on_maintenance_shortcut = on_maintenance_shortcut

    def allow_shutdown(self) -> None:
        """Cho phép đóng cửa sổ khi ứng dụng thực hiện thoát có kiểm soát."""
        self._allow_close = True

    def eventFilter(self, watched: QObject, event: QEvent) -> bool:
        """Chặn sự kiện Close và các tổ hợp phím thoát hệ điều hành trong Production."""
        etype = event.type()
        if etype == QEvent.Type.Close and watched is self._target_window and not self._allow_close:
            event.ignore()
            return True

        if etype in (QEvent.Type.KeyPress, QEvent.Type.ShortcutOverride):
            key = event.key()
            mods = event.modifiers()
            alt_held = bool(mods & Qt.KeyboardModifier.AltModifier)
            ctrl_held = bool(mods & Qt.KeyboardModifier.ControlModifier)
            shift_held = bool(mods & Qt.KeyboardModifier.ShiftModifier)
            meta_held = bool(mods & Qt.KeyboardModifier.MetaModifier)

            if (
                etype == QEvent.Type.KeyPress
                and ctrl_held
                and shift_held
                and alt_held
                and key == Qt.Key.Key_X
            ):
                event.accept()
                if self._on_maintenance_shortcut is not None:
                    self._on_maintenance_shortcut()
                return True

            blocked_alt = alt_held and key in (Qt.Key.Key_F4, Qt.Key.Key_Tab, Qt.Key.Key_Escape)
            blocked_ctrl = ctrl_held and key in (Qt.Key.Key_W, Qt.Key.Key_Q)
            blocked_meta = meta_held or key in (
                Qt.Key.Key_Meta,
                Qt.Key.Key_Super_L,
                Qt.Key.Key_Super_R,
            )

            if blocked_alt or blocked_ctrl or blocked_meta:
                event.accept()
                return True

        return super().eventFilter(watched, event)


def init_ai_pipeline(
    enable_liveness: bool = True,
    liveness_threshold: float | None = None,
) -> tuple[
    YuNetFaceDetector | None,
    MiniFASNetLivenessGate | None,
    ArcFaceFeatureExtractor | None,
]:
    """Khởi tạo bộ 3 mô hình AI nếu tệp trọng số ONNX đã sẵn sàng."""
    detector = None
    liveness_gate = None
    extractor = None

    if settings.yunet_model_path.exists():
        try:
            detector = YuNetFaceDetector(settings.yunet_model_path)
            logger.info("Mô hình AI: YuNet Face Detector        -> [SẴN SÀNG]")
        except Exception as exc:
            logger.warning("Không thể nạp YuNet: %s", exc)
    else:
        logger.warning("Chưa có tệp trọng số YuNet tại %s", settings.yunet_model_path)

    if not enable_liveness:
        logger.info(
            "Mô hình AI: MiniFASNet Liveness Gate   -> [ĐÃ TẮT QUA .env (KIOSK_NO_LIVENESS/KIOSK_DEMO_MODE)]"
        )
    elif settings.minifasnet_model_path.exists():
        try:
            liveness_gate = MiniFASNetLivenessGate(
                settings.minifasnet_model_path,
                threshold=liveness_threshold,
            )
            logger.info(
                "Mô hình AI: MiniFASNet Liveness Gate   -> [SẴN SÀNG] (threshold=%.2f)",
                liveness_gate.threshold,
            )
        except Exception as exc:
            logger.warning("Không thể nạp MiniFASNet: %s", exc)
    else:
        logger.warning("Chưa có tệp trọng số MiniFASNet tại %s", settings.minifasnet_model_path)

    if settings.arcface_model_path.exists():
        try:
            extractor = ArcFaceFeatureExtractor(settings.arcface_model_path)
            logger.info("Mô hình AI: ArcFace MobileFaceNet      -> [SẴN SÀNG]")
        except Exception as exc:
            logger.warning("Không thể nạp ArcFace: %s", exc)
    else:
        logger.warning("Chưa có tệp trọng số ArcFace tại %s", settings.arcface_model_path)

    return detector, liveness_gate, extractor


def _apply_enrollment_completed_to_gallery(
    payload: dict[str, Any],
    gallery_matcher: GalleryCacheManager | None,
) -> None:
    """Cập nhật tức thì 3 vector đa tư thế vào RAM Gallery sau khi đăng ký thành công (không dùng np.mean)."""
    if gallery_matcher is None or not isinstance(payload, dict):
        return
    user_id = payload.get("userId") or payload.get("employeeId")
    templates = payload.get("templates")
    if not user_id or not templates or not isinstance(templates, list):
        return
    meta = {
        "name": str(payload.get("employeeName") or payload.get("fullName") or ""),
        "code": str(payload.get("employeeCode") or f"NV-{int(user_id)}"),
        "dept": str(payload.get("department") or ""),
    }
    gallery_matcher.add_or_update_employee(int(user_id), templates, metadata=meta)
    logger.info(
        "Đã tự động cập nhật %d template cho userId=%d vào Gallery RAM sau khi hoàn tất đăng ký!",
        len(templates),
        int(user_id),
    )


def main() -> int:
    """Hàm khởi động chính của ứng dụng Kiosk Desktop."""
    logger.info("=" * 60)
    logger.info("KHỞI ĐỘNG PHÂN HỆ TRẠM ĐIỂM DANH KIOSK DESKTOP (FAS - QML MVC)")
    logger.info("=" * 60)
    logger.info("Phiên bản Python: %s (%s)", platform.python_version(), platform.platform())
    logger.info("Kiosk ID:        %s", settings.kiosk_id)
    logger.info("Backend REST:    %s", settings.backend_url)
    logger.info("WebSocket STOMP: %s", settings.stomp_ws_url)
    if settings.is_default_secret:
        logger.warning(
            "CẢNH BÁO BẢO MẬT: Trạm Kiosk đang dùng KIOSK_SECRET_TOKEN mặc định! "
            "Trong môi trường Production, bắt buộc cấu hình token riêng biệt qua biến môi trường."
        )
    logger.info(
        "Camera Index:    %d (%dx%d @ %d FPS)",
        settings.camera_device_index,
        settings.camera_frame_width,
        settings.camera_frame_height,
        settings.camera_fps,
    )
    runtime = build_runtime_config(settings)

    if runtime.demo_mode:
        logger.info("Chế độ vận hành: [DEMO DEV]")
    elif runtime.is_dev_mode:
        logger.info("Chế độ vận hành: [DEVELOPMENT MODE]")
    else:
        logger.info("Chế độ vận hành: [PRODUCTION CLEAN]")

    if runtime.allow_no_liveness:
        logger.info("Ngưỡng Liveness: [ĐÃ BỎ QUA (KIOSK_NO_LIVENESS / KIOSK_DEMO_MODE)]")
    else:
        logger.info("Ngưỡng Liveness: %.2f", runtime.liveness_threshold)
    logger.info("Ngưỡng Cosine:   %.2f", settings.cosine_similarity_threshold)
    logger.info("Thời gian chờ:   %d giây (Cooldown)", settings.cooldown_seconds)

    # 1. Khởi tạo QGuiApplication
    app = QGuiApplication.instance()
    if app is None:
        app = QGuiApplication(sys.argv)

    app.setApplicationName("FAS Kiosk Desktop")
    app.setOrganizationName("FaceAttendanceSystem")

    # 2. Khởi tạo CSDL SQLite WAL và hàng đợi ngoại tuyến
    queue_manager = SQLiteQueueManager(settings.db_path)

    # 3. Khởi tạo CooldownTracker, GalleryCacheManager và KioskHttpClient
    cooldown_tracker = CooldownTracker(settings.cooldown_seconds)
    gallery_matcher = GalleryCacheManager(
        default_threshold=settings.cosine_similarity_threshold,
        site_id=settings.site_id,
        offline_cache_ttl_hours=settings.offline_cache_ttl_hours,
    )
    http_client = KioskHttpClient(
        base_url=settings.backend_url,
        kiosk_id=settings.kiosk_id,
        secret_token=settings.kiosk_secret_token,
    )

    # 4. Nạp bộ 3 mô hình AI ONNX
    detector, liveness_gate, extractor = init_ai_pipeline(
        enable_liveness=not runtime.allow_no_liveness,
        liveness_threshold=runtime.liveness_threshold,
    )

    # 5. Khởi tạo OfflineSyncWorker (20m reconcile, 60s ping, batch sync, TTL guard)
    sync_worker = OfflineSyncWorker(
        queue_manager=queue_manager,
        backend_url=settings.backend_url,
        kiosk_id=settings.kiosk_id,
        secret_token=settings.kiosk_secret_token,
        http_client=http_client,
        gallery_matcher=gallery_matcher,
    )

    # 6. Khởi tạo VideoImageProvider & Controllers
    image_provider = VideoImageProvider()
    pin_controller = PinController(sqlite_manager=queue_manager)
    maintenance_controller = MaintenanceExitController(
        exit_pin_hash=settings.admin_exit_pin_hash,
        is_prod_mode=runtime.is_prod_mode,
    )
    enrollment_controller = EnrollmentController(
        detector=detector,
        extractor=extractor,
        liveness_gate=liveness_gate,
        http_client=http_client,
        demo_mode=runtime.demo_mode,
        async_mode=True,
    )
    if getattr(enrollment_controller, "worker", None) is not None:
        enrollment_controller.worker.allow_no_liveness = runtime.allow_no_liveness

    # 6a. Khởi tạo InferenceWorker (nhận diện AI nền; persistence do KioskViewModel điều phối qua /kiosk/punch hoặc fallback SQLite)
    inference_worker = InferenceWorker(
        detector=detector,
        liveness_gate=liveness_gate,
        extractor=extractor,
        gallery_matcher=gallery_matcher,
        cooldown_tracker=cooldown_tracker,
        queue_manager=None,
        stability_threshold=8,
        allow_no_liveness=runtime.allow_no_liveness,
        demo_mode=runtime.demo_mode,
    )
    inference_worker.start()

    # 6b. Khởi tạo KioskStompWorker (`/ws`, `/topic/kiosk-gallery/{siteId}`)
    stomp_worker = KioskStompWorker(
        gallery_matcher=gallery_matcher,
        ws_url=settings.stomp_ws_url,
        site_id=settings.site_id,
        kiosk_id=settings.kiosk_id,
        secret_token=settings.kiosk_secret_token,
        sqlite_manager=queue_manager,
    )

    kiosk_view_model = KioskViewModel(
        image_provider=image_provider,
        detector=detector,
        liveness_gate=liveness_gate,
        extractor=extractor,
        gallery_matcher=gallery_matcher,
        cooldown_tracker=cooldown_tracker,
        queue_manager=queue_manager,
        sync_worker=sync_worker,
        http_client=http_client,
        stability_threshold=8,
        enrollment_controller=enrollment_controller,
        pin_controller=pin_controller,
        is_dev_mode=runtime.is_dev_mode,
        allow_no_liveness=runtime.allow_no_liveness,
        demo_mode=runtime.demo_mode,
        inference_worker=inference_worker,
        stomp_worker=stomp_worker,
    )

    # 6c. Kết nối luồng xác thực PIN dự phòng (online `/verify-pin` + Offline PIN Vault)
    pin_controller.pinSubmitted.connect(
        lambda employee_code, pin: _handle_pin_submission(
            http_client,
            pin_controller,
            kiosk_view_model,
            employee_code,
            pin,
            sqlite_manager=queue_manager,
            config=settings,
        )
    )

    # 6d. Đối soát lại Gallery + PIN verifiers + DLQ khi mạng/STOMP khôi phục hoặc hụt watermark
    def _reconcile_all() -> None:
        kiosk_view_model.set_syncing_gallery(True)

        def _bg() -> None:
            try:
                sync_worker.reconcile()
            finally:
                _dispatch_ui(lambda: kiosk_view_model.set_syncing_gallery(False))

        threading.Thread(target=_bg, daemon=True, name="kiosk-reconcile-worker").start()

    kiosk_view_model.galleryReconcileRequested.connect(_reconcile_all)

    # 7. Khởi động luồng nền STOMP và Sync SAU khi view model đã kết nối signal
    stomp_worker.start()
    sync_worker.start()

    # 7a. Khởi tạo luồng camera
    camera_worker = None
    if runtime.no_camera:
        kiosk_view_model.set_camera_status("camera_unavailable")
    else:
        try:
            camera_worker = CameraWorker(
                device_index=settings.camera_device_index,
                width=settings.camera_frame_width,
                height=settings.camera_frame_height,
                target_fps=settings.camera_fps,
            )
            demo_enroll_handler = None
            if (
                runtime.demo_enroll_id is not None
                and extractor is not None
                and detector is not None
            ):
                demo_enroll_handler = DemoEnrollHandler(
                    detector, extractor, gallery_matcher, runtime.demo_enroll_id
                )
                camera_worker.frame_ready.connect(demo_enroll_handler.handle_frame)

            def _on_camera_status(ok: bool, _msg: str) -> None:
                if not ok:
                    kiosk_view_model.set_camera_status("camera_unavailable")
                elif kiosk_view_model.cameraStatus == "camera_unavailable":
                    kiosk_view_model.set_camera_status("camera_initializing")

            camera_worker.camera_status.connect(_on_camera_status)
            camera_worker.frame_ready.connect(kiosk_view_model.process_camera_frame)
            camera_worker.frame_ready.connect(enrollment_controller.process_capture_frame)
            camera_worker.start()
            logger.info("Luồng camera DirectShow đã khởi động thành công.")
        except Exception as exc:
            kiosk_view_model.set_camera_status("camera_unavailable")
            logger.warning("Không thể mở webcam vật lý: %s. Chuyển sang chế độ không camera.", exc)

    def _on_enrollment_completed(payload: dict) -> None:
        try:
            _apply_enrollment_completed_to_gallery(payload, gallery_matcher)
        except Exception as exc:
            logger.warning("Không thể lưu nhân viên mới vào Gallery RAM: %s", exc)

    enrollment_controller.enrollmentCompleted.connect(_on_enrollment_completed)

    # 8. Khởi tạo QQmlApplicationEngine và đăng ký Controllers / Providers
    engine = QQmlApplicationEngine()
    engine.addImageProvider("camera", image_provider)

    context = engine.rootContext()
    context.setContextProperty("isProdMode", runtime.is_prod_mode)
    context.setContextProperty("kioskViewModel", kiosk_view_model)
    context.setContextProperty("pinController", pin_controller)
    context.setContextProperty("enrollmentController", enrollment_controller)
    context.setContextProperty("maintenanceController", maintenance_controller)

    qml_dir = Path(__file__).resolve().parent / "resources" / "qml"
    engine.addImportPath(str(qml_dir))

    main_qml_path = qml_dir / "main.qml"
    engine.load(str(main_qml_path))

    if not engine.rootObjects():
        logger.error("Không thể nạp tệp giao diện QML tại %s", main_qml_path)
        return -1

    root_window = engine.rootObjects()[0]
    lockdown_filter: KioskLockdownEventFilter | None = None

    def _perform_maintenance_exit() -> None:
        if lockdown_filter is not None:
            lockdown_filter.allow_shutdown()
        root_window.close()
        app.quit()

    maintenance_controller.exitAuthorized.connect(_perform_maintenance_exit)

    if runtime.is_prod_mode:
        root_window.setFlags(
            Qt.WindowType.Window
            | Qt.WindowType.FramelessWindowHint
            | Qt.WindowType.WindowStaysOnTopHint
        )
        lockdown_filter = KioskLockdownEventFilter(
            target_window=root_window,
            parent=app,
            on_maintenance_shortcut=maintenance_controller.requestOpenDialog,
        )
        app.installEventFilter(lockdown_filter)
        app.aboutToQuit.connect(lockdown_filter.allow_shutdown)
        root_window.showFullScreen()
        logger.info(
            "Đã kích hoạt chế độ Kiosk Lockdown (Frameless FullScreen + WindowStaysOnTopHint + OS Shortcut Guard)."
        )
    else:
        primary_screen = app.primaryScreen()
        if primary_screen:
            avail = primary_screen.availableGeometry()
            if avail.width() <= avail.height():
                target_w = avail.width()
                target_h = avail.height()
                pos_x = avail.x()
                pos_y = avail.y()
            else:
                target_h = min(1920, int(avail.height() * 0.92))
                target_w = int(target_h * (1080.0 / 1920.0))
                pos_x = avail.x() + (avail.width() - target_w) // 2
                pos_y = avail.y() + (avail.height() - target_h) // 2

            root_window.setGeometry(pos_x, pos_y, target_w, target_h)
            root_window.setMinimumSize(QSize(target_w, target_h))
            root_window.setMaximumSize(QSize(target_w, target_h))
        root_window.show()

    # Nạp danh mục vector khuôn mặt & PIN verifiers từ Backend ở luồng nền sau khi hiển thị cửa sổ
    threading.Thread(
        target=_load_gallery_from_backend,
        args=(http_client, gallery_matcher, kiosk_view_model, queue_manager, stomp_worker),
        daemon=True,
        name="startup-gallery-loader",
    ).start()

    logger.info("-" * 60)
    logger.info("Giao diện Kiosk QML Desktop đã hiển thị thành công qua Scene Graph.")
    logger.info("=" * 60)

    exit_code = app.exec()

    # 10. Dọn dẹp tài nguyên khi thoát
    if lockdown_filter is not None:
        lockdown_filter.allow_shutdown()
    if camera_worker is not None and camera_worker.isRunning():
        camera_worker.stop()
    if inference_worker.isRunning():
        inference_worker.stop()
    enrollment_controller.stop()
    pin_controller.shutdown()
    kiosk_view_model.shutdown()
    if stomp_worker.isRunning():
        stomp_worker.stop()
    if sync_worker.isRunning():
        sync_worker.stop()
    http_client.close()

    return exit_code


if __name__ == "__main__":
    sys.exit(main())
