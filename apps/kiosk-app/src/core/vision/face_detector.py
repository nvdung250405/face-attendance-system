"""Module phát hiện khuôn mặt và ước lượng góc quay tư thế bằng mô hình YuNet.

# Implements: FR-01, FR-06, ADR-0001

Tài liệu tham chiếu:
- BP-KIOSK-01 (Mục 1.2 & FR-01 - YuNetFaceDetector)
- DDS.md (Mục 3.2 - Bước 2: Phát hiện khuôn mặt & kiểm tra góc Euler)
"""

import math
import threading
from dataclasses import dataclass
from pathlib import Path

import cv2
import numpy as np

from config.logger import get_logger
from config.settings import settings

logger = get_logger("face_detector")


@dataclass(frozen=True)
class FaceDetectionResult:
    """Kết quả phát hiện khuôn mặt và đánh giá chất lượng hình học ban đầu."""

    bbox: tuple[int, int, int, int]  # (x, y, width, height)
    landmarks: np.ndarray  # shape (5, 2): [right_eye, left_eye, nose, mouth_right, mouth_left]
    score: float  # Độ tin cậy phát hiện (0.0 - 1.0)
    euler_angles: tuple[float, float, float]  # (yaw, pitch, roll) tính theo độ (degrees)
    is_valid_size: bool  # True nếu kích thước tối thiểu đạt 80x80 px (ADR-0001, SRS FR-01/FR-06)
    is_tilted: bool  # True nếu bất kỳ góc yaw, pitch, roll nào vượt quá 15 độ


# Bí danh chuẩn hóa đồng bộ với đặc tả FEAT-ENROLL-001
DetectedFace = FaceDetectionResult


def estimate_euler_angles(
    landmarks: np.ndarray, is_mirrored: bool = False
) -> tuple[float, float, float]:
    """Ước lượng góc Euler (Yaw, Pitch, Roll) từ 5 điểm mốc đặc trưng với khử xoay Roll 2D.

    Thuật toán tuân thủ FEAT-ENROLL-001 spec.md §2.2 & §5.3:
    1. Tính góc Roll dựa trên độ dốc giữa 2 mắt bằng arctan2(dy, dx).
    2. Khử xoay 2D (in-plane de-rotation) toàn bộ 5 landmarks quanh trung điểm 2 mắt theo -Roll.
    3. Tính góc Yaw trên tọa độ đã khử xoay từ tỷ lệ lệch trục ngang của mũi so với 2 mắt.
    4. Tính góc Pitch trên tọa độ đã khử xoay từ tỷ lệ khoảng cách mắt-mũi so với mũi-miệng.

    Args:
        landmarks: Mảng (5, 2) tọa độ [mắt phải, mắt trái, mũi, miệng phải, miệng trái].

    Returns:
        tuple[float, float, float]: (yaw, pitch, roll) tính theo độ.
    """
    right_eye = landmarks[0]
    left_eye = landmarks[1]

    # 1. Roll: Góc nghiêng đầu sang trái/phải dựa trên đường nối 2 mắt
    dx_eye = float(left_eye[0] - right_eye[0])
    dy_eye = float(left_eye[1] - right_eye[1])
    roll = float(np.degrees(np.arctan2(dy_eye, dx_eye)))

    # Trung điểm 2 mắt làm tâm xoay
    eye_cx = (float(right_eye[0]) + float(left_eye[0])) / 2.0
    eye_cy = (float(right_eye[1]) + float(left_eye[1])) / 2.0

    # Khử xoay 2D (de-rotate) 5 landmarks quanh tâm mắt theo góc -roll
    theta = math.radians(-roll)
    cos_t = math.cos(theta)
    sin_t = math.sin(theta)

    rotated = np.zeros_like(landmarks, dtype=np.float64)
    for i in range(5):
        vx = float(landmarks[i, 0]) - eye_cx
        vy = float(landmarks[i, 1]) - eye_cy
        rotated[i, 0] = eye_cx + (vx * cos_t - vy * sin_t)
        rotated[i, 1] = eye_cy + (vx * sin_t + vy * cos_t)

    r_eye_rot = rotated[0]
    l_eye_rot = rotated[1]
    nose_rot = rotated[2]
    mouth_r_rot = rotated[3]
    mouth_l_rot = rotated[4]

    # 2. Yaw: Tỷ lệ lệch trục ngang của mũi so với 2 mắt trên tọa độ đã de-rotate
    dist_right = float(nose_rot[0] - r_eye_rot[0])
    dist_left = float(l_eye_rot[0] - nose_rot[0])
    total_span = dist_right + dist_left

    if abs(total_span) > 1e-5:
        yaw_ratio = (dist_right - dist_left) / total_span
        yaw_ratio = max(-1.0, min(1.0, yaw_ratio))
        yaw = float(yaw_ratio * 90.0)
    else:
        yaw = 0.0

    # Đối với khung hình đã lật gương (Mirrored frame từ CameraWorker), đảo dấu Yaw để
    # góc nghiêng mặt hướng về bên Trái/Phải đồng bộ trực quan với người dùng trước gương.
    if is_mirrored:
        yaw = -yaw

    # 3. Pitch: Tỷ lệ khoảng cách mắt-mũi so với mũi-miệng trên tọa độ đã de-rotate
    eye_center_y = (float(r_eye_rot[1]) + float(l_eye_rot[1])) / 2.0
    mouth_center_y = (float(mouth_r_rot[1]) + float(mouth_l_rot[1])) / 2.0

    eye_nose_dist = float(nose_rot[1] - eye_center_y)
    nose_mouth_dist = float(mouth_center_y - nose_rot[1])
    total_vert = eye_nose_dist + nose_mouth_dist

    if abs(total_vert) > 1e-5:
        pitch_ratio = (eye_nose_dist - nose_mouth_dist) / total_vert
        pitch_ratio = max(-1.0, min(1.0, pitch_ratio))
        pitch = float(pitch_ratio * 90.0)
    else:
        pitch = 0.0

    return (yaw, pitch, roll)


class YuNetFaceDetector:
    """Bộ phát hiện khuôn mặt thời gian thực sử dụng mạng nơ-ron YuNet qua OpenCV DNN."""

    def __init__(
        self,
        model_path: Path | None = None,
        score_threshold: float = 0.60,
        nms_threshold: float = 0.30,
        top_k: int = 5000,
        min_face_size: int = 80,
        max_angle_deg: float = 15.0,
        input_size: tuple[int, int] = (320, 320),
        is_mirrored: bool = True,
    ) -> None:
        """Khởi tạo YuNetFaceDetector.

        Args:
            model_path: Đường dẫn tệp trọng số ONNX của YuNet.
            score_threshold: Ngưỡng lọc độ tin cậy phát hiện (mặc định 0.60).
            nms_threshold: Ngưỡng loại trừ cực đại không liên tục NMS (mặc định 0.30).
            top_k: Số lượng khuôn mặt tối đa giữ lại trước NMS.
            min_face_size: Kích thước cạnh tối thiểu của bounding box (mặc định 80 px).
            max_angle_deg: Góc nghiêng tối đa cho phép của từng trục Euler (mặc định 15.0 độ).
            input_size: Kích thước đầu vào chuẩn cho suy luận YuNet (mặc định 320x320 px).
            is_mirrored: Khung hình camera đã được lật ngang (mirror mode) hay chưa (mặc định True).
        """
        self.model_path: Path = model_path or settings.yunet_model_path
        self.score_threshold: float = score_threshold
        self.nms_threshold: float = nms_threshold
        self.top_k: int = top_k
        self.min_face_size: int = min_face_size
        self.max_angle_deg: float = max_angle_deg
        self.input_size: tuple[int, int] = input_size
        self.is_mirrored: bool = is_mirrored
        self._lock = threading.Lock()

        if not self.model_path.exists():
            raise FileNotFoundError(
                f"Không tìm thấy tệp trọng số YuNet tại {self.model_path}. "
                "Vui lòng chạy 'python scripts/download_models.py' để nạp mô hình."
            )

        # Khởi tạo FaceDetectorYN với kích thước đầu vào chuẩn (mặc định 320x320)
        self._current_input_size: tuple[int, int] = self.input_size
        self._detector = cv2.FaceDetectorYN.create(
            model=str(self.model_path),
            config="",
            input_size=self._current_input_size,
            score_threshold=self.score_threshold,
            nms_threshold=self.nms_threshold,
            top_k=self.top_k,
            backend_id=cv2.dnn.DNN_BACKEND_OPENCV,
            target_id=cv2.dnn.DNN_TARGET_CPU,
        )
        logger.info(
            "YuNetFaceDetector đã sẵn sàng [model=%s, input_size=%dx%d, min_size=%d, max_angle=%.1f°]",
            self.model_path.name,
            self.input_size[0],
            self.input_size[1],
            self.min_face_size,
            self.max_angle_deg,
        )

    def _estimate_euler_angles(self, landmarks: np.ndarray) -> tuple[float, float, float]:
        """Ước lượng sơ bộ góc Euler (Yaw, Pitch, Roll) từ 5 điểm mốc đặc trưng.

        Ủy nhiệm thuật toán khử xoay Roll 2D độc lập cho estimate_euler_angles().

        Args:
            landmarks: Mảng (5, 2) tọa độ [mắt phải, mắt trái, mũi, miệng phải, miệng trái].

        Returns:
            tuple[float, float, float]: (yaw, pitch, roll) tính theo độ.
        """
        return estimate_euler_angles(landmarks, is_mirrored=self.is_mirrored)

    def detect(self, frame: np.ndarray) -> list[FaceDetectionResult]:
        """Thực hiện phát hiện khuôn mặt trên khung hình camera.

        Khung hình được chuyển đổi về kích thước suy luận chuẩn (input_size) để đảm bảo
        tốc độ thời gian thực (15-20ms), sau đó tọa độ bbox và landmarks được ánh xạ
        ngược lại độ phân giải gốc của frame.

        Args:
            frame: Khung hình đầu vào (BGR numpy array).

        Returns:
            list[FaceDetectionResult]: Danh sách khuôn mặt phát hiện được cùng thông số hình học.
        """
        if frame is None or frame.size == 0:
            return []

        h, w = frame.shape[:2]
        target_w, target_h = self.input_size

        # Letterbox giữ nguyên tỷ lệ khung hình trước khi đưa vào YuNet 320x320
        if (w, h) != (target_w, target_h):
            scale = min(target_w / float(w), target_h / float(h))
            resized_w = max(1, int(round(w * scale)))
            resized_h = max(1, int(round(h * scale)))
            resized = cv2.resize(frame, (resized_w, resized_h), interpolation=cv2.INTER_LINEAR)

            pad_x = (target_w - resized_w) // 2
            pad_y = (target_h - resized_h) // 2
            det_frame = cv2.copyMakeBorder(
                resized,
                pad_y,
                target_h - resized_h - pad_y,
                pad_x,
                target_w - resized_w - pad_x,
                cv2.BORDER_CONSTANT,
                value=(0, 0, 0),
            )
        else:
            det_frame = frame
            scale = 1.0
            pad_x = 0
            pad_y = 0

        # Bảo vệ cv2.FaceDetectorYN không an toàn đa luồng bằng Lock
        with self._lock:
            if self._current_input_size != (target_w, target_h):
                self._current_input_size = (target_w, target_h)
                self._detector.setInputSize((target_w, target_h))

            _, raw_faces = self._detector.detect(det_frame)

        if raw_faces is None or len(raw_faces) == 0:
            return []

        results: list[FaceDetectionResult] = []

        for face_data in raw_faces:
            # face_data gồm 15 phần tử: [x, y, w, h, x1, y1, ..., x5, y5, score]
            # Ánh xạ tọa độ từ letterbox det_frame ngược về tọa độ gốc của frame
            x = int(round((face_data[0] - pad_x) / scale))
            y = int(round((face_data[1] - pad_y) / scale))
            bw = int(round(face_data[2] / scale))
            bh = int(round(face_data[3] / scale))
            score = float(face_data[14])

            # Trích xuất 5 điểm mốc đặc trưng (landmarks) và ánh xạ về tọa độ gốc
            landmarks = face_data[4:14].reshape((5, 2)).astype(np.float32)
            landmarks[:, 0] = (landmarks[:, 0] - pad_x) / scale
            landmarks[:, 1] = (landmarks[:, 1] - pad_y) / scale

            # Ước lượng góc xoay Euler
            angles = self._estimate_euler_angles(landmarks)
            yaw, pitch, roll = angles

            # Kiểm chuẩn kích thước diện tích >= min_face_size px trên frame gốc
            is_valid_size = (bw >= self.min_face_size) and (bh >= self.min_face_size)

            # Kiểm chuẩn góc quay <= 15 độ
            is_tilted = (
                abs(yaw) > self.max_angle_deg
                or abs(pitch) > self.max_angle_deg
                or abs(roll) > self.max_angle_deg
            )

            results.append(
                FaceDetectionResult(
                    bbox=(x, y, bw, bh),
                    landmarks=landmarks,
                    score=score,
                    euler_angles=(yaw, pitch, roll),
                    is_valid_size=is_valid_size,
                    is_tilted=is_tilted,
                )
            )

        return results

    def detect_face(self, frame: np.ndarray) -> FaceDetectionResult | None:
        """Phát hiện và trả về khuôn mặt nổi bật nhất trong khung hình.

        Lọc khuôn mặt đạt kích thước tối thiểu (is_valid_size == True) và xếp hạng
        ứng viên theo điểm số kết hợp giữa diện tích bounding box và khoảng cách Euclidean
        tới tâm Oval (tâm khung hình) để ưu tiên người dùng đứng giữa thay vì người qua đường.

        Args:
            frame: Khung hình đầu vào (BGR numpy array).

        Returns:
            FaceDetectionResult | None: Khuôn mặt phù hợp nhất hoặc None nếu không phát hiện.
        """
        results = self.detect(frame)
        if not results:
            return None

        # Lọc các khuôn mặt đạt kích thước tối thiểu (is_valid_size == True)
        valid_faces = [r for r in results if r.is_valid_size]
        if not valid_faces:
            return None

        h, w = frame.shape[:2]
        oval_cx = w / 2.0
        oval_cy = h * 0.40  # Tọa độ tâm khung Oval trên Kiosk

        def _candidate_rank(r: FaceDetectionResult) -> float:
            bx, by, bw, bh = r.bbox
            face_cx = bx + bw / 2.0
            face_cy = by + bh / 2.0
            dist = math.hypot(face_cx - oval_cx, face_cy - oval_cy)
            area = float(bw * bh)
            return area / (1.0 + dist)

        return max(valid_faces, key=_candidate_rank)
