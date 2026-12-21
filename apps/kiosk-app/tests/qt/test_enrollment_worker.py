"""Bộ ca kiểm thử cho EnrollmentWorker QThread và pipeline 5 bước.

# Implements: FR-06 | Ref: ADR-0001
"""

from __future__ import annotations

import threading
from unittest.mock import MagicMock

import httpx
import numpy as np
from PySide6.QtCore import Qt

from core.vision.face_detector import FaceDetectionResult
from core.vision.quality_checker import EnrollmentQualityChecker, PoseType
from presentation.workers.enrollment_worker import EnrollmentWorker


def _make_aligned_detection(
    yaw: float = 0.0,
    pitch: float = 0.0,
    roll: float = 0.0,
    bbox: tuple[int, int, int, int] = (255, 117, 130, 150),
) -> FaceDetectionResult:
    """Tạo FaceDetectionResult nằm gọn trong khung Oval của frame 480x640."""
    x, y, w, h = bbox
    landmarks = np.array(
        [
            [x + 35, y + 40],
            [x + 95, y + 40],
            [x + 65, y + 75],
            [x + 40, y + 115],
            [x + 90, y + 115],
        ],
        dtype=np.float32,
    )
    return FaceDetectionResult(
        bbox=bbox,
        landmarks=landmarks,
        score=0.98,
        euler_angles=(yaw, pitch, roll),
        is_valid_size=True,
        is_tilted=abs(yaw) > 15.0,
    )


def _make_sharp_frame() -> np.ndarray:
    """Tạo khung hình 480x640 có độ tương phản cao để vượt ngưỡng Laplacian blur."""
    rng = np.random.default_rng(42)
    return rng.integers(0, 256, size=(480, 640, 3), dtype=np.uint8)


def test_enrollment_worker_update_dependencies_and_enqueue_replaces_stale(qapp):
    """Kiểm tra update_dependencies và enqueue_frame ghi đè frame cũ trong queue maxsize=1."""
    worker = EnrollmentWorker()
    detector = MagicMock()
    extractor = MagicMock()
    liveness = MagicMock()
    qc = EnrollmentQualityChecker()

    worker.update_dependencies(
        detector=detector,
        extractor=extractor,
        liveness_gate=liveness,
        quality_checker=qc,
        allow_no_liveness=True,
    )
    worker.enqueue_frame(np.array([], dtype=np.uint8), PoseType.FRONTAL, 0.85)
    assert worker._frame_queue.empty()

    frame_old = np.zeros((480, 640, 3), dtype=np.uint8)
    frame_new = np.ones((480, 640, 3), dtype=np.uint8)
    worker.enqueue_frame(frame_old, PoseType.FRONTAL, 0.85)
    worker.enqueue_frame(frame_new, PoseType.LEFT_TILT, 0.90)

    queued_frame, queued_pose, queued_liveness = worker._frame_queue.get_nowait()
    assert np.array_equal(queued_frame, frame_new)
    assert queued_pose == PoseType.LEFT_TILT
    assert queued_liveness == 0.90


def test_enrollment_worker_missing_frame_or_no_face(qapp):
    """Kiểm tra process_frame trả về thông điệp mặc định khi frame rỗng hoặc không thấy mặt."""
    detector = MagicMock()
    detector.detect_face.return_value = None
    worker = EnrollmentWorker(detector=detector)

    res_empty = worker.process_frame(None, PoseType.FRONTAL, 0.85)
    res_no_face = worker.process_frame(_make_sharp_frame(), PoseType.FRONTAL, 0.85)

    assert res_empty.detection is None
    assert "nhìn vào khung hình" in res_empty.align_message.lower()
    assert res_no_face.detection is None
    assert "nhìn vào khung hình" in res_no_face.align_message.lower()


def test_enrollment_worker_oval_alignment_rejection(qapp):
    """Kiểm tra pipeline dừng ở bước 2 (Oval) khi khuôn mặt quá nhỏ hoặc lệch tâm."""
    detector = MagicMock()
    detector.detect_face.return_value = _make_aligned_detection(bbox=(10, 10, 40, 40))
    liveness = MagicMock()
    worker = EnrollmentWorker(detector=detector, liveness_gate=liveness)

    result = worker.process_frame(_make_sharp_frame(), PoseType.FRONTAL, 0.85)

    assert result.detection is not None
    assert result.is_aligned is False
    assert result.quality_report is None
    liveness.predict.assert_not_called()


def test_enrollment_worker_rejects_invalid_pose_and_blur_before_liveness(qapp):
    """Kiểm tra pipeline dừng ở bước 3 (Quality) khi sai góc pose hoặc ảnh mờ, không gọi liveness."""
    detector = MagicMock()
    detector.detect_face.return_value = _make_aligned_detection(yaw=25.0)
    liveness = MagicMock()
    worker = EnrollmentWorker(detector=detector, liveness_gate=liveness)

    pose_res = worker.process_frame(_make_sharp_frame(), PoseType.FRONTAL, 0.85)

    assert pose_res.is_aligned is True
    assert pose_res.quality_report is not None
    assert pose_res.quality_report.is_passed is False
    assert pose_res.liveness_score == 0.0
    liveness.predict.assert_not_called()

    detector.detect_face.return_value = _make_aligned_detection(yaw=0.0)
    blur_frame = np.full((480, 640, 3), 128, dtype=np.uint8)

    blur_res = worker.process_frame(blur_frame, PoseType.FRONTAL, 0.85)

    assert blur_res.quality_report is not None
    assert blur_res.quality_report.sharpness_passed is False
    assert blur_res.quality_report.is_passed is False
    liveness.predict.assert_not_called()


def test_enrollment_worker_fail_closed_when_liveness_gate_missing(qapp):
    """Kiểm tra nguyên tắc fail-closed khi liveness_gate=None và allow_no_liveness=False."""
    detector = MagicMock()
    detector.detect_face.return_value = _make_aligned_detection()
    extractor = MagicMock()
    worker = EnrollmentWorker(
        detector=detector,
        extractor=extractor,
        liveness_gate=None,
        allow_no_liveness=False,
    )

    result = worker.process_frame(_make_sharp_frame(), PoseType.FRONTAL, 0.85)

    assert result.liveness_score == 0.0
    assert result.vector is None
    assert "THỰC THỂ SỐNG" in result.align_message
    extractor.extract_vector.assert_not_called()


def test_enrollment_worker_liveness_rejection_and_exception_fallback(qapp):
    """Kiểm tra từ chối PAD khi liveness thấp hoặc ngoại lệ, không trích xuất ArcFace."""
    detector = MagicMock()
    detector.detect_face.return_value = _make_aligned_detection()
    liveness = MagicMock()
    liveness.predict.return_value = 0.25
    extractor = MagicMock()
    worker = EnrollmentWorker(
        detector=detector,
        extractor=extractor,
        liveness_gate=liveness,
    )

    spoof_res = worker.process_frame(_make_sharp_frame(), PoseType.FRONTAL, 0.85)

    assert spoof_res.liveness_score == 0.25
    assert spoof_res.quality_report is not None
    assert spoof_res.quality_report.liveness_passed is False
    assert spoof_res.quality_report.is_passed is False
    assert spoof_res.vector is None
    extractor.extract_vector.assert_not_called()

    liveness.predict.side_effect = RuntimeError("ONNX error")

    err_res = worker.process_frame(_make_sharp_frame(), PoseType.FRONTAL, 0.85)

    assert err_res.liveness_score == 0.0
    assert err_res.quality_report is not None
    assert err_res.quality_report.is_passed is False


def test_enrollment_worker_full_five_stage_pipeline_success_and_extract_error(qapp):
    """Kiểm tra pipeline 5 bước thành công và xử lý an toàn khi extractor lỗi."""
    detector = MagicMock()
    detector.detect_face.return_value = _make_aligned_detection()
    liveness = MagicMock()
    liveness.predict.return_value = 0.96
    extractor = MagicMock()
    aligned_crop = np.zeros((112, 112, 3), dtype=np.uint8)
    expected_vec = np.ones(512, dtype=np.float32)
    extractor.align_face.return_value = aligned_crop
    extractor.extract_vector.return_value = expected_vec

    worker = EnrollmentWorker(
        detector=detector,
        extractor=extractor,
        liveness_gate=liveness,
    )

    ok_res = worker.process_frame(_make_sharp_frame(), PoseType.FRONTAL, 0.85)

    assert ok_res.is_aligned is True
    assert ok_res.quality_report is not None
    assert ok_res.quality_report.is_passed is True
    assert ok_res.liveness_score == 0.96
    assert ok_res.aligned_face is aligned_crop
    assert np.array_equal(ok_res.vector, expected_vec)

    extractor.extract_vector.side_effect = ValueError("extract failed")

    fail_extract_res = worker.process_frame(_make_sharp_frame(), PoseType.FRONTAL, 0.85)

    assert fail_extract_res.quality_report is not None
    assert fail_extract_res.quality_report.is_passed is True
    assert fail_extract_res.vector is None


def test_enrollment_worker_dev_mode_bypass_and_mock_qc_branch(qapp):
    """Kiểm tra nhánh allow_no_liveness=True và quality_checker tùy chỉnh trả về mock."""
    detector = MagicMock()
    detector.detect_face.return_value = _make_aligned_detection()
    extractor = MagicMock()
    extractor.align_face.return_value = np.zeros((112, 112, 3), dtype=np.uint8)
    extractor.extract_vector.return_value = np.zeros(512, dtype=np.float32)

    mock_qc = MagicMock()
    mock_qc.min_liveness = 0.85
    mock_qc.evaluate.return_value = MagicMock(is_passed=True, feedback_message="OK")

    worker = EnrollmentWorker(
        detector=detector,
        extractor=extractor,
        liveness_gate=None,
        allow_no_liveness=True,
    )

    result = worker.process_frame(
        _make_sharp_frame(),
        PoseType.FRONTAL,
        0.85,
        quality_checker=mock_qc,
    )

    assert result.liveness_score == 1.0
    assert result.vector is not None


def test_enrollment_worker_otp_and_submission_http_flows(qapp):
    """Kiểm tra OTP post, biometric submission post và tín hiệu async."""
    worker = EnrollmentWorker()

    def _handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/otp-ok":
            return httpx.Response(200, json={"data": {"sessionId": "s-1"}})
        if request.url.path == "/otp-locked":
            return httpx.Response(423, json={"detail": "OTP locked"})
        if request.url.path == "/otp-bad":
            return httpx.Response(400, json={"message": "Invalid OTP"})
        if request.url.path == "/submit-ok":
            return httpx.Response(201, json={"id": 99})
        if request.url.path == "/submit-fail":
            return httpx.Response(409, text="not-json")
        raise httpx.ConnectError("network down", request=request)

    transport = httpx.MockTransport(_handler)
    with httpx.Client(transport=transport, base_url="https://kiosk.example.com") as client:
        ok, code, data, msg = worker.execute_otp_post(
            client, "https://kiosk.example.com/otp-ok", {"otp": "123456"}, {}
        )
        assert (ok, code, data, msg) == (True, 200, {"sessionId": "s-1"}, "")

        ok_l, code_l, _, msg_l = worker.execute_otp_post(
            client, "https://kiosk.example.com/otp-locked", {}, {}
        )
        assert (ok_l, code_l, msg_l) == (False, 423, "OTP locked")

        ok_b, code_b, _, msg_b = worker.execute_otp_post(
            client, "https://kiosk.example.com/otp-bad", {}, {}
        )
        assert (ok_b, code_b, msg_b) == (False, 400, "Invalid OTP")

        ok_e, code_e, _, _ = worker.execute_otp_post(
            client, "https://kiosk.example.com/err", {}, {}
        )
        assert (ok_e, code_e) == (False, 0)

        ev = {"employeeId": 10}
        s_ok, s_code, s_ep, s_msg = worker.execute_submission_post(
            client, "https://kiosk.example.com/submit-ok", {}, {}, ev
        )
        assert (s_ok, s_code, s_ep, s_msg) == (True, 201, ev, "")

        s_fail, s_fcode, _, s_fmsg = worker.execute_submission_post(
            client, "https://kiosk.example.com/submit-fail", {}, {}, ev
        )
        assert s_fail is False
        assert s_fcode == 409
        assert "409" in s_fmsg

        s_exc, s_ecode, _, _ = worker.execute_submission_post(
            client, "https://kiosk.example.com/err", {}, {}, ev
        )
        assert (s_exc, s_ecode) == (False, 0)

        otp_done = threading.Event()
        sub_done = threading.Event()
        otp_results: list[tuple[bool, int, dict, str]] = []
        sub_results: list[tuple[bool, int, dict, str]] = []
        worker.otp_completed.connect(
            lambda o, c, d, m: (otp_results.append((o, c, d, m)), otp_done.set()),
            Qt.ConnectionType.DirectConnection,
        )
        worker.submission_completed.connect(
            lambda o, c, d, m: (sub_results.append((o, c, d, m)), sub_done.set()),
            Qt.ConnectionType.DirectConnection,
        )

        worker.verify_otp_async(client, "https://kiosk.example.com/otp-ok", {}, {})
        worker.submit_enrollment_async(client, "https://kiosk.example.com/submit-ok", {}, {}, ev)
        assert otp_done.wait(timeout=2.0)
        assert sub_done.wait(timeout=2.0)

        assert otp_results[0][0] is True
        assert sub_results[0][0] is True


def test_enrollment_worker_qthread_start_run_stop_emits_frame_processed(qapp):
    """Kiểm tra vòng đời QThread start -> xử lý frame -> phát frame_processed -> stop."""
    detector = MagicMock()
    detector.detect_face.return_value = None
    worker = EnrollmentWorker(detector=detector)
    done = threading.Event()
    results = []
    worker.frame_processed.connect(
        lambda res: (results.append(res), done.set()),
        Qt.ConnectionType.DirectConnection,
    )

    worker.start()
    worker.enqueue_frame(_make_sharp_frame(), PoseType.FRONTAL, 0.85)
    assert done.wait(timeout=2.0)
    worker.stop()

    assert len(results) >= 1
    assert worker._is_running is False
    assert worker._stop_event.is_set()
