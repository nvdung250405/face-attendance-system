"""Bộ ca kiểm thử tự động cho InferenceWorker QThread và kiểm soát hàng đợi xoay vòng.

# Implements: FR-01, FR-02, FR-03, FR-06, FR-20 | Ref: PR-01, PR-02, PR-03, PR-05, ADR-0001, ADR-0002

Tài liệu tham chiếu:
- ARCH-K-01: Tách rời tải tính toán AI và ghi SQLite WAL khỏi Main GUI Thread.
- Circular Queue maxsize=2, tự động loại bỏ frame cũ khi bận suy luận.
- Phát các tín hiệu Qt (face_detected, status_updated, punch_recorded, standby_wake_requested, cache_expired).
"""

from unittest.mock import MagicMock

import numpy as np

from core.cooldown.cooldown_tracker import CooldownTracker
from core.offline.sqlite_manager import SQLiteQueueManager
from core.vision.face_detector import FaceDetectionResult
from core.vision.gallery_matcher import GalleryCacheManager
from core.vision.quality_checker import EnrollmentQualityChecker, PoseType
from presentation.viewmodels.kiosk_view_model import KioskViewModel, OvalState
from presentation.workers.enrollment_worker import EnrollmentWorker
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


def test_inference_worker_initialization(qapp):
    """Kiểm tra khởi tạo InferenceWorker với các tham số mặc định và hàng đợi xoay vòng."""
    worker = InferenceWorker(stability_threshold=5)

    assert worker.stability_threshold == 5
    assert worker.queue_size == 0
    assert not worker.is_running
    assert worker._is_standby is True


def test_circular_queue_maxsize_and_drop_stale_frames(qapp):
    """Kiểm tra hàng đợi xoay vòng circular queue maxsize=2 tự động loại bỏ frame cũ nhất."""
    worker = InferenceWorker()
    worker._is_running = True

    f1 = np.ones((10, 10, 3), dtype=np.uint8) * 1
    f2 = np.ones((10, 10, 3), dtype=np.uint8) * 2
    f3 = np.ones((10, 10, 3), dtype=np.uint8) * 3

    assert worker.enqueue_frame(f1) is True
    assert worker.enqueue_frame(f2) is True
    assert worker.queue_size == 2

    # Đưa f3 vào: do queue đã đầy (maxsize=2), f1 bị loại bỏ, f2 và f3 được giữ lại
    assert worker.enqueue_frame(f3) is True
    assert worker.queue_size == 2

    q_first = worker._queue.get_nowait()
    q_second = worker._queue.get_nowait()
    assert np.array_equal(q_first, f2)
    assert np.array_equal(q_second, f3)


def test_inference_worker_stop_and_cleanup(qapp):
    """Kiểm tra dừng luồng an toàn và dọn sạch hàng đợi."""
    worker = InferenceWorker()
    worker._is_running = True
    dummy_frame = np.zeros((480, 640, 3), dtype=np.uint8)
    worker.enqueue_frame(dummy_frame)
    assert worker.queue_size == 1

    worker.stop()
    assert not worker.is_running
    assert worker.queue_size == 0


def test_inference_worker_standby_wake_up(qapp):
    """Kiểm tra phát tín hiệu standby_wake_requested khi phát hiện người bước tới trạm."""
    detector = MagicMock()
    detector.detect_face.return_value = _create_mock_detection()

    worker = InferenceWorker(detector=detector)
    worker.set_standby(True)

    wake_events = []
    worker.standby_wake_requested.connect(lambda: wake_events.append(True))

    dummy_frame = np.zeros((480, 640, 3), dtype=np.uint8)
    worker._process_frame(dummy_frame)

    assert len(wake_events) == 1
    assert worker._is_standby is False


def test_inference_worker_liveness_rejection(qapp):
    """Kiểm tra từ chối liveness giả mạo sau làm mượt 3 khung hình và phát tín hiệu ERROR."""
    detector = MagicMock()
    detector.detect_face.return_value = _create_mock_detection()

    liveness_gate = MagicMock()
    liveness_gate.predict.return_value = 0.10

    worker = InferenceWorker(
        detector=detector,
        liveness_gate=liveness_gate,
        stability_threshold=1,
        liveness_smoothing_window=3,
    )
    worker.set_standby(False)

    status_events = []
    worker.status_updated.connect(lambda state, msg: status_events.append((state, msg)))

    dummy_frame = np.zeros((480, 640, 3), dtype=np.uint8)
    worker._process_frame(dummy_frame)
    worker._process_frame(dummy_frame)
    worker._process_frame(dummy_frame)

    assert len(status_events) == 3
    assert status_events[0][0] == OvalState.ALIGNING
    assert status_events[1][0] == OvalState.ALIGNING
    assert status_events[2][0] == OvalState.ERROR
    assert "CẢNH BÁO" in status_events[2][1]


def test_inference_worker_liveness_smoothing_tolerates_single_dip(qapp, tmp_path):
    """F-05 & ADR-0001: Một frame nhiễu chuyển động rớt PAD không gây ERROR ngay và không bypass 3-frame gate."""
    detector = MagicMock()
    detector.detect_face.return_value = _create_mock_detection()

    liveness_gate = MagicMock()
    liveness_gate.predict.side_effect = [0.20, 0.94, 0.95, 0.96]

    extractor = MagicMock()
    extractor.align_face.return_value = np.zeros((112, 112, 3), dtype=np.uint8)
    extractor.extract_vector.return_value = np.random.randn(512).astype(np.float32)

    gallery_matcher = MagicMock(spec=GalleryCacheManager)
    gallery_matcher.match.return_value = (2002, 0.94)

    worker = InferenceWorker(
        detector=detector,
        liveness_gate=liveness_gate,
        extractor=extractor,
        gallery_matcher=gallery_matcher,
        cooldown_tracker=CooldownTracker(cooldown_duration=60),
        queue_manager=SQLiteQueueManager(db_path=tmp_path / "smooth_test.db"),
        stability_threshold=1,
        liveness_smoothing_window=3,
    )
    worker.set_standby(False)

    status_events = []
    worker.status_updated.connect(lambda state, msg: status_events.append((state, msg)))

    dummy_frame = np.zeros((480, 640, 3), dtype=np.uint8)
    worker._process_frame(dummy_frame)  # 0.20 -> ALIGNING (không báo ERROR ngay)
    worker._process_frame(dummy_frame)  # 0.94 -> ALIGNING (chưa đủ 3 frame)
    worker._process_frame(
        dummy_frame
    )  # 0.95 -> ALIGNING (cửa sổ [0.20, 0.94, 0.95] chưa đồng thuận)
    assert extractor.extract_vector.call_count == 0
    worker._process_frame(dummy_frame)  # 0.96 -> SUCCESS (cửa sổ [0.94, 0.95, 0.96] đạt consensus)

    assert status_events[0][0] == OvalState.ALIGNING
    assert status_events[1][0] == OvalState.ALIGNING
    assert status_events[2][0] == OvalState.ALIGNING
    assert status_events[3][0] == OvalState.SUCCESS
    assert extractor.extract_vector.call_count == 1


def test_inference_worker_successful_punch_off_gui_thread(qapp, tmp_path):
    """Kiểm tra xử lý trọn vẹn chu kỳ điểm danh 3-frame liveness consensus và ghi SQLite WAL."""
    detector = MagicMock()
    detector.detect_face.return_value = _create_mock_detection()

    liveness_gate = MagicMock()
    liveness_gate.predict.return_value = 0.98

    extractor = MagicMock()
    extractor.align_face.return_value = np.zeros((112, 112, 3), dtype=np.uint8)
    extractor.extract_vector.return_value = np.random.randn(512).astype(np.float32)

    gallery_matcher = MagicMock(spec=GalleryCacheManager)
    gallery_matcher.match.return_value = (2002, 0.94)

    cooldown_tracker = CooldownTracker(cooldown_duration=60)
    db_path = tmp_path / "worker_test.db"
    queue_manager = SQLiteQueueManager(db_path=db_path)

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
    worker.set_standby(False)

    punch_events = []
    status_events = []
    worker.punch_recorded.connect(
        lambda emp_id, punch_time, score, punch_type: punch_events.append(
            (emp_id, punch_time, score, punch_type)
        )
    )
    worker.status_updated.connect(lambda state, msg: status_events.append((state, msg)))

    dummy_frame = np.zeros((480, 640, 3), dtype=np.uint8)
    worker._process_frame(dummy_frame)
    worker._process_frame(dummy_frame)
    assert len(punch_events) == 0
    assert extractor.extract_vector.call_count == 0

    worker._process_frame(dummy_frame)

    # 1. Tín hiệu điểm danh thành công chỉ phát sau 3 frame liveness consensus
    assert len(punch_events) == 1
    assert punch_events[0][0] == 2002
    assert punch_events[0][3] == "CHECK_IN"

    # 2. Tín hiệu trạng thái SUCCESS
    assert len(status_events) == 3
    assert status_events[0][0] == OvalState.ALIGNING
    assert status_events[1][0] == OvalState.ALIGNING
    assert status_events[2][0] == OvalState.SUCCESS
    assert "2002" in status_events[2][1]

    # 3. Ghi thành công vào SQLite WAL
    assert queue_manager.get_unsynced_count() == 1


def test_kiosk_view_model_async_delegation_to_worker(qapp):
    """Kiểm tra KioskViewModel phân quyền khung hình cho worker khi worker đang chạy."""
    mock_worker = MagicMock(spec=InferenceWorker)
    mock_worker.isRunning.return_value = True

    vm = KioskViewModel(inference_worker=mock_worker)
    assert vm.inference_worker == mock_worker

    dummy_frame = np.zeros((480, 640, 3), dtype=np.uint8)
    vm.process_camera_frame(dummy_frame)

    # Khung hình được chuyển sang worker thông qua enqueue_frame mà không tính toán trên Main Thread
    mock_worker.enqueue_frame.assert_called_once_with(dummy_frame)


def test_inference_worker_fail_closed_without_liveness(qapp):
    """Kiểm tra nguyên tắc fail-closed: Từ chối suy luận và báo ERROR khi liveness_gate là None (FIND-AI-001)."""
    detector = MagicMock()
    detector.detect_face.return_value = _create_mock_detection()

    worker = InferenceWorker(
        detector=detector,
        liveness_gate=None,
        stability_threshold=1,
        allow_no_liveness=False,
    )
    worker.set_standby(False)

    status_events = []
    worker.status_updated.connect(lambda state, msg: status_events.append((state, msg)))

    dummy_frame = np.zeros((480, 640, 3), dtype=np.uint8)
    worker._process_frame(dummy_frame)

    assert len(status_events) == 1
    assert status_events[0][0] == OvalState.ERROR
    assert "THỰC THỂ SỐNG" in status_events[0][1]


def test_inference_worker_dev_mode_no_liveness_bypass(qapp, tmp_path):
    """Kiểm tra cho phép chạy không cần liveness khi bật cờ allow_no_liveness cho dev/demo (FIND-AI-001)."""
    detector = MagicMock()
    detector.detect_face.return_value = _create_mock_detection()

    extractor = MagicMock()
    extractor.align_face.return_value = np.zeros((112, 112, 3), dtype=np.uint8)
    extractor.extract_vector.return_value = np.random.randn(512).astype(np.float32)

    gallery_matcher = MagicMock(spec=GalleryCacheManager)
    gallery_matcher.match.return_value = (3003, 0.92)

    db_file = tmp_path / "test_worker_demo.db"
    queue_manager = SQLiteQueueManager(db_path=db_file)
    cooldown_tracker = CooldownTracker(120)

    worker = InferenceWorker(
        detector=detector,
        liveness_gate=None,
        extractor=extractor,
        gallery_matcher=gallery_matcher,
        cooldown_tracker=cooldown_tracker,
        queue_manager=queue_manager,
        stability_threshold=1,
        allow_no_liveness=True,
    )
    worker.set_standby(False)

    status_events = []
    worker.status_updated.connect(lambda state, msg: status_events.append((state, msg)))

    dummy_frame = np.zeros((480, 640, 3), dtype=np.uint8)
    worker._process_frame(dummy_frame)

    assert len(status_events) == 1
    assert status_events[0][0] == OvalState.SUCCESS


def test_inference_worker_1_frame_or_1_spoof_never_bypasses_3_frame_gate(qapp):
    """ADR-0001 & SRS FR-02: 1 frame đạt hoặc 1 frame spoof trong cửa sổ 3 frame không được qua ArcFace."""
    detector = MagicMock()
    detector.detect_face.return_value = _create_mock_detection()

    liveness_gate = MagicMock()
    liveness_gate.threshold = 0.85
    # 1 spoof (0.10) + 2 live (0.99, 0.99) -> mean=0.693 < 0.85 & not all live
    liveness_gate.predict.side_effect = [0.10, 0.99, 0.99]

    extractor = MagicMock()
    gallery_matcher = MagicMock(spec=GalleryCacheManager)

    worker = InferenceWorker(
        detector=detector,
        liveness_gate=liveness_gate,
        extractor=extractor,
        gallery_matcher=gallery_matcher,
        stability_threshold=1,
        liveness_smoothing_window=3,
    )
    worker.set_standby(False)

    dummy_frame = np.zeros((480, 640, 3), dtype=np.uint8)
    for _ in range(3):
        worker._process_frame(dummy_frame)

    assert extractor.align_face.call_count == 0
    assert extractor.extract_vector.call_count == 0
    assert gallery_matcher.match.call_count == 0


def test_inference_worker_ttl_expiry_and_clock_rollback_blocks_matching(qapp):
    """ADR-0002: Hết hạn Offline Cache TTL hoặc clock rollback khóa match và phát cache_expired."""
    t0 = 1_765_000_000.0
    now_ref = [t0]
    mono_ref = [100.0]

    vec = np.ones(512, dtype=np.float32)
    vec /= np.linalg.norm(vec)
    gallery = GalleryCacheManager(
        default_threshold=0.65,
        site_id=1,
        offline_cache_ttl_hours=24,
        clock=lambda: now_ref[0],
    )
    gallery.load_gallery(
        [{"userId": 101, "vector": vec}], site_id=1, watermark=1, sync_utc_epoch=t0
    )

    detector = MagicMock()
    detector.detect_face.return_value = _create_mock_detection()

    liveness_gate = MagicMock()
    liveness_gate.threshold = 0.85
    liveness_gate.predict.return_value = 0.96

    extractor = MagicMock()
    extractor.align_face.return_value = np.zeros((112, 112, 3), dtype=np.uint8)
    extractor.extract_vector.return_value = vec

    worker = InferenceWorker(
        detector=detector,
        liveness_gate=liveness_gate,
        extractor=extractor,
        gallery_matcher=gallery,
        stability_threshold=1,
        liveness_smoothing_window=3,
        clock=lambda: now_ref[0],
        monotonic_fn=lambda: mono_ref[0],
    )
    worker.set_standby(False)

    expired_events = []
    status_events = []
    punch_events = []
    worker.cache_expired.connect(lambda reason: expired_events.append(reason))
    worker.status_updated.connect(lambda state, msg: status_events.append((state, msg)))
    worker.punch_recorded.connect(lambda *args: punch_events.append(args))

    # Vượt quá 24h TTL
    now_ref[0] = t0 + 24 * 3600.0 + 5.0
    dummy_frame = np.zeros((480, 640, 3), dtype=np.uint8)
    for _ in range(3):
        worker._process_frame(dummy_frame)

    assert expired_events == ["OFFLINE_CACHE_EXPIRED"]
    assert status_events[-1][0] == OvalState.ERROR
    assert gallery.get_count() == 0
    assert extractor.extract_vector.call_count == 0
    assert len(punch_events) == 0

    # Nạp lại gallery tại t1, sau đó kiểm tra clock rollback (< last_seen - 60s)
    t1 = t0 + 25 * 3600.0
    now_ref[0] = t1
    mono_ref[0] = 200.0
    gallery.load_gallery(
        [{"userId": 101, "vector": vec}], site_id=1, watermark=2, sync_utc_epoch=t1
    )

    now_ref[0] = t1 - 120.0
    for _ in range(3):
        worker._process_frame(dummy_frame)

    assert expired_events[-1] == "CLOCK_ROLLBACK_DETECTED"
    assert gallery.get_count() == 0
    assert extractor.extract_vector.call_count == 0


def test_enrollment_worker_enforces_quality_before_liveness_and_extraction():
    """ADR-0001: EnrollmentWorker phải chạy quality_checker TRƯỚC liveness_gate và extractor."""
    call_order = []

    detector = MagicMock()
    detector.detect_face.return_value = FaceDetectionResult(
        bbox=(270, 137, 100, 110),
        landmarks=np.array(
            [[300, 167], [340, 167], [320, 192], [305, 222], [335, 222]], dtype=np.float32
        ),
        score=0.98,
        euler_angles=(0.0, 0.0, 0.0),
        is_valid_size=True,
        is_tilted=False,
    )

    liveness_gate = MagicMock()

    def _liveness_side_effect(frame, bbox):
        call_order.append("liveness")
        return 0.96

    liveness_gate.predict.side_effect = _liveness_side_effect

    extractor = MagicMock()

    def _align_side_effect(frame, landmarks):
        call_order.append("align")
        return np.zeros((112, 112, 3), dtype=np.uint8)

    def _extract_side_effect(aligned):
        call_order.append("extract")
        v = np.ones(512, dtype=np.float32)
        return v / np.linalg.norm(v)

    extractor.align_face.side_effect = _align_side_effect
    extractor.extract_vector.side_effect = _extract_side_effect

    real_qc = EnrollmentQualityChecker(min_face_size=80, min_sharpness=30.0, min_liveness=0.85)
    orig_eval = real_qc.evaluate

    def _wrapped_eval(**kwargs):
        call_order.append("quality")
        return orig_eval(**kwargs)

    real_qc.evaluate = _wrapped_eval  # type: ignore[method-assign]

    worker = EnrollmentWorker(
        detector=detector,
        extractor=extractor,
        liveness_gate=liveness_gate,
        quality_checker=real_qc,
    )

    # 1. Ảnh mờ (sharpness fail) -> liveness_gate & extractor KHÔNG được gọi
    blur_frame = np.ones((480, 640, 3), dtype=np.uint8) * 128
    res_blur = worker.process_frame(blur_frame, PoseType.FRONTAL, min_liveness=0.85)
    assert res_blur.quality_report is not None
    assert res_blur.quality_report.sharpness_passed is False
    assert call_order == ["quality"]
    assert liveness_gate.predict.call_count == 0
    assert extractor.extract_vector.call_count == 0

    # 2. Ảnh sắc nét nhưng yêu cầu LEFT_TILT khi yaw=0 -> liveness_gate KHÔNG được gọi
    call_order.clear()
    rng = np.random.default_rng(42)
    sharp_frame = rng.integers(0, 256, (480, 640, 3), dtype=np.uint8)
    res_wrong_pose = worker.process_frame(sharp_frame, PoseType.LEFT_TILT, min_liveness=0.85)
    assert res_wrong_pose.quality_report is not None
    assert res_wrong_pose.quality_report.euler_passed is False
    assert call_order == ["quality"]
    assert liveness_gate.predict.call_count == 0

    # 3. Đạt chất lượng -> liveness_gate chạy SAU quality_checker và TRƯỚC extractor
    call_order.clear()
    res_ok = worker.process_frame(sharp_frame, PoseType.FRONTAL, min_liveness=0.85)
    assert res_ok.quality_report is not None
    assert res_ok.quality_report.is_passed is True
    assert res_ok.vector is not None
    assert call_order == ["quality", "liveness", "align", "extract"]
