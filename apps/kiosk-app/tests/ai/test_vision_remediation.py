"""Unit tests for F-05 and F-07 vision & camera remediation.

# Implements: FR-01, FR-02, FR-06 | Ref: PR-01, PR-05, ADR-0001
"""

import ast
import threading
import time
from pathlib import Path
from unittest.mock import MagicMock, patch

import numpy as np

from core.vision.camera_worker import CameraWorker
from core.vision.face_detector import YuNetFaceDetector
from presentation.viewmodels.oval_alignment import evaluate_face_oval_alignment


def test_yunet_letterbox_preserves_aspect_ratio_and_maps_coords():
    """F-05: 1280x720 frame is letterboxed to 320x320 (320x180 + 70px top/bottom pad) and mapped back."""
    detector = YuNetFaceDetector.__new__(YuNetFaceDetector)
    detector.input_size = (320, 320)
    detector._current_input_size = (320, 320)
    detector.min_face_size = 80
    detector.max_angle_deg = 15.0
    detector.is_mirrored = True
    detector._lock = threading.Lock()

    captured_frames = []

    def fake_detect(det_frame):
        captured_frames.append(det_frame.copy())
        # Face in 320x320 letterbox at x=125, y=120 (70 pad + 50), w=50, h=50
        # Landmarks inside that 50x50 box
        raw = np.array(
            [
                [
                    125.0,
                    120.0,
                    50.0,
                    50.0,
                    135.0,
                    135.0,
                    165.0,
                    135.0,
                    150.0,
                    148.0,
                    140.0,
                    160.0,
                    160.0,
                    160.0,
                    0.99,
                ]
            ],
            dtype=np.float32,
        )
        return (1, raw)

    mock_yunet = MagicMock()
    mock_yunet.detect.side_effect = fake_detect
    detector._detector = mock_yunet

    frame_720p = np.full((720, 1280, 3), 128, dtype=np.uint8)
    results = detector.detect(frame_720p)

    assert len(captured_frames) == 1
    det_frame = captured_frames[0]
    assert det_frame.shape == (320, 320, 3)
    # Top and bottom 70px letterbox bars are zero-padded
    assert np.all(det_frame[:70, :, :] == 0)
    assert np.all(det_frame[250:, :, :] == 0)
    assert np.all(det_frame[70:250, :, :] == 128)

    assert len(results) == 1
    # scale = 320 / 1280 = 0.25 -> x = 125/0.25 = 500, y = (120-70)/0.25 = 200, w=200, h=200
    assert results[0].bbox == (500, 200, 200, 200)
    assert results[0].is_valid_size is True


def test_yunet_min_face_size_aligns_with_oval_alignment_guidance():
    """F-05: min_face_size <= 100 lets oval_alignment.py (101.7px min at 720p) guide users closer."""
    detector = YuNetFaceDetector.__new__(YuNetFaceDetector)
    detector.input_size = (320, 320)
    detector._current_input_size = (320, 320)
    detector.min_face_size = 80
    detector.max_angle_deg = 15.0
    detector.is_mirrored = True
    detector._lock = threading.Lock()

    # 90x90 face in 1280x720 -> in 320x320 letterbox (scale=0.25, pad_y=70):
    # w=22.5, h=22.5
    raw = np.array(
        [
            [
                148.75,
                110.0,
                22.5,
                22.5,
                155.0,
                116.0,
                165.0,
                116.0,
                160.0,
                121.0,
                156.0,
                126.0,
                164.0,
                126.0,
                0.95,
            ]
        ],
        dtype=np.float32,
    )
    mock_yunet = MagicMock()
    mock_yunet.detect.return_value = (1, raw)
    detector._detector = mock_yunet

    frame_720p = np.zeros((720, 1280, 3), dtype=np.uint8)
    face = detector.detect_face(frame_720p)
    assert face is not None
    assert face.is_valid_size is True

    is_aligned, msg = evaluate_face_oval_alignment(frame_720p.shape, face.bbox)
    assert is_aligned is False
    assert "gần" in msg


def test_yunet_detect_is_thread_safe():
    """F-07: Concurrent YuNetFaceDetector.detect() calls are serialized by _lock."""
    # Arrange
    detector = YuNetFaceDetector.__new__(YuNetFaceDetector)
    detector.input_size = (320, 320)
    detector._current_input_size = (320, 320)
    detector.min_face_size = 80
    detector.max_angle_deg = 15.0
    detector.is_mirrored = True
    detector._lock = threading.Lock()

    active_calls = 0
    max_concurrent = 0
    call_count = 0
    first_entered = threading.Event()
    allow_first_finish = threading.Event()

    def gated_detect(det_frame):
        nonlocal active_calls, max_concurrent, call_count
        call_count += 1
        active_calls += 1
        max_concurrent = max(max_concurrent, active_calls)
        if call_count == 1:
            first_entered.set()
            allow_first_finish.wait(timeout=2.0)
        active_calls -= 1
        return (0, None)

    mock_yunet = MagicMock()
    mock_yunet.detect.side_effect = gated_detect
    detector._detector = mock_yunet
    frame = np.zeros((320, 320, 3), dtype=np.uint8)
    threads = [threading.Thread(target=detector.detect, args=(frame,)) for _ in range(4)]

    # Act
    threads[0].start()
    assert first_entered.wait(timeout=2.0)
    for t in threads[1:]:
        t.start()
    allow_first_finish.set()
    for t in threads:
        t.join(timeout=2.0)

    # Assert
    assert max_concurrent == 1
    assert call_count == 4


def test_camera_worker_stop_interrupts_reconnect_wait(qapp):
    """F-07: CameraWorker.stop() wakes the 3.0s reconnect wait immediately and finishes within timeout."""
    # Arrange
    from PySide6.QtCore import Qt

    mock_cap = MagicMock()
    mock_cap.isOpened.return_value = False
    reconnect_entered = threading.Event()

    with patch("cv2.VideoCapture", return_value=mock_cap):
        worker = CameraWorker(device_index=99)
        worker.camera_status.connect(
            lambda _ok, msg: reconnect_entered.set() if "kết nối lại" in msg else None,
            Qt.ConnectionType.DirectConnection,
        )

        # Act
        worker.start()
        assert reconnect_entered.wait(timeout=2.0)
        start = time.monotonic()
        worker.stop()
        elapsed = time.monotonic() - start

        # Assert
        assert not worker.isRunning()
        assert elapsed < 1.0


def test_zero_photo_upload_invariant_in_vision_and_workers():
    """ADR-0001 & SRS NFR-07: Không sử dụng imwrite/imencode hay ghi ảnh thô ra đĩa trong vision/workers."""
    kiosk_root = Path(__file__).resolve().parents[2]
    target_dirs = [
        kiosk_root / "src" / "core" / "vision",
        kiosk_root / "src" / "presentation" / "workers",
    ]
    forbidden_calls = {"imwrite", "imencode"}

    for directory in target_dirs:
        for py_file in directory.glob("*.py"):
            tree = ast.parse(py_file.read_text(encoding="utf-8"), filename=str(py_file))
            for node in ast.walk(tree):
                if isinstance(node, ast.Attribute) and node.attr in forbidden_calls:
                    raise AssertionError(f"Vi phạm Zero-Photo-Upload tại {py_file}:{node.lineno}")
                if isinstance(node, ast.Name) and node.id in forbidden_calls:
                    raise AssertionError(f"Vi phạm Zero-Photo-Upload tại {py_file}:{node.lineno}")
