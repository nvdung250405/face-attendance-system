"""EnrollmentWorker: Luồng xử lý nền tách biệt tải suy luận AI và giao tiếp mạng cho Đăng ký khuôn mặt.

# Implements: FR-06, ADR-0001

Tuân thủ:
- ARCH-K-01 & ISO 25010: Tách rời tải tính toán AI (YuNet, MiniFASNet, ArcFace) và I/O mạng
  khỏi Qt Main GUI Thread để đảm bảo giao diện 60 FPS không bị đóng băng khi ghi danh (PERF-01, PERF-02, PERF-03).
"""

import queue
import threading
from dataclasses import dataclass, replace
from typing import Any

import httpx
import numpy as np
from PySide6.QtCore import QObject, QThread, Signal

from config.logger import get_logger
from config.settings import settings, validate_https_backend_url
from core.vision.face_detector import FaceDetectionResult, YuNetFaceDetector
from core.vision.feature_extractor import ArcFaceFeatureExtractor
from core.vision.liveness_gate import MiniFASNetLivenessGate
from core.vision.quality_checker import EnrollmentQualityChecker, EnrollmentQualityReport, PoseType
from presentation.viewmodels.oval_alignment import evaluate_face_oval_alignment

logger = get_logger("enrollment_worker")


@dataclass
class EnrollmentFrameResult:
    """Kết quả xử lý khung hình đăng ký từ EnrollmentWorker."""

    detection: FaceDetectionResult | None = None
    is_aligned: bool = False
    align_message: str = ""
    liveness_score: float = 0.0
    quality_report: EnrollmentQualityReport | None = None
    aligned_face: np.ndarray | None = None
    vector: np.ndarray | None = None
    error_message: str = ""


class EnrollmentWorker(QThread):
    """Worker QThread tiếp nhận frame đăng ký và thực thi tác vụ AI & mạng ngầm."""

    # Tín hiệu phát khi hoàn tất suy luận một frame camera
    frame_processed = Signal(object)

    # Tín hiệu phát khi hoàn tất xác thực OTP (success: bool, status_code: int, data: dict, error_msg: str)
    otp_completed = Signal(bool, int, dict, str)

    # Tín hiệu phát khi hoàn tất gửi gói nạp biometric lên backend (success: bool, status_code: int, event_payload: dict, error_msg: str)
    submission_completed = Signal(bool, int, dict, str)

    def __init__(
        self,
        detector: YuNetFaceDetector | None = None,
        extractor: ArcFaceFeatureExtractor | None = None,
        liveness_gate: MiniFASNetLivenessGate | None = None,
        quality_checker: EnrollmentQualityChecker | None = None,
        allow_no_liveness: bool = False,
        parent: QObject | None = None,
    ) -> None:
        """Khởi tạo EnrollmentWorker."""
        super().__init__(parent)
        self._state_lock = threading.Lock()
        self.detector: YuNetFaceDetector | None = detector
        self.extractor: ArcFaceFeatureExtractor | None = extractor
        self.liveness_gate: MiniFASNetLivenessGate | None = liveness_gate
        self.quality_checker: EnrollmentQualityChecker = (
            quality_checker or EnrollmentQualityChecker()
        )
        self.allow_no_liveness: bool = allow_no_liveness

        self._frame_queue: queue.Queue[tuple[np.ndarray, PoseType, float]] = queue.Queue(maxsize=1)
        self._is_running: bool = False
        self._stop_event = threading.Event()

    def update_dependencies(
        self,
        detector: YuNetFaceDetector | None,
        extractor: ArcFaceFeatureExtractor | None,
        liveness_gate: MiniFASNetLivenessGate | None,
        quality_checker: EnrollmentQualityChecker,
        allow_no_liveness: bool | None = None,
    ) -> None:
        """Cập nhật tham chiếu phụ thuộc AI một cách an toàn luồng."""
        with self._state_lock:
            self.detector = detector
            self.extractor = extractor
            self.liveness_gate = liveness_gate
            self.quality_checker = quality_checker
            if allow_no_liveness is not None:
                self.allow_no_liveness = allow_no_liveness

    def enqueue_frame(self, frame: np.ndarray, target_pose: PoseType, min_liveness: float) -> None:
        """Đẩy frame vào hàng đợi nền (loại bỏ frame cũ nếu worker đang bận tính toán)."""
        if frame is None or frame.size == 0:
            return
        try:
            # Nếu hàng đợi đã có frame cũ đang chờ, xóa bỏ để luôn lấy frame mới nhất
            self._frame_queue.get_nowait()
        except queue.Empty:
            pass
        try:
            self._frame_queue.put_nowait((frame, target_pose, min_liveness))
        except queue.Full:
            pass

    def process_frame(
        self,
        frame: np.ndarray | None,
        target_pose: PoseType,
        min_liveness: float,
        quality_checker: EnrollmentQualityChecker | None = None,
    ) -> EnrollmentFrameResult:
        """Thực thi pipeline xử lý AI cho 1 frame (YuNet -> Oval -> Quality -> Liveness -> ArcFace)."""
        with self._state_lock:
            detector = self.detector
            extractor = self.extractor
            liveness_gate = self.liveness_gate
            qc = quality_checker or self.quality_checker
            allow_no_liveness = self.allow_no_liveness

        if frame is None or frame.size == 0 or detector is None:
            return EnrollmentFrameResult(align_message="Vui lòng nhìn vào khung hình camera...")

        # 1. Phát hiện khuôn mặt (face_detector)
        detection = detector.detect_face(frame)
        if detection is None:
            return EnrollmentFrameResult(align_message="Vui lòng nhìn vào khung hình camera...")

        # 2. Kiểm tra căn chỉnh Oval
        is_aligned, align_msg = evaluate_face_oval_alignment(frame.shape, detection.bbox)
        if not is_aligned:
            return EnrollmentFrameResult(
                detection=detection,
                is_aligned=False,
                align_message=align_msg,
            )

        # Cắt face_crop cho quality checker
        fh, fw = frame.shape[:2]
        x, y, w, h = detection.bbox
        x1 = max(0, x)
        y1 = max(0, y)
        x2 = min(fw, max(0, x + w))
        y2 = min(fh, max(0, y + h))
        face_crop = frame[y1:y2, x1:x2]

        # 3. Thẩm định chất lượng hình học & tư thế TRƯỚC khi chạy MiniFASNet liveness (ADR-0001)
        if min_liveness is not None and hasattr(qc, "min_liveness"):
            qc.min_liveness = float(min_liveness)
        liveness_threshold = (
            float(qc.min_liveness)
            if isinstance(getattr(qc, "min_liveness", None), (int, float))
            else float(
                min_liveness if min_liveness is not None else settings.enrollment_liveness_threshold
            )
        )
        pre_report = qc.evaluate(
            bbox=detection.bbox,
            euler_angles=detection.euler_angles,
            face_crop=face_crop,
            liveness_score=liveness_threshold,
            target_pose=target_pose,
        )
        if not getattr(pre_report, "is_passed", False):
            failed_report = (
                replace(pre_report, liveness_score=0.0, liveness_passed=False)
                if isinstance(pre_report, EnrollmentQualityReport)
                else pre_report
            )
            return EnrollmentFrameResult(
                detection=detection,
                is_aligned=is_aligned,
                align_message=str(getattr(failed_report, "feedback_message", "") or ""),
                liveness_score=0.0,
                quality_report=failed_report,
            )

        # 4. Đánh giá thực thể sống (PAD) - Fail-closed parity với InferenceWorker
        if liveness_gate is not None:
            try:
                res = liveness_gate.predict(frame, detection.bbox)
                liveness_score = float(res.score) if hasattr(res, "score") else float(res)
            except Exception as exc:
                logger.warning("Lỗi suy luận liveness trong EnrollmentWorker: %s", exc)
                liveness_score = 0.0
        elif allow_no_liveness:
            liveness_score = 1.0
        else:
            logger.warning(
                "EnrollmentWorker: liveness_gate is None. Hủy ghi danh theo nguyên tắc an toàn fail-closed."
            )
            return EnrollmentFrameResult(
                detection=detection,
                is_aligned=is_aligned,
                align_message="LỖI HỆ THỐNG: CHƯA KÍCH HOẠT KIỂM TRA THỰC THỂ SỐNG!",
                liveness_score=0.0,
            )

        liveness_passed = liveness_score >= liveness_threshold
        if isinstance(pre_report, EnrollmentQualityReport):
            is_passed = (
                pre_report.euler_passed
                and pre_report.size_passed
                and pre_report.sharpness_passed
                and liveness_passed
            )
            feedback = (
                pre_report.feedback_message
                if liveness_passed
                else "Cảnh báo: Không đạt chuẩn thực thể sống (PAD). Vui lòng nhìn trực diện và đảm bảo đủ ánh sáng."
            )
            report: Any = replace(
                pre_report,
                liveness_score=liveness_score,
                liveness_passed=liveness_passed,
                is_passed=is_passed,
                feedback_message=feedback,
            )
        elif liveness_passed:
            report = pre_report
        else:
            report = EnrollmentQualityReport(
                is_passed=False,
                euler_passed=True,
                size_passed=True,
                sharpness_passed=True,
                liveness_passed=False,
                yaw=float(detection.euler_angles[0]),
                pitch=float(detection.euler_angles[1]),
                roll=float(detection.euler_angles[2]),
                face_size=(w, h),
                sharpness=0.0,
                liveness_score=liveness_score,
                feedback_message="Cảnh báo: Không đạt chuẩn thực thể sống (PAD). Vui lòng nhìn trực diện và đảm bảo đủ ánh sáng.",
                target_pose=target_pose,
            )

        aligned_face = None
        vector = None

        # 5. Nếu đạt chuẩn chất lượng + liveness, trích xuất đặc trưng ArcFace (feature_extractor)
        if getattr(report, "is_passed", False) and extractor is not None:
            try:
                aligned_face = extractor.align_face(frame, detection.landmarks)
                vector = extractor.extract_vector(aligned_face)
            except Exception as exc:
                logger.warning("Lỗi trích xuất vector ArcFace trong EnrollmentWorker: %s", exc)

        return EnrollmentFrameResult(
            detection=detection,
            is_aligned=is_aligned,
            align_message=str(getattr(report, "feedback_message", "") or ""),
            liveness_score=liveness_score,
            quality_report=report,
            aligned_face=aligned_face,
            vector=vector,
        )

    @staticmethod
    def _parse_error_message(resp: httpx.Response, default: str) -> str:
        """Trích xuất thông điệp lỗi RFC 9457 ('detail') với fallback sang 'message'."""
        if not resp.text:
            return default
        try:
            err_body = resp.json()
        except Exception:
            return default
        if isinstance(err_body, dict):
            msg = err_body.get("detail") or err_body.get("message")
            if msg:
                return str(msg)
        return default

    def execute_otp_post(
        self,
        client: httpx.Client,
        url: str,
        payload: dict[str, Any],
        headers: dict[str, str],
        timeout: float = 10.0,
    ) -> tuple[bool, int, dict[str, Any], str]:
        """Thực thi POST xác thực OTP lên backend (PERF-01)."""
        try:
            validate_https_backend_url(url, settings.is_production)
            resp = client.post(url, json=payload, headers=headers, timeout=timeout)
            status_code = resp.status_code
            if status_code == 200:
                raw = resp.json()
                data = raw.get("data", raw) if isinstance(raw, dict) else {}
                return True, status_code, data, ""
            elif status_code == 423:
                err_msg = self._parse_error_message(
                    resp,
                    "Xác thực OTP tạm khóa do thử sai quá nhiều lần. Vui lòng thử lại sau.",
                )
                return False, status_code, {}, err_msg
            else:
                err_msg = self._parse_error_message(
                    resp,
                    f"Mã OTP không chính xác hoặc đã hết hạn (HTTP {status_code})!",
                )
                return False, status_code, {}, err_msg
        except Exception as exc:
            logger.warning("Lỗi kết nối khi gọi verify-otp: %s", exc)
            return False, 0, {}, str(exc)

    def verify_otp_async(
        self,
        client: httpx.Client,
        url: str,
        payload: dict[str, Any],
        headers: dict[str, str],
    ) -> None:
        """Thực thi xác thực OTP bất đồng bộ trong luồng nền (PERF-01)."""

        def _run() -> None:
            ok, status, data, msg = self.execute_otp_post(client, url, payload, headers)
            self.otp_completed.emit(ok, status, data, msg)

        threading.Thread(target=_run, daemon=True).start()

    def execute_submission_post(
        self,
        client: httpx.Client,
        url: str,
        payload: dict[str, Any],
        headers: dict[str, str],
        event_payload: dict[str, Any],
        timeout: float = 10.0,
    ) -> tuple[bool, int, dict[str, Any], str]:
        """Thực thi POST nạp gói mẫu sinh trắc học lên backend (PERF-02)."""
        try:
            validate_https_backend_url(url, settings.is_production)
            resp = client.post(url, json=payload, headers=headers, timeout=timeout)
            status_code = resp.status_code
            if status_code in (200, 201):
                return True, status_code, event_payload, ""
            else:
                err_msg = self._parse_error_message(
                    resp, f"Backend từ chối nạp khuôn mặt (HTTP {status_code})"
                )
                return False, status_code, event_payload, err_msg
        except Exception as exc:
            logger.warning("Lỗi kết nối khi gửi đăng ký biometric: %s", exc)
            return False, 0, event_payload, str(exc)

    def submit_enrollment_async(
        self,
        client: httpx.Client,
        url: str,
        payload: dict[str, Any],
        headers: dict[str, str],
        event_payload: dict[str, Any],
    ) -> None:
        """Thực thi gửi biometric bất đồng bộ trong luồng nền (PERF-02)."""

        def _run() -> None:
            ok, status, ep, msg = self.execute_submission_post(
                client, url, payload, headers, event_payload
            )
            self.submission_completed.emit(ok, status, ep, msg)

        threading.Thread(target=_run, daemon=True).start()

    def start(self, priority: QThread.Priority = QThread.Priority.InheritPriority) -> None:
        """Khởi chạy QThread và xóa cờ dừng trước khi luồng bắt đầu."""
        self._stop_event.clear()
        super().start(priority)

    def run(self) -> None:
        """Vòng lặp QThread tiếp nhận và xử lý frame từ camera."""
        self._is_running = True
        logger.info("EnrollmentWorker bắt đầu chạy trong nền.")
        while self._is_running and not self._stop_event.is_set():
            try:
                frame, target_pose, min_liveness = self._frame_queue.get(timeout=0.2)
                res = self.process_frame(frame, target_pose, min_liveness)
                self.frame_processed.emit(res)
            except queue.Empty:
                continue
            except Exception as exc:
                logger.error("Lỗi ngoại lệ trong EnrollmentWorker.run: %s", exc)

        self._is_running = False
        logger.info("EnrollmentWorker đã dừng an toàn.")

    def stop(self) -> None:
        """Dừng worker an toàn."""
        self._is_running = False
        self._stop_event.set()
        self.wait(1500)
