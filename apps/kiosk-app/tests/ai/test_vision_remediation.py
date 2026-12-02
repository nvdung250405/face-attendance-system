"""Unit tests for F-05 and F-07 vision & camera remediation."""

import threading
import time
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
    detector = YuNetFaceDetector.__new__(YuNetFaceDetector)
    detector.input_size = (320, 320)
    detector._current_input_size = (320, 320)
    detector.min_face_size = 80
    detector.max_angle_deg = 15.0
    detector.is_mirrored = True
    detector._lock = threading.Lock()

    active_calls = 0
    max_concurrent = 0

    def slow_detect(det_frame):
        nonlocal active_calls, max_concurrent
        active_calls += 1
        max_concurrent = max(max_concurrent, active_calls)
        time.sleep(0.02)
        active_calls -= 1
        return (0, None)

    mock_yunet = MagicMock()
    mock_yunet.detect.side_effect = slow_detect
    detector._detector = mock_yunet

    frame = np.zeros((320, 320, 3), dtype=np.uint8)
    threads = [threading.Thread(target=detector.detect, args=(frame,)) for _ in range(4)]
    for t in threads:
        t.start()
    for t in threads:
        t.join(timeout=2.0)

    assert max_concurrent == 1


def test_camera_worker_stop_interrupts_reconnect_wait(qapp):
    """F-07: CameraWorker.stop() wakes the 3.0s reconnect wait immediately and finishes within timeout."""
    mock_cap = MagicMock()
    mock_cap.isOpened.return_value = False

    with patch("cv2.VideoCapture", return_value=mock_cap):
        worker = CameraWorker(device_index=99)
        worker.start()
        # Give thread a moment to enter reconnect wait
        time.sleep(0.15)
        start = time.monotonic()
        worker.stop()
        elapsed = time.monotonic() - start

        assert not worker.isRunning()
        assert elapsed < 1.0
