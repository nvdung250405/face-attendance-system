"""Module quản lý bộ nhớ đệm ma trận đặc trưng và so khớp Cosine 1:N cục bộ đa mẫu (Multi-Template).

# Implements: FR-02, FR-07, FR-20 | Ref: ADR-0001, ADR-0002, ADR-0004

Tài liệu tham chiếu:
- FEAT-ENROLL-001: Multi-Template Storage & Matching Model (docs/features/FEAT-ENROLL-001/spec.md Tasks 9, 10, 11)
- DATA-KSK-002: GalleryMatrix entity & architecture (docs/service-docs/kiosk-app/data/data-specs.md)
- DATA DESIGN: Mục 2 - In-Memory NumPy Gallery Matrix Architecture (docs/service-docs/kiosk-app/data/data-design.md)
- NFR-ENROLL-006: So khớp 1:N Best Score <= 350ms (BLAS <= 0.35ms cho 3,000 templates)
"""

import threading
import time
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any

import numpy as np

from config.logger import get_logger
from config.settings import settings

logger = get_logger("gallery_matcher")


@dataclass(frozen=True)
class WatermarkEventResult:
    """Kết quả áp dụng sự kiện đồng bộ theo dấu watermark đơn điệu (ADR-0004)."""

    applied: bool
    ignored: bool
    resync_needed: bool
    watermark: int
    action: str = ""
    reason: str = ""

    def __getitem__(self, key: str) -> Any:
        return getattr(self, key)

    def get(self, key: str, default: Any = None) -> Any:
        return getattr(self, key, default)

    def __contains__(self, key: object) -> bool:
        return isinstance(key, str) and hasattr(self, key)


class GalleryCacheManager:
    """Quản lý ma trận vector khuôn mặt đa mẫu (Multi-Template) trong RAM và so khớp Cosine 1:N tốc độ cao."""

    def __init__(
        self,
        default_threshold: float | None = None,
        site_id: int | None = None,
        max_users: int = 1000,
        max_templates: int = 3000,
        offline_cache_ttl_hours: int | None = None,
        clock: Callable[[], float] | None = None,
    ) -> None:
        """Khởi tạo GalleryCacheManager.

        Args:
            default_threshold: Ngưỡng so khớp Cosine tương đồng tối thiểu (mặc định từ settings: 0.65).
            site_id: Mã cơ sở (Site) gắn với trạm Kiosk để cô lập tập mẫu theo cơ sở.
            max_users: Giới hạn tối đa số nhân sự duy nhất trên RAM (mặc định 1,000 theo ADR-0001).
            max_templates: Giới hạn tối đa số template vector trên RAM (mặc định 3,000 theo SRS NFR-01).
            offline_cache_ttl_hours: Thời hạn bộ đệm ngoại tuyến tính bằng giờ (mặc định từ settings: 24h).
            clock: Hàm trả về epoch UTC (giây) phục vụ kiểm thử TTL và chống tua ngược đồng hồ.
        """
        self.threshold: float = (
            default_threshold
            if default_threshold is not None
            else settings.cosine_similarity_threshold
        )
        self.site_id: int | None = int(site_id) if site_id is not None else settings.site_id
        self.max_users: int = max(1, int(max_users))
        self.max_templates: int = max(1, int(max_templates))
        ttl_hours = (
            offline_cache_ttl_hours
            if offline_cache_ttl_hours is not None
            else settings.offline_cache_ttl_hours
        )
        self.offline_cache_ttl_hours: int = max(1, int(ttl_hours))
        self._clock: Callable[[], float] = clock if clock is not None else time.time
        self._lock = threading.Lock()
        # Ánh xạ chỉ số dòng với employee_id kiểu int64 (M phần tử)
        self._id_map: np.ndarray = np.empty((0,), dtype=np.int64)
        # Ánh xạ chỉ số dòng với pose_type ('FRONTAL', 'LEFT_TILT', 'RIGHT_TILT') (M phần tử)
        self._pose_map: np.ndarray = np.empty((0,), dtype="<U20")
        # Ma trận RAM kích thước (M, 512) kiểu float32
        self._embeddings_matrix: np.ndarray = np.empty((0, 512), dtype=np.float32)
        # Bảng tra cứu metadata nhân sự: {emp_id: {"name": ..., "code": ..., "dept": ...}}
        self._metadata_registry: dict[int, dict[str, Any]] = {}
        # Số phiên bản của danh mục vector
        self._gallery_version: int = 1
        # Nhãn tư thế của lần so khớp thành công gần nhất
        self._last_matched_pose: str | None = None
        # Bộ đếm tuần tự các lệnh thu hồi (DELETE_VECTOR) để chống race với fetch_gallery()
        self._revocation_seq: int = 0
        self._recent_revocations: dict[int, int] = {}
        # Watermark đơn điệu từ kiosk_sync_watermark_seq (ADR-0004)
        self._last_watermark: int = 0
        self._resync_required: bool = False
        # Offline Cache TTL & chống tua ngược đồng hồ (ADR-0002)
        self._last_sync_utc_epoch: float | None = None
        self._last_seen_utc_epoch: float | None = None
        self._clock_rollback_detected: bool = False
        self._cache_expired: bool = False

    def begin_reconcile(self) -> int:
        """Lấy dấu mốc thu hồi hiện tại trước khi gọi HTTP fetch_gallery()."""
        with self._lock:
            return self._revocation_seq

    @property
    def gallery_version(self) -> int:
        """Lấy phiên bản hiện tại của bộ đệm Gallery RAM."""
        with self._lock:
            return self._gallery_version

    @property
    def last_matched_pose(self) -> str | None:
        """Lấy nhãn tư thế khuôn mặt ('FRONTAL', 'LEFT_TILT', 'RIGHT_TILT') của kết quả khớp gần nhất."""
        with self._lock:
            return self._last_matched_pose

    @property
    def last_watermark(self) -> int:
        """Lấy mốc watermark đơn điệu hiện tại của Gallery."""
        with self._lock:
            return self._last_watermark

    @property
    def last_sync_utc_epoch(self) -> float | None:
        """Lấy mốc thời gian đồng bộ thành công gần nhất (UTC epoch giây)."""
        with self._lock:
            return self._last_sync_utc_epoch

    @property
    def last_seen_utc_epoch(self) -> float | None:
        """Lấy mốc thời gian UTC đơn điệu lớn nhất đã quan sát."""
        with self._lock:
            return self._last_seen_utc_epoch

    @property
    def clock_rollback_detected(self) -> bool:
        """Kiểm tra cờ phát hiện tua ngược đồng hồ OS/BIOS."""
        with self._lock:
            return self._clock_rollback_detected

    @property
    def resync_required(self) -> bool:
        """Kiểm tra cờ yêu cầu đồng bộ lại toàn phần do hụt watermark hoặc hết hạn TTL."""
        with self._lock:
            return self._resync_required

    @staticmethod
    def _extract_user_id(item: dict[str, Any]) -> int | None:
        """Trích xuất userId theo v2 contract với fallback sang legacy employee_id/employeeId/id."""
        for key in ("userId", "user_id", "employee_id", "employeeId", "id"):
            val = item.get(key)
            if val is not None:
                return int(val)
        return None

    @staticmethod
    def _extract_vector(item: dict[str, Any]) -> Any:
        """Trích xuất vector 512D theo v2 ('vector') với fallback ('vector512', 'embedding')."""
        for key in ("vector", "vector512", "embedding"):
            val = item.get(key)
            if val is not None:
                return val
        return None

    @staticmethod
    def _extract_pose_type(item: dict[str, Any]) -> str:
        """Trích xuất poseType chuẩn hóa chữ hoa."""
        return str(item.get("poseType") or item.get("pose_type") or "FRONTAL").upper()

    def _normalize_vector(self, vec: Any) -> np.ndarray | None:
        """Chuẩn hóa vector 512D về độ dài đơn vị L2 Norm (||u||_2 = 1.0)."""
        if vec is None:
            return None
        try:
            flat_vec = np.asarray(vec, dtype=np.float32).flatten()
        except (ValueError, TypeError):
            return None
        if flat_vec.shape[0] != 512:
            return None
        if not np.all(np.isfinite(flat_vec)):
            return None
        norm = float(np.linalg.norm(flat_vec))
        if norm <= 1e-6 or not np.isfinite(norm):
            return None
        return (flat_vec / norm).astype(np.float32)

    def load_gallery(
        self,
        records: list[tuple[int, np.ndarray]] | list[dict[str, Any]] | dict[str, Any],
        version: int | None = None,
        min_revocation_seq: int | None = None,
        site_id: int | None = None,
        watermark: int | None = None,
        offline_cache_ttl_hours: int | None = None,
        sync_utc_epoch: float | None = None,
    ) -> int:
        """Tải toàn bộ danh mục nhân sự và vector 512D (đa mẫu hoặc đơn mẫu) vào RAM an toàn đa luồng.

        Hỗ trợ:
        - Dict KioskGalleryResponse v2 (`siteId`, `watermark`, `offlineCacheTtlHours`, `templates`)
        - Tuple (employee_id, vector_512d) hoặc (employee_id, vector_512d, pose_type)
        - Dict chứa "templates": [{"poseType": ..., "vector": ... / "vector512": ...}]
        - Dict phẳng với "userId"/"employeeId", "poseType", và "vector"/"vector512" (từ GET /api/v1/kiosk/gallery)

        Args:
            records: Danh sách bản ghi mẫu khuôn mặt hoặc payload KioskGalleryResponse.
            version: Phiên bản danh mục mới từ backend (nếu có).
            min_revocation_seq: Dấu mốc thu hồi chống race STOMP DELETE_VECTOR.
            site_id: Mã cơ sở của payload để kiểm tra ràng buộc phân vùng Site.
            watermark: Mốc tuần tự đơn điệu từ backend.
            offline_cache_ttl_hours: TTL bộ đệm ngoại tuyến (giờ).
            sync_utc_epoch: Mốc UTC epoch của lần đồng bộ.

        Returns:
            int: Số lượng nhân sự duy nhất đã nạp thành công vào bộ nhớ (<= max_users).
        """
        if isinstance(records, dict):
            if site_id is None and records.get("siteId") is not None:
                site_id = int(records["siteId"])
            if watermark is None and records.get("watermark") is not None:
                watermark = int(records["watermark"])
            if offline_cache_ttl_hours is None and records.get("offlineCacheTtlHours") is not None:
                offline_cache_ttl_hours = int(records["offlineCacheTtlHours"])
            records = records.get("templates") or []

        with self._lock:
            if self.site_id is not None and site_id is not None and int(site_id) != self.site_id:
                raise ValueError(
                    f"Cross-site gallery payload rejected: expected site_id={self.site_id}, got {site_id}"
                )
            if self.site_id is None and site_id is not None:
                self.site_id = int(site_id)

            if offline_cache_ttl_hours is not None:
                ttl_val = int(offline_cache_ttl_hours)
                if 1 <= ttl_val <= 168:
                    self.offline_cache_ttl_hours = ttl_val

            now_epoch = (
                float(sync_utc_epoch) if sync_utc_epoch is not None else float(self._clock())
            )
            self._last_sync_utc_epoch = now_epoch
            self._last_seen_utc_epoch = (
                max(self._last_seen_utc_epoch, now_epoch)
                if self._last_seen_utc_epoch is not None
                else now_epoch
            )
            self._clock_rollback_detected = False
            self._cache_expired = False
            if watermark is not None:
                self._last_watermark = max(self._last_watermark, int(watermark))
                self._resync_required = False

            if not records:
                self._id_map = np.empty((0,), dtype=np.int64)
                self._pose_map = np.empty((0,), dtype="<U20")
                self._embeddings_matrix = np.empty((0, 512), dtype=np.float32)
                self._metadata_registry.clear()
                self._last_matched_pose = None
                self._gallery_version = (
                    version if version is not None else (self._gallery_version + 1)
                )
                logger.info("Đã xóa trắng bộ nhớ đệm Gallery (0 nhân sự).")
                return 0

            ids: list[int] = []
            poses: list[str] = []
            vectors: list[np.ndarray] = []
            metadata_map: dict[int, dict[str, Any]] = {}
            accepted_users: set[int] = set()
            truncated_logged = False

            def _can_accept(uid: int) -> bool:
                nonlocal truncated_logged
                if len(vectors) >= self.max_templates:
                    if not truncated_logged:
                        logger.warning(
                            "Gallery vượt giới hạn %d templates; cắt bớt các mẫu dư theo SRS NFR-01.",
                            self.max_templates,
                        )
                        truncated_logged = True
                    return False
                if uid not in accepted_users:
                    if len(accepted_users) >= self.max_users:
                        if not truncated_logged:
                            logger.warning(
                                "Gallery vượt giới hạn %d nhân sự/cơ sở; cắt bớt nhân sự dư theo ADR-0001.",
                                self.max_users,
                            )
                            truncated_logged = True
                        return False
                    accepted_users.add(uid)
                return True

            for item in records:
                if isinstance(item, tuple):
                    if len(item) == 2:
                        emp_id, raw_vec = item
                        pose_type = "FRONTAL"
                    elif len(item) >= 3:
                        emp_id, raw_vec, pose_type = item[0], item[1], str(item[2])
                    else:
                        continue

                    norm_vec = self._normalize_vector(raw_vec)
                    if norm_vec is None:
                        continue
                    emp_id_int = int(emp_id)
                    if not _can_accept(emp_id_int):
                        continue
                    ids.append(emp_id_int)
                    poses.append(pose_type.upper())
                    vectors.append(norm_vec)
                    if emp_id_int not in metadata_map:
                        metadata_map[emp_id_int] = {
                            "name": "",
                            "code": f"NV-{emp_id_int}",
                            "dept": "",
                        }
                    continue

                if not isinstance(item, dict):
                    continue

                extracted_id = self._extract_user_id(item)
                emp_id = extracted_id if extracted_id is not None else 0
                if (
                    min_revocation_seq is not None
                    and self._recent_revocations.get(emp_id, 0) > min_revocation_seq
                ):
                    logger.info(
                        "Bỏ qua nhân viên %d khi đối soát Gallery vì vừa nhận DELETE_VECTOR mới hơn",
                        emp_id,
                    )
                    continue

                meta = item.get("metadata") or {
                    "name": item.get("fullName") or item.get("name", ""),
                    "code": item.get("employeeCode") or item.get("code", f"NV-{emp_id}"),
                    "dept": item.get("dept") or item.get("department", ""),
                }

                # Kiểm tra cấu trúc đa mẫu "templates"
                templates = item.get("templates")
                if templates and isinstance(templates, list):
                    for tmpl in templates:
                        if not isinstance(tmpl, dict):
                            continue
                        tmpl_uid = self._extract_user_id(tmpl)
                        target_uid = tmpl_uid if tmpl_uid is not None else emp_id
                        norm_vec = self._normalize_vector(self._extract_vector(tmpl))
                        if norm_vec is None:
                            continue
                        if not _can_accept(target_uid):
                            continue
                        p_type = self._extract_pose_type(tmpl)
                        ids.append(target_uid)
                        poses.append(p_type)
                        vectors.append(norm_vec)
                        if target_uid not in metadata_map:
                            metadata_map[target_uid] = (
                                meta
                                if target_uid == emp_id
                                else {
                                    "name": tmpl.get("fullName") or tmpl.get("name", ""),
                                    "code": tmpl.get("employeeCode")
                                    or tmpl.get("code", f"NV-{target_uid}"),
                                    "dept": tmpl.get("dept") or tmpl.get("department", ""),
                                }
                            )
                    continue

                # Cấu trúc vector đơn hoặc bản ghi phẳng (KioskGalleryTemplate)
                norm_vec = self._normalize_vector(self._extract_vector(item))
                if norm_vec is None:
                    continue
                if not _can_accept(emp_id):
                    continue

                p_type = self._extract_pose_type(item)
                ids.append(emp_id)
                poses.append(p_type)
                vectors.append(norm_vec)
                if emp_id not in metadata_map:
                    metadata_map[emp_id] = meta

            if vectors:
                self._embeddings_matrix = np.ascontiguousarray(np.vstack(vectors), dtype=np.float32)
                self._id_map = np.array(ids, dtype=np.int64)
                self._pose_map = np.array(poses, dtype="<U20")
                valid_ids = set(ids)
                self._metadata_registry = {k: v for k, v in metadata_map.items() if k in valid_ids}
            else:
                self._embeddings_matrix = np.empty((0, 512), dtype=np.float32)
                self._id_map = np.empty((0,), dtype=np.int64)
                self._pose_map = np.empty((0,), dtype="<U20")
                self._metadata_registry.clear()

            self._last_matched_pose = None
            if version is not None:
                self._gallery_version = version
            else:
                self._gallery_version += 1

            emp_count = (
                len(self._metadata_registry)
                if self._metadata_registry
                else (len(np.unique(self._id_map)) if len(self._id_map) > 0 else 0)
            )
            template_count = len(self._id_map)
            mem_mb = self._embeddings_matrix.nbytes / (1024 * 1024)
            logger.info(
                "Đã nạp thành công Gallery RAM: %d nhân viên (%d templates, Bộ nhớ: %.2f MB, version=%d)",
                emp_count,
                template_count,
                mem_mb,
                self._gallery_version,
            )
            return emp_count

    def match(
        self,
        query_vector: np.ndarray,
        threshold: float | None = None,
    ) -> tuple[int | None, float]:
        """Thực hiện so khớp Cosine 1:N đa mẫu tìm Best Score = max(sim_front, sim_left, sim_right).

        Tuân thủ FEAT-ENROLL-001 & TST-KSK-DAT-003: Phép tính hoàn tất < 0.35ms cho 3,000 templates.

        Args:
            query_vector: Vector 512D khuôn mặt quét được từ camera.
            threshold: Ngưỡng chấp nhận (nếu None thì lấy ngưỡng mặc định: 0.65).

        Returns:
            tuple[int | None, float]: (employee_id, best_score) nếu >= threshold,
                                      ngược lại (None, best_score).
        """
        emp_id, score, _ = self.match_with_pose(query_vector, threshold=threshold)
        return (emp_id, score)

    def match_with_pose(
        self,
        query_vector: np.ndarray,
        threshold: float | None = None,
    ) -> tuple[int | None, float, str | None]:
        """Thực hiện so khớp Cosine 1:N trả về kèm nhãn tư thế khớp tốt nhất.

        Args:
            query_vector: Vector 512D khuôn mặt quét được từ camera.
            threshold: Ngưỡng chấp nhận.

        Returns:
            tuple[int | None, float, str | None]: (employee_id, best_score, matched_pose_type)
        """
        match_thresh = threshold if threshold is not None else self.threshold

        with self._lock:
            if (
                self._cache_expired
                or self._clock_rollback_detected
                or len(self._id_map) == 0
                or self._embeddings_matrix.shape[0] == 0
            ):
                self._last_matched_pose = None
                return (None, 0.0, None)

            q = self._normalize_vector(query_vector)
            if q is None:
                self._last_matched_pose = None
                return (None, 0.0, None)

            # Tích vô hướng vector hóa song song qua BLAS: (M, 512) x (512,) -> (M,)
            scores = np.dot(self._embeddings_matrix, q)
            best_idx = int(np.argmax(scores))
            best_score = float(scores[best_idx])
            matched_pose = (
                str(self._pose_map[best_idx]) if len(self._pose_map) > best_idx else "FRONTAL"
            )

            if not np.isfinite(best_score):
                self._last_matched_pose = None
                return (None, 0.0, None)

            if best_score >= match_thresh:
                matched_emp_id = int(self._id_map[best_idx])
                self._last_matched_pose = matched_pose
                return (matched_emp_id, best_score, matched_pose)

            self._last_matched_pose = None
            return (None, best_score, None)

    def _check_user_and_template_capacity_locked(
        self, employee_id: int, removed_templates: int, added_templates: int
    ) -> None:
        """Kiểm tra giới hạn <= max_users và <= max_templates khi nạp nóng (yêu cầu đã giữ _lock)."""
        existing_users = set(self._metadata_registry.keys()) | {int(x) for x in self._id_map}
        if employee_id not in existing_users and len(existing_users) >= self.max_users:
            raise ValueError(f"Gallery user capacity exceeded: max_users={self.max_users}")
        projected_templates = len(self._id_map) - removed_templates + added_templates
        if projected_templates > self.max_templates:
            raise ValueError(
                f"Gallery template capacity exceeded: max_templates={self.max_templates}"
            )

    def add_or_update(
        self,
        employee_id: int,
        vector: np.ndarray | None = None,
        pose_type: str | dict[str, Any] = "FRONTAL",
        metadata: dict[str, Any] | None = None,
        templates: list[dict[str, Any]] | None = None,
    ) -> None:
        """Cơ chế nạp nóng từng mẫu khuôn mặt (hỗ trợ chỉ định tư thế và tương thích ngược).

        Args:
            employee_id: Mã định danh nhân viên.
            vector: Vector đặc trưng 512D mới (hoặc list templates).
            pose_type: Nhãn tư thế ('FRONTAL', 'LEFT_TILT', 'RIGHT_TILT') hoặc dict metadata nếu gọi kiểu cũ.
            metadata: Thông tin hồ sơ đệm ({code, name, dept}).
            templates: Danh sách các template nếu truyền qua tham số này.
        """
        # Hỗ trợ truyền templates qua keyword argument
        if templates is not None:
            self.add_or_update_employee(employee_id, templates, metadata=metadata)
            return

        # Hỗ trợ truyền templates qua tham số vector
        if isinstance(vector, (list, tuple)) and len(vector) > 0 and isinstance(vector[0], dict):
            self.add_or_update_employee(employee_id, templates=vector, metadata=metadata)
            return

        v = self._normalize_vector(vector)
        if v is None:
            raise ValueError("Vector không đúng định dạng 512D")

        # Xử lý trường hợp tham số vị trí thứ 3 là metadata (tương thích ngược)
        if isinstance(pose_type, dict) and metadata is None:
            metadata = pose_type
            actual_pose = "FRONTAL"
        else:
            actual_pose = str(pose_type).upper() if pose_type else "FRONTAL"

        with self._lock:
            idx = np.where((self._id_map == employee_id) & (self._pose_map == actual_pose))[0]
            if len(idx) > 0:
                self._embeddings_matrix[idx[0]] = v
                logger.info(
                    "Cập nhật vector khuôn mặt [%s] cho nhân viên ID: %d",
                    actual_pose,
                    employee_id,
                )
            else:
                self._check_user_and_template_capacity_locked(employee_id, 0, 1)
                if self._embeddings_matrix.shape[0] == 0:
                    self._embeddings_matrix = np.ascontiguousarray(
                        v.reshape(1, 512), dtype=np.float32
                    )
                    self._id_map = np.array([employee_id], dtype=np.int64)
                    self._pose_map = np.array([actual_pose], dtype="<U20")
                else:
                    self._embeddings_matrix = np.ascontiguousarray(
                        np.vstack([self._embeddings_matrix, v.reshape(1, 512)]),
                        dtype=np.float32,
                    )
                    self._id_map = np.append(self._id_map, employee_id)
                    self._pose_map = np.append(self._pose_map, actual_pose)
                logger.info(
                    "Thêm mới vector [%s] nhân viên ID: %d vào Gallery RAM",
                    actual_pose,
                    employee_id,
                )

            self._recent_revocations.pop(employee_id, None)
            if metadata is not None:
                self._metadata_registry[employee_id] = metadata
            elif employee_id not in self._metadata_registry:
                self._metadata_registry[employee_id] = {
                    "name": "",
                    "code": f"NV-{employee_id}",
                    "dept": "",
                }

            self._gallery_version += 1

    def add_or_update_employee(
        self,
        employee_id: int,
        templates: list[dict[str, Any]] | np.ndarray,
        metadata: dict[str, Any] | None = None,
    ) -> None:
        """Nạp nóng toàn bộ bộ mẫu đa tư thế hoặc vector đơn cho nhân viên.

        Args:
            employee_id: Mã định danh nhân viên.
            templates: Danh sách mẫu [{"poseType": ..., "vector512": ...}] hoặc vector NumPy đơn.
            metadata: Thông tin hồ sơ đệm.
        """
        if isinstance(templates, (list, tuple)):
            if len(templates) == 0:
                raise ValueError("Vector không đúng định dạng 512D")

            if isinstance(templates[0], dict):
                # Tiền kiểm tra và chuẩn hóa toàn bộ templates trước khi thay đổi trạng thái RAM
                new_vecs: list[np.ndarray] = []
                new_ids: list[int] = []
                new_poses: list[str] = []
                for tmpl in templates:
                    if not isinstance(tmpl, dict):
                        continue
                    norm_vec = self._normalize_vector(self._extract_vector(tmpl))
                    if norm_vec is None:
                        continue
                    p_type = self._extract_pose_type(tmpl)
                    new_vecs.append(norm_vec)
                    new_ids.append(employee_id)
                    new_poses.append(p_type)

                if not new_vecs:
                    raise ValueError("Vector không đúng định dạng 512D")

                with self._lock:
                    old_idx = np.where(self._id_map == employee_id)[0]
                    self._check_user_and_template_capacity_locked(
                        employee_id, len(old_idx), len(new_vecs)
                    )
                    # Xóa sạch các mẫu cũ của nhân viên này CHỈ KHI đã xác thực có mẫu mới hợp lệ
                    if len(old_idx) > 0:
                        self._embeddings_matrix = np.ascontiguousarray(
                            np.delete(self._embeddings_matrix, old_idx, axis=0),
                            dtype=np.float32,
                        )
                        self._id_map = np.delete(self._id_map, old_idx)
                        self._pose_map = np.delete(self._pose_map, old_idx)

                    if self._embeddings_matrix.shape[0] == 0:
                        self._embeddings_matrix = np.ascontiguousarray(
                            np.vstack(new_vecs), dtype=np.float32
                        )
                        self._id_map = np.array(new_ids, dtype=np.int64)
                        self._pose_map = np.array(new_poses, dtype="<U20")
                    else:
                        self._embeddings_matrix = np.ascontiguousarray(
                            np.vstack([self._embeddings_matrix, np.vstack(new_vecs)]),
                            dtype=np.float32,
                        )
                        self._id_map = np.concatenate(
                            [self._id_map, np.array(new_ids, dtype=np.int64)]
                        )
                        self._pose_map = np.concatenate(
                            [self._pose_map, np.array(new_poses, dtype="<U20")]
                        )

                    self._recent_revocations.pop(employee_id, None)
                    if metadata is not None:
                        self._metadata_registry[employee_id] = metadata
                    elif employee_id not in self._metadata_registry:
                        self._metadata_registry[employee_id] = {
                            "name": "",
                            "code": f"NV-{employee_id}",
                            "dept": "",
                        }

                    self._gallery_version += 1
                    logger.info(
                        "Đã nạp nóng bộ đa mẫu (%d templates) cho nhân viên ID: %d [version=%d]",
                        len(new_vecs),
                        employee_id,
                        self._gallery_version,
                    )
                return

        self.add_or_update(employee_id, vector=templates, metadata=metadata)

    def remove(self, employee_id: int) -> bool:
        """Xóa toàn bộ các mẫu (mọi tư thế) của nhân sự khỏi bộ đệm RAM.

        Args:
            employee_id: Mã định danh nhân viên cần xóa.

        Returns:
            bool: True nếu tìm thấy và xóa thành công, False nếu không tồn tại.
        """
        with self._lock:
            idx = np.where(self._id_map == employee_id)[0]
            had_metadata = employee_id in self._metadata_registry
            if len(idx) == 0 and not had_metadata:
                return False

            if len(idx) > 0:
                self._embeddings_matrix = np.ascontiguousarray(
                    np.delete(self._embeddings_matrix, idx, axis=0),
                    dtype=np.float32,
                )
                self._id_map = np.delete(self._id_map, idx)
                self._pose_map = np.delete(self._pose_map, idx)

            self._revocation_seq += 1
            self._recent_revocations[employee_id] = self._revocation_seq
            self._metadata_registry.pop(employee_id, None)
            self._gallery_version += 1
            logger.info(
                "Đã xóa %d templates của nhân viên ID: %d khỏi Gallery RAM (version=%d)",
                len(idx),
                employee_id,
                self._gallery_version,
            )
            return True

    def remove_employee(self, employee_id: int) -> bool:
        """Bí danh tương thích cho remove."""
        return self.remove(employee_id)

    def get_metadata(self, employee_id: int) -> dict[str, Any] | None:
        """Tra cứu thông tin nhân sự nhanh từ hashmap metadata_registry."""
        with self._lock:
            return self._metadata_registry.get(employee_id)

    def get_count(self) -> int:
        """Lấy tổng số lượng nhân viên duy nhất hiện có trong bộ nhớ RAM."""
        with self._lock:
            if self._metadata_registry:
                return len(self._metadata_registry)
            return len(np.unique(self._id_map)) if len(self._id_map) > 0 else 0

    def get_template_count(self) -> int:
        """Lấy tổng số lượng template vector hiện có trong bộ nhớ RAM."""
        with self._lock:
            return len(self._id_map)

    def get_all_ids(self) -> list[int]:
        """Lấy danh sách tất cả employee_id duy nhất trong danh mục."""
        with self._lock:
            if self._metadata_registry:
                return [int(x) for x in self._metadata_registry.keys()]
            return [int(x) for x in np.unique(self._id_map)]

    def apply_watermark_event(
        self,
        event_watermark: int | dict[str, Any],
        action: str | None = None,
        user_id: int | None = None,
        site_id: int | None = None,
        templates: list[dict[str, Any]] | None = None,
        metadata: dict[str, Any] | None = None,
        event_payload: dict[str, Any] | None = None,
    ) -> WatermarkEventResult:
        """Áp dụng sự kiện đồng bộ gia tăng với kiểm tra monotonic watermark (ADR-0004).

        - Bỏ qua các sự kiện có `event_watermark <= last_watermark` (stale/duplicate).
        - Phát hiện hụt chuỗi `event_watermark > last_watermark + 1` -> `resync_needed=True`.
        - Hỗ trợ v2 `templates[].{userId, poseType, vector}` và bí danh cũ `employeeId`/`vector512`.
        """
        payload: dict[str, Any] = {}
        if isinstance(event_watermark, dict):
            payload = event_watermark
            ew = int(payload["watermark"])
        else:
            ew = int(event_watermark)
            if isinstance(event_payload, dict):
                payload = event_payload

        resolved_action = str(action or payload.get("action") or "").upper()
        resolved_site = site_id if site_id is not None else payload.get("siteId")
        resolved_uid = (
            user_id if user_id is not None else self._extract_user_id(payload) if payload else None
        )
        resolved_templates = templates if templates is not None else payload.get("templates")
        if resolved_uid is None and isinstance(resolved_templates, list):
            for tmpl in resolved_templates:
                if isinstance(tmpl, dict):
                    resolved_uid = self._extract_user_id(tmpl)
                    if resolved_uid is not None:
                        break
        resolved_meta = metadata
        if resolved_meta is None and payload:
            name = payload.get("fullName") or payload.get("name", "")
            code = payload.get("employeeCode") or payload.get("code", "")
            if name or code:
                resolved_meta = {
                    "name": name,
                    "code": code or (f"NV-{resolved_uid}" if resolved_uid is not None else ""),
                    "dept": payload.get("dept") or payload.get("department", ""),
                }

        with self._lock:
            if (
                self.site_id is not None
                and resolved_site is not None
                and int(resolved_site) != self.site_id
            ):
                logger.warning(
                    "Từ chối sự kiện watermark=%d sai cơ sở: expected site_id=%d, got %s",
                    ew,
                    self.site_id,
                    resolved_site,
                )
                return WatermarkEventResult(
                    applied=False,
                    ignored=True,
                    resync_needed=False,
                    watermark=self._last_watermark,
                    action=resolved_action,
                    reason="SITE_MISMATCH",
                )

            if ew <= self._last_watermark:
                return WatermarkEventResult(
                    applied=False,
                    ignored=True,
                    resync_needed=False,
                    watermark=self._last_watermark,
                    action=resolved_action,
                    reason="STALE_WATERMARK",
                )

            gap_detected = ew > (self._last_watermark + 1)
            if gap_detected:
                self._resync_required = True
                logger.warning(
                    "Phát hiện hụt chuỗi watermark: last=%d -> event=%d (yêu cầu resync toàn phần)",
                    self._last_watermark,
                    ew,
                )

        applied = False
        if resolved_action == "UPSERT_VECTOR" and resolved_uid is not None:
            if resolved_templates and isinstance(resolved_templates, list):
                self.add_or_update_employee(
                    int(resolved_uid), resolved_templates, metadata=resolved_meta
                )
                applied = True
            elif payload and self._extract_vector(payload) is not None:
                self.add_or_update(
                    int(resolved_uid),
                    vector=self._extract_vector(payload),
                    pose_type=self._extract_pose_type(payload),
                    metadata=resolved_meta,
                )
                applied = True
        elif resolved_action == "DELETE_VECTOR" and resolved_uid is not None:
            self.remove(int(resolved_uid))
            applied = True
        elif resolved_action in ("PIN_VERIFIER_INVALIDATED", "PIN_VERIFIER_SYNC_REQUIRED"):
            applied = True

        with self._lock:
            self._last_watermark = max(self._last_watermark, ew)
            return WatermarkEventResult(
                applied=applied,
                ignored=False,
                resync_needed=gap_detected,
                watermark=self._last_watermark,
                action=resolved_action,
                reason="WATERMARK_GAP" if gap_detected else "",
            )

    def mark_synced(
        self,
        sync_utc_epoch: float | None = None,
        watermark: int | None = None,
    ) -> None:
        """Làm mới mốc đồng bộ và mở khóa trạng thái hết hạn/tua ngược đồng hồ sau khi resync."""
        now = float(sync_utc_epoch) if sync_utc_epoch is not None else float(self._clock())
        with self._lock:
            self._last_sync_utc_epoch = now
            self._last_seen_utc_epoch = (
                max(self._last_seen_utc_epoch, now)
                if self._last_seen_utc_epoch is not None
                else now
            )
            self._clock_rollback_detected = False
            self._cache_expired = False
            self._resync_required = False
            if watermark is not None:
                self._last_watermark = max(self._last_watermark, int(watermark))

    def is_cache_expired(
        self,
        now_epoch: float | None = None,
        is_online: bool = False,
        rollback_tolerance_seconds: float = 60.0,
    ) -> bool:
        """Kiểm tra Offline Cache TTL và chống tua ngược đồng hồ OS/BIOS (ADR-0002).

        - Nếu `now_epoch < last_seen_utc_epoch - 60s`: phát hiện clock rollback -> khóa cache.
        - Nếu `not is_online` và `(now_epoch - last_sync_utc_epoch) > offline_cache_ttl_hours * 3600`:
          bộ đệm quá hạn TTL -> trả về True.
        """
        now = float(now_epoch) if now_epoch is not None else float(self._clock())
        with self._lock:
            if self._last_seen_utc_epoch is not None and now < (
                self._last_seen_utc_epoch - rollback_tolerance_seconds
            ):
                self._clock_rollback_detected = True
                self._cache_expired = True
                logger.error(
                    "Phát hiện tua ngược đồng hồ UTC: now=%.1f < last_seen=%.1f (ngưỡng %.1fs)",
                    now,
                    self._last_seen_utc_epoch,
                    rollback_tolerance_seconds,
                )
                return True

            self._last_seen_utc_epoch = (
                max(self._last_seen_utc_epoch, now)
                if self._last_seen_utc_epoch is not None
                else now
            )

            if self._cache_expired:
                return True

            if not is_online and self._last_sync_utc_epoch is not None:
                ttl_seconds = float(self.offline_cache_ttl_hours) * 3600.0
                if (now - self._last_sync_utc_epoch) > ttl_seconds:
                    self._cache_expired = True
                    return True

            return False

    def wipe_on_ttl_expiry(self) -> int:
        """Xóa sạch toàn bộ vector RAM Gallery khi quá hạn Offline Cache TTL hoặc clock rollback.

        Returns:
            int: Số lượng template đã xóa khỏi RAM.
        """
        with self._lock:
            wiped_templates = len(self._id_map)
            self._embeddings_matrix = np.empty((0, 512), dtype=np.float32)
            self._id_map = np.empty((0,), dtype=np.int64)
            self._pose_map = np.empty((0,), dtype="<U20")
            self._metadata_registry.clear()
            self._last_matched_pose = None
            self._cache_expired = True
            self._resync_required = True
            self._gallery_version += 1
            logger.warning(
                "Đã xóa sạch RAM Gallery (%d templates) do OFFLINE_CACHE_EXPIRED / clock rollback.",
                wiped_templates,
            )
            return wiped_templates
