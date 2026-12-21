"""Bộ ca kiểm thử cho KioskViewModel và kết nối InferenceWorker / SQLite / HTTPX.

# Implements: FR-01, FR-02, FR-03, FR-04, FR-05, FR-20 | Ref: UI-19, UI-20, UI-21, ADR-0001, ADR-0002, ADR-0005
"""

import threading
import time
from unittest.mock import MagicMock

import httpx
import numpy as np

from core.cooldown.cooldown_tracker import CooldownTracker
from core.offline.sqlite_manager import SQLiteQueueManager
from core.vision.face_detector import FaceDetectionResult
from core.vision.gallery_matcher import GalleryCacheManager
from network.http_client import KioskHttpClient
from presentation.providers.video_image_provider import VideoImageProvider
from presentation.viewmodels.kiosk_view_model import (
    KioskViewModel,
    OvalState,
    evaluate_face_oval_alignment,
)
from presentation.viewmodels.oval_alignment import MAX_OVAL_FACE_RATIO, MIN_OVAL_FACE_RATIO
from presentation.workers.inference_worker import InferenceWorker


def _create_mock_detection(
    is_tilted: bool = False,
    is_valid_size: bool = True,
    bbox: tuple[int, int, int, int] | None = None,
) -> FaceDetectionResult:
    """Tạo đối tượng FaceDetectionResult giả lập cho test."""
    if bbox is None:
        if not is_valid_size:
            bbox = (300, 180, 40, 40)
        else:
            bbox = (270, 137, 100, 110)

    landmarks = np.array(
        [
            [bbox[0] + 30, bbox[1] + 30],
            [bbox[0] + 70, bbox[1] + 30],
            [bbox[0] + 50, bbox[1] + 55],
            [bbox[0] + 35, bbox[1] + 85],
            [bbox[0] + 65, bbox[1] + 85],
        ],
        dtype=np.float32,
    )
    yaw = 25.0 if is_tilted else 2.0
    return FaceDetectionResult(
        bbox=bbox,
        landmarks=landmarks,
        score=0.98,
        euler_angles=(yaw, 0.0, 0.0),
        is_valid_size=is_valid_size,
        is_tilted=is_tilted,
    )


def test_kiosk_view_model_initial_state(qapp):
    """Kiểm tra khởi tạo ban đầu của KioskViewModel (không hardcode NVD)."""
    vm = KioskViewModel()
    assert vm.ovalState == OvalState.IDLE
    assert "nhìn vào khung hình" in vm.message.lower()
    assert not vm.isProcessing
    assert vm.pendingSyncCount == 0
    assert vm.offlineCacheExpired is False
    assert vm.kioskUnauthorized is False
    assert "NVD" not in vm.organizationName
    assert "NVD" not in vm.stationLabel
    assert "Ca sáng" not in vm.shiftLabel


def test_kiosk_view_model_never_runs_sync_ai_on_ui_thread(qapp):
    """Đảm bảo KioskViewModel.process_camera_frame không gọi detector/liveness/extractor trên UI thread."""
    detector = MagicMock()
    liveness = MagicMock()
    extractor = MagicMock()
    matcher = MagicMock(spec=GalleryCacheManager)

    vm = KioskViewModel(
        detector=detector,
        liveness_gate=liveness,
        extractor=extractor,
        gallery_matcher=matcher,
    )
    vm.setStandby(False)
    dummy_frame = np.zeros((480, 640, 3), dtype=np.uint8)
    vm.process_camera_frame(dummy_frame)

    detector.detect_face.assert_not_called()
    liveness.predict.assert_not_called()
    extractor.extract_vector.assert_not_called()
    matcher.match.assert_not_called()


def test_kiosk_view_model_no_face_idle(qapp):
    """Kiểm tra luồng khi không phát hiện thấy khuôn mặt qua InferenceWorker."""
    detector = MagicMock()
    detector.detect_face.return_value = None

    worker = InferenceWorker(detector=detector)
    worker.set_standby(False)
    vm = KioskViewModel(inference_worker=worker)
    vm.setStandby(False)

    dummy_frame = np.zeros((480, 640, 3), dtype=np.uint8)
    worker._process_frame(dummy_frame)
    qapp.processEvents()

    assert vm.ovalState == OvalState.IDLE
    assert "nhìn vào khung hình" in vm.message


def test_kiosk_view_model_tilted_face_aligning(qapp):
    """Kiểm tra phản hồi hướng dẫn khi mặt bị nghiêng góc lớn qua InferenceWorker."""
    detector = MagicMock()
    detector.detect_face.return_value = _create_mock_detection(is_tilted=True)

    worker = InferenceWorker(detector=detector)
    vm = KioskViewModel(inference_worker=worker)
    vm.setStandby(False)

    dummy_frame = np.zeros((480, 640, 3), dtype=np.uint8)
    worker._process_frame(dummy_frame)
    qapp.processEvents()

    assert vm.ovalState == OvalState.ALIGNING
    assert "giữ thẳng mặt" in vm.message.lower()


def test_kiosk_view_model_small_face_aligning(qapp):
    """Kiểm tra hướng dẫn đứng lại gần khi mặt quá nhỏ qua InferenceWorker."""
    detector = MagicMock()
    detector.detect_face.return_value = _create_mock_detection(is_valid_size=False)

    worker = InferenceWorker(detector=detector)
    vm = KioskViewModel(inference_worker=worker)
    vm.setStandby(False)

    dummy_frame = np.zeros((480, 640, 3), dtype=np.uint8)
    worker._process_frame(dummy_frame)
    qapp.processEvents()

    assert vm.ovalState == OvalState.ALIGNING
    assert "gần camera" in vm.message.lower()


def test_kiosk_view_model_spoof_detection_error(qapp):
    """Kiểm tra cảnh báo đỏ khi bị MiniFASNet từ chối sau 3-frame smoothing."""
    detector = MagicMock()
    detector.detect_face.return_value = _create_mock_detection()

    liveness_gate = MagicMock()
    liveness_gate.threshold = 0.85
    liveness_gate.predict.return_value = 0.15

    worker = InferenceWorker(
        detector=detector,
        liveness_gate=liveness_gate,
        stability_threshold=1,
        liveness_smoothing_window=3,
    )
    vm = KioskViewModel(inference_worker=worker)
    vm.setStandby(False)

    dummy_frame = np.zeros((480, 640, 3), dtype=np.uint8)
    for _ in range(3):
        worker._process_frame(dummy_frame)
    qapp.processEvents()

    assert vm.ovalState == OvalState.ERROR
    assert "CẢNH BÁO" in vm.message


def test_kiosk_view_model_unregistered_face_error(qapp):
    """Kiểm tra báo lỗi khi khuôn mặt chưa đăng ký trong Gallery."""
    detector = MagicMock()
    detector.detect_face.return_value = _create_mock_detection()

    liveness_gate = MagicMock()
    liveness_gate.threshold = 0.85
    liveness_gate.predict.return_value = 0.95

    extractor = MagicMock()
    extractor.align_face.return_value = np.zeros((112, 112, 3), dtype=np.uint8)
    extractor.extract_vector.return_value = np.random.randn(512).astype(np.float32)

    gallery_matcher = MagicMock(spec=GalleryCacheManager)
    gallery_matcher.is_cache_expired.return_value = False
    gallery_matcher.match.return_value = (None, 0.35)

    worker = InferenceWorker(
        detector=detector,
        liveness_gate=liveness_gate,
        extractor=extractor,
        gallery_matcher=gallery_matcher,
        stability_threshold=1,
        liveness_smoothing_window=3,
    )
    vm = KioskViewModel(gallery_matcher=gallery_matcher, inference_worker=worker)
    vm.setStandby(False)

    dummy_frame = np.zeros((480, 640, 3), dtype=np.uint8)
    for _ in range(3):
        worker._process_frame(dummy_frame)
    qapp.processEvents()

    assert vm.ovalState == OvalState.ERROR
    assert "chưa được đăng ký" in vm.message.lower()


def test_kiosk_view_model_successful_punch(qapp, tmp_path):
    """Kiểm tra quy trình điểm danh khuôn mặt thành công qua InferenceWorker -> KioskViewModel."""
    detector = MagicMock()
    detector.detect_face.return_value = _create_mock_detection()

    liveness_gate = MagicMock()
    liveness_gate.threshold = 0.85
    liveness_gate.predict.return_value = 0.96

    extractor = MagicMock()
    extractor.align_face.return_value = np.zeros((112, 112, 3), dtype=np.uint8)
    extractor.extract_vector.return_value = np.random.randn(512).astype(np.float32)

    gallery_matcher = MagicMock(spec=GalleryCacheManager)
    gallery_matcher.is_cache_expired.return_value = False
    gallery_matcher.match.return_value = (1001, 0.88)
    gallery_matcher.get_metadata.return_value = {
        "name": "Nguyen Van A",
        "code": "EMP-1001",
        "dept": "Engineering",
    }

    cooldown_tracker = CooldownTracker(cooldown_duration=60)
    db_path = tmp_path / "kiosk_test.db"
    queue_manager = SQLiteQueueManager(db_path=db_path)
    image_provider = VideoImageProvider()

    worker = InferenceWorker(
        detector=detector,
        liveness_gate=liveness_gate,
        extractor=extractor,
        gallery_matcher=gallery_matcher,
        cooldown_tracker=cooldown_tracker,
        queue_manager=queue_manager,
        stability_threshold=1,
        liveness_smoothing_window=3,
    )
    vm = KioskViewModel(
        image_provider=image_provider,
        gallery_matcher=gallery_matcher,
        cooldown_tracker=cooldown_tracker,
        queue_manager=queue_manager,
        inference_worker=worker,
    )
    vm.setStandby(False)

    dummy_frame = np.zeros((480, 640, 3), dtype=np.uint8)
    for _ in range(3):
        worker._process_frame(dummy_frame)
    vm.wait_for_db_tasks(timeout=3.0)
    qapp.processEvents()

    assert vm.ovalState == OvalState.SUCCESS
    assert "thành công" in vm.message.lower()
    assert vm.lastEmployeeId == "1001"
    assert queue_manager.get_unsynced_count() == 1
    assert vm.pendingSyncCount == 1

    # Quẹt lại ngay lập tức phải bị chặn Cooldown (sau khi đủ 3-frame liveness consensus)
    worker._is_holding = False
    for _ in range(3):
        worker._process_frame(dummy_frame)
    qapp.processEvents()
    assert vm.ovalState == OvalState.ERROR
    assert "vừa điểm danh" in vm.message.lower()
    vm.shutdown()


def test_kiosk_view_model_online_live_face_punch_via_http_client(qapp, tmp_path):
    """Live face punch trực tuyến gọi POST /kiosk/punch, KHÔNG ghi trùng vào offline_punches."""
    punch_requests = []

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path.endswith("/kiosk/punch"):
            punch_requests.append(request)
            return httpx.Response(
                200,
                json={
                    "attendanceLogId": 9901,
                    "userId": 1001,
                    "employeeCode": "EMP-1001",
                    "fullName": "Nguyen Van A",
                    "punchType": "CHECK_IN",
                    "status": "ON_TIME",
                    "punchTimestamp": "2026-10-13T08:01:00+07:00",
                    "workDate": "2026-10-13",
                    "siteTimezone": "Asia/Ho_Chi_Minh",
                },
            )
        return httpx.Response(404)

    http_client = KioskHttpClient(
        base_url="http://localhost:8080/api/v1",
        kiosk_id="KSK-01",
        secret_token="secret",
        client=httpx.Client(transport=httpx.MockTransport(handler)),
    )
    queue_manager = SQLiteQueueManager(db_path=tmp_path / "live_online.db")
    vm = KioskViewModel(
        queue_manager=queue_manager,
        cooldown_tracker=CooldownTracker(cooldown_duration=60),
        http_client=http_client,
    )
    vm.setStandby(False)
    vm._on_worker_inference_completed(
        {
            "employee_id": 1001,
            "punch_time": "08:01:00",
            "punch_type": "CHECK_IN",
            "score": 0.93,
            "liveness_score": 0.97,
        }
    )
    vm.wait_for_db_tasks(timeout=3.0)
    qapp.processEvents()

    assert len(punch_requests) == 1
    assert vm.ovalState == OvalState.SUCCESS
    assert vm.lastEmployeeCode == "EMP-1001"
    assert vm.lastPunchOfflineQueued is False
    assert vm.lastPunchStatusCode == "SUCCESS"
    assert queue_manager.get_unsynced_count() == 0
    vm.shutdown()


def test_kiosk_view_model_face_punch_network_fallback_queues_offline(qapp, tmp_path):
    """Khi send_punch lỗi mạng, KioskViewModel fallback vào SQLite với badge OFFLINE_QUEUED."""

    def handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("network down", request=request)

    http_client = KioskHttpClient(
        base_url="http://localhost:8080/api/v1",
        kiosk_id="KSK-01",
        secret_token="secret",
        client=httpx.Client(transport=httpx.MockTransport(handler)),
    )
    queue_manager = SQLiteQueueManager(db_path=tmp_path / "live_fallback.db")
    vm = KioskViewModel(
        queue_manager=queue_manager,
        cooldown_tracker=CooldownTracker(cooldown_duration=60),
        http_client=http_client,
    )
    vm.setStandby(False)
    vm._on_worker_inference_completed(
        {
            "employee_id": 1002,
            "punch_time": "08:02:00",
            "punch_type": "CHECK_IN",
            "score": 0.91,
            "liveness_score": 0.96,
        }
    )
    vm.wait_for_db_tasks(timeout=3.0)
    qapp.processEvents()

    assert vm.ovalState == OvalState.SUCCESS
    assert vm.lastPunchOfflineQueued is True
    assert vm.lastPunchStatusCode == "OFFLINE_QUEUED"
    assert queue_manager.get_unsynced_count() == 1
    assert vm.pendingSyncCount == 1
    rows = queue_manager.get_unsynced_punches()
    assert rows[0]["capture_source"] == "KIOSK_FACE"
    vm.shutdown()


def test_kiosk_view_model_dialog_signals(qapp):
    """Kiểm tra phát signal mở PinDialog và EnrollmentDialog."""
    vm = KioskViewModel()

    pin_signal_emitted = []
    enroll_signal_emitted = []

    vm.openPinDialogRequested.connect(lambda: pin_signal_emitted.append(True))
    vm.openEnrollmentDialogRequested.connect(lambda: enroll_signal_emitted.append(True))

    vm.requestPinFallback()
    assert len(pin_signal_emitted) == 1
    assert vm.ovalState == OvalState.ALIGNING

    vm.requestEnrollment()
    assert len(enroll_signal_emitted) == 1
    assert vm.ovalState == OvalState.ALIGNING


def test_kiosk_view_model_standby_and_instant_wakeup(qapp):
    """Kiểm tra Màn hình Chờ Chào mừng mặc định và đánh thức tức thì từ InferenceWorker."""
    detector = MagicMock()
    detector.detect_face.return_value = _create_mock_detection()

    worker = InferenceWorker(detector=detector)
    vm = KioskViewModel(inference_worker=worker)
    assert vm.isStandby is True

    dummy_frame = np.zeros((480, 640, 3), dtype=np.uint8)
    worker._process_frame(dummy_frame)
    qapp.processEvents()
    assert vm.isStandby is False

    vm.setStandby(True)
    assert vm.isStandby is True
    vm.setStandby(False)
    assert vm.isStandby is False


def test_kiosk_view_model_auto_standby_timeout(qapp):
    """Kiểm tra tự động chuyển về Standby sau thời gian vắng người."""
    now_mono = [100.0]
    vm = KioskViewModel(monotonic_fn=lambda: now_mono[0])
    vm.setStandby(False)
    assert vm.isStandby is False

    now_mono[0] = 110.0
    dummy_frame = np.zeros((480, 640, 3), dtype=np.uint8)
    vm.process_camera_frame(dummy_frame)

    assert vm.isStandby is True


def test_kiosk_view_model_standby_suppressed_during_enrollment_or_interaction(qapp):
    """Kiểm tra ngăn chặn tự động nhảy về Standby khi đang đăng ký hoặc người dùng thao tác."""
    now_mono = [100.0]
    enrollment_ctrl = MagicMock()
    enrollment_ctrl.isDialogOpen = True
    enrollment_ctrl.isEnrolling = True
    enrollment_ctrl.currentStep = 2

    vm = KioskViewModel(
        enrollment_controller=enrollment_ctrl,
        monotonic_fn=lambda: now_mono[0],
    )
    vm.setStandby(False)
    assert vm.isStandby is False

    now_mono[0] = 150.0
    dummy_frame = np.zeros((480, 640, 3), dtype=np.uint8)
    vm.process_camera_frame(dummy_frame)

    assert vm.isStandby is False

    past_time = vm._last_face_time
    now_mono[0] = 160.0
    vm.reset_activity()
    assert vm._last_face_time >= past_time


def test_evaluate_face_oval_alignment_centered():
    """Kiểm tra khuôn mặt căn chuẩn tâm Oval."""
    frame_shape = (480, 640, 3)
    bbox = (270, 137, 100, 110)
    is_aligned, msg = evaluate_face_oval_alignment(frame_shape, bbox)
    assert is_aligned is True
    assert "chuẩn xác" in msg


def test_evaluate_face_oval_alignment_too_close():
    """Kiểm tra cảnh báo lùi ra xa khi khuôn mặt quá gần."""
    frame_shape = (480, 640, 3)
    bbox = (240, 100, 160, 180)
    is_aligned, msg = evaluate_face_oval_alignment(frame_shape, bbox)
    assert is_aligned is False
    assert "lùi ra xa" in msg


def test_evaluate_face_oval_alignment_too_far():
    """Kiểm tra cảnh báo lại gần khi khuôn mặt quá xa."""
    frame_shape = (480, 640, 3)
    bbox = (300, 175, 40, 45)
    is_aligned, msg = evaluate_face_oval_alignment(frame_shape, bbox)
    assert is_aligned is False
    assert "lại gần" in msg


def test_evaluate_face_oval_alignment_displaced():
    """Kiểm tra cảnh báo điều hướng khi tâm mặt lệch ra ngoài Oval."""
    frame_shape = (480, 640, 3)
    bbox_left = (80, 137, 100, 110)
    is_aligned, msg = evaluate_face_oval_alignment(frame_shape, bbox_left)
    assert is_aligned is False
    assert "sang phải" in msg

    bbox_right = (460, 137, 100, 110)
    is_aligned, msg = evaluate_face_oval_alignment(frame_shape, bbox_right)
    assert is_aligned is False
    assert "sang trái" in msg

    bbox_up = (270, 10, 100, 110)
    is_aligned, msg = evaluate_face_oval_alignment(frame_shape, bbox_up)
    assert is_aligned is False
    assert "hạ tầm mắt" in msg

    bbox_down = (270, 330, 100, 110)
    is_aligned, msg = evaluate_face_oval_alignment(frame_shape, bbox_down)
    assert is_aligned is False
    assert "nâng tầm mắt" in msg


def test_kiosk_view_model_stability_countdown_via_worker(qapp):
    """Kiểm tra đếm khung hình ổn định trên InferenceWorker -> KioskViewModel."""
    detector = MagicMock()
    detector.detect_face.return_value = _create_mock_detection()

    liveness_gate = MagicMock()
    liveness_gate.threshold = 0.85
    liveness_gate.predict.return_value = 0.95

    extractor = MagicMock()
    extractor.align_face.return_value = np.zeros((112, 112, 3), dtype=np.uint8)
    extractor.extract_vector.return_value = np.random.randn(512).astype(np.float32)

    gallery_matcher = MagicMock(spec=GalleryCacheManager)
    gallery_matcher.is_cache_expired.return_value = False
    gallery_matcher.match.return_value = (1001, 0.90)

    worker = InferenceWorker(
        detector=detector,
        liveness_gate=liveness_gate,
        extractor=extractor,
        gallery_matcher=gallery_matcher,
        stability_threshold=3,
        liveness_smoothing_window=1,
    )
    vm = KioskViewModel(gallery_matcher=gallery_matcher, inference_worker=worker)
    vm.setStandby(False)
    dummy_frame = np.zeros((480, 640, 3), dtype=np.uint8)

    worker._process_frame(dummy_frame)
    qapp.processEvents()
    assert vm.ovalState == OvalState.ALIGNING
    assert "giữ yên" in vm.message.lower()

    worker._process_frame(dummy_frame)
    qapp.processEvents()
    assert vm.ovalState == OvalState.ALIGNING
    assert "giữ yên" in vm.message.lower()

    worker._process_frame(dummy_frame)
    qapp.processEvents()
    assert vm.ovalState == OvalState.SUCCESS
    assert "thành công" in vm.message.lower()


def test_kiosk_view_model_stability_resets_on_movement_via_worker(qapp):
    """Kiểm tra bộ đếm ổn định bị reset về 0 nếu mặt di chuyển lệch hoặc nghiêng."""
    detector = MagicMock()
    detector.detect_face.return_value = _create_mock_detection()

    worker = InferenceWorker(detector=detector, stability_threshold=4)
    vm = KioskViewModel(inference_worker=worker)
    vm.setStandby(False)
    dummy_frame = np.zeros((480, 640, 3), dtype=np.uint8)

    worker._process_frame(dummy_frame)
    worker._process_frame(dummy_frame)
    assert worker._stable_frames == 2

    detector.detect_face.return_value = _create_mock_detection(is_tilted=True)
    worker._process_frame(dummy_frame)
    qapp.processEvents()
    assert worker._stable_frames == 0
    assert "giữ thẳng mặt" in vm.message.lower()


def test_nfr_ksk_001_full_pipeline_cycle_time(qapp):
    """NFR-KSK-001: Tổng thời gian chu kỳ nhận diện trọn vòng trên worker <= 350 ms."""
    detector = MagicMock()
    detector.detect_face.return_value = _create_mock_detection()

    liveness = MagicMock()
    liveness.threshold = 0.85
    liveness.predict.return_value = 0.98

    extractor = MagicMock()
    extractor.align_face.return_value = np.zeros((112, 112, 3), dtype=np.uint8)
    extractor.extract_vector.return_value = np.random.randn(512).astype(np.float32)

    matcher = MagicMock(spec=GalleryCacheManager)
    matcher.is_cache_expired.return_value = False
    matcher.match.return_value = (1001, 0.95)

    worker = InferenceWorker(
        detector=detector,
        liveness_gate=liveness,
        extractor=extractor,
        gallery_matcher=matcher,
        stability_threshold=1,
        liveness_smoothing_window=1,
    )
    vm = KioskViewModel(gallery_matcher=matcher, inference_worker=worker)
    vm.setStandby(False)
    dummy_frame = np.zeros((480, 640, 3), dtype=np.uint8)

    t0 = time.perf_counter()
    worker._process_frame(dummy_frame)
    qapp.processEvents()
    latency_ms = (time.perf_counter() - t0) * 1000.0

    assert vm.ovalState == OvalState.SUCCESS
    assert latency_ms < 350.0


def test_kiosk_view_model_fail_closed_without_liveness(qapp):
    """Kiểm tra fail-closed khi liveness_gate là None."""
    detector = MagicMock()
    detector.detect_face.return_value = _create_mock_detection()

    worker = InferenceWorker(
        detector=detector,
        liveness_gate=None,
        stability_threshold=1,
        allow_no_liveness=False,
    )
    vm = KioskViewModel(inference_worker=worker)
    vm.setStandby(False)
    dummy_frame = np.zeros((480, 640, 3), dtype=np.uint8)
    worker._process_frame(dummy_frame)
    qapp.processEvents()

    assert vm.ovalState == OvalState.ERROR
    assert "THỰC THỂ SỐNG" in vm.message


def test_kiosk_view_model_dev_mode_no_liveness_bypass(qapp):
    """Kiểm tra cho phép bypass liveness khi bật allow_no_liveness cho dev/demo."""
    detector = MagicMock()
    detector.detect_face.return_value = _create_mock_detection()

    extractor = MagicMock()
    extractor.align_face.return_value = np.zeros((112, 112, 3), dtype=np.uint8)
    extractor.extract_vector.return_value = np.random.randn(512).astype(np.float32)

    matcher = MagicMock(spec=GalleryCacheManager)
    matcher.is_cache_expired.return_value = False
    matcher.match.return_value = (1001, 0.95)

    worker = InferenceWorker(
        detector=detector,
        liveness_gate=None,
        extractor=extractor,
        gallery_matcher=matcher,
        stability_threshold=1,
        allow_no_liveness=True,
    )
    vm = KioskViewModel(gallery_matcher=matcher, inference_worker=worker)
    vm.setStandby(False)
    dummy_frame = np.zeros((480, 640, 3), dtype=np.uint8)
    worker._process_frame(dummy_frame)
    qapp.processEvents()

    assert vm.ovalState == OvalState.SUCCESS


def test_oval_alignment_face_ratio_constants():
    """Kiểm tra các hằng số tỷ lệ kích thước khuôn mặt trong khung Oval."""
    assert MAX_OVAL_FACE_RATIO == 0.85
    assert MIN_OVAL_FACE_RATIO == 0.65


def test_f07_record_verified_pin_punch_runs_sqlite_off_gui_thread(qapp, tmp_path):
    """F-07: Ghi nhận điểm danh PIN đẩy SQLite (gồm get_last_punch_type + enqueue_punch) sang executor nền."""
    db_path = tmp_path / "pin_async.db"
    queue_manager = SQLiteQueueManager(db_path=db_path)
    gui_thread_id = threading.get_ident()
    db_thread_ids = []

    orig_enqueue = queue_manager.enqueue_punch
    orig_last_type = queue_manager.get_last_punch_type
    last_type_thread_ids = []

    def wrapped_last_type(*args, **kwargs):
        last_type_thread_ids.append(threading.get_ident())
        return orig_last_type(*args, **kwargs)

    def wrapped_enqueue(*args, **kwargs):
        db_thread_ids.append(threading.get_ident())
        return orig_enqueue(*args, **kwargs)

    queue_manager.get_last_punch_type = wrapped_last_type  # type: ignore[method-assign]
    queue_manager.enqueue_punch = wrapped_enqueue  # type: ignore[method-assign]

    vm = KioskViewModel(
        queue_manager=queue_manager,
        cooldown_tracker=CooldownTracker(cooldown_duration=60),
    )
    vm.recordVerifiedPinPunch(1042)
    assert vm.ovalState == OvalState.SUCCESS

    vm.wait_for_db_tasks(timeout=3.0)
    qapp.processEvents()

    assert len(db_thread_ids) == 1
    assert db_thread_ids[0] != gui_thread_id
    assert len(last_type_thread_ids) == 1
    assert last_type_thread_ids[0] != gui_thread_id
    assert queue_manager.get_unsynced_count() == 1
    assert vm.pendingSyncCount == 1
    vm.shutdown()


def test_view_model_resolves_metadata_punch_type_dlq_and_reconcile(qapp, tmp_path):
    """KioskViewModel phân giải tên/phòng ban/VÀO CA-TAN CA, dlqCount và reconcile khi chưa nạp gallery."""
    queue = SQLiteQueueManager(db_path=tmp_path / "vm_meta.db")
    matcher = GalleryCacheManager()
    vec = np.ones(512, dtype=np.float32)
    vec = vec / np.linalg.norm(vec)
    matcher.load_gallery(
        [
            {
                "employee_id": 2001,
                "vector": vec,
                "name": "Trần Văn Bình",
                "code": "NV-2001",
                "dept": "Kỹ thuật",
            }
        ]
    )

    vm = KioskViewModel(gallery_matcher=matcher, queue_manager=queue)

    reconcile_calls = []
    vm.galleryReconcileRequested.connect(lambda: reconcile_calls.append(True))
    vm._on_network_status_changed(True, "OK")
    assert len(reconcile_calls) == 1

    vm.set_gallery_loaded(True)
    vm._on_network_status_changed(True, "OK")
    assert len(reconcile_calls) == 1

    vm.recordVerifiedPinPunch(2001)
    assert vm.lastEmployeeName == "Trần Văn Bình"
    assert vm.lastEmployeeCode == "NV-2001"
    assert vm.lastDepartment == "Kỹ thuật"
    assert vm.lastPunchType == "CHECK_IN"
    assert vm.lastPunchLabel == "VÀO CA"
    assert "VÀO CA" in vm.message
    vm.wait_for_db_tasks(timeout=3.0)
    qapp.processEvents()

    bad_id = queue.enqueue_punch(employee_id=2002, punch_type="CHECK_IN")
    queue.mark_as_failed_dlq([bad_id], error_reason="PERIOD_LOCKED")
    vm._update_pending_sync_count(sync=True)
    assert vm.dlqCount == 1

    vm.shutdown()


def test_kiosk_view_model_stomp_error_revocation_signals(qapp):
    """Kiểm tra STOMP ERROR frame thu hồi quyền kích hoạt kioskUnauthorized và bỏ qua lỗi thường."""
    from PySide6.QtCore import QObject, Signal

    class _FakeStompWorker(QObject):
        connection_status_changed = Signal(bool, str)
        unauthorized_error = Signal(str, str)
        stomp_error_received = Signal(str, str)
        gallery_event_received = Signal(str, int, int, int)
        pin_verifier_event = Signal(str, int, int, int)

    stomp = _FakeStompWorker()
    vm = KioskViewModel(stomp_worker=stomp)
    unauth_events: list[tuple[bool, str]] = []
    vm.kioskUnauthorizedChanged.connect(lambda flag, msg: unauth_events.append((flag, msg)))

    stomp.stomp_error_received.emit("TRANSIENT_TIMEOUT", "temporary")
    qapp.processEvents()
    assert vm.kioskUnauthorized is False
    assert unauth_events == []

    stomp.stomp_error_received.emit("KIOSK_SECRET_ROTATED", "Secret rotated by admin")
    qapp.processEvents()
    assert vm.kioskUnauthorized is True
    assert len(unauth_events) == 1
    assert "KIOSK_SECRET_ROTATED" in unauth_events[0][1]

    vm.shutdown()


def test_kiosk_view_model_stomp_pin_verifier_events_non_blocking_ui_thread(qapp, tmp_path):
    """Kiểm tra STOMP PIN_VERIFIER_SYNC_REQUIRED chạy I/O ngoài UI thread và PIN_VERIFIER_INVALIDATED làm mới vault."""
    from PySide6.QtCore import QObject, Signal

    class _FakeStompWorker(QObject):
        connection_status_changed = Signal(bool, str)
        unauthorized_error = Signal(str, str)
        stomp_error_received = Signal(str, str)
        gallery_event_received = Signal(str, int, int, int)
        pin_verifier_event = Signal(str, int, int, int)

    gui_thread_id = threading.get_ident()
    fetch_thread_ids: list[int] = []
    fetch_done = threading.Event()

    queue = SQLiteQueueManager(db_path=tmp_path / "stomp_pin.db")
    http_client = MagicMock()

    def _fetch_verifiers():
        fetch_thread_ids.append(threading.get_ident())
        fetch_done.set()
        return {"verifiers": [{"employee_id": 3001, "pin_hash": "abc", "salt": "s1"}]}

    http_client.fetch_pin_verifiers.side_effect = _fetch_verifiers

    stomp = _FakeStompWorker()
    vm = KioskViewModel(
        queue_manager=queue,
        http_client=http_client,
        stomp_worker=stomp,
    )

    stomp.pin_verifier_event.emit("PIN_VERIFIER_SYNC_REQUIRED", 3001, 1, 10)
    assert fetch_done.wait(timeout=2.0)
    vm._net_executor.shutdown(wait=True)
    qapp.processEvents()

    assert len(fetch_thread_ids) == 1
    assert fetch_thread_ids[0] != gui_thread_id
    assert vm.hasOfflinePinVault is True

    queue.upsert_pin_verifiers([], replace_all=True)
    stomp.pin_verifier_event.emit("PIN_VERIFIER_INVALIDATED", 3001, 1, 11)
    vm.wait_for_db_tasks(timeout=2.0)
    qapp.processEvents()

    assert vm.hasOfflinePinVault is False
    vm.shutdown()


def test_kiosk_view_model_sync_worker_unauthorized_and_cache_expired_signals(qapp):
    """Kiểm tra kết nối signal unauthorized_detected và offline_cache_expired từ SyncWorker."""
    from PySide6.QtCore import QObject, Signal

    class _FakeSyncWorker(QObject):
        network_status_changed = Signal(bool, str)
        sync_progress = Signal(int, int)
        unauthorized_detected = Signal(str, str)
        offline_cache_expired = Signal(str)
        reconcile_completed = Signal(dict)

    sync_worker = _FakeSyncWorker()
    vm = KioskViewModel(sync_worker=sync_worker)
    unauth_events: list[tuple[bool, str]] = []
    expired_events: list[tuple[bool, str]] = []
    vm.kioskUnauthorizedChanged.connect(lambda flag, msg: unauth_events.append((flag, msg)))
    vm.offlineCacheExpiredChanged.connect(lambda flag, msg: expired_events.append((flag, msg)))

    sync_worker.unauthorized_detected.emit("HTTP_401", "Invalid X-Kiosk-Secret")
    sync_worker.offline_cache_expired.emit("OFFLINE_TTL_EXPIRED")
    qapp.processEvents()

    assert vm.kioskUnauthorized is True
    assert len(unauth_events) == 1
    assert "HTTP_401" in unauth_events[0][1]
    assert vm.offlineCacheExpired is True
    assert len(expired_events) == 1
    assert expired_events[0][1] == "OFFLINE_TTL_EXPIRED"

    vm.shutdown()


# ------------------------------------------------------------------------------
# Wave 2: UI-19..UI-23 ViewModel tests (syncingGallery, cameraStatus, revocationCode)
# ------------------------------------------------------------------------------


def test_kiosk_view_model_syncing_gallery_and_camera_status(qapp):
    """# Implements: UI-19..UI-23 - syncingGallery và cameraStatus phát signal đúng và chuyển ready khi có frame."""
    # Arrange
    vm = KioskViewModel()
    sync_events: list[bool] = []
    cam_events: list[str] = []
    vm.syncingGalleryChanged.connect(sync_events.append)
    vm.cameraStatusChanged.connect(cam_events.append)

    # Act
    vm.set_syncing_gallery(True)
    vm.set_syncing_gallery(True)
    vm.set_syncing_gallery(False)

    vm.set_camera_status("camera_initializing")
    vm.set_camera_status("camera_unavailable")
    vm.set_camera_status("invalid_status")
    vm.setStandby(False)
    vm.process_camera_frame(np.zeros((120, 160, 3), dtype=np.uint8))
    qapp.processEvents()

    # Assert
    assert sync_events == [True, False]
    assert vm.syncingGallery is False
    assert cam_events == ["camera_unavailable", "ready"]
    assert vm.cameraStatus == "ready"
    vm.shutdown()


def test_kiosk_view_model_stomp_error_revocation_codes(qapp):
    """# Implements: UI-19..UI-23 - STOMP ERROR phân biệt KIOSK_DEACTIVATED, KIOSK_SECRET_ROTATED và KIOSK_UNAUTHORIZED."""
    from PySide6.QtCore import QObject, Signal

    class _FakeStompWorker(QObject):
        connection_status_changed = Signal(bool, str)
        unauthorized_error = Signal(str, str)
        stomp_error_received = Signal(str, str)
        gallery_event_received = Signal(str, int, int, int)
        pin_verifier_event = Signal(str, int, int, int)

    # Arrange
    stomp = _FakeStompWorker()
    vm = KioskViewModel(stomp_worker=stomp)
    rev_codes: list[str] = []
    vm.kioskRevocationCodeChanged.connect(rev_codes.append)

    # Act & Assert: KIOSK_DEACTIVATED
    stomp.stomp_error_received.emit("KIOSK_DEACTIVATED", "Kiosk disabled")
    qapp.processEvents()
    assert vm.kioskUnauthorized is True
    assert vm.kioskRevocationCode == "KIOSK_DEACTIVATED"

    # Act & Assert: KIOSK_SECRET_ROTATED
    stomp.stomp_error_received.emit("KIOSK_SECRET_ROTATED", "Secret rotated")
    qapp.processEvents()
    assert vm.kioskUnauthorized is True
    assert vm.kioskRevocationCode == "KIOSK_SECRET_ROTATED"

    # Act & Assert: FORBIDDEN_SITE_SCOPE -> fallback KIOSK_UNAUTHORIZED
    stomp.stomp_error_received.emit("FORBIDDEN_SITE_SCOPE", "Wrong site")
    qapp.processEvents()
    assert vm.kioskUnauthorized is True
    assert vm.kioskRevocationCode == "KIOSK_UNAUTHORIZED"
    assert rev_codes == ["KIOSK_DEACTIVATED", "KIOSK_SECRET_ROTATED", "KIOSK_UNAUTHORIZED"]
    vm.shutdown()


def test_kiosk_view_model_camera_ready_transition_and_standby_reset(qapp):
    """Kiểm tra cameraStatus chuyển ready khi có frame, không tồn tại guidanceState, và standby reset ovalState.

    # Implements: FR-01, FR-02, FR-03 | Ref: UI-20, ADR-0001
    """
    # Arrange
    vm = KioskViewModel()
    vm.setStandby(False)
    cam_events: list[str] = []
    vm.cameraStatusChanged.connect(cam_events.append)

    assert not hasattr(vm, "guidanceState")
    assert not hasattr(vm, "guidanceStateChanged")

    # Act: camera_unavailable -> nhận frame hợp lệ -> ready
    vm.set_camera_status("camera_unavailable")
    vm.process_camera_frame(np.zeros((16, 16, 3), dtype=np.uint8))

    # Assert: cameraStatus chuyển từ camera_unavailable sang ready
    assert vm.cameraStatus == "ready"
    assert cam_events == ["camera_unavailable", "ready"]

    # Act: trạng thái ERROR rồi chuyển về Standby
    vm.set_state(OvalState.ERROR, "Cảnh báo liveness")
    assert vm.ovalState == OvalState.ERROR
    vm.setStandby(True)

    # Assert: ovalState reset về IDLE khi Standby
    assert vm.isStandby is True
    assert vm.ovalState == OvalState.IDLE
    vm.shutdown()
