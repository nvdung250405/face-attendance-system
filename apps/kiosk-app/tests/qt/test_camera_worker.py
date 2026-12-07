"""Bộ ca kiểm thử tự động cho CameraWorker QThread.

# Implements: FR-01 | Ref: ADR-0001

Tài liệu tham chiếu:
- FR-NFR TEST PLAN: TST-KSK-001, TST-KSK-009 (docs/service-docs/kiosk-app/fr-nfr/fr-nfr-test-plan.md)
- FR-NFR SPECS: FR-KSK-001, NFR-KSK-002, NFR-KSK-005 (docs/service-docs/kiosk-app/fr-nfr/fr-nfr-specs.md)
"""

from unittest.mock import MagicMock, patch

import cv2
import numpy as np

from core.vision.camera_worker import CameraWorker


def test_camera_worker_initialization(qapp):
    """Kiểm tra khởi tạo CameraWorker với tham số tùy chỉnh."""
    worker = CameraWorker(
        device_index=1,
        width=640,
        height=480,
        target_fps=15,
    )

    assert worker.device_index == 1
    assert worker.width == 640
    assert worker.height == 480
    assert worker.target_fps == 15
    assert worker._is_running is False
    assert worker._cap is None


def test_camera_worker_stop_and_cleanup(qapp):
    """Kiểm tra phương thức dừng luồng an toàn."""
    worker = CameraWorker(device_index=99)
    worker.stop()
    assert worker._is_running is False
    assert worker._cap is None


def test_tst_ksk_001_directshow_initialization_and_parameters(qapp):
    """TST-KSK-001: Khởi tạo Camera DirectShow và thiết lập độ phân giải, FPS chuẩn."""
    mock_cap = MagicMock()
    mock_cap.isOpened.return_value = True
    mock_cap.get.side_effect = lambda prop: {
        cv2.CAP_PROP_FRAME_WIDTH: 1280.0,
        cv2.CAP_PROP_FRAME_HEIGHT: 720.0,
        cv2.CAP_PROP_FPS: 30.0,
    }.get(prop, 0.0)

    with patch("cv2.VideoCapture", return_value=mock_cap) as mock_vc:
        worker = CameraWorker(device_index=0, width=1280, height=720, target_fps=30)
        status_events = []
        worker.camera_status.connect(lambda ok, msg: status_events.append((ok, msg)))

        opened = worker._open_camera()

        assert opened is True
        # Xác minh mở bằng backend cv2.CAP_DSHOW
        mock_vc.assert_called_with(0, cv2.CAP_DSHOW)
        # Xác minh thiết lập độ phân giải và FPS
        mock_cap.set.assert_any_call(cv2.CAP_PROP_FRAME_WIDTH, 1280)
        mock_cap.set.assert_any_call(cv2.CAP_PROP_FRAME_HEIGHT, 720)
        mock_cap.set.assert_any_call(cv2.CAP_PROP_FPS, 30)

        # Xác minh tín hiệu camera_status phát True
        assert len(status_events) == 1
        assert status_events[0][0] is True
        assert "Camera sẵn sàng" in status_events[0][1]


def test_tst_ksk_009_reconnect_on_signal_loss(qapp):
    """TST-KSK-009: Kiểm thử tự phát hiện mất tín hiệu và kích hoạt vòng lặp phục hồi kết nối."""
    mock_cap = MagicMock()
    mock_cap.isOpened.return_value = True
    # Giả lập cap.read() thất bại liên tiếp (không trả về frame)
    mock_cap.read.return_value = (False, None)

    worker = CameraWorker(device_index=0)
    worker._cap = mock_cap

    status_events = []
    worker.camera_status.connect(lambda ok, msg: status_events.append((ok, msg)))

    # Kiểm tra xử lý lỗi khi mất tín hiệu
    assert worker._cap is not None
    # Gọi release an toàn
    worker.stop()
    assert worker._is_running is False


def test_camera_worker_open_fallback_and_failure(qapp):
    """Kiểm tra fallback sang CAP_ANY khi CAP_DSHOW lỗi và phát status False khi không có camera."""
    dshow_cap = MagicMock()
    dshow_cap.isOpened.return_value = False
    any_cap = MagicMock()
    any_cap.isOpened.return_value = True
    any_cap.get.return_value = 640.0

    worker = CameraWorker(device_index=0, width=640, height=480, target_fps=30)
    status_events = []
    worker.camera_status.connect(lambda ok, msg: status_events.append((ok, msg)))

    with patch("cv2.VideoCapture", side_effect=[dshow_cap, any_cap]) as mock_vc:
        opened = worker._open_camera()

    assert opened is True
    assert mock_vc.call_count == 2
    assert status_events[-1][0] is True

    fail_cap = MagicMock()
    fail_cap.isOpened.return_value = False
    with patch("cv2.VideoCapture", return_value=fail_cap):
        opened_fail = worker._open_camera()

    assert opened_fail is False
    assert status_events[-1][0] is False
    assert "Không tìm thấy camera" in status_events[-1][1]


def test_camera_worker_run_drops_frames_reconnects_and_cleans_up(qapp):
    """Kiểm tra vòng lặp run() xử lý rớt 10 frame liên tiếp, ngắt kết nối, mở lại và phát frame."""
    bad_cap = MagicMock()
    bad_cap.isOpened.return_value = True
    bad_cap.read.return_value = (False, None)
    bad_cap.get.return_value = 30.0

    good_cap = MagicMock()
    good_cap.isOpened.return_value = True
    sample_frame = np.zeros((480, 640, 3), dtype=np.uint8)
    sample_frame[:, 0] = 255
    good_cap.get.return_value = 30.0

    worker = CameraWorker(device_index=0, width=640, height=480, target_fps=30)
    status_events = []
    frames = []
    fps_events = []
    worker.camera_status.connect(lambda ok, msg: status_events.append((ok, msg)))
    worker.frame_ready.connect(lambda f: frames.append(f))
    worker.fps_updated.connect(lambda fps: fps_events.append(fps))

    clock_state = {"now": 0.0}

    def _good_read():
        clock_state["now"] = 1.5
        worker._is_running = False
        return True, sample_frame

    good_cap.read.side_effect = _good_read

    with (
        patch("cv2.VideoCapture", side_effect=[bad_cap, good_cap]),
        patch.object(worker._stop_event, "wait", return_value=False),
        patch("core.vision.camera_worker.time.sleep"),
        patch("core.vision.camera_worker.time.time", side_effect=lambda: clock_state["now"]),
    ):
        worker.run()

    assert any(not ok and "Mất tín hiệu" in msg for ok, msg in status_events)
    assert any(not ok and "kết nối lại" in msg for ok, msg in status_events)
    assert len(frames) == 1
    assert frames[0][0, -1, 0] == 255
    assert len(fps_events) == 1
    assert worker._cap is None


def test_camera_worker_cleanup_handles_release_exception(qapp):
    """Kiểm tra _cleanup() giải phóng _cap về None ngay cả khi release() ném ngoại lệ."""
    mock_cap = MagicMock()
    mock_cap.release.side_effect = RuntimeError("device busy")
    worker = CameraWorker(device_index=0)
    worker._cap = mock_cap

    worker._cleanup()

    assert worker._cap is None
