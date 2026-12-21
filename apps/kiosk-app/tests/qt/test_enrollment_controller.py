"""Kiểm thử máy trạng thái Guided Multi-Pose và Controller (v1.0 OpenAPI).

# Implements: FR-06, FR-07 | Ref: UI-22, ADR-0001
"""

import json
from unittest.mock import MagicMock

import httpx
import numpy as np
import pytest

from core.vision.face_detector import FaceDetectionResult
from presentation.controllers.enrollment_controller import EnrollmentController


def _create_mock_detection(
    yaw: float = 0.0, pitch: float = 0.0, roll: float = 0.0
) -> FaceDetectionResult:
    return FaceDetectionResult(
        bbox=(280, 142, 80, 100),
        landmarks=np.array(
            [[295, 165], [345, 165], [320, 192], [300, 222], [340, 222]], dtype=np.float32
        ),
        score=0.98,
        euler_angles=(yaw, pitch, roll),
        is_valid_size=True,
        is_tilted=False,
    )


def test_enrollment_state_machine_sequential_3_poses(qapp):
    """Kiểm tra máy trạng thái tuần tự 3 tư thế và gửi {sessionToken, vectors}."""
    sent_requests: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        sent_requests.append(request)
        return httpx.Response(
            200,
            json={
                "userId": 888,
                "biometricStatus": "ENROLLED",
                "enrolledAt": "2026-10-13T08:45:00+07:00",
            },
        )

    mock_client = httpx.Client(transport=httpx.MockTransport(handler))
    detector = MagicMock()
    extractor = MagicMock()
    extractor.align_face.return_value = np.zeros((112, 112, 3), dtype=np.uint8)
    extractor.extract_vector.return_value = np.ones(512, dtype=np.float32)

    liveness_gate = MagicMock()
    liveness_gate.predict.return_value = 0.95

    controller = EnrollmentController(
        detector=detector,
        extractor=extractor,
        liveness_gate=liveness_gate,
        client=mock_client,
        capture_interval=0.0,
        pose_hold_duration=0.0,
    )

    controller._current_step = 2
    controller._employee_id = 888
    controller._session_token = "sess-888"

    rng = np.random.default_rng(42)
    dummy_frame = rng.integers(0, 256, (480, 640, 3), dtype=np.uint8)

    detector.detect_face.return_value = _create_mock_detection(yaw=0.0)
    assert controller.currentPose == "FRONTAL"
    assert controller.poseIndex == 0
    assert controller.poseStep == 1
    assert controller.targetYawMin == -5.0
    assert controller.targetYawMax == 5.0
    assert controller.targetDirection == "CENTER"

    controller.process_capture_frame(dummy_frame)
    assert controller.poseIndex == 1
    assert controller.currentPose == "LEFT_TILT"
    assert pytest.approx(controller.progressPercent, 0.05) == 0.33
    assert len(controller.capturedTemplates) == 1
    assert controller.capturedTemplates[0]["poseType"] == "FRONTAL"

    detector.detect_face.return_value = _create_mock_detection(yaw=16.0)
    assert controller.targetYawMin == 10.0
    assert controller.targetYawMax == 25.0
    assert controller.targetDirection == "LEFT"

    controller.process_capture_frame(dummy_frame)
    assert controller.poseIndex == 2
    assert controller.currentPose == "RIGHT_TILT"
    assert pytest.approx(controller.progressPercent, 0.05) == 0.66
    assert len(controller.capturedTemplates) == 2
    assert controller.capturedTemplates[1]["poseType"] == "LEFT_TILT"

    detector.detect_face.return_value = _create_mock_detection(yaw=-16.0)
    assert controller.targetYawMin == -25.0
    assert controller.targetYawMax == -10.0
    assert controller.targetDirection == "RIGHT"

    controller.process_capture_frame(dummy_frame)

    assert controller.currentStep == 3
    assert controller.progressPercent == 1.0
    assert len(controller.capturedTemplates) == 3
    assert controller.capturedTemplates[2]["poseType"] == "RIGHT_TILT"
    assert "thành công" in controller.statusMessage.lower()

    assert len(sent_requests) == 1
    payload = json.loads(sent_requests[0].content.decode("utf-8"))
    assert payload["sessionToken"] == "sess-888"
    assert "vectors" in payload
    assert len(payload["vectors"]) == 3
    assert [t["poseType"] for t in payload["vectors"]] == ["FRONTAL", "LEFT_TILT", "RIGHT_TILT"]
    vec_norm = float(np.linalg.norm(np.array(payload["vectors"][0]["vector"])))
    assert pytest.approx(vec_norm, 1e-4) == 1.0


def test_enrollment_directional_yaw_feedback(qapp):
    """Kiểm tra chỉ dẫn hướng dẫn người dùng khi sai góc nghiêng mặt."""
    detector = MagicMock()
    extractor = MagicMock()
    controller = EnrollmentController(
        detector=detector,
        extractor=extractor,
        allow_no_liveness=True,
    )
    controller._current_step = 2

    dummy_frame = np.ones((480, 640, 3), dtype=np.uint8) * 128

    detector.detect_face.return_value = _create_mock_detection(yaw=12.0)
    controller.process_capture_frame(dummy_frame)
    assert controller.isPoseValid is False
    assert "quay mặt sang phải một chút" in controller.statusMessage

    detector.detect_face.return_value = _create_mock_detection(yaw=-12.0)
    controller.process_capture_frame(dummy_frame)
    assert controller.isPoseValid is False
    assert "quay mặt sang trái một chút" in controller.statusMessage


def test_enrollment_backend_rejection_resets_for_retry(qapp):
    """Kiểm tra khi Backend từ chối (400 INVALID_TEMPLATE_SET) thì reset lại bước chụp để thử lại."""

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            400,
            json={"status": 400, "code": "INVALID_TEMPLATE_SET", "detail": "INVALID_TEMPLATE_SET"},
        )

    mock_client = httpx.Client(transport=httpx.MockTransport(handler))
    detector = MagicMock()
    extractor = MagicMock()
    extractor.align_face.return_value = np.zeros((112, 112, 3), dtype=np.uint8)
    extractor.extract_vector.return_value = np.ones(512, dtype=np.float32)

    controller = EnrollmentController(
        detector=detector,
        extractor=extractor,
        client=mock_client,
        capture_interval=0.0,
        allow_no_liveness=True,
        pose_hold_duration=0.0,
    )
    controller._current_step = 2
    controller._employee_id = 999
    controller._session_token = "sess-999"

    rng = np.random.default_rng(42)
    dummy_frame = rng.integers(0, 256, (480, 640, 3), dtype=np.uint8)

    detector.detect_face.return_value = _create_mock_detection(yaw=0.0)
    controller.process_capture_frame(dummy_frame)

    detector.detect_face.return_value = _create_mock_detection(yaw=15.0)
    controller.process_capture_frame(dummy_frame)

    detector.detect_face.return_value = _create_mock_detection(yaw=-15.0)
    controller.process_capture_frame(dummy_frame)

    assert controller.currentStep == 2
    assert controller.poseIndex == 0
    assert controller.currentPose == "FRONTAL"
    assert controller.progressPercent == 0.0
    assert "INVALID_TEMPLATE_SET" in controller.statusMessage


def test_enrollment_manual_complete_step_demo(qapp):
    """Kiểm tra chế độ completeCaptureStep trong demo mode tạo đủ 3 templates chuẩn v1.0."""
    controller = EnrollmentController(demo_mode=True)
    controller._current_step = 2
    completed_events = []
    controller.enrollmentCompleted.connect(lambda p: completed_events.append(p))

    controller.completeCaptureStep()
    assert controller.currentStep == 3
    assert controller.progressPercent == 1.0
    assert len(controller.capturedTemplates) == 3
    assert len(completed_events) == 1
    event = completed_events[0]
    assert "templates" in event
    assert len(event["templates"]) == 3
    assert len(event["templates"][0]["vector"]) == 512
    assert "otp" not in event


def test_enrollment_reset_clears_dialog_and_enrolling_state(qapp):
    """FEAT-ENROLL-001 M3: c.reset() dứt khoát xóa isDialogOpen, isEnrolling và session metadata."""
    controller = EnrollmentController()

    controller.setDialogOpen(True)
    controller.setCurrentStep(2)
    controller._current_pose_index = 1
    controller._captured_templates = [{"poseType": "FRONTAL", "vector": [0.1] * 512}]
    controller._captured_embeddings = [[0.1] * 512]
    controller._otp = "123456"
    controller._session_token = "sess_xyz"
    controller._session_purpose = "RE_ENROLL"
    controller._enrollment_session_id = 4091
    controller._employee_id = 999
    controller._employee_name = "Nguyen Van A"

    assert controller.isDialogOpen is True
    assert controller.isEnrolling is True
    assert controller.currentStep == 2

    dialog_signals = []
    step_signals = []
    cancel_signals = []
    controller.dialogOpenChanged.connect(lambda s: dialog_signals.append(s))
    controller.currentStepChanged.connect(lambda s: step_signals.append(s))
    controller.enrollmentCancelled.connect(lambda: cancel_signals.append(True))

    controller.reset()

    assert controller.isDialogOpen is False
    assert controller.isEnrolling is False
    assert controller.currentStep == 1
    assert controller.poseIndex == 0
    assert controller.currentPose == "FRONTAL"
    assert controller.progressPercent == 0.0
    assert controller.currentOtp == ""
    assert controller.sessionPurpose == "INITIAL_ENROLL"
    assert controller.enrollmentSessionId == 0
    assert len(controller.capturedTemplates) == 0
    assert len(controller._captured_embeddings) == 0

    assert dialog_signals == [False]
    assert step_signals == [1]
    assert len(cancel_signals) == 1


def test_is_enrolling_property_notify_signal_binding(qapp):
    """FEAT-ENROLL-001 M3: isEnrolling khai báo notify=dialogOpenChanged."""
    controller = EnrollmentController()

    mo = controller.metaObject()
    prop_enrolling = mo.property(mo.indexOfProperty("isEnrolling"))
    prop_dialog = mo.property(mo.indexOfProperty("isDialogOpen"))

    assert prop_enrolling.isValid()
    assert prop_enrolling.hasNotifySignal()
    assert prop_enrolling.notifySignal().name().data().decode() == "dialogOpenChanged"
    assert prop_dialog.notifySignal().name().data().decode() == "dialogOpenChanged"

    controller.setDialogOpen(True)
    assert controller.isEnrolling is True
    assert controller.isDialogOpen is True
    assert controller.currentStep == 1

    controller.setDialogOpen(False)
    assert controller.isEnrolling is False
    assert controller.isDialogOpen is False
    assert controller.currentStep == 1


def test_enrollment_zero_photo_upload_decree_13(qapp):
    """FIND-SEC-001: Đảm bảo tuân thủ Zero-Photo-Upload (ADR-0001)."""

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={"userId": 123, "biometricStatus": "ENROLLED"})

    mock_client = httpx.Client(transport=httpx.MockTransport(handler))
    detector = MagicMock()
    extractor = MagicMock()
    extractor.align_face.return_value = np.zeros((112, 112, 3), dtype=np.uint8)
    extractor.extract_vector.return_value = np.ones(512, dtype=np.float32)

    liveness_gate = MagicMock()
    liveness_gate.predict.return_value = 0.95

    controller = EnrollmentController(
        detector=detector,
        extractor=extractor,
        liveness_gate=liveness_gate,
        client=mock_client,
        capture_interval=0.0,
        pose_hold_duration=0.0,
    )
    controller._current_step = 2
    controller._employee_id = 123
    controller._session_token = "sess-123"

    completed_events = []
    controller.enrollmentCompleted.connect(lambda p: completed_events.append(p))

    rng = np.random.default_rng(42)
    dummy_frame = rng.integers(0, 256, (480, 640, 3), dtype=np.uint8)

    for yaw in (0.0, 16.0, -16.0):
        detector.detect_face.return_value = _create_mock_detection(yaw=yaw)
        controller.process_capture_frame(dummy_frame)

    assert controller.currentStep == 3
    assert len(completed_events) == 1
    event = completed_events[0]

    assert event["avatarBase64"] == ""
    assert "templates" in event
    assert len(event["templates"]) == 3


def test_enrollment_worker_fail_closed_without_liveness_gate():
    """F-02: EnrollmentWorker từ chối fail-closed khi liveness_gate=None và allow_no_liveness=False."""
    from core.vision.quality_checker import PoseType
    from presentation.workers.enrollment_worker import EnrollmentWorker

    detector = MagicMock()
    detector.detect_face.return_value = _create_mock_detection(yaw=0.0)
    rng = np.random.default_rng(42)
    dummy_frame = rng.integers(0, 256, (480, 640, 3), dtype=np.uint8)

    worker_prod = EnrollmentWorker(detector=detector, liveness_gate=None, allow_no_liveness=False)
    res_prod = worker_prod.process_frame(dummy_frame, PoseType.FRONTAL, min_liveness=0.85)
    assert res_prod.liveness_score == 0.0
    assert res_prod.quality_report is None
    assert "CHƯA KÍCH HOẠT KIỂM TRA THỰC THỂ SỐNG" in res_prod.align_message

    worker_dev = EnrollmentWorker(detector=detector, liveness_gate=None, allow_no_liveness=True)
    res_dev = worker_dev.process_frame(dummy_frame, PoseType.FRONTAL, min_liveness=0.72)
    assert res_dev.liveness_score == 1.0
    assert worker_dev.quality_checker.min_liveness == 0.72


def test_enrollment_aborts_capture_on_none_or_zero_vector(qapp):
    """F-10: Không lưu vector 0 nếu vector là None hoặc norm <= 1e-6; giữ nguyên tư thế hiện tại."""
    from core.vision.quality_checker import EnrollmentQualityReport, PoseType
    from presentation.workers.enrollment_worker import EnrollmentFrameResult

    controller = EnrollmentController(capture_interval=0.0, pose_hold_duration=0.0)
    controller._current_step = 2
    controller._current_pose_index = 0

    report = EnrollmentQualityReport(
        is_passed=True,
        euler_passed=True,
        size_passed=True,
        sharpness_passed=True,
        liveness_passed=True,
        yaw=0.0,
        pitch=0.0,
        roll=0.0,
        face_size=(100, 120),
        sharpness=50.0,
        liveness_score=0.95,
        feedback_message="OK",
        target_pose=PoseType.FRONTAL,
    )

    res_none = EnrollmentFrameResult(
        detection=_create_mock_detection(yaw=0.0),
        is_aligned=True,
        align_message="OK",
        liveness_score=0.95,
        quality_report=report,
        vector=None,
    )
    controller._apply_frame_result(res_none, frame=None)
    assert len(controller.capturedTemplates) == 0
    assert controller.poseIndex == 0

    res_zero = EnrollmentFrameResult(
        detection=_create_mock_detection(yaw=0.0),
        is_aligned=True,
        align_message="OK",
        liveness_score=0.95,
        quality_report=report,
        vector=np.zeros(512, dtype=np.float32),
    )
    controller._apply_frame_result(res_zero, frame=None)
    assert len(controller.capturedTemplates) == 0
    assert controller.poseIndex == 0


def test_enrollment_controller_stop_stops_worker(qapp):
    """F-07: EnrollmentController.stop() dừng EnrollmentWorker an toàn."""
    controller = EnrollmentController(async_mode=True)
    assert controller.worker.isRunning()
    controller.stop()
    assert not controller.worker.isRunning()


def test_enrollment_submitting_guard_prevents_reopen_after_reset(qapp):
    """Ngăn gửi trùng lặp ở async_mode và chặn callback trễ mở lại màn hình thành công sau reset()."""
    controller = EnrollmentController(demo_mode=True, async_mode=False)
    controller._execute_enroll_face_call = MagicMock(
        return_value=(True, 200, {"userId": 1001}, "", "")
    )

    controller._current_step = 2
    controller._current_pose_index = 2
    controller._captured_templates = [
        {"poseType": "FRONTAL", "vector": [1.0] + [0.0] * 511},
        {"poseType": "LEFT_TILT", "vector": [1.0] + [0.0] * 511},
        {"poseType": "RIGHT_TILT", "vector": [1.0] + [0.0] * 511},
    ]

    controller._async_mode = True
    controller._is_submitting = True
    # Đang submitting -> gọi lại _submit_enrollment() phải bị chặn
    controller._submit_enrollment()
    controller._execute_enroll_face_call.assert_not_called()

    # Nếu người dùng đóng dialog (reset) trong khi callback trễ tới sau -> không chuyển về bước 3
    controller.reset()
    step_signals = []
    controller.currentStepChanged.connect(lambda s: step_signals.append(s))
    controller._handle_submission_result(True, 200, {"userId": 1001}, "", "")
    assert controller.currentStep == 1
    assert step_signals == []


def test_enrollment_inline_status_guidance_and_reset(qapp):
    """Kiểm tra inline statusMessage khi lệch tư thế, tiến trình pose tiếp theo và reset sạch.

    # Implements: FR-06, FR-07 | Ref: UI-22, ADR-0001
    """
    # Arrange
    detector = MagicMock()
    extractor = MagicMock()
    extractor.align_face.return_value = np.zeros((112, 112, 3), dtype=np.uint8)
    extractor.extract_vector.return_value = np.ones(512, dtype=np.float32)
    liveness = MagicMock()
    liveness.predict.return_value = 0.95

    ctrl = EnrollmentController(
        detector=detector,
        extractor=extractor,
        liveness_gate=liveness,
        capture_interval=0.0,
        pose_hold_duration=0.0,
        demo_mode=False,
    )
    ctrl._current_step = 2
    ctrl._session_token = "tok-inline-guidance"
    status_messages: list[str] = []
    ctrl.statusMessageChanged.connect(status_messages.append)
    rng = np.random.default_rng(7)
    sharp_frame = rng.integers(0, 256, (480, 640, 3), dtype=np.uint8)

    assert not hasattr(ctrl, "poseGuidanceRetry")
    assert not hasattr(ctrl, "escalateToPinSuggested")
    assert not hasattr(ctrl, "poseGuidanceChanged")

    # Act: Lệch góc mặt -> cập nhật inline statusMessage tiếng Việt
    detector.detect_face.return_value = _create_mock_detection(yaw=22.0)
    ctrl.process_capture_frame(sharp_frame)

    # Assert: Chưa qua tư thế FRONTAL và có hướng dẫn inline rõ ràng
    assert ctrl.isPoseValid is False
    assert ctrl.poseIndex == 0
    assert "quay mặt" in ctrl.statusMessage.lower()

    # Act: Chụp đúng tư thế FRONTAL -> chuyển sang tư thế tiếp theo
    detector.detect_face.return_value = _create_mock_detection(yaw=0.0)
    ctrl.process_capture_frame(sharp_frame)

    # Assert: Đã ghi nhận FRONTAL và chuyển sang LEFT_TILT
    assert ctrl.poseIndex == 1
    assert ctrl.currentPose == "LEFT_TILT"
    assert ctrl.progressPercent > 0.0

    # Act: reset() đưa toàn bộ trạng thái về mặc định
    ctrl.reset()

    # Assert: Sạch trạng thái
    assert ctrl.currentStep == 1
    assert ctrl.poseIndex == 0
    assert ctrl.currentPose == "FRONTAL"
    assert ctrl.progressPercent == 0.0
    assert ctrl.isDialogOpen is False
    assert ctrl.isEnrolling is False
    assert len(status_messages) >= 2
