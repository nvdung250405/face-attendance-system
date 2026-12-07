"""Module quản lý hàng đợi ngoại tuyến SQLite chế độ Write-Ahead Logging (WAL).

Tài liệu tham chiếu:
- DATA-KSK-001: offline_punches entity & lifecycle (docs/service-docs/kiosk-app/data/data-specs.md)
- DATA DESIGN: DDL & PRAGMA configuration (docs/service-docs/kiosk-app/data/data-design.md)
- DATA BUILD PLAN: DBL-KSK-001 & DBL-KSK-002 (docs/service-docs/kiosk-app/data/data-build-plan.md)
- Cam kết: Bảo toàn dữ liệu RPO = 0 khi ngắt mạng đột ngột hoặc cúp nguồn.
"""

import sqlite3
import threading
import uuid
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

from config.logger import get_logger
from config.settings import settings

logger = get_logger("sqlite_manager")


class SQLiteQueueManager:
    """Quản lý hàng đợi giao dịch điểm danh ngoại tuyến trên SQLite chế độ WAL an toàn."""

    def __init__(self, db_path: Path | None = None, timeout: float = 5.0) -> None:
        """Khởi tạo SQLiteQueueManager.

        Args:
            db_path: Đường dẫn tệp database SQLite (mặc định từ settings: kiosk_local.db).
            timeout: Thời gian chờ tối đa (giây) khi tranh chấp khóa ghi SQLite (mặc định 5.0s).
        """
        self.db_path: Path = db_path or settings.db_path
        self.timeout: float = timeout
        self._lock = threading.Lock()
        self._clock_drift_offset: float = 0.0

        self._init_db()

    @property
    def clock_drift_offset(self) -> float:
        """Độ lệch đồng hồ mới nhất (giây) được ghi nhận từ backend."""
        return self._clock_drift_offset

    def set_clock_drift_offset(self, offset: float) -> None:
        """Cập nhật độ lệch đồng hồ mới nhất để lưu kèm khi enqueue_punch."""
        self._clock_drift_offset = float(offset)

    def _get_connection(self) -> sqlite3.Connection:
        """Mở kết nối SQLite mới kèm cấu hình WAL, PRAGMA tối ưu và Row factory."""
        conn = sqlite3.connect(
            str(self.db_path),
            timeout=self.timeout,
            check_same_thread=False,
        )
        conn.row_factory = sqlite3.Row
        # Kích hoạt các chỉ thị PRAGMA tối ưu hóa I/O biên trên mỗi kết nối (synchronous=FULL đảm bảo RPO=0)
        conn.execute("PRAGMA journal_mode = WAL;")
        conn.execute("PRAGMA synchronous = FULL;")
        conn.execute(f"PRAGMA busy_timeout = {int(self.timeout * 1000)};")
        conn.execute("PRAGMA cache_size = -64000;")
        conn.execute("PRAGMA temp_store = MEMORY;")
        return conn

    def _init_db(self) -> None:
        """Khởi tạo cấu trúc bảng dữ liệu, chỉ mục và áp dụng PRAGMA theo chuẩn Data Design."""
        self.db_path.parent.mkdir(parents=True, exist_ok=True)

        with self._lock:
            conn = self._get_connection()
            try:
                cursor = conn.cursor()
                cursor.execute("PRAGMA journal_mode;")
                journal_mode = cursor.fetchone()[0]

                # DDL Tạo bảng hàng đợi điểm danh ngoại tuyến theo chuẩn DATA-KSK-001 & ADR-0002
                cursor.execute("""
                    CREATE TABLE IF NOT EXISTS offline_punches (
                        id INTEGER PRIMARY KEY AUTOINCREMENT,
                        local_record_id TEXT,
                        employee_id INTEGER NOT NULL,
                        punch_timestamp TEXT NOT NULL,
                        punch_type TEXT NOT NULL DEFAULT 'CHECK_IN',
                        verification_method TEXT NOT NULL DEFAULT 'VERIFICATION_FACE',
                        capture_source TEXT NOT NULL DEFAULT 'KIOSK_FACE',
                        confidence_score REAL,
                        kiosk_id TEXT NOT NULL,
                        site_timezone TEXT NOT NULL DEFAULT 'Asia/Ho_Chi_Minh',
                        offline_pin_verified INTEGER NOT NULL DEFAULT 0,
                        verifier_pin_updated_at TEXT,
                        is_synced INTEGER NOT NULL DEFAULT 0,
                        sync_status TEXT NOT NULL DEFAULT 'PENDING',
                        error_reason TEXT,
                        idempotency_key TEXT,
                        retry_count INTEGER NOT NULL DEFAULT 0,
                        created_at TEXT NOT NULL DEFAULT (datetime('now')),
                        clock_drift_offset REAL NOT NULL DEFAULT 0.0,
                        clock_skew_ms INTEGER NOT NULL DEFAULT 0
                    );
                """)

                # Di trú schema an toàn bằng ALTER TABLE (tuyệt đối không DROP TABLE làm mất dữ liệu)
                self._migrate_offline_punches_schema(cursor)

                # Chỉ mục tối ưu hóa cho truy vấn quét các bản ghi chưa đồng bộ
                cursor.execute("""
                    CREATE INDEX IF NOT EXISTS idx_offline_sync
                    ON offline_punches(is_synced, id);
                """)
                cursor.execute("""
                    CREATE INDEX IF NOT EXISTS idx_offline_sync_status
                    ON offline_punches(sync_status, id);
                """)
                cursor.execute("""
                    CREATE INDEX IF NOT EXISTS idx_offline_local_record_id
                    ON offline_punches(local_record_id);
                """)

                # Chỉ mục phục vụ thống kê lượt chấm trong ngày tại trạm
                cursor.execute("""
                    CREATE INDEX IF NOT EXISTS idx_offline_timestamp
                    ON offline_punches(punch_timestamp DESC);
                """)

                # Bảng lưu bộ xác thực PIN ngoại tuyến gắn thiết bị (ADR-0005)
                cursor.execute("""
                    CREATE TABLE IF NOT EXISTS pin_verifiers (
                        user_id INTEGER PRIMARY KEY,
                        employee_code TEXT,
                        full_name TEXT,
                        user_pin_salt TEXT NOT NULL,
                        kiosk_verifier TEXT NOT NULL,
                        verifier_pin_updated_at TEXT NOT NULL,
                        pin_locked_until TEXT,
                        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
                    );
                """)
                cursor.execute("""
                    CREATE INDEX IF NOT EXISTS idx_pin_verifiers_employee_code
                    ON pin_verifiers(employee_code);
                """)

                # Bảng lưu metadata vận hành biên (ADR-0002)
                cursor.execute("""
                    CREATE TABLE IF NOT EXISTS kiosk_metadata (
                        key TEXT PRIMARY KEY,
                        value TEXT,
                        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
                    );
                """)

                # Bảng lưu trạng thái khóa PIN chống brute-force theo từng user_key (ADR-0005)
                self._init_or_migrate_pin_lockout_state(cursor)

                conn.commit()
                logger.info(
                    "SQLiteQueueManager sẵn sàng tại %s [journal_mode=%s, timeout=%.1fs]",
                    self.db_path.name,
                    journal_mode,
                    self.timeout,
                )
            except Exception as exc:
                logger.error("Lỗi khởi tạo SQLite DB tại %s: %s", self.db_path, exc)
                raise
            finally:
                conn.close()

    def _init_or_migrate_pin_lockout_state(self, cursor: sqlite3.Cursor) -> None:
        """Khởi tạo hoặc di trú bảng pin_lockout_state sang khóa theo từng user_key (ADR-0005)."""
        cursor.execute("PRAGMA table_info(pin_lockout_state);")
        cols = {row[1] for row in cursor.fetchall()}
        if not cols:
            cursor.execute("""
                CREATE TABLE IF NOT EXISTS pin_lockout_state (
                    user_key TEXT PRIMARY KEY,
                    failed_attempts INTEGER NOT NULL DEFAULT 0,
                    lockout_until_timestamp REAL,
                    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
                );
            """)
            return

        if "user_key" not in cols:
            logger.info("Di trú schema pin_lockout_state sang per-user (user_key TEXT PRIMARY KEY)")
            cursor.execute("""
                CREATE TABLE pin_lockout_state_new (
                    user_key TEXT PRIMARY KEY,
                    failed_attempts INTEGER NOT NULL DEFAULT 0,
                    lockout_until_timestamp REAL,
                    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
                );
            """)
            cursor.execute("""
                INSERT INTO pin_lockout_state_new (
                    user_key, failed_attempts, lockout_until_timestamp, updated_at
                )
                SELECT
                    CASE WHEN id = 1 THEN '__GLOBAL__' ELSE CAST(id AS TEXT) END,
                    failed_attempts,
                    lockout_until_timestamp,
                    updated_at
                FROM pin_lockout_state;
            """)
            cursor.execute("DROP TABLE pin_lockout_state;")
            cursor.execute("ALTER TABLE pin_lockout_state_new RENAME TO pin_lockout_state;")

    def _migrate_offline_punches_schema(self, cursor: sqlite3.Cursor) -> None:
        """Di trú an toàn các cột còn thiếu trên bảng offline_punches bằng ALTER TABLE."""
        cursor.execute("PRAGMA table_info(offline_punches);")
        existing_cols = {row[1] for row in cursor.fetchall()}
        if not existing_cols:
            return

        migrations: list[tuple[str, str]] = [
            ("local_record_id", "TEXT"),
            ("punch_timestamp", "TEXT NOT NULL DEFAULT ''"),
            ("punch_type", "TEXT NOT NULL DEFAULT 'CHECK_IN'"),
            ("verification_method", "TEXT NOT NULL DEFAULT 'VERIFICATION_FACE'"),
            ("capture_source", "TEXT NOT NULL DEFAULT 'KIOSK_FACE'"),
            ("confidence_score", "REAL"),
            ("kiosk_id", "TEXT NOT NULL DEFAULT ''"),
            ("site_timezone", "TEXT NOT NULL DEFAULT 'Asia/Ho_Chi_Minh'"),
            ("offline_pin_verified", "INTEGER NOT NULL DEFAULT 0"),
            ("verifier_pin_updated_at", "TEXT"),
            ("is_synced", "INTEGER NOT NULL DEFAULT 0"),
            ("sync_status", "TEXT NOT NULL DEFAULT 'PENDING'"),
            ("error_reason", "TEXT"),
            ("idempotency_key", "TEXT"),
            ("retry_count", "INTEGER NOT NULL DEFAULT 0"),
            ("created_at", "TEXT NOT NULL DEFAULT ''"),
            ("clock_drift_offset", "REAL NOT NULL DEFAULT 0.0"),
            ("clock_skew_ms", "INTEGER NOT NULL DEFAULT 0"),
        ]
        for col_name, col_def in migrations:
            if col_name not in existing_cols:
                logger.info("Di trú schema offline_punches: thêm cột %s", col_name)
                cursor.execute(f"ALTER TABLE offline_punches ADD COLUMN {col_name} {col_def};")

        if "punch_time" in existing_cols:
            cursor.execute(
                "UPDATE offline_punches SET punch_timestamp = punch_time "
                "WHERE punch_timestamp = '' AND punch_time IS NOT NULL;"
            )
        if "synced_status" in existing_cols:
            cursor.execute(
                "UPDATE offline_punches SET is_synced = synced_status "
                "WHERE is_synced = 0 AND synced_status IS NOT NULL;"
            )
        cursor.execute(
            "UPDATE offline_punches SET created_at = datetime('now') WHERE created_at = '';"
        )
        cursor.execute(
            "UPDATE offline_punches SET local_record_id = CAST(id AS TEXT) "
            "WHERE local_record_id IS NULL OR local_record_id = '';"
        )
        cursor.execute(
            "UPDATE offline_punches SET capture_source = 'KIOSK_PIN' "
            "WHERE verification_method = 'VERIFICATION_PIN' AND capture_source = 'KIOSK_FACE';"
        )
        cursor.execute(
            "UPDATE offline_punches "
            "SET clock_skew_ms = CAST(ROUND(clock_drift_offset * 1000.0) AS INTEGER) "
            "WHERE clock_skew_ms = 0 AND clock_drift_offset != 0.0;"
        )
        cursor.execute(
            "UPDATE offline_punches SET sync_status = CASE "
            "WHEN is_synced = 1 THEN 'SYNCED' "
            "WHEN is_synced = -1 THEN 'FAILED_DLQ' "
            "ELSE 'PENDING' END "
            "WHERE sync_status = 'PENDING' AND is_synced != 0;"
        )
        cursor.execute(
            "SELECT id FROM offline_punches WHERE idempotency_key IS NULL OR idempotency_key = '';"
        )
        for row in cursor.fetchall():
            cursor.execute(
                "UPDATE offline_punches SET idempotency_key = ? WHERE id = ?;",
                (str(uuid.uuid4()), row[0]),
            )

    def get_last_punch_type(self, employee_id: int) -> str | None:
        """Lấy loại điểm danh gần nhất của nhân viên trong ngày local hoặc cửa sổ ca làm việc (16h).

        Loại trừ các bản ghi đã bị từ chối vĩnh viễn (`FAILED_DLQ`).

        Args:
            employee_id: Mã định danh nhân viên.

        Returns:
            str | None: 'CHECK_IN', 'CHECK_OUT' hoặc None nếu chưa điểm danh trong ca/ngày.
        """
        sql = """
            SELECT punch_type, punch_timestamp
            FROM offline_punches
            WHERE employee_id = ? AND sync_status != 'FAILED_DLQ'
            ORDER BY id DESC
            LIMIT 10
        """
        with self._lock:
            conn = self._get_connection()
            try:
                cursor = conn.cursor()
                cursor.execute(sql, (employee_id,))
                rows = cursor.fetchall()
            finally:
                conn.close()

        now_local = datetime.now().astimezone()
        shift_window = timedelta(hours=16)
        for row in rows:
            raw_ts = str(row["punch_timestamp"] or "").strip()
            if not raw_ts:
                continue
            try:
                dt = datetime.fromisoformat(raw_ts.replace("Z", "+00:00"))
            except ValueError:
                continue
            if dt.tzinfo is None:
                dt = dt.replace(tzinfo=UTC)
            local_dt = dt.astimezone()
            elapsed = now_local - local_dt
            if local_dt.date() == now_local.date() or (timedelta(0) <= elapsed <= shift_window):
                return str(row["punch_type"])
        return None

    def enqueue_punch(
        self,
        employee_id: int,
        punch_type: str = "AUTO",
        verification_method: str = "VERIFICATION_FACE",
        confidence_score: float | None = None,
        kiosk_id: str | None = None,
        punch_timestamp: str | None = None,
        clock_drift_offset: float | None = None,
        idempotency_key: str | None = None,
        # Tương thích ngược với các caller cũ:
        similarity_score: float | None = None,
        punch_time: str | None = None,
        liveness_score: float | None = None,
        punch_id: str | None = None,
        # Các trường chuẩn hóa v1.0 (ADR-0002, ADR-0005, openapi.yaml):
        local_record_id: str | None = None,
        capture_source: str | None = None,
        site_timezone: str | None = None,
        offline_pin_verified: bool = False,
        verifier_pin_updated_at: str | None = None,
        clock_skew_ms: int | None = None,
    ) -> int:
        """Thêm một lượt điểm danh vào hàng đợi ngoại tuyến với giao dịch commit an toàn.

        Tuân thủ DBL-KSK-002: Ghi đệm giao dịch ngoại tuyến < 5ms.

        Args:
            employee_id: Mã định danh số của nhân viên trong CSDL trung tâm.
            punch_type: Loại điểm danh ('CHECK_IN', 'CHECK_OUT' hoặc 'AUTO' để tự đảo trạng thái).
            verification_method: Phương thức xác thực ('VERIFICATION_FACE' hoặc 'VERIFICATION_PIN').
            confidence_score: Điểm số tương đồng Cosine Similarity (0.0 - 1.0).
            kiosk_id: Mã định danh của trạm Kiosk thực hiện.
            punch_timestamp: Mốc thời gian ISO-8601 tại thời điểm quét.

        Returns:
            int: Khóa chính `id` của bản ghi đã lưu vào CSDL cục bộ.
        """
        # Tự động xác định CHECK_IN hay CHECK_OUT dựa trên lượt điểm danh trước đó trong ngày
        if punch_type in ("AUTO", None, ""):
            last_type = self.get_last_punch_type(employee_id)
            punch_type = "CHECK_OUT" if last_type == "CHECK_IN" else "CHECK_IN"
        elif punch_type in ("FACE", "PIN"):
            verification_method = (
                "VERIFICATION_FACE" if punch_type == "FACE" else "VERIFICATION_PIN"
            )
            last_type = self.get_last_punch_type(employee_id)
            punch_type = "CHECK_OUT" if last_type == "CHECK_IN" else "CHECK_IN"

        if capture_source is not None and capture_source.strip():
            resolved_capture_source = capture_source.strip()
            if resolved_capture_source == "KIOSK_PIN":
                verification_method = "VERIFICATION_PIN"
            elif resolved_capture_source == "KIOSK_FACE" and verification_method not in (
                "VERIFICATION_PIN",
                "KIOSK_PIN",
                "PIN",
            ):
                verification_method = "VERIFICATION_FACE"
        else:
            resolved_capture_source = (
                "KIOSK_PIN"
                if verification_method in ("VERIFICATION_PIN", "KIOSK_PIN", "PIN")
                else "KIOSK_FACE"
            )

        p_time = punch_timestamp or punch_time or datetime.now(UTC).isoformat()
        score = confidence_score if confidence_score is not None else similarity_score
        k_id = kiosk_id or settings.kiosk_id
        resolved_tz = (site_timezone or "").strip() or "Asia/Ho_Chi_Minh"
        pin_verified_int = 1 if offline_pin_verified else 0

        if clock_skew_ms is not None:
            skew_ms = int(clock_skew_ms)
            drift = (
                float(clock_drift_offset)
                if clock_drift_offset is not None
                else float(skew_ms) / 1000.0
            )
        else:
            drift = (
                float(clock_drift_offset)
                if clock_drift_offset is not None
                else float(self._clock_drift_offset)
            )
            skew_ms = int(round(drift * 1000.0))

        idem_key = idempotency_key or punch_id or str(uuid.uuid4())
        explicit_local_id = (local_record_id or "").strip() or None

        sql = """
            INSERT INTO offline_punches (
                local_record_id, employee_id, punch_timestamp, punch_type,
                verification_method, capture_source, confidence_score, kiosk_id,
                site_timezone, offline_pin_verified, verifier_pin_updated_at,
                is_synced, sync_status, error_reason, idempotency_key,
                retry_count, clock_drift_offset, clock_skew_ms
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 'PENDING', NULL, ?, 0, ?, ?)
        """

        with self._lock:
            conn = self._get_connection()
            try:
                cursor = conn.cursor()
                cursor.execute(
                    sql,
                    (
                        explicit_local_id,
                        employee_id,
                        p_time,
                        punch_type,
                        verification_method,
                        resolved_capture_source,
                        score,
                        k_id,
                        resolved_tz,
                        pin_verified_int,
                        verifier_pin_updated_at,
                        idem_key,
                        drift,
                        skew_ms,
                    ),
                )
                local_id = int(cursor.lastrowid)
                if explicit_local_id is None:
                    cursor.execute(
                        "UPDATE offline_punches SET local_record_id = ? WHERE id = ?;",
                        (str(local_id), local_id),
                    )
                conn.commit()
                logger.info(
                    "Đã lưu hàng đợi ngoại tuyến: id=%d, emp_id=%d, type=%s, source=%s",
                    local_id,
                    employee_id,
                    punch_type,
                    resolved_capture_source,
                )
                return local_id
            except Exception as exc:
                conn.rollback()
                logger.error("Lỗi khi ghi hàng đợi ngoại tuyến emp_id=%d: %s", employee_id, exc)
                raise
            finally:
                conn.close()

    def get_unsynced_punches(self, limit: int = 50) -> list[dict[str, Any]]:
        """Lấy danh sách các bản ghi chưa đồng bộ theo thứ tự phát sinh (FIFO).

        Args:
            limit: Số lượng bản ghi tối đa trong một lô (mặc định 50 bản ghi).

        Returns:
            list[dict[str, Any]]: Danh sách các bản ghi điểm danh chờ gửi lên máy chủ.
        """
        sql = """
            SELECT id, local_record_id, employee_id, punch_timestamp, punch_type,
                   verification_method, capture_source, confidence_score, kiosk_id,
                   site_timezone, offline_pin_verified, verifier_pin_updated_at,
                   is_synced, sync_status, error_reason, idempotency_key,
                   retry_count, created_at, clock_drift_offset, clock_skew_ms
            FROM offline_punches
            WHERE sync_status = 'PENDING' AND is_synced = 0
            ORDER BY id ASC
            LIMIT ?
        """
        with self._lock:
            conn = self._get_connection()
            try:
                cursor = conn.cursor()
                cursor.execute(sql, (limit,))
                rows = cursor.fetchall()
                results = []
                for row in rows:
                    item = dict(row)
                    item["local_record_id"] = item.get("local_record_id") or str(item["id"])
                    item["offline_pin_verified"] = bool(item.get("offline_pin_verified", 0))
                    # Giữ tương thích ngược với các trường cũ nếu caller cần
                    item["punch_id"] = item["local_record_id"]
                    item["punch_time"] = item["punch_timestamp"]
                    item["similarity_score"] = item["confidence_score"] or 0.0
                    item["synced_status"] = item["is_synced"]
                    results.append(item)
                return results
            finally:
                conn.close()

    def fetch_pending_batch(self, limit: int = 50) -> list[dict[str, Any]]:
        """Bí danh chuẩn hóa theo DBL-KSK-002 cho get_unsynced_punches."""
        return self.get_unsynced_punches(limit=limit)

    @staticmethod
    def _build_record_match_clause(local_ids: list[int | str]) -> tuple[str, list[Any]] | None:
        """Tạo mệnh đề WHERE khớp theo cả `id` số và `local_record_id` chuỗi."""
        str_ids = [str(i).strip() for i in local_ids if str(i).strip()]
        if not str_ids:
            return None
        int_ids = [int(s) for s in str_ids if s.isdigit()]
        if int_ids:
            int_ph = ",".join("?" for _ in int_ids)
            str_ph = ",".join("?" for _ in str_ids)
            return f"(id IN ({int_ph}) OR local_record_id IN ({str_ph}))", [*int_ids, *str_ids]
        str_ph = ",".join("?" for _ in str_ids)
        return f"local_record_id IN ({str_ph})", str_ids

    def mark_as_synced(self, local_ids: list[int | str]) -> int:
        """Đánh dấu các bản ghi đã được đồng bộ thành công lên máy chủ trung tâm.

        Args:
            local_ids: Danh sách các ID bản ghi (`id` hoặc `local_record_id`) đã nhận xác nhận 200 OK.

        Returns:
            int: Số lượng bản ghi được cập nhật trạng thái.
        """
        if not local_ids:
            return 0

        built = self._build_record_match_clause(local_ids)
        if built is None:
            return 0
        where_clause, params = built

        sql = f"""
            UPDATE offline_punches
            SET is_synced = 1,
                sync_status = 'SYNCED',
                error_reason = NULL
            WHERE {where_clause} AND sync_status = 'PENDING'
        """
        with self._lock:
            conn = self._get_connection()
            try:
                cursor = conn.cursor()
                cursor.execute(sql, params)
                updated_count = cursor.rowcount
                conn.commit()
                logger.info("Đã đánh dấu đồng bộ thành công %d bản ghi", updated_count)
                return updated_count
            except Exception as exc:
                conn.rollback()
                logger.error("Lỗi cập nhật is_synced: %s", exc)
                raise
            finally:
                conn.close()

    def mark_synced(self, local_ids: list[int | str]) -> int:
        """Bí danh chuẩn hóa theo DBL-KSK-002 cho mark_as_synced."""
        return self.mark_as_synced(local_ids)

    def mark_as_failed_dlq(
        self,
        local_ids: list[int | str],
        error_reason: str = "REJECTED_BY_BACKEND",
    ) -> int:
        """Chuyển các bản ghi bị backend từ chối vĩnh viễn sang hàng đợi lỗi (FAILED_DLQ)."""
        if not local_ids:
            return 0

        built = self._build_record_match_clause(local_ids)
        if built is None:
            return 0
        where_clause, match_params = built

        sql = f"""
            UPDATE offline_punches
            SET is_synced = -1,
                sync_status = 'FAILED_DLQ',
                error_reason = ?
            WHERE {where_clause} AND sync_status = 'PENDING'
        """
        with self._lock:
            conn = self._get_connection()
            try:
                cursor = conn.cursor()
                cursor.execute(sql, [error_reason, *match_params])
                updated_count = cursor.rowcount
                conn.commit()
                logger.warning(
                    "Đã chuyển %d bản ghi sang FAILED_DLQ (reason=%s)",
                    updated_count,
                    error_reason,
                )
                return updated_count
            except Exception as exc:
                conn.rollback()
                logger.error("Lỗi cập nhật FAILED_DLQ: %s", exc)
                raise
            finally:
                conn.close()

    mark_failed_dlq = mark_as_failed_dlq

    def resolve_dlq_records(self, resolved_local_ids: list[str | int]) -> int:
        """Hạ trạng thái các bản ghi `FAILED_DLQ` (hoặc `PENDING`) đã được Server giải tỏa sang `SYNCED`."""
        if not resolved_local_ids:
            return 0

        built = self._build_record_match_clause(resolved_local_ids)
        if built is None:
            return 0
        where_clause, match_params = built

        sql = f"""
            UPDATE offline_punches
            SET is_synced = 1,
                sync_status = 'SYNCED',
                error_reason = NULL
            WHERE {where_clause} AND sync_status IN ('FAILED_DLQ', 'PENDING')
        """
        with self._lock:
            conn = self._get_connection()
            try:
                cursor = conn.cursor()
                cursor.execute(sql, match_params)
                updated_count = cursor.rowcount
                conn.commit()
                if updated_count > 0:
                    logger.info("Đã giải tỏa %d bản ghi DLQ theo đồng bộ từ máy chủ", updated_count)
                return updated_count
            except Exception as exc:
                conn.rollback()
                logger.error("Lỗi giải tỏa DLQ records: %s", exc)
                raise
            finally:
                conn.close()

    def increment_retry_count(
        self,
        local_ids: list[int | str],
        error_reason: str | None = None,
    ) -> int:
        """Tăng bộ đếm retry_count cho các bản ghi PENDING gặp lỗi tạm thời (5xx/mạng)."""
        if not local_ids:
            return 0

        built = self._build_record_match_clause(local_ids)
        if built is None:
            return 0
        where_clause, match_params = built

        if error_reason is not None:
            sql = f"""
                UPDATE offline_punches
                SET retry_count = retry_count + 1,
                    error_reason = ?
                WHERE {where_clause} AND sync_status = 'PENDING'
            """
            params: list[Any] = [error_reason, *match_params]
        else:
            sql = f"""
                UPDATE offline_punches
                SET retry_count = retry_count + 1
                WHERE {where_clause} AND sync_status = 'PENDING'
            """
            params = list(match_params)

        with self._lock:
            conn = self._get_connection()
            try:
                cursor = conn.cursor()
                cursor.execute(sql, params)
                updated_count = cursor.rowcount
                conn.commit()
                return updated_count
            except Exception as exc:
                conn.rollback()
                logger.error("Lỗi tăng retry_count: %s", exc)
                raise
            finally:
                conn.close()

    def get_dlq_punches(self, limit: int = 50) -> list[dict[str, Any]]:
        """Lấy danh sách các bản ghi đang nằm trong hàng đợi lỗi FAILED_DLQ."""
        sql = """
            SELECT id, local_record_id, employee_id, punch_timestamp, punch_type,
                   verification_method, capture_source, confidence_score, kiosk_id,
                   site_timezone, offline_pin_verified, verifier_pin_updated_at,
                   is_synced, sync_status, error_reason, idempotency_key,
                   retry_count, created_at, clock_drift_offset, clock_skew_ms
            FROM offline_punches
            WHERE sync_status = 'FAILED_DLQ'
            ORDER BY id ASC
            LIMIT ?
        """
        with self._lock:
            conn = self._get_connection()
            try:
                cursor = conn.cursor()
                cursor.execute(sql, (limit,))
                results = []
                for row in cursor.fetchall():
                    item = dict(row)
                    item["local_record_id"] = item.get("local_record_id") or str(item["id"])
                    item["offline_pin_verified"] = bool(item.get("offline_pin_verified", 0))
                    results.append(item)
                return results
            finally:
                conn.close()

    def get_dlq_count(self) -> int:
        """Đếm tổng số bản ghi đang nằm trong hàng đợi lỗi FAILED_DLQ."""
        sql = "SELECT COUNT(*) FROM offline_punches WHERE sync_status = 'FAILED_DLQ'"
        with self._lock:
            conn = self._get_connection()
            try:
                cursor = conn.cursor()
                cursor.execute(sql)
                return int(cursor.fetchone()[0])
            finally:
                conn.close()

    def get_unsynced_count(self) -> int:
        """Đếm tổng số bản ghi chưa được đồng bộ trong CSDL cục bộ.

        Returns:
            int: Số lượng bản ghi chờ đồng bộ.
        """
        sql = "SELECT COUNT(*) FROM offline_punches WHERE sync_status = 'PENDING' AND is_synced = 0"
        with self._lock:
            conn = self._get_connection()
            try:
                cursor = conn.cursor()
                cursor.execute(sql)
                count = cursor.fetchone()[0]
                return int(count)
            finally:
                conn.close()

    def cleanup_synced_punches(self, retention_days: int = 20) -> int:
        """Xóa vĩnh viễn các bản ghi đã đồng bộ quá hạn lưu trữ quy định.

        Tuân thủ DATA-KSK-001 & Nghị định 356/2025/NĐ-CP: Lưu trữ tối đa 20 ngày phục vụ đối soát.

        Args:
            retention_days: Thời hạn lưu trữ tối đa (mặc định 20 ngày theo Nghị định 356/2025/NĐ-CP).

        Returns:
            int: Số lượng bản ghi đã được dọn dẹp.
        """
        # Tham số hóa thời hạn lưu trữ (không nội suy f-string vào SQL)
        sql = """
            DELETE FROM offline_punches
            WHERE sync_status = 'SYNCED'
              AND is_synced = 1
              AND created_at < datetime('now', ?)
        """
        with self._lock:
            conn = self._get_connection()
            try:
                cursor = conn.cursor()
                cursor.execute(sql, (f"-{retention_days} days",))
                deleted_count = cursor.rowcount
                conn.commit()
                if deleted_count > 0:
                    logger.info("Đã xóa vĩnh viễn %d bản ghi đã đồng bộ quá hạn", deleted_count)
                return deleted_count
            finally:
                conn.close()

    DEFAULT_LOCKOUT_USER_KEY = "__GLOBAL__"

    @staticmethod
    def _normalize_user_key(user_key: str | None) -> str:
        cleaned = (user_key or "").strip()
        return cleaned if cleaned else SQLiteQueueManager.DEFAULT_LOCKOUT_USER_KEY

    def get_lockout_state(self, user_key: str = "__GLOBAL__") -> tuple[int, float | None]:
        """Lấy trạng thái khóa PIN theo từng `user_key` từ SQLite."""
        key = self._normalize_user_key(user_key)
        sql = (
            "SELECT failed_attempts, lockout_until_timestamp "
            "FROM pin_lockout_state WHERE user_key = ?;"
        )
        with self._lock:
            conn = self._get_connection()
            try:
                cursor = conn.cursor()
                cursor.execute(sql, (key,))
                row = cursor.fetchone()
                if row:
                    failed = int(row["failed_attempts"])
                    lockout = (
                        float(row["lockout_until_timestamp"])
                        if row["lockout_until_timestamp"] is not None
                        else None
                    )
                    return failed, lockout
                return 0, None
            finally:
                conn.close()

    def save_lockout_state(
        self,
        failed_attempts: int,
        lockout_until_timestamp: float | None = None,
        user_key: str = "__GLOBAL__",
    ) -> None:
        """Lưu trạng thái khóa PIN theo từng `user_key` vào SQLite."""
        key = self._normalize_user_key(user_key)
        sql = """
            INSERT INTO pin_lockout_state (
                user_key, failed_attempts, lockout_until_timestamp, updated_at
            )
            VALUES (?, ?, ?, datetime('now'))
            ON CONFLICT(user_key) DO UPDATE SET
                failed_attempts = excluded.failed_attempts,
                lockout_until_timestamp = excluded.lockout_until_timestamp,
                updated_at = excluded.updated_at;
        """
        with self._lock:
            conn = self._get_connection()
            try:
                cursor = conn.cursor()
                cursor.execute(sql, (key, failed_attempts, lockout_until_timestamp))
                conn.commit()
            except Exception as exc:
                conn.rollback()
                logger.error("Lỗi khi lưu pin_lockout_state cho %s: %s", key, exc)
                raise
            finally:
                conn.close()

    def clear_lockout_state(self, user_key: str = "__GLOBAL__") -> None:
        """Reset trạng thái khóa PIN cho `user_key` về mặc định."""
        self.save_lockout_state(0, None, user_key=user_key)

    def get_pin_lockout_state(self, user_key: str = "__GLOBAL__") -> tuple[int, float | None]:
        """Lấy trạng thái khóa PIN từ SQLite (mặc định `__GLOBAL__` nếu không truyền `user_key`)."""
        return self.get_lockout_state(user_key=user_key)

    def save_pin_lockout_state(
        self,
        failed_attempts: int,
        lockout_until_timestamp: float | None = None,
        user_key: str = "__GLOBAL__",
    ) -> None:
        """Lưu trạng thái khóa PIN vào SQLite (tương thích ngược mặc định `__GLOBAL__`)."""
        self.save_lockout_state(
            failed_attempts=failed_attempts,
            lockout_until_timestamp=lockout_until_timestamp,
            user_key=user_key,
        )

    def clear_pin_lockout_state(self, user_key: str = "__GLOBAL__") -> None:
        """Reset trạng thái khóa PIN về mặc định (0 lần sai, không khóa)."""
        self.clear_lockout_state(user_key=user_key)

    # Bí danh tiện ích
    set_pin_lockout_state = save_pin_lockout_state
    reset_pin_lockout_state = clear_pin_lockout_state

    # ------------------------------------------------------------------
    # Device-Bound Offline PIN Verifiers (ADR-0005)
    # ------------------------------------------------------------------

    def upsert_pin_verifiers(
        self,
        verifiers: list[dict[str, Any]],
        replace_all: bool = False,
    ) -> int:
        """Lưu/cập nhật danh sách verifier PIN ngoại tuyến từ `GET /kiosk/pin-verifiers`."""
        normalized: list[tuple[int, str, str, str, str, str, str | None]] = []
        active_user_ids: list[int] = []
        for entry in verifiers:
            raw_uid = entry.get("user_id") if "user_id" in entry else entry.get("userId")
            if raw_uid is None:
                continue
            uid = int(raw_uid)
            emp_code = str(
                entry.get("employee_code")
                if "employee_code" in entry
                else (entry.get("employeeCode") or "")
            ).strip()
            full_name = str(
                entry.get("full_name") if "full_name" in entry else (entry.get("fullName") or "")
            ).strip()
            salt = str(
                entry.get("user_pin_salt")
                if "user_pin_salt" in entry
                else (entry.get("userPinSalt") or "")
            ).strip()
            k_verifier = str(
                entry.get("kiosk_verifier")
                if "kiosk_verifier" in entry
                else (entry.get("kioskVerifier") or "")
            ).strip()
            pin_updated_at = str(
                entry.get("verifier_pin_updated_at")
                if "verifier_pin_updated_at" in entry
                else (entry.get("verifierPinUpdatedAt") or "")
            ).strip()
            raw_locked_until = (
                entry.get("pin_locked_until")
                if "pin_locked_until" in entry
                else entry.get("pinLockedUntil")
            )
            locked_until = str(raw_locked_until).strip() if raw_locked_until else None

            if not salt or not k_verifier or not pin_updated_at:
                continue
            active_user_ids.append(uid)
            normalized.append(
                (uid, emp_code, full_name, salt, k_verifier, pin_updated_at, locked_until)
            )

        sql = """
            INSERT INTO pin_verifiers (
                user_id, employee_code, full_name, user_pin_salt,
                kiosk_verifier, verifier_pin_updated_at, pin_locked_until, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'))
            ON CONFLICT(user_id) DO UPDATE SET
                employee_code = excluded.employee_code,
                full_name = excluded.full_name,
                user_pin_salt = excluded.user_pin_salt,
                kiosk_verifier = excluded.kiosk_verifier,
                verifier_pin_updated_at = excluded.verifier_pin_updated_at,
                pin_locked_until = excluded.pin_locked_until,
                updated_at = excluded.updated_at;
        """
        with self._lock:
            conn = self._get_connection()
            try:
                cursor = conn.cursor()
                if replace_all:
                    if active_user_ids:
                        placeholders = ",".join("?" for _ in active_user_ids)
                        cursor.execute(
                            f"DELETE FROM pin_verifiers WHERE user_id NOT IN ({placeholders});",
                            active_user_ids,
                        )
                    else:
                        cursor.execute("DELETE FROM pin_verifiers;")
                if normalized:
                    cursor.executemany(sql, normalized)
                conn.commit()
                return len(normalized)
            except Exception as exc:
                conn.rollback()
                logger.error("Lỗi upsert pin_verifiers: %s", exc)
                raise
            finally:
                conn.close()

    def get_pin_verifier(self, employee_code_or_user_id: str | int) -> dict[str, Any] | None:
        """Truy xuất verifier PIN ngoại tuyến theo `employee_code` (không phân biệt hoa/thường) hoặc `user_id`."""
        with self._lock:
            conn = self._get_connection()
            try:
                cursor = conn.cursor()
                if isinstance(employee_code_or_user_id, int) and not isinstance(
                    employee_code_or_user_id, bool
                ):
                    cursor.execute(
                        "SELECT * FROM pin_verifiers WHERE user_id = ?;",
                        (employee_code_or_user_id,),
                    )
                    row = cursor.fetchone()
                    return dict(row) if row else None

                key = str(employee_code_or_user_id or "").strip()
                if not key:
                    return None
                cursor.execute(
                    "SELECT * FROM pin_verifiers WHERE LOWER(employee_code) = LOWER(?) LIMIT 1;",
                    (key,),
                )
                row = cursor.fetchone()
                if row is None and key.isdigit():
                    cursor.execute(
                        "SELECT * FROM pin_verifiers WHERE user_id = ?;",
                        (int(key),),
                    )
                    row = cursor.fetchone()
                return dict(row) if row else None
            finally:
                conn.close()

    def invalidate_pin_verifier(self, user_id: int) -> bool:
        """Xóa verifier PIN ngoại tuyến của một nhân viên (STOMP PIN_VERIFIER_INVALIDATED)."""
        with self._lock:
            conn = self._get_connection()
            try:
                cursor = conn.cursor()
                cursor.execute("DELETE FROM pin_verifiers WHERE user_id = ?;", (int(user_id),))
                deleted = cursor.rowcount > 0
                conn.commit()
                return deleted
            except Exception as exc:
                conn.rollback()
                logger.error("Lỗi invalidate_pin_verifier user_id=%s: %s", user_id, exc)
                raise
            finally:
                conn.close()

    def clear_pin_verifiers(self) -> int:
        """Xóa toàn bộ verifier PIN ngoại tuyến khỏi SQLite (khi hết TTL hoặc đổi khóa)."""
        with self._lock:
            conn = self._get_connection()
            try:
                cursor = conn.cursor()
                cursor.execute("DELETE FROM pin_verifiers;")
                deleted = cursor.rowcount
                conn.commit()
                return deleted
            except Exception as exc:
                conn.rollback()
                logger.error("Lỗi clear_pin_verifiers: %s", exc)
                raise
            finally:
                conn.close()

    # ------------------------------------------------------------------
    # Edge Metadata & Anti-Rollback UTC Clock Guard (ADR-0002)
    # ------------------------------------------------------------------

    def get_metadata(self, key: str, default: str | None = None) -> str | None:
        """Đọc giá trị metadata theo khóa từ bảng `kiosk_metadata`."""
        with self._lock:
            conn = self._get_connection()
            try:
                cursor = conn.cursor()
                cursor.execute("SELECT value FROM kiosk_metadata WHERE key = ?;", (key,))
                row = cursor.fetchone()
                if row is None or row["value"] is None:
                    return default
                return str(row["value"])
            finally:
                conn.close()

    def set_metadata(self, key: str, value: str | int | float | None) -> None:
        """Ghi/cập nhật giá trị metadata theo khóa vào bảng `kiosk_metadata`."""
        str_val = None if value is None else str(value)
        sql = """
            INSERT INTO kiosk_metadata (key, value, updated_at)
            VALUES (?, ?, datetime('now'))
            ON CONFLICT(key) DO UPDATE SET
                value = excluded.value,
                updated_at = excluded.updated_at;
        """
        with self._lock:
            conn = self._get_connection()
            try:
                cursor = conn.cursor()
                cursor.execute(sql, (key, str_val))
                conn.commit()
            except Exception as exc:
                conn.rollback()
                logger.error("Lỗi lưu kiosk_metadata[%s]: %s", key, exc)
                raise
            finally:
                conn.close()

    def get_site_id(self) -> int | None:
        raw = self.get_metadata("site_id")
        if raw is None or not raw.strip():
            return None
        return int(raw)

    def set_site_id(self, site_id: int | None) -> None:
        self.set_metadata("site_id", site_id)

    def get_watermark(self) -> int:
        raw = self.get_metadata("watermark")
        return int(raw) if raw is not None and raw.strip() else 0

    def set_watermark(self, watermark: int) -> None:
        self.set_metadata("watermark", int(watermark))

    def get_offline_cache_ttl_hours(self, default: int | None = None) -> int:
        raw = self.get_metadata("offline_cache_ttl_hours")
        if raw is not None and raw.strip():
            return int(raw)
        return default if default is not None else settings.offline_cache_ttl_hours

    def set_offline_cache_ttl_hours(self, hours: int) -> None:
        self.set_metadata("offline_cache_ttl_hours", int(hours))

    def get_last_sync_at(self) -> str | None:
        return self.get_metadata("last_sync_at")

    def set_last_sync_at(self, iso_timestamp: str | None) -> None:
        self.set_metadata("last_sync_at", iso_timestamp)

    def get_dlq_resolution_cursor(self) -> str | None:
        return self.get_metadata("dlq_resolution_cursor")

    def set_dlq_resolution_cursor(self, cursor_value: str | int | None) -> None:
        self.set_metadata("dlq_resolution_cursor", cursor_value)

    def get_last_seen_utc_epoch(self) -> float | None:
        raw = self.get_metadata("last_seen_utc_epoch")
        if raw is None or not raw.strip():
            return None
        return float(raw)

    def advance_last_seen_utc(
        self,
        now_epoch: float,
        rollback_tolerance_seconds: float = 60.0,
    ) -> bool:
        """Cập nhật đơn điệu `last_seen_utc_epoch` và phát hiện tua ngược đồng hồ OS/BIOS (ADR-0002).

        Returns:
            bool: `True` nếu đồng hồ hợp lệ (`now_epoch >= last_seen - 60s`), `False` nếu bị tua ngược.
        """
        now_val = float(now_epoch)
        with self._lock:
            conn = self._get_connection()
            try:
                cursor = conn.cursor()
                cursor.execute(
                    "SELECT value FROM kiosk_metadata WHERE key = 'last_seen_utc_epoch';"
                )
                row = cursor.fetchone()
                last_seen = (
                    float(row["value"])
                    if row is not None and row["value"] is not None and str(row["value"]).strip()
                    else None
                )
                if last_seen is not None and now_val < (last_seen - rollback_tolerance_seconds):
                    logger.error(
                        "Phát hiện tua ngược đồng hồ UTC: now=%.1f < last_seen=%.1f (ngưỡng %.1fs)",
                        now_val,
                        last_seen,
                        rollback_tolerance_seconds,
                    )
                    return False

                new_val = max(last_seen, now_val) if last_seen is not None else now_val
                cursor.execute(
                    """
                    INSERT INTO kiosk_metadata (key, value, updated_at)
                    VALUES ('last_seen_utc_epoch', ?, datetime('now'))
                    ON CONFLICT(key) DO UPDATE SET
                        value = excluded.value,
                        updated_at = excluded.updated_at;
                    """,
                    (str(new_val),),
                )
                conn.commit()
                return True
            except Exception as exc:
                conn.rollback()
                logger.error("Lỗi advance_last_seen_utc: %s", exc)
                raise
            finally:
                conn.close()
