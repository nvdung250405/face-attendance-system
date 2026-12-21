"""Bộ ca kiểm thử tự động cho ArcFaceFeatureExtractor.

# Implements: FR-02, FR-06 | Ref: PR-01, PR-05, ADR-0001

Tài liệu tham chiếu:
- BP-KIOSK-01 (Mục 4.3 & TC-KIOSK-01)
- DDS.md (Mục 3.2 - Bước 4)
"""

from unittest.mock import MagicMock

import numpy as np
import onnxruntime as ort
import pytest

from config.settings import settings
from core.vision.feature_extractor import REFERENCE_FACIAL_POINTS, ArcFaceFeatureExtractor


def test_extractor_initialization_not_found(tmp_path):
    """Kiểm tra báo lỗi FileNotFoundError khi không tìm thấy tệp arcface_mobilefacenet.onnx."""
    invalid_path = tmp_path / "non_existent_arcface.onnx"
    with pytest.raises(FileNotFoundError):
        ArcFaceFeatureExtractor(model_path=invalid_path)


def test_extractor_initialization_success():
    """Kiểm tra khởi tạo thành công khi tệp arcface_mobilefacenet.onnx tồn tại."""
    if not settings.arcface_model_path.exists():
        pytest.skip("Chưa tải tệp arcface_mobilefacenet.onnx")

    extractor = ArcFaceFeatureExtractor(model_path=settings.arcface_model_path)
    assert extractor is not None
    assert extractor._input_name is not None
    assert extractor._output_name is not None


def test_align_face_shape_and_type():
    """Kiểm tra phép căn chỉnh khuôn mặt Affine trả về đúng ảnh (112, 112, 3) uint8."""
    if not settings.arcface_model_path.exists():
        pytest.skip("Chưa tải tệp arcface_mobilefacenet.onnx")

    extractor = ArcFaceFeatureExtractor(model_path=settings.arcface_model_path)

    dummy_frame = np.ones((480, 640, 3), dtype=np.uint8) * 128
    # Sử dụng đúng tọa độ landmarks mẫu chuẩn hóa
    landmarks = REFERENCE_FACIAL_POINTS.copy()

    aligned = extractor.align_face(dummy_frame, landmarks)
    assert aligned is not None
    assert aligned.shape == (112, 112, 3)
    assert aligned.dtype == np.uint8


def test_extract_vector_dimension_and_l2_norm():
    """Kiểm tra vector trích xuất có đúng 512 chiều float32 và đạt L2 Norm = 1.0."""
    if not settings.arcface_model_path.exists():
        pytest.skip("Chưa tải tệp arcface_mobilefacenet.onnx")

    extractor = ArcFaceFeatureExtractor(model_path=settings.arcface_model_path)

    # Tạo ảnh mặt giả lập 112x112
    dummy_face = np.random.randint(0, 256, (112, 112, 3), dtype=np.uint8)

    embedding = extractor.extract(dummy_face)

    assert isinstance(embedding, np.ndarray)
    assert embedding.shape == (512,)
    assert embedding.dtype == np.float32

    # Kiểm tra độ dài chuẩn L2 Norm: ||v|| = 1.0 (sai số < 1e-4)
    norm = float(np.linalg.norm(embedding))
    assert pytest.approx(norm, rel=1e-4) == 1.0


def test_feature_extractor_exception_handling():
    """Kiểm tra xử lý ngoại lệ ort.OrtException trả về vector zeros an toàn (FIND-AI-003)."""
    extractor = ArcFaceFeatureExtractor.__new__(ArcFaceFeatureExtractor)
    extractor._input_name = "input"
    extractor._output_name = "output"
    mock_session = MagicMock()
    mock_session.run.side_effect = ort.OrtException("Inference failure")
    extractor._session = mock_session

    dummy_face = np.zeros((112, 112, 3), dtype=np.uint8)
    embedding = extractor.extract(dummy_face)
    assert isinstance(embedding, np.ndarray)
    assert embedding.shape == (512,)
    assert np.all(embedding == 0.0)


def test_feature_extractor_dynamic_providers(monkeypatch, tmp_path):
    """Kiểm tra phát hiện providers tăng tốc phần cứng khả dụng linh hoạt (FIND-AI-003)."""
    model_file = tmp_path / "model.onnx"
    model_file.write_text("dummy")

    captured_providers = []

    def mock_session_init(path, sess_options=None, providers=None):
        captured_providers.extend(providers)
        mock = MagicMock()
        mock.get_inputs.return_value = [MagicMock(name="input")]
        mock.get_outputs.return_value = [MagicMock(name="output")]
        return mock

    monkeypatch.setattr(ort, "InferenceSession", mock_session_init)
    monkeypatch.setattr(
        ort,
        "get_available_providers",
        lambda: ["CPUExecutionProvider", "CUDAExecutionProvider"],
    )

    ArcFaceFeatureExtractor(model_path=model_file)
    assert "CUDAExecutionProvider" in captured_providers
    assert "CPUExecutionProvider" in captured_providers


def _make_mock_extractor(raw_output: np.ndarray | None = None) -> ArcFaceFeatureExtractor:
    """Create an ArcFaceFeatureExtractor with a mocked ONNX session."""
    extractor = ArcFaceFeatureExtractor.__new__(ArcFaceFeatureExtractor)
    extractor._input_name = "input"
    extractor._output_name = "output"
    mock_session = MagicMock()
    if raw_output is not None:
        mock_session.run.return_value = [raw_output]
    extractor._session = mock_session
    return extractor


def test_feature_extractor_l2_normalization_and_resizing():
    """# Implements: FR-02 | Ref: ADR-0001 — Non-112x112 input is resized and output is L2-normalized."""
    # Arrange
    raw_vec = np.full((1, 512), 3.0, dtype=np.float32)
    extractor = _make_mock_extractor(raw_vec)
    non_standard_face = np.full((64, 80, 3), 128, dtype=np.uint8)

    # Act
    embedding = extractor.extract_vector(non_standard_face)

    # Assert
    assert embedding.shape == (512,)
    assert embedding.dtype == np.float32
    assert float(np.linalg.norm(embedding)) == pytest.approx(1.0, rel=1e-5)
    blob_passed = extractor._session.run.call_args[0][1]["input"]
    assert blob_passed.shape == (1, 3, 112, 112)


def test_feature_extractor_zero_norm_and_invalid_inputs():
    """# Implements: FR-02 | Ref: ADR-0001 — Empty/None/zero-norm inputs return safe zero vector without NaN."""
    # Arrange
    extractor = _make_mock_extractor(np.zeros((1, 512), dtype=np.float32))
    empty_face = np.zeros((0, 0, 3), dtype=np.uint8)
    valid_face = np.zeros((112, 112, 3), dtype=np.uint8)

    # Act
    out_none = extractor.extract(None)
    out_empty = extractor.extract(empty_face)
    out_zero_norm = extractor.extract(valid_face)

    # Assert
    for out in (out_none, out_empty, out_zero_norm):
        assert out.shape == (512,)
        assert out.dtype == np.float32
        assert not np.any(np.isnan(out))
        assert np.all(out == 0.0)


def test_feature_extractor_align_face_invalid_and_degenerate_fallbacks(monkeypatch):
    """# Implements: FR-02 | Ref: ADR-0001 — align_face handles None and degenerate affine transforms."""
    # Arrange
    import cv2

    extractor = _make_mock_extractor()
    frame = np.full((240, 320, 3), 90, dtype=np.uint8)
    landmarks = REFERENCE_FACIAL_POINTS.copy()

    # Act: None inputs
    none_aligned = extractor.align_face(None, landmarks)

    # Act: degenerate affine transform with valid crop box
    monkeypatch.setattr(cv2, "estimateAffinePartial2D", lambda _s, _d: (None, None))
    crop_aligned = extractor.align_face(frame, landmarks)

    # Act: degenerate affine transform with zero-area landmarks (falls back to full frame resize)
    zero_landmarks = np.zeros((5, 2), dtype=np.float32)
    full_aligned = extractor.align_face(frame, zero_landmarks)

    # Assert
    assert none_aligned.shape == (112, 112, 3)
    assert np.all(none_aligned == 0)
    assert crop_aligned.shape == (112, 112, 3)
    assert full_aligned.shape == (112, 112, 3)


def test_feature_extractor_providers_fallback_to_cpu(monkeypatch, tmp_path):
    """# Implements: FR-02 | Ref: ADR-0001 — Falls back to CPUExecutionProvider when no known provider exists."""
    # Arrange
    model_file = tmp_path / "model_cpu.onnx"
    model_file.write_text("dummy")
    captured_providers = []

    def mock_session_init(path, sess_options=None, providers=None):
        captured_providers.extend(providers)
        mock = MagicMock()
        mock.get_inputs.return_value = [MagicMock(name="input")]
        mock.get_outputs.return_value = [MagicMock(name="output")]
        return mock

    monkeypatch.setattr(ort, "InferenceSession", mock_session_init)
    monkeypatch.setattr(ort, "get_available_providers", lambda: ["UnknownExecutionProvider"])

    # Act
    ArcFaceFeatureExtractor(model_path=model_file)

    # Assert
    assert captured_providers == ["CPUExecutionProvider"]
