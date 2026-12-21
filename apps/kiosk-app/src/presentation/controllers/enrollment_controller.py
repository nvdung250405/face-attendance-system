"""EnrollmentController: Điều phối quy trình tự đăng ký / đăng ký lại khuôn mặt qua OTP cho QML.

# Implements: FR-06, FR-07 | Ref: UI-22, ADR-0001, openapi.yaml
"""

from __future__ import annotations

import threading
import time
from typing import Any

import httpx
import numpy as np
from PySide6.QtCore import Property, QObject, Signal, Slot

from config.logger import get_logger
from config.settings import settings
from core.vision.face_detector import FaceDetectionResult, YuNetFaceDetector
from core.vision.feature_extractor import ArcFaceFeatureExtractor
from core.vision.liveness_gate import MiniFASNetLivenessGate
from core.vision.quality_checker import EnrollmentQualityChecker, PoseType
from network.http_client import (
    KioskConflictError,
    KioskHttpClient,
    KioskNetworkError,
    KioskOtpError,
    KioskUnauthorizedError,
    KioskValidationError,
)
from presentation.workers.enrollment_worker import EnrollmentFrameResult, EnrollmentWorker

logger = get_logger("enrollment_controller")

POSE_CONFIGS: dict[PoseType, dict[str, Any]] = {
    PoseType.FRONTAL: {
        "step_num": 1,
        "name": "FRONTAL",
        "title": "Chính diện",
        "instruction": "Bước 1/3: Giữ thẳng mặt, nhìn trực diện camera",
        "yaw_min": -5.0,
        "yaw_max": 5.0,
        "pitch_max": 15.0,
        "roll_max": 15.0,
        "min_sharpness": 30.0,
        "min_liveness": settings.enrollment_liveness_threshold,
        "direction": "CENTER",
    },
    PoseType.LEFT_TILT: {
        "step_num": 2,
        "name": "LEFT_TILT",
        "title": "Nghiêng trái",
        "instruction": "Bước 2/3: Nghiêng nhẹ mặt sang TRÁI (10° - 25°)",
        "yaw_min": 10.0,
        "yaw_max": 25.0,
        "pitch_max": 15.0,
        "roll_max": 15.0,
        "min_sharpness": 30.0,
        "min_liveness": settings.enrollment_liveness_threshold,
        "direction": "LEFT",
    },
    PoseType.RIGHT_TILT: {
        "step_num": 3,
        "name": "RIGHT_TILT",
        "title": "Nghiêng phải",
        "instruction": "Bước 3/3: Nghiêng nhẹ mặt sang PHẢI (10° - 25°)",
        "yaw_min": -25.0,
        "yaw_max": -10.0,
        "pitch_max": 15.0,
        "roll_max": 15.0,
        "min_sharpness": 30.0,
        "min_liveness": settings.enrollment_liveness_threshold,
        "direction": "RIGHT",
    },
}

CAPTURE_SEQUENCE: list[PoseType] = [
    PoseType.FRONTAL,
    PoseType.LEFT_TILT,
    PoseType.RIGHT_TILT,
]


class EnrollmentController(QObject):
    """Controller điều phối máy trạng thái Guided Multi-Pose và giao diện EnrollmentDialog QML."""

    currentStepChanged = Signal(int)
    progressPercentChanged = Signal(float)
    statusMessageChanged = Signal(str)
    otpChanged = Signal(str)
    enrollmentCompleted = Signal(dict)
    enrollmentCancelled = Signal()
    dialogOpenChanged = Signal(bool)
    isVerifyingOtpChanged = Signal(bool)
    submissionErrorChanged = Signal(bool)
    sessionMetadataChanged = Signal()
    errorCodeChanged = Signal(str)
    unauthorizedDetected = Signal(str, str)

    # Tín hiệu bổ sung phục vụ hướng dẫn trực quan Guided Multi-Pose
    currentPoseChanged = Signal(str)
    poseIndexChanged = Signal(int)
    yawChanged = Signal(float)
    pitchChanged = Signal(float)
    rollChanged = Signal(float)
    poseValidityChanged = Signal(bool)
    poseStepCompleted = Signal(str, int)  # (poseType, stepIndex 1..3)

    _otpTaskFinished = Signal(bool, int, dict, str, str)
    _submitTaskFinished = Signal(bool, int, dict, str, str)

    def __init__(
        self,
        detector: YuNetFaceDetector | None = None,
        extractor: ArcFaceFeatureExtractor | None = None,
        liveness_gate: MiniFASNetLivenessGate | None = None,
        client: httpx.Client | None = None,
        http_client: KioskHttpClient | None = None,
        capture_interval: float = 0.35,
        pose_hold_duration: float = 0.25,
        demo_mode: bool = False,
        allow_no_liveness: bool = False,
        async_mode: bool = False,
        parent: QObject | None = None,
    ) -> None:
        """Khởi tạo EnrollmentController."""
        super().__init__(parent)
        self.detector = detector
        self.extractor = extractor
        self.liveness_gate = liveness_gate
        self._demo_mode: bool = demo_mode
        self._allow_no_liveness: bool = bool(allow_no_liveness or demo_mode)
        self._async_mode: bool = async_mode
        self.quality_checker = EnrollmentQualityChecker(
            max_angle_deg=5.0,
            max_pitch_deg=15.0,
            max_roll_deg=15.0,
            min_face_size=80,
            min_sharpness=30.0,
            min_liveness=settings.enrollment_liveness_threshold,
        )
        self._client = client
        self.http_client: KioskHttpClient = http_client or KioskHttpClient(
            base_url=settings.backend_url,
            kiosk_id=settings.kiosk_id,
            secret_token=settings.kiosk_secret_token,
            timeout=10.0,
            client=client,
        )
        self._capture_interval: float = capture_interval
        self._pose_hold_duration: float = pose_hold_duration

        self.worker = EnrollmentWorker(
            detector=self.detector,
            extractor=self.extractor,
            liveness_gate=self.liveness_gate,
            quality_checker=self.quality_checker,
            allow_no_liveness=self._allow_no_liveness,
        )
        self.worker.frame_processed.connect(self._apply_frame_result)
        self.worker.otp_completed.connect(self._on_worker_otp_completed)
        self.worker.submission_completed.connect(self._on_worker_submission_completed)
        self._otpTaskFinished.connect(self._handle_otp_result)
        self._submitTaskFinished.connect(self._handle_submission_result)
        if self._async_mode:
            self.worker.start()

        self._is_dialog_open: bool = False
        self._current_step: int = 1  # 1: OTP, 2: Guided Capture, 3: Hoàn tất
        self._progress_percent: float = 0.0
        self._status_message: str = "Vui lòng nhập mã OTP 6 chữ số để kích hoạt"
        self._otp: str = ""
        self._error_code: str = ""

        self._employee_id: int | None = None
        self._employee_code: str = ""
        self._employee_name: str = ""
        self._session_token: str = ""
        self._enrollment_session_id: int | None = None
        self._session_purpose: str = "INITIAL_ENROLL"
        self._expires_at: str = ""

        # Quản lý máy trạng thái Guided Multi-Pose
        self._current_pose_index: int = 0
        self._captured_templates: list[dict[str, Any]] = []
        self._captured_embeddings: list[list[float]] = []
        self._last_capture_time: float = 0.0
        self._pose_hold_start: float | None = None
        self._is_submitting: bool = False
        self._is_verifying_otp: bool = False
        self._has_submission_error: bool = False

        # Góc Euler ước lượng thời gian thực cho QML
        self._current_yaw: float = 0.0
        self._current_pitch: float = 0.0
        self._current_roll: float = 0.0
        self._is_pose_valid: bool = False

    # ------------------ QML Properties ------------------
    @Property(int, notify=currentStepChanged)
    def currentStep(self) -> int:
        return self._current_step

    @Property(bool, notify=isVerifyingOtpChanged)
    def isVerifyingOtp(self) -> bool:
        return self._is_verifying_otp

    @Property(bool, notify=submissionErrorChanged)
    def hasSubmissionError(self) -> bool:
        return self._has_submission_error

    @currentStep.setter
    def currentStep(self, step: int) -> None:
        self.setCurrentStep(step)

    @Slot(int)
    def setCurrentStep(self, step: int) -> None:
        if self._current_step != step:
            self._current_step = step
            self.currentStepChanged.emit(self._current_step)

    @Property(str, notify=sessionMetadataChanged)
    def sessionPurpose(self) -> str:
        """Mục đích phiên đăng ký (`INITIAL_ENROLL` hoặc `RE_ENROLL`)."""
        return self._session_purpose

    @Property("QVariant", notify=sessionMetadataChanged)
    def enrollmentSessionId(self) -> int:
        """Mã định danh phiên đăng ký từ backend (`enrollmentSessionId`)."""
        return int(self._enrollment_session_id or 0)

    @Property(str, notify=sessionMetadataChanged)
    def expiresAt(self) -> str:
        """Mốc hết hạn phiên đăng ký ISO-8601 (`expiresAt`)."""
        return self._expires_at

    @Property(str, notify=errorCodeChanged)
    def errorCode(self) -> str:
        """Mã lỗi hiện tại (`OTP_INVALID`, `OTP_EXPIRED`, `OTP_ALREADY_USED`, `OTP_LOCKED`, ...)."""
        return self._error_code

    @Property(str, notify=currentPoseChanged)
    def currentPose(self) -> str:
        if 0 <= self._current_pose_index < len(CAPTURE_SEQUENCE):
            return CAPTURE_SEQUENCE[self._current_pose_index].value
        return "FRONTAL"

    @Property(int, notify=poseIndexChanged)
    def poseIndex(self) -> int:
        return self._current_pose_index

    @Property(int, notify=poseIndexChanged)
    def poseStep(self) -> int:
        return min(3, self._current_pose_index + 1)

    @Property(float, notify=yawChanged)
    def currentYaw(self) -> float:
        return self._current_yaw

    @Property(float, notify=pitchChanged)
    def currentPitch(self) -> float:
        return self._current_pitch

    @Property(float, notify=rollChanged)
    def currentRoll(self) -> float:
        return self._current_roll

    @Property(float, notify=poseIndexChanged)
    def targetYawMin(self) -> float:
        if 0 <= self._current_pose_index < len(CAPTURE_SEQUENCE):
            return float(POSE_CONFIGS[CAPTURE_SEQUENCE[self._current_pose_index]]["yaw_min"])
        return -5.0

    @Property(float, notify=poseIndexChanged)
    def targetYawMax(self) -> float:
        if 0 <= self._current_pose_index < len(CAPTURE_SEQUENCE):
            return float(POSE_CONFIGS[CAPTURE_SEQUENCE[self._current_pose_index]]["yaw_max"])
        return 5.0

    @Property(str, notify=poseIndexChanged)
    def targetDirection(self) -> str:
        if 0 <= self._current_pose_index < len(CAPTURE_SEQUENCE):
            return str(POSE_CONFIGS[CAPTURE_SEQUENCE[self._current_pose_index]]["direction"])
        return "CENTER"

    @Property(bool, notify=poseValidityChanged)
    def isPoseValid(self) -> bool:
        return self._is_pose_valid

    @Property(bool, notify=poseValidityChanged)
    def isPoseMatched(self) -> bool:
        return self._is_pose_valid

    @Property(bool, notify=dialogOpenChanged)
    def isDialogOpen(self) -> bool:
        return self._is_dialog_open

    @Slot(bool)
    def setDialogOpen(self, open_state: bool) -> None:
        if self._is_dialog_open != open_state:
            self._is_dialog_open = open_state
            self.dialogOpenChanged.emit(open_state)

    @Property(bool, notify=dialogOpenChanged)
    def isEnrolling(self) -> bool:
        return self._is_dialog_open

    @Property(bool, constant=True)
    def isDemoMode(self) -> bool:
        return self._demo_mode

    @Property(str, notify=currentStepChanged)
    def employeeName(self) -> str:
        return self._employee_name

    @Property(int, notify=currentStepChanged)
    def employeeId(self) -> int:
        return self._employee_id or 0

    @Property(int, notify=currentStepChanged)
    def userId(self) -> int:
        return self._employee_id or 0

    @Property(float, notify=progressPercentChanged)
    def progressPercent(self) -> float:
        return self._progress_percent

    @Property(str, notify=statusMessageChanged)
    def statusMessage(self) -> str:
        return self._status_message

    @Property(str, notify=otpChanged)
    def currentOtp(self) -> str:
        return self._otp

    @Property(list, notify=progressPercentChanged)
    def capturedTemplates(self) -> list:
        return self._captured_templates

    def _set_error_code(self, code: str) -> None:
        cleaned = (code or "").strip()
        if self._error_code != cleaned:
            self._error_code = cleaned
            self.errorCodeChanged.emit(cleaned)

    # ------------------ OTP Slots ------------------
    @Slot(str)
    def appendOtpDigit(self, digit: str) -> None:
        if len(self._otp) >= 6:
            return
        self._otp += digit
        if self._error_code:
            self._set_error_code("")
        self.otpChanged.emit(self._otp)

    @Slot()
    def backspaceOtp(self) -> None:
        if not self._otp:
            return
        self._otp = self._otp[:-1]
        self.otpChanged.emit(self._otp)

    @Slot()
    def clearOtp(self) -> None:
        self._otp = ""
        if self._error_code:
            self._set_error_code("")
        self.otpChanged.emit(self._otp)

    def _execute_verify_otp_call(self, otp: str) -> tuple[bool, int, dict[str, Any], str, str]:
        """Gọi `KioskHttpClient.verify_otp` và chuẩn hóa kết quả (không bao giờ log OTP thô)."""
        try:
            data = self.http_client.verify_otp(otp)
            return True, 200, data, "", ""
        except KioskUnauthorizedError as exc:
            return False, exc.status_code, {}, str(exc), exc.code or "KIOSK_UNAUTHORIZED"
        except KioskOtpError as exc:
            status_code = exc.problem.status if exc.problem and exc.problem.status else 400
            return False, int(status_code), {}, str(exc), exc.code or "OTP_INVALID"
        except KioskValidationError as exc:
            return False, 400, {}, str(exc), exc.code or "VALIDATION_FAILED"
        except KioskNetworkError as exc:
            status_code = exc.status_code or 0
            return False, int(status_code), {}, str(exc), "NETWORK_ERROR"
        except Exception as exc:
            logger.warning("Lỗi không mong đợi khi gọi verify_otp: %s", exc)
            return False, 0, {}, str(exc), "NETWORK_ERROR"

    @Slot()
    def verifyOtp(self) -> bool:
        if self._is_verifying_otp:
            logger.warning("EnrollmentController: Bỏ qua verifyOtp() song song khi đang xác thực.")
            return False

        if len(self._otp) < 6:
            self._set_error_code("VALIDATION_FAILED")
            self._status_message = "Mã OTP phải có đúng 6 chữ số!"
            self.statusMessageChanged.emit(self._status_message)
            return False

        # Trong chế độ phát triển / demo: Tự động chấp nhận mã mẫu thử nghiệm (không log OTP thô)
        if self._otp == "482619" and self._demo_mode:
            logger.info("Xác thực thành công với mã OTP mẫu thử nghiệm (Dev Mode)")
            self._session_token = "demo-session-token"
            self._employee_id = 1001
            self._employee_code = "NV-DEMO"
            self._employee_name = "Nhân viên Demo (Thử nghiệm)"
            self._enrollment_session_id = 1
            self._session_purpose = "INITIAL_ENROLL"
            self._expires_at = ""
            self._current_step = 2
            self._current_pose_index = 0
            self._captured_templates = []
            self._captured_embeddings = []
            self._progress_percent = 0.0
            self._pose_hold_start = None
            self._last_capture_time = time.time()
            self._set_error_code("")
            self._status_message = (
                f"Xác thực thành công (Dev/Demo): {self._employee_name}. "
                f"{POSE_CONFIGS[PoseType.FRONTAL]['instruction']}"
            )

            self.sessionMetadataChanged.emit()
            self.currentStepChanged.emit(self._current_step)
            self.poseIndexChanged.emit(0)
            self.currentPoseChanged.emit("FRONTAL")
            self.progressPercentChanged.emit(0.0)
            self.statusMessageChanged.emit(self._status_message)
            return True

        otp_value = self._otp
        if self._async_mode:
            self._is_verifying_otp = True
            self._set_error_code("")
            self.isVerifyingOtpChanged.emit(True)
            self._status_message = "Đang xác thực mã OTP qua máy chủ..."
            self.statusMessageChanged.emit(self._status_message)

            def _run_otp() -> None:
                ok, status_code, data, err_msg, err_code = self._execute_verify_otp_call(otp_value)
                self._otpTaskFinished.emit(ok, status_code, data, err_msg, err_code)

            threading.Thread(target=_run_otp, daemon=True).start()
            return True

        self._is_verifying_otp = True
        self._set_error_code("")
        self.isVerifyingOtpChanged.emit(True)
        try:
            ok, status_code, data, err_msg, err_code = self._execute_verify_otp_call(otp_value)
            return self._handle_otp_result(ok, status_code, data, err_msg, err_code)
        finally:
            if self._is_verifying_otp:
                self._is_verifying_otp = False
                self.isVerifyingOtpChanged.emit(False)

    @Slot(bool, int, dict, str, str)
    def _handle_otp_result(
        self,
        ok: bool,
        status_code: int,
        data: dict[str, Any],
        err_msg: str,
        err_code: str = "",
    ) -> bool:
        """Xử lý kết quả trả về từ `verify-otp` (`sessionPurpose`, `enrollmentSessionId`, `expiresAt`)."""
        if self._is_verifying_otp:
            self._is_verifying_otp = False
            self.isVerifyingOtpChanged.emit(False)

        if ok:
            self._session_token = str(data.get("sessionToken") or "")
            raw_uid = (
                data.get("userId") if data.get("userId") is not None else data.get("employeeId")
            )
            self._employee_id = int(raw_uid or 0)
            self._employee_code = str(data.get("employeeCode") or "")
            self._employee_name = str(data.get("fullName") or data.get("employeeName") or "")
            raw_sid = data.get("enrollmentSessionId")
            self._enrollment_session_id = int(raw_sid) if raw_sid is not None else None
            raw_purpose = str(data.get("sessionPurpose") or "INITIAL_ENROLL").strip().upper()
            self._session_purpose = (
                raw_purpose if raw_purpose in ("INITIAL_ENROLL", "RE_ENROLL") else "INITIAL_ENROLL"
            )
            self._expires_at = str(data.get("expiresAt") or "")
            self._set_error_code("")

            self._current_step = 2
            self._current_pose_index = 0
            self._captured_templates = []
            self._captured_embeddings = []
            self._progress_percent = 0.0
            self._pose_hold_start = None
            self._last_capture_time = time.time()
            purpose_label = (
                "Đăng ký lại khuôn mặt"
                if self._session_purpose == "RE_ENROLL"
                else "Đăng ký khuôn mặt"
            )
            self._status_message = (
                f"{purpose_label}: {self._employee_name}. "
                f"{POSE_CONFIGS[PoseType.FRONTAL]['instruction']}"
            )

            self.sessionMetadataChanged.emit()
            self.currentStepChanged.emit(self._current_step)
            self.poseIndexChanged.emit(0)
            self.currentPoseChanged.emit("FRONTAL")
            self.progressPercentChanged.emit(0.0)
            self.statusMessageChanged.emit(self._status_message)
            return True

        if self._demo_mode:
            self._session_token = "demo-session-token"
            self._employee_id = 1001
            self._employee_code = "NV-DEMO"
            self._employee_name = "Nhân viên Demo (Ngoại tuyến)"
            self._enrollment_session_id = 1
            self._session_purpose = "INITIAL_ENROLL"
            self._expires_at = ""
            self._set_error_code("")
            self._current_step = 2
            self._current_pose_index = 0
            self._captured_templates = []
            self._captured_embeddings = []
            self._progress_percent = 0.0
            self._pose_hold_start = None
            self._last_capture_time = time.time()
            self._status_message = (
                f"Xác thực thành công (Demo): {self._employee_name}. "
                f"{POSE_CONFIGS[PoseType.FRONTAL]['instruction']}"
            )

            self.sessionMetadataChanged.emit()
            self.currentStepChanged.emit(self._current_step)
            self.poseIndexChanged.emit(0)
            self.currentPoseChanged.emit("FRONTAL")
            self.progressPercentChanged.emit(0.0)
            self.statusMessageChanged.emit(self._status_message)
            return True

        if status_code in (401, 403) or err_code == "KIOSK_UNAUTHORIZED":
            self._set_error_code("KIOSK_UNAUTHORIZED")
            self.unauthorizedDetected.emit("KIOSK_UNAUTHORIZED", err_msg or "KIOSK_UNAUTHORIZED")
        elif err_code:
            self._set_error_code(err_code)

        msg = (
            err_msg or "Không thể kết nối máy chủ xác thực OTP. Vui lòng kiểm tra mạng và thử lại."
        )
        self._status_message = msg
        self.statusMessageChanged.emit(self._status_message)
        return False

    def _on_worker_otp_completed(
        self, ok: bool, status_code: int, data: dict[str, Any], err_msg: str
    ) -> None:
        """Khe tiếp nhận tín hiệu hoàn tất xác thực OTP (tương thích EnrollmentWorker)."""
        self._handle_otp_result(ok, status_code, data, err_msg, "")

    # ------------------ Guided Multi-Pose Capture Loop ------------------
    @Slot(object)
    def process_capture_frame(self, frame: np.ndarray | None) -> None:
        """Xử lý thẩm định và thu thập vector khuôn mặt đa tư thế tại Bước 2."""
        if self._current_step != 2 or self._is_submitting or frame is None or frame.size == 0:
            return
        if self.detector is None or self.extractor is None:
            return
        if self._current_pose_index >= len(CAPTURE_SEQUENCE):
            return

        target_pose = CAPTURE_SEQUENCE[self._current_pose_index]
        target_cfg = POSE_CONFIGS[target_pose]

        self.worker.update_dependencies(
            detector=self.detector,
            extractor=self.extractor,
            liveness_gate=self.liveness_gate,
            quality_checker=self.quality_checker,
            allow_no_liveness=self._allow_no_liveness,
        )

        if self._async_mode:
            self.worker.enqueue_frame(frame, target_pose, target_cfg["min_liveness"])
        else:
            res = self.worker.process_frame(
                frame,
                target_pose,
                target_cfg["min_liveness"],
                self.quality_checker,
            )
            self._apply_frame_result(res, frame)

    def _apply_frame_result(
        self, res: EnrollmentFrameResult, frame: np.ndarray | None = None
    ) -> None:
        """Cập nhật máy trạng thái sau khi worker thẩm định frame camera."""
        if (
            self._current_step != 2
            or self._is_submitting
            or self._current_pose_index >= len(CAPTURE_SEQUENCE)
        ):
            return

        target_pose = CAPTURE_SEQUENCE[self._current_pose_index]
        target_cfg = POSE_CONFIGS[target_pose]

        if res.detection is None:
            self._pose_hold_start = None
            self._is_pose_valid = False
            self._status_message = res.align_message or "Vui lòng nhìn vào khung hình camera..."
            self.statusMessageChanged.emit(self._status_message)
            self.poseValidityChanged.emit(False)
            return

        yaw, pitch, roll = res.detection.euler_angles
        self._current_yaw = float(yaw)
        self._current_pitch = float(pitch)
        self._current_roll = float(roll)
        self.yawChanged.emit(self._current_yaw)
        self.pitchChanged.emit(self._current_pitch)
        self.rollChanged.emit(self._current_roll)

        if not res.is_aligned:
            self._pose_hold_start = None
            self._is_pose_valid = False
            self._status_message = res.align_message
            self.statusMessageChanged.emit(self._status_message)
            self.poseValidityChanged.emit(False)
            return

        report = res.quality_report
        is_passed = getattr(report, "is_passed", False) if report is not None else False

        if not is_passed:
            self._pose_hold_start = None
            self._is_pose_valid = False
            self.poseValidityChanged.emit(False)
            self._status_message = (
                getattr(report, "feedback_message", res.align_message)
                or "Vui lòng giữ đúng tư thế theo hướng dẫn"
            )
            self.statusMessageChanged.emit(self._status_message)
            return

        self._is_pose_valid = True
        self.poseValidityChanged.emit(True)

        now = time.time()
        if (
            self._capture_interval > 0
            and now - self._last_capture_time < self._capture_interval
            and len(self._captured_templates) > 0
        ):
            return

        if self._pose_hold_duration > 0 and self._capture_interval > 0:
            if self._pose_hold_start is None:
                self._pose_hold_start = now
                self._status_message = (
                    f"Tư thế {target_cfg['title']} đạt chuẩn! Vui lòng giữ yên..."
                )
                self.statusMessageChanged.emit(self._status_message)
                return
            elif now - self._pose_hold_start < self._pose_hold_duration:
                return

        vector = res.vector
        if vector is None and self.extractor is not None and frame is not None:
            try:
                aligned = self.extractor.align_face(frame, res.detection.landmarks)
                vector = self.extractor.extract_vector(aligned)
            except Exception as exc:
                logger.warning("Lỗi trích xuất vector ArcFace: %s", exc)

        if vector is None:
            self._pose_hold_start = None
            self._status_message = "Không thể trích xuất đặc trưng khuôn mặt, vui lòng giữ yên..."
            self.statusMessageChanged.emit(self._status_message)
            return

        flat_vec = np.asarray(vector, dtype=np.float32).flatten()
        norm = float(np.linalg.norm(flat_vec))
        if norm <= 1e-6:
            self._pose_hold_start = None
            self._status_message = "Không thể trích xuất đặc trưng khuôn mặt, vui lòng giữ yên..."
            self.statusMessageChanged.emit(self._status_message)
            return

        flat_vec = flat_vec / norm
        vector_list = [float(x) for x in flat_vec]

        sharpness_val = float(getattr(report, "sharpness", 40.0))
        liveness_val = float(getattr(report, "liveness_score", res.liveness_score))

        template_record: dict[str, Any] = {
            "poseType": target_cfg["name"],
            "vector": vector_list,
            "vector512": vector_list,
            "yaw": round(float(yaw), 2),
            "pitch": round(float(pitch), 2),
            "laplacian": round(sharpness_val, 2),
            "livenessScore": round(liveness_val, 4),
        }

        self._captured_templates.append(template_record)
        self._captured_embeddings.append(vector_list)
        self._last_capture_time = now
        self._pose_hold_start = None

        cnt = len(self._captured_templates)
        self._progress_percent = cnt / 3.0
        self.progressPercentChanged.emit(self._progress_percent)
        self.poseStepCompleted.emit(target_cfg["name"], cnt)

        logger.info(
            "[ENROLL] Đã chụp thành công tư thế %s (%d/3) [Yaw=%.1f, Sharpness=%.1f, Liveness=%.2f]",
            target_cfg["name"],
            cnt,
            yaw,
            sharpness_val,
            liveness_val,
        )

        if cnt < 3:
            self._current_pose_index = cnt
            next_pose = CAPTURE_SEQUENCE[cnt]
            next_cfg = POSE_CONFIGS[next_pose]
            self._status_message = next_cfg["instruction"]
            self.currentPoseChanged.emit(next_cfg["name"])
            self.poseIndexChanged.emit(cnt)
            self.statusMessageChanged.emit(self._status_message)
        else:
            self._status_message = "Đã thu thập đủ 3 ảnh mẫu! Đang hoàn tất đăng ký..."
            self.statusMessageChanged.emit(self._status_message)
            logger.info("[ENROLL] Đã thu thập đủ 3 tư thế chuẩn -> Gửi gói đa mẫu lên máy chủ")
            self._submit_enrollment(frame, res.detection)

    def _on_worker_frame_processed(self, res: EnrollmentFrameResult) -> None:
        """Khe tiếp nhận frame đã phân tích từ EnrollmentWorker ngầm."""
        self._apply_frame_result(res)

    # ------------------ Submission & Completion ------------------
    def _build_vectors_payload(self) -> list[dict[str, Any]]:
        """Chuẩn hóa đúng 3 phần tử `{poseType, vector}` cho `KioskEnrollFaceRequest`."""
        if len(self._captured_templates) < 3 and self._captured_embeddings:
            self._captured_templates = []
            for i, p in enumerate(CAPTURE_SEQUENCE):
                idx = min(i, len(self._captured_embeddings) - 1)
                vec = self._captured_embeddings[idx]
                v_arr = np.asarray(vec, dtype=np.float32).flatten()
                v_norm = float(np.linalg.norm(v_arr))
                if v_norm > 1e-6:
                    v_arr = v_arr / v_norm
                vec_list = [float(x) for x in v_arr]
                cfg = POSE_CONFIGS[p]
                self._captured_templates.append(
                    {
                        "poseType": cfg["name"],
                        "vector": vec_list,
                        "vector512": vec_list,
                        "yaw": 0.0
                        if p == PoseType.FRONTAL
                        else (18.0 if p == PoseType.LEFT_TILT else -18.0),
                        "pitch": 0.0,
                        "laplacian": 40.0,
                        "livenessScore": 0.95,
                    }
                )

        vectors: list[dict[str, Any]] = []
        for tmpl in self._captured_templates[:3]:
            raw_v = tmpl.get("vector") if tmpl.get("vector") is not None else tmpl.get("vector512")
            v_arr = np.asarray(raw_v, dtype=np.float32).flatten()
            v_norm = float(np.linalg.norm(v_arr))
            if v_norm > 1e-6:
                v_arr = v_arr / v_norm
            vectors.append(
                {
                    "poseType": str(tmpl.get("poseType") or "FRONTAL").upper(),
                    "vector": [float(x) for x in v_arr],
                }
            )
        return vectors

    def _execute_enroll_face_call(
        self,
        session_token: str,
        vectors: list[dict[str, Any]],
        event_payload: dict[str, Any],
    ) -> tuple[bool, int, dict[str, Any], str, str]:
        """Gọi `KioskHttpClient.enroll_face` với `{sessionToken, vectors}`."""
        try:
            resp = self.http_client.enroll_face(session_token=session_token, vectors=vectors)
            merged_payload = dict(event_payload)
            if resp.get("userId") is not None:
                merged_payload["userId"] = int(resp["userId"])
                merged_payload["employeeId"] = int(resp["userId"])
            if resp.get("biometricStatus"):
                merged_payload["biometricStatus"] = resp["biometricStatus"]
            if resp.get("enrolledAt"):
                merged_payload["enrolledAt"] = resp["enrolledAt"]
            return True, 200, merged_payload, "", ""
        except KioskUnauthorizedError as exc:
            return False, exc.status_code, event_payload, str(exc), exc.code or "KIOSK_UNAUTHORIZED"
        except KioskConflictError as exc:
            return False, 409, event_payload, str(exc), exc.code or "CONFLICT"
        except KioskValidationError as exc:
            return False, 400, event_payload, str(exc), exc.code or "VALIDATION_FAILED"
        except KioskNetworkError as exc:
            status_code = exc.status_code or 0
            return False, int(status_code), event_payload, str(exc), "NETWORK_ERROR"
        except Exception as exc:
            logger.warning("Lỗi không mong đợi khi gọi enroll_face: %s", exc)
            return False, 0, event_payload, str(exc), "NETWORK_ERROR"

    def _submit_enrollment(
        self,
        final_frame: np.ndarray | None = None,
        detection: FaceDetectionResult | None = None,
    ) -> None:
        """Gửi gói `{sessionToken, vectors}` lên `POST /api/v1/kiosk/enroll-face`."""
        _ = (final_frame, detection)
        if self._is_submitting:
            return
        self._is_submitting = True
        self._status_message = "Đang gửi dữ liệu đăng ký lên máy chủ..."
        self.statusMessageChanged.emit(self._status_message)

        vectors_payload = self._build_vectors_payload()
        session_token = self._session_token or "demo-session-token"
        uid = int(self._employee_id or 1001)

        # Zero-Photo-Upload (ADR-0001) & không đưa OTP thô vào event_payload
        event_payload = {
            "userId": uid,
            "employeeId": uid,
            "employeeCode": self._employee_code,
            "employeeName": self._employee_name,
            "enrollmentSessionId": self._enrollment_session_id,
            "sessionPurpose": self._session_purpose,
            "expiresAt": self._expires_at,
            "templates": [
                {
                    "poseType": item["poseType"],
                    "vector": item["vector"],
                    "vector512": item["vector"],
                }
                for item in vectors_payload
            ],
            "avatarBase64": "",
        }

        if self._async_mode:

            def _run_submit() -> None:
                ok, status_code, ep, err_msg, err_code = self._execute_enroll_face_call(
                    session_token, vectors_payload, event_payload
                )
                self._submitTaskFinished.emit(ok, status_code, ep, err_msg, err_code)

            threading.Thread(target=_run_submit, daemon=True).start()
            return

        ok, status_code, ep, err_msg, err_code = self._execute_enroll_face_call(
            session_token, vectors_payload, event_payload
        )
        self._handle_submission_result(ok, status_code, ep, err_msg, err_code)

    @Slot(bool, int, dict, str, str)
    def _handle_submission_result(
        self,
        ok: bool,
        status_code: int,
        event_payload: dict[str, Any],
        err_msg: str,
        err_code: str = "",
    ) -> None:
        """Xử lý kết quả trả về từ tác vụ gửi đăng ký biometric."""
        if not self._is_submitting:
            return
        self._is_submitting = False
        if ok or self._demo_mode:
            if self._has_submission_error:
                self._has_submission_error = False
                self.submissionErrorChanged.emit(False)
            self._set_error_code("")
            self._current_step = 3
            action_label = (
                "Đăng ký lại khuôn mặt"
                if self._session_purpose == "RE_ENROLL"
                else "Đăng ký khuôn mặt"
            )
            msg = (
                f"Chúc mừng! {action_label} thành công."
                if ok
                else f"Chúc mừng! {action_label} thành công (Chế độ demo)."
            )
            self._status_message = msg
            self.currentStepChanged.emit(self._current_step)
            self.statusMessageChanged.emit(self._status_message)
            self.enrollmentCompleted.emit(event_payload)
            return

        logger.warning(
            "Backend từ chối nạp khuôn mặt (status=%s, code=%s): %s",
            status_code,
            err_code,
            err_msg,
        )
        if status_code == 403 or err_code == "KIOSK_UNAUTHORIZED":
            self._set_error_code("KIOSK_UNAUTHORIZED")
            self.unauthorizedDetected.emit("KIOSK_UNAUTHORIZED", err_msg or "KIOSK_UNAUTHORIZED")

        if status_code in (401, 409):
            if self._has_submission_error:
                self._has_submission_error = False
                self.submissionErrorChanged.emit(False)
            self._set_error_code(
                err_code or ("KIOSK_UNAUTHORIZED" if status_code == 401 else "CONFLICT")
            )
            self._current_step = 1
            self._otp = ""
            self._session_token = ""
            self._enrollment_session_id = None
            self._expires_at = ""
            self._progress_percent = 0.0
            self._current_pose_index = 0
            self._captured_templates = []
            self._captured_embeddings = []
            self._pose_hold_start = None
            self._status_message = (
                err_msg or "Phiên OTP đã hết hạn hoặc đã được sử dụng. Vui lòng nhập mã OTP mới."
            )
            self.sessionMetadataChanged.emit()
            self.currentStepChanged.emit(1)
            self.otpChanged.emit("")
            self.poseIndexChanged.emit(0)
            self.currentPoseChanged.emit("FRONTAL")
            self.progressPercentChanged.emit(0.0)
            self.statusMessageChanged.emit(self._status_message)
        elif status_code in (400, 422):
            if self._has_submission_error:
                self._has_submission_error = False
                self.submissionErrorChanged.emit(False)
            self._set_error_code(err_code or "VALIDATION_FAILED")
            self._progress_percent = 0.0
            self._current_pose_index = 0
            self._captured_templates = []
            self._captured_embeddings = []
            self._pose_hold_start = None
            self._status_message = f"Đăng ký không thành công qua máy chủ: {err_msg}"
            self.poseIndexChanged.emit(0)
            self.currentPoseChanged.emit("FRONTAL")
            self.progressPercentChanged.emit(0.0)
            self.statusMessageChanged.emit(self._status_message)
        else:
            if not self._has_submission_error:
                self._has_submission_error = True
                self.submissionErrorChanged.emit(True)
            self._set_error_code(err_code or "NETWORK_ERROR")
            if (
                "refused" in err_msg.lower()
                or "connect" in err_msg.lower()
                or "kết nối" in err_msg.lower()
            ):
                self._status_message = (
                    "Không thể kết nối máy chủ đăng ký. Vui lòng bấm Thử gửi lại."
                )
            else:
                self._status_message = (
                    f"Gửi đăng ký tạm thời thất bại: {err_msg}. Vui lòng bấm Thử gửi lại."
                )
            self.statusMessageChanged.emit(self._status_message)

    @Slot()
    def retrySubmission(self) -> None:
        """Gửi lại 3 mẫu khuôn mặt đã chụp mà không phải chụp lại từ đầu."""
        if self._is_submitting or len(self._captured_templates) < len(CAPTURE_SEQUENCE):
            return
        if self._has_submission_error:
            self._has_submission_error = False
            self.submissionErrorChanged.emit(False)
        self._submit_enrollment()

    def _on_worker_submission_completed(
        self, ok: bool, status_code: int, event_payload: dict[str, Any], err_msg: str
    ) -> None:
        """Khe tiếp nhận tín hiệu hoàn tất gửi đăng ký (tương thích EnrollmentWorker)."""
        self._handle_submission_result(ok, status_code, event_payload, err_msg, "")

    @Slot()
    def completeCaptureStep(self) -> None:
        """Cho phép hoàn tất thủ công bước chụp ảnh (CHỈ hoạt động ở chế độ demo)."""
        if not self._demo_mode:
            self._status_message = "Vui lòng hoàn tất các bước đăng ký theo hướng dẫn."
            self.statusMessageChanged.emit(self._status_message)
            return

        if len(self._captured_templates) < 3:
            self._captured_templates = []
            self._captured_embeddings = []
            for pose in CAPTURE_SEQUENCE:
                vec = np.random.randn(512).astype(np.float32)
                vec = (vec / np.linalg.norm(vec)).tolist()
                cfg = POSE_CONFIGS[pose]
                y_val = (
                    0.0
                    if pose == PoseType.FRONTAL
                    else (18.0 if pose == PoseType.LEFT_TILT else -18.0)
                )
                self._captured_templates.append(
                    {
                        "poseType": cfg["name"],
                        "vector": vec,
                        "vector512": vec,
                        "yaw": y_val,
                        "pitch": 0.0,
                        "laplacian": 45.0,
                        "livenessScore": 0.95,
                    }
                )
                self._captured_embeddings.append(vec)

        self._current_step = 3
        self._progress_percent = 1.0
        self._status_message = "Chúc mừng! Đăng ký khuôn mặt thành công."
        self.currentStepChanged.emit(self._current_step)
        self.progressPercentChanged.emit(self._progress_percent)
        self.statusMessageChanged.emit(self._status_message)

        uid = int(self._employee_id or 1001)
        payload = {
            "userId": uid,
            "employeeId": uid,
            "employeeCode": self._employee_code or "NV-DEMO",
            "employeeName": self._employee_name or "Nhân viên Demo (Ngoại tuyến)",
            "enrollmentSessionId": self._enrollment_session_id,
            "sessionPurpose": self._session_purpose,
            "expiresAt": self._expires_at,
            "templates": [
                {
                    "poseType": item["poseType"],
                    "vector": item.get("vector") or item.get("vector512"),
                    "vector512": item.get("vector") or item.get("vector512"),
                }
                for item in self._captured_templates
            ],
            "avatarBase64": "",
        }
        self.enrollmentCompleted.emit(payload)

    @Slot()
    def reset(self) -> None:
        """Reset lại toàn bộ quy trình đăng ký."""
        self._current_step = 1
        self._current_pose_index = 0
        self._progress_percent = 0.0
        self._otp = ""
        self._session_token = ""
        self._employee_code = ""
        self._employee_name = ""
        self._employee_id = None
        self._enrollment_session_id = None
        self._session_purpose = "INITIAL_ENROLL"
        self._expires_at = ""
        self._set_error_code("")
        self._captured_templates = []
        self._captured_embeddings = []
        self._pose_hold_start = None
        self._is_submitting = False
        if self._is_verifying_otp:
            self._is_verifying_otp = False
            self.isVerifyingOtpChanged.emit(False)
        if self._has_submission_error:
            self._has_submission_error = False
            self.submissionErrorChanged.emit(False)
        self._current_yaw = 0.0
        self._current_pitch = 0.0
        self._current_roll = 0.0
        self._is_pose_valid = False
        self._status_message = "Vui lòng nhập mã OTP 6 chữ số để kích hoạt"
        self._is_dialog_open = False

        self.sessionMetadataChanged.emit()
        self.dialogOpenChanged.emit(False)
        self.currentStepChanged.emit(self._current_step)
        self.poseIndexChanged.emit(0)
        self.currentPoseChanged.emit("FRONTAL")
        self.progressPercentChanged.emit(self._progress_percent)
        self.otpChanged.emit(self._otp)
        self.statusMessageChanged.emit(self._status_message)
        self.enrollmentCancelled.emit()

    @Slot()
    def stop(self) -> None:
        """Dừng EnrollmentWorker nền an toàn khi tắt ứng dụng."""
        if self.worker is not None:
            self.worker.stop()
