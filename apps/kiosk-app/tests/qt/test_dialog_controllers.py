"""Bộ ca kiểm thử đơn vị cho PinController và EnrollmentController (v1.0 OpenAPI + Offline Vault).

# Implements: FR-03, FR-05, FR-06, FR-07 | Ref: UI-21, UI-22, ADR-0001, ADR-0005
"""

import json
import logging
from pathlib import Path
from unittest.mock import MagicMock

import httpx
import numpy as np
import pytest
from PySide6.QtCore import QMetaObject, QObject, QUrl
from PySide6.QtQml import QQmlComponent, QQmlEngine

from core.security.pin_security import PinSecurityManager
from core.vision.face_detector import FaceDetectionResult
from presentation.controllers.enrollment_controller import EnrollmentController
from presentation.controllers.pin_controller import PinController


def _create_mock_detection(is_valid: bool = True, yaw: float = 0.0) -> FaceDetectionResult:
    landmarks = np.array(
        [[150, 150], [200, 150], [175, 180], [160, 220], [190, 220]],
        dtype=np.float32,
    )
    return FaceDetectionResult(
        bbox=(280, 142, 80, 100) if is_valid else (10, 10, 30, 30),
        landmarks=landmarks,
        score=0.98,
        euler_angles=(yaw, 0.0, 0.0),
        is_valid_size=is_valid,
        is_tilted=False,
    )


# ------------------------------------------------------------------------------
# 1. Kiểm thử PinController
# ------------------------------------------------------------------------------


def test_pin_controller_typing_and_backspace(qapp):
    """Kiểm tra gõ số, backspace và clear trên bàn phím ảo."""
    controller = PinController()
    assert controller.currentPin == ""
    assert not controller.isLocked

    controller.appendDigit("1")
    controller.appendDigit("2")
    controller.appendDigit("3")
    controller.appendDigit("4")
    assert controller.currentPin == "1234"

    controller.backspace()
    assert controller.currentPin == "123"

    controller.clear()
    assert controller.currentPin == ""


def test_pin_controller_submission(qapp):
    """Kiểm tra tín hiệu pinSubmitted khi nộp mã PIN hợp lệ."""
    controller = PinController()
    controller.set_employee_code("NV-1005")

    submitted_payload = []
    controller.pinSubmitted.connect(lambda emp_code, pin: submitted_payload.append((emp_code, pin)))

    controller.appendDigit("1")
    controller.appendDigit("2")
    controller.submitPin()
    assert len(submitted_payload) == 0

    for d in "3456":
        controller.appendDigit(d)
    controller.submitPin()
    assert len(submitted_payload) == 1
    assert submitted_payload[0] == ("NV-1005", "123456")


def test_pin_controller_lockout_on_consecutive_failures(qapp):
    """Kiểm tra khóa bàn phím sau N lần nhập sai mã PIN."""
    security = PinSecurityManager(max_attempts=3, lockout_minutes=5)
    controller = PinController(security_manager=security)

    controller.on_verification_failure()
    assert not controller.isLocked
    controller.on_verification_failure()
    assert not controller.isLocked

    controller.on_verification_failure()
    assert controller.isLocked
    assert controller.remainingSeconds > 0
    assert controller.errorCode == "PIN_LOCKED"
    assert "Đã khóa bàn phím" in controller.statusMessage

    controller.appendDigit("9")
    assert controller.currentPin == ""


def test_pin_controller_per_user_lockout_isolation(qapp, tmp_path):
    """ADR-0005: Khóa PIN của EMP-001 không làm khóa EMP-002."""
    from core.offline.sqlite_manager import SQLiteQueueManager

    mgr = SQLiteQueueManager(db_path=tmp_path / "per_user_lockout.db")
    security = PinSecurityManager(max_attempts=2, lockout_minutes=15, sqlite_manager=mgr)
    controller = PinController(security_manager=security, sqlite_manager=mgr)

    controller.set_employee_code("EMP-001")
    controller.on_verification_failure(user_key="EMP-001")
    controller.on_verification_failure(user_key="EMP-001")
    assert controller.isLocked is True

    controller.set_employee_code("EMP-002")
    assert controller.isLocked is False


def test_pin_controller_is_verifying_blocks_parallel_submit(qapp):
    """F-08: submitPin() chặn các lần gọi song song/liên tiếp khi đang xác thực."""
    controller = PinController()
    controller.set_employee_code("NV-1005")

    submitted = []
    controller.pinSubmitted.connect(lambda emp, pin: submitted.append((emp, pin)))

    for d in "123456":
        controller.appendDigit(d)

    controller.submitPin()
    assert controller.isVerifying is True
    controller.submitPin()
    assert len(submitted) == 1

    controller.on_verification_failure()
    assert controller.isVerifying is False
    for d in "654321":
        controller.appendDigit(d)
    controller.submitPin()
    assert len(submitted) == 2
    assert controller.isVerifying is True

    controller.on_verification_success()
    assert controller.isVerifying is False


# ------------------------------------------------------------------------------
# 2. Kiểm thử EnrollmentController (OpenAPI v1.0)
# ------------------------------------------------------------------------------


def test_enrollment_controller_otp_typing(qapp):
    """Kiểm tra nhập mã OTP trên EnrollmentController."""
    controller = EnrollmentController()
    assert controller.currentStep == 1
    assert controller.currentOtp == ""

    for digit in "654321":
        controller.appendOtpDigit(digit)
    assert controller.currentOtp == "654321"

    controller.backspaceOtp()
    assert controller.currentOtp == "65432"

    controller.clearOtp()
    assert controller.currentOtp == ""


def test_enrollment_controller_verify_otp(qapp, caplog):
    """Kiểm tra xác thực OTP qua OpenAPI /kiosk/verify-otp, không log OTP thô."""
    responses = [
        httpx.Response(400, json={"status": 400, "code": "OTP_INVALID", "detail": "Invalid OTP"}),
        httpx.Response(
            200,
            json={
                "sessionToken": "tok-123",
                "userId": 2002,
                "employeeCode": "EMP-2002",
                "fullName": "Nguyen Van A",
                "enrollmentSessionId": 4091,
                "sessionPurpose": "RE_ENROLL",
                "expiresAt": "2026-10-13T09:00:00+07:00",
            },
        ),
    ]

    def handler(request: httpx.Request) -> httpx.Response:
        return responses.pop(0)

    mock_client = httpx.Client(transport=httpx.MockTransport(handler))
    controller = EnrollmentController(client=mock_client)

    controller.appendOtpDigit("1")
    assert not controller.verifyOtp()

    controller.clearOtp()
    for d in "739204":
        controller.appendOtpDigit(d)

    with caplog.at_level(logging.DEBUG):
        assert not controller.verifyOtp()
        assert controller.currentStep == 1
        assert controller.errorCode == "OTP_INVALID"

        assert controller.verifyOtp()
        assert controller.currentStep == 2
        assert controller.userId == 2002
        assert controller.sessionPurpose == "RE_ENROLL"
        assert controller.enrollmentSessionId == 4091
        assert controller.expiresAt == "2026-10-13T09:00:00+07:00"
        assert "Nguyen Van A" in controller.statusMessage

    # Tuyệt đối không log plaintext OTP
    assert "739204" not in caplog.text


def test_enrollment_controller_dev_mode_sample_otp(qapp, caplog):
    """Kiểm tra mã OTP mẫu thử nghiệm được chấp nhận trong dev/demo mode và không lộ OTP trong log."""
    controller = EnrollmentController(demo_mode=True)
    assert controller.currentStep == 1

    for d in "482619":
        controller.appendOtpDigit(d)

    with caplog.at_level(logging.INFO):
        assert controller.verifyOtp() is True
    assert "482619" not in caplog.text
    assert controller.currentStep == 2
    assert "Nhân viên Demo" in controller.statusMessage

    controller.completeCaptureStep()
    assert controller.currentStep == 3
    assert len(controller.capturedTemplates) == 3


def test_enrollment_controller_process_frame_and_submit(qapp):
    """Kiểm tra thu thập 3 frame đạt chuẩn và gửi {sessionToken, vectors}."""
    recorded_requests = []

    def handler(request: httpx.Request) -> httpx.Response:
        recorded_requests.append(request)
        return httpx.Response(
            200,
            json={
                "userId": 2002,
                "biometricStatus": "ENROLLED",
                "enrolledAt": "2026-10-13T08:45:00+07:00",
            },
        )

    mock_client = httpx.Client(transport=httpx.MockTransport(handler))
    detector = MagicMock()
    detector.detect_face.side_effect = [
        _create_mock_detection(is_valid=True, yaw=0.0),
        _create_mock_detection(is_valid=True, yaw=16.0),
        _create_mock_detection(is_valid=True, yaw=-16.0),
    ]

    extractor = MagicMock()
    extractor.align_face.return_value = np.zeros((112, 112, 3), dtype=np.uint8)
    extractor.extract_vector.return_value = np.random.randn(512).astype(np.float32)

    liveness_gate = MagicMock()
    liveness_gate.predict.return_value = 0.98

    controller = EnrollmentController(
        detector=detector,
        extractor=extractor,
        liveness_gate=liveness_gate,
        client=mock_client,
        capture_interval=0.0,
        pose_hold_duration=0.0,
    )

    controller._current_step = 2
    controller._employee_id = 2002
    controller._session_token = "sess-2002"

    controller.quality_checker = MagicMock()
    mock_report = MagicMock()
    mock_report.is_passed = True
    mock_report.feedback_message = "Khuôn mặt đạt chuẩn!"
    controller.quality_checker.evaluate.return_value = mock_report

    dummy_frame = np.ones((480, 640, 3), dtype=np.uint8) * 128

    controller.process_capture_frame(dummy_frame)
    assert pytest.approx(controller.progressPercent, 0.05) == 0.33

    controller.process_capture_frame(dummy_frame)
    assert pytest.approx(controller.progressPercent, 0.05) == 0.66

    controller.process_capture_frame(dummy_frame)
    assert controller.progressPercent == 1.0
    assert controller.currentStep == 3
    assert "thành công" in controller.statusMessage.lower()
    assert len(recorded_requests) == 1
    body = json.loads(recorded_requests[0].content.decode("utf-8"))
    assert body["sessionToken"] == "sess-2002"
    assert len(body["vectors"]) == 3
    assert "otp" not in body


def test_enrollment_controller_real_quality_checker_integration(qapp):
    """Kiểm tra gọi thực tế với EnrollmentQualityChecker thật không bị TypeError."""
    detector = MagicMock()
    detector.detect_face.return_value = _create_mock_detection(is_valid=True)

    extractor = MagicMock()
    extractor.align_face.return_value = np.zeros((112, 112, 3), dtype=np.uint8)
    extractor.extract_vector.return_value = np.random.randn(512).astype(np.float32)

    liveness_gate = MagicMock()
    liveness_gate.predict.return_value = 0.95

    controller = EnrollmentController(
        detector=detector,
        extractor=extractor,
        liveness_gate=liveness_gate,
    )
    controller._current_step = 2
    controller._employee_id = 1001

    sharp_frame = np.random.randint(0, 256, (480, 640, 3), dtype=np.uint8)

    controller.process_capture_frame(sharp_frame)
    assert controller.currentStep in (2, 3)
    assert controller.statusMessage != ""


def test_enrollment_controller_manual_complete_step(qapp):
    """Kiểm tra nút hoàn tất thủ công bước 2 sang bước 3 (CHỈ ở chế độ demo)."""
    controller = EnrollmentController()
    controller._current_step = 2
    controller.completeCaptureStep()
    assert controller.currentStep == 2

    demo_controller = EnrollmentController(demo_mode=True)
    demo_controller._current_step = 2
    demo_controller.completeCaptureStep()
    assert demo_controller.currentStep == 3
    assert demo_controller.progressPercent == 1.0
    assert "thành công" in demo_controller.statusMessage.lower()

    controller.currentStep = 1
    assert controller.currentStep == 1


def test_tst_ksk_026_api_contract_alignment(qapp):
    """TST-KSK-026: Kiểm thử hợp đồng OpenAPI v1.0 `/kiosk/verify-otp` và `/kiosk/enroll-face`."""
    requests_seen: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        requests_seen.append(request)
        if request.url.path.endswith("/verify-otp"):
            return httpx.Response(
                200,
                json={
                    "sessionToken": "test-session-token-xyz",
                    "expiresAt": "2026-10-13T09:00:00+07:00",
                    "enrollmentSessionId": 4091,
                    "userId": 888,
                    "employeeCode": "NV-888",
                    "fullName": "Tran Van Test",
                    "sessionPurpose": "INITIAL_ENROLL",
                },
            )
        if request.url.path.endswith("/enroll-face"):
            return httpx.Response(
                200,
                json={
                    "userId": 888,
                    "biometricStatus": "ENROLLED",
                    "enrolledAt": "2026-10-13T08:45:00+07:00",
                },
            )
        return httpx.Response(404)

    mock_client = httpx.Client(transport=httpx.MockTransport(handler))
    controller = EnrollmentController(client=mock_client)

    for d in "123456":
        controller.appendOtpDigit(d)

    ok = controller.verifyOtp()
    assert ok is True
    assert controller.currentStep == 2
    assert controller.userId == 888
    assert controller.employeeName == "Tran Van Test"
    assert controller.enrollmentSessionId == 4091
    assert controller.sessionPurpose == "INITIAL_ENROLL"
    assert controller.expiresAt == "2026-10-13T09:00:00+07:00"
    assert controller._session_token == "test-session-token-xyz"

    verify_req = requests_seen[0]
    verify_payload = json.loads(verify_req.content.decode("utf-8"))
    assert verify_req.url.path.endswith("/kiosk/verify-otp")
    assert verify_payload == {"otp": "123456"}
    assert "X-Kiosk-Id" in verify_req.headers
    assert "X-Kiosk-Secret" in verify_req.headers
    assert "X-Correlation-Id" in verify_req.headers

    vec1 = np.ones(512, dtype=np.float32)
    vec1 = vec1 / np.linalg.norm(vec1)
    controller._captured_embeddings = [vec1.tolist(), vec1.tolist(), vec1.tolist()]

    dummy_frame = np.zeros((480, 640, 3), dtype=np.uint8)
    dummy_detection = _create_mock_detection(is_valid=True)

    completed_events = []
    controller.enrollmentCompleted.connect(lambda p: completed_events.append(p))

    controller._submit_enrollment(dummy_frame, dummy_detection)

    assert controller.currentStep == 3
    assert len(completed_events) == 1
    assert completed_events[0]["userId"] == 888
    assert "otp" not in completed_events[0]

    enroll_req = requests_seen[1]
    enroll_payload = json.loads(enroll_req.content.decode("utf-8"))
    assert enroll_req.url.path.endswith("/kiosk/enroll-face")
    assert enroll_payload["sessionToken"] == "test-session-token-xyz"
    assert "otp" not in enroll_payload
    assert "vector512" not in enroll_payload
    assert len(enroll_payload["vectors"]) == 3
    assert [v["poseType"] for v in enroll_payload["vectors"]] == [
        "FRONTAL",
        "LEFT_TILT",
        "RIGHT_TILT",
    ]
    vec_norm = np.linalg.norm(np.array(enroll_payload["vectors"][0]["vector"]))
    assert pytest.approx(vec_norm, 1e-4) == 1.0


def test_pin_dialog_inactivity_timer_auto_closes(qapp):
    """PinDialog.qml has a 30s inactivity Timer that resets on interaction and closes cleanly."""
    controller = PinController()
    controller.set_employee_code("NV-1001")
    for d in "1234":
        controller.appendDigit(d)

    engine = QQmlEngine()
    qml_dir = Path(__file__).resolve().parents[2] / "resources" / "qml"
    engine.addImportPath(str(qml_dir))
    engine.rootContext().setContextProperty("pinController", controller)

    comp = QQmlComponent(engine, QUrl.fromLocalFile(str(qml_dir / "dialogs" / "PinDialog.qml")))
    assert comp.isReady(), comp.errorString()
    dialog = comp.create()
    assert dialog is not None

    timer = dialog.findChild(QObject, "inactivityTimer")
    assert timer is not None
    assert timer.property("interval") == 30000
    assert timer.property("repeat") is False
    assert timer.property("running") is False

    QMetaObject.invokeMethod(dialog, "open")
    assert dialog.property("isOpen") is True
    assert timer.property("running") is True

    QMetaObject.invokeMethod(dialog, "resetInactivityTimer")
    assert timer.property("running") is True

    QMetaObject.invokeMethod(timer, "triggered")
    assert dialog.property("isOpen") is False
    assert timer.property("running") is False
    assert controller.currentPin == ""


def test_enrollment_worker_handles_423_rfc9457_and_prod_https(monkeypatch):
    """EnrollmentWorker parses RFC 9457 detail on HTTP 423 OTP_LOCKED and blocks non-HTTPS in prod."""
    import presentation.workers.enrollment_worker as worker_mod
    from config.settings import KioskConfig
    from presentation.workers.enrollment_worker import EnrollmentWorker

    def mock_handler(request: httpx.Request):
        if request.url.path.endswith("/verify-otp"):
            return httpx.Response(
                423,
                json={
                    "status": 423,
                    "code": "OTP_LOCKED",
                    "detail": "Tạm khóa xác thực OTP do vượt quá 20 lần thử sai.",
                },
            )
        return httpx.Response(
            400,
            json={"status": 400, "detail": "Bộ mẫu khuôn mặt không hợp lệ."},
        )

    client = httpx.Client(transport=httpx.MockTransport(mock_handler))
    worker = EnrollmentWorker()

    ok, status_code, data, err_msg = worker.execute_otp_post(
        client,
        "http://localhost:8080/api/v1/kiosk/verify-otp",
        {"otp": "000000"},
        {},
    )
    assert ok is False
    assert status_code == 423
    assert data == {}
    assert "20 lần thử sai" in err_msg

    ok_sub, sub_code, _, sub_err = worker.execute_submission_post(
        client,
        "http://localhost:8080/api/v1/kiosk/enroll-face",
        {},
        {},
        {},
    )
    assert ok_sub is False
    assert sub_code == 400
    assert "Bộ mẫu khuôn mặt" in sub_err

    prod_settings = KioskConfig(
        app_env="prod",
        kiosk_secret_token="test-prod-secret-2026",
        admin_exit_pin_hash="$argon2id$v=19$m=65536,t=3,p=4$dGVzdHNhbHQxMjM0NTY$dGVzdGRpZ2VzdDEyMzQ1Njc4OTAxMjM0NTY",
    )
    monkeypatch.setattr(worker_mod, "settings", prod_settings)
    ok_http, code_http, _, msg_http = worker.execute_otp_post(
        client,
        "http://api.example.com/api/v1/kiosk/verify-otp",
        {"otp": "123456"},
        {},
    )
    assert ok_http is False
    assert code_http == 0
    assert "https://" in msg_http


def test_enrollment_preserves_templates_on_transient_failure_and_resets_on_401(qapp):
    """EnrollmentController giữ 3 mẫu khi lỗi mạng tạm thời, chỉ reset về bước 1 khi 401/409."""
    controller = EnrollmentController(demo_mode=False)
    controller._current_step = 2
    controller._otp = "123456"
    controller._session_token = "sess-1"
    controller._captured_templates = [
        {"poseType": "FRONTAL", "vector": [1.0] + [0.0] * 511},
        {"poseType": "LEFT_TILT", "vector": [1.0] + [0.0] * 511},
        {"poseType": "RIGHT_TILT", "vector": [1.0] + [0.0] * 511},
    ]
    controller._is_submitting = True

    controller._handle_submission_result(False, 503, {}, "Service Unavailable", "NETWORK_ERROR")
    assert controller.currentStep == 2
    assert len(controller._captured_templates) == 3
    assert controller.hasSubmissionError is True

    controller._is_submitting = True
    controller._handle_submission_result(False, 401, {}, "Unauthorized", "KIOSK_UNAUTHORIZED")
    assert controller.currentStep == 1
    assert len(controller._captured_templates) == 0
    assert controller.hasSubmissionError is False


def test_pin_controller_on_verification_error_and_clear_unlocks_verifying(qapp):
    """PinController.on_verification_error() và clear() giải phóng _is_verifying khi lỗi mạng."""
    controller = PinController()
    controller.set_employee_code("NV-1001")
    for d in "123456":
        controller.appendDigit(d)

    controller.submitPin()
    assert controller.isVerifying is True

    controller.on_verification_error("Không thể kết nối máy chủ", error_code="NETWORK_ERROR")
    assert controller.isVerifying is False
    assert controller.errorCode == "NETWORK_ERROR"
    assert "Không thể kết nối" in controller.statusMessage

    controller.submitPin()
    assert controller.isVerifying is True
    controller.clear()
    assert controller.isVerifying is False
