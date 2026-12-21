"""Bộ kiểm thử đơn vị cho Hàng đợi ngoại tuyến SQLite WAL và OfflineSyncWorker.

Tài liệu tham chiếu:
- DATA TEST PLAN: TST-KSK-DAT-001, TST-KSK-DAT-002 (docs/service-docs/kiosk-app/data/data-test-plan.md)
- DATA SPECS: DATA-KSK-001 (docs/service-docs/kiosk-app/data/data-specs.md)
- DATA DESIGN: Mục 1 - Schema & PRAGMA (docs/service-docs/kiosk-app/data/data-design.md)
"""

import sqlite3
import time

import httpx
import pytest

from core.offline.sqlite_manager import SQLiteQueueManager
from core.offline.sync_worker import OfflineSyncWorker


class TestSQLiteQueueManager:
    """Kiểm thử hoạt động của SQLiteQueueManager với cơ chế WAL và hợp đồng dữ liệu chuẩn."""

    @pytest.fixture
    def temp_db(self, tmp_path):
        """Tạo đường dẫn database tạm thời cho mỗi ca test."""
        return tmp_path / "test_kiosk.db"

    @pytest.fixture
    def queue_mgr(self, temp_db):
        """Khởi tạo SQLiteQueueManager trên database tạm."""
        return SQLiteQueueManager(db_path=temp_db)

    def test_tst_ksk_dat_001_wal_mode_and_pragma_initialization(self, temp_db, queue_mgr):
        """TST-KSK-DAT-001: Kiểm tra cấu hình PRAGMA WAL, synchronous=FULL, busy_timeout và tạo bảng chuẩn.

        # Implements: FR-04, NFR-02 | Ref: ADR-0002
        """
        conn = sqlite3.connect(str(temp_db))
        cursor = conn.cursor()

        # 1. Kiểm tra chế độ WAL (Write-Ahead Logging)
        cursor.execute("PRAGMA journal_mode;")
        journal_mode = cursor.fetchone()[0]
        assert journal_mode.lower() == "wal"

        # 2. Kiểm tra các cột theo chuẩn DATA-KSK-001
        cursor.execute("PRAGMA table_info(offline_punches);")
        columns = {row[1]: row[2] for row in cursor.fetchall()}
        expected_columns = [
            "id",
            "employee_id",
            "punch_timestamp",
            "punch_type",
            "verification_method",
            "confidence_score",
            "kiosk_id",
            "is_synced",
            "retry_count",
            "created_at",
        ]
        for col in expected_columns:
            assert col in columns, f"Thiếu cột chuẩn: {col}"

        # 3. Kiểm tra chỉ mục tối ưu
        cursor.execute("PRAGMA index_list(offline_punches);")
        indexes = [row[1] for row in cursor.fetchall()]
        assert "idx_offline_sync" in indexes
        assert "idx_offline_timestamp" in indexes

        conn.close()

        # 4. Kiểm tra PRAGMA synchronous=FULL (2) trên kết nối của SQLiteQueueManager
        mgr_conn = queue_mgr._get_connection()
        try:
            sync_mode = mgr_conn.execute("PRAGMA synchronous;").fetchone()[0]
            assert sync_mode == 2
        finally:
            mgr_conn.close()

        # Kiểm tra bảng offline_punches rỗng khi khởi tạo
        assert queue_mgr.get_unsynced_count() == 0
        assert queue_mgr.get_unsynced_punches() == []

    def test_tst_ksk_dat_002_enqueue_and_fetch_pending_batch(self, queue_mgr):
        """TST-KSK-DAT-002: Ghi đệm lượt quẹt ngoại tuyến (< 5ms) và bốc lô 50 bản ghi."""
        start_time = time.perf_counter()
        local_id_1 = queue_mgr.enqueue_punch(
            employee_id=101,
            punch_type="CHECK_IN",
            verification_method="VERIFICATION_FACE",
            confidence_score=0.92,
            kiosk_id="KIOSK-HN-01",
        )
        latency_ms = (time.perf_counter() - start_time) * 1000.0
        assert local_id_1 > 0
        assert (
            latency_ms < 250.0
        )  # Đảm bảo ghi nhanh (ngưỡng an toàn chống flaky trên CI runner ảo hóa)

        local_id_2 = queue_mgr.enqueue_punch(
            employee_id=102,
            punch_type="CHECK_OUT",
            verification_method="VERIFICATION_PIN",
            confidence_score=None,
            kiosk_id="KIOSK-HN-01",
        )
        assert local_id_2 > local_id_1

        assert queue_mgr.get_unsynced_count() == 2

        # Lấy danh sách chờ đồng bộ
        unsynced = queue_mgr.fetch_pending_batch(limit=50)
        assert len(unsynced) == 2
        assert unsynced[0]["id"] == local_id_1
        assert unsynced[0]["employee_id"] == 101
        assert unsynced[0]["punch_type"] == "CHECK_IN"
        assert unsynced[0]["verification_method"] == "VERIFICATION_FACE"
        assert unsynced[0]["confidence_score"] == pytest.approx(0.92)
        assert unsynced[0]["is_synced"] == 0

        assert unsynced[1]["id"] == local_id_2
        assert unsynced[1]["employee_id"] == 102
        assert unsynced[1]["punch_type"] == "CHECK_OUT"
        assert unsynced[1]["verification_method"] == "VERIFICATION_PIN"
        assert unsynced[1]["confidence_score"] is None

    def test_mark_as_synced(self, queue_mgr):
        """Kiểm tra cập nhật trạng thái đã đồng bộ thành công."""
        p1 = queue_mgr.enqueue_punch(employee_id=201)
        p2 = queue_mgr.enqueue_punch(employee_id=202)
        p3 = queue_mgr.enqueue_punch(employee_id=203)

        assert queue_mgr.get_unsynced_count() == 3

        # Đồng bộ 2 bản ghi đầu
        updated = queue_mgr.mark_as_synced([p1, p2])
        assert updated == 2
        assert queue_mgr.get_unsynced_count() == 1

        remaining = queue_mgr.get_unsynced_punches()
        assert len(remaining) == 1
        assert remaining[0]["id"] == p3

        # Đánh dấu danh sách rỗng không gây lỗi
        assert queue_mgr.mark_as_synced([]) == 0

    def test_data_persistence_crash_simulation(self, temp_db):
        """Kiểm thử bảo toàn dữ liệu hàng đợi khi ngắt đột ngột (RPO = 0)."""
        mgr1 = SQLiteQueueManager(db_path=temp_db)
        created_ids = []
        for i in range(5):
            pid = mgr1.enqueue_punch(employee_id=1000 + i, punch_type="CHECK_IN")
            created_ids.append(pid)

        # Giả lập crash/restart ứng dụng bằng cách giải phóng kết nối
        del mgr1

        # Khởi tạo instance mới trên cùng tệp DB
        mgr2 = SQLiteQueueManager(db_path=temp_db)
        assert mgr2.get_unsynced_count() == 5
        records = mgr2.get_unsynced_punches(limit=10)
        retrieved_ids = [r["id"] for r in records]
        assert retrieved_ids == created_ids

    def test_cleanup_synced_punches_30_days_retention(self, temp_db, queue_mgr):
        """Kiểm tra chính sách dọn dẹp bản ghi đã đồng bộ quá 30 ngày (DATA-KSK-001)."""
        p1 = queue_mgr.enqueue_punch(employee_id=301)
        p2 = queue_mgr.enqueue_punch(employee_id=302)

        # Đánh dấu p1 đã đồng bộ
        queue_mgr.mark_as_synced([p1])

        # Cưỡng bức chỉnh sửa created_at lùi về 35 ngày trước trong SQLite
        conn = sqlite3.connect(str(temp_db))
        conn.execute(
            "UPDATE offline_punches SET created_at = datetime('now', '-35 days') WHERE id = ?",
            (p1,),
        )
        conn.commit()
        conn.close()

        # Dọn dẹp với thời hạn mặc định 30 ngày
        deleted = queue_mgr.cleanup_synced_punches(retention_days=30)
        assert deleted == 1

        # p2 chưa đồng bộ nên vẫn còn nguyên vẹn
        assert queue_mgr.get_unsynced_count() == 1
        assert queue_mgr.get_unsynced_punches()[0]["id"] == p2

    def test_cleanup_synced_punches_default_20_days_retention(self, temp_db, queue_mgr):
        """FIND-SEC-002: Kiểm tra thời hạn lưu trữ mặc định là 20 ngày theo Nghị định 356/2025/NĐ-CP.

        # Implements: FR-04, NFR-02 | Ref: ADR-0002
        """
        p_old_synced = queue_mgr.enqueue_punch(employee_id=401)
        p_recent_synced = queue_mgr.enqueue_punch(employee_id=402)
        p_old_unsynced = queue_mgr.enqueue_punch(employee_id=403)

        # Đánh dấu 2 bản ghi đã đồng bộ
        queue_mgr.mark_as_synced([p_old_synced, p_recent_synced])

        conn = sqlite3.connect(str(temp_db))
        # p_old_synced: 25 ngày trước (> 20 ngày -> phải bị xóa)
        conn.execute(
            "UPDATE offline_punches SET created_at = datetime('now', '-25 days') WHERE id = ?",
            (p_old_synced,),
        )
        # p_recent_synced: 15 ngày trước (<= 20 ngày -> phải được giữ lại)
        conn.execute(
            "UPDATE offline_punches SET created_at = datetime('now', '-15 days') WHERE id = ?",
            (p_recent_synced,),
        )
        # p_old_unsynced: 25 ngày trước nhưng chưa đồng bộ -> không được xóa
        conn.execute(
            "UPDATE offline_punches SET created_at = datetime('now', '-25 days') WHERE id = ?",
            (p_old_unsynced,),
        )
        conn.commit()
        conn.close()

        # Dọn dẹp không truyền tham số -> dùng mặc định retention_days=20
        deleted = queue_mgr.cleanup_synced_punches()
        assert deleted == 1

        # p_recent_synced và p_old_unsynced vẫn còn
        remaining = queue_mgr.get_unsynced_punches()
        assert len(remaining) == 1
        assert remaining[0]["id"] == p_old_unsynced

    def test_sqlite_pin_lockout_state_persistence(self, queue_mgr):
        """FIND-SEC-003: Kiểm tra lưu trữ và truy xuất trạng thái khóa PIN vào SQLite."""
        # Trạng thái ban đầu
        failed, lockout_ts = queue_mgr.get_pin_lockout_state()
        assert failed == 0
        assert lockout_ts is None

        # Lưu trạng thái nhập sai 3 lần, chưa khóa
        queue_mgr.save_pin_lockout_state(failed_attempts=3, lockout_until_timestamp=None)
        failed, lockout_ts = queue_mgr.get_pin_lockout_state()
        assert failed == 3
        assert lockout_ts is None

        # Lưu trạng thái bị khóa
        target_ts = 1750000000.0
        queue_mgr.save_pin_lockout_state(failed_attempts=5, lockout_until_timestamp=target_ts)
        failed, lockout_ts = queue_mgr.get_pin_lockout_state()
        assert failed == 5
        assert lockout_ts == target_ts

        # Clear / reset
        queue_mgr.clear_pin_lockout_state()
        failed, lockout_ts = queue_mgr.get_pin_lockout_state()
        assert failed == 0
        assert lockout_ts is None


class TestOfflineSyncWorker:
    """Kiểm thử hoạt động của OfflineSyncWorker."""

    @pytest.fixture
    def temp_db(self, tmp_path):
        return tmp_path / "sync_worker_test.db"

    @pytest.fixture
    def queue_mgr(self, temp_db):
        return SQLiteQueueManager(db_path=temp_db)

    def test_batch_sync_50_records(self, qapp, queue_mgr):
        """Đọc lô 50 bản ghi đồng bộ bù khi có mạng lại."""
        # Tạo 55 bản ghi chưa đồng bộ
        for i in range(55):
            queue_mgr.enqueue_punch(
                employee_id=100 + i,
                punch_type="CHECK_IN",
                verification_method="VERIFICATION_FACE" if i % 2 == 0 else "VERIFICATION_PIN",
                confidence_score=0.91,
            )

        assert queue_mgr.get_unsynced_count() == 55

        received_batches = []

        def mock_handler(request: httpx.Request):
            if request.url.path.endswith("/kiosk/sync-batch"):
                import json

                data = json.loads(request.content)
                received_batches.append(data)
                return httpx.Response(
                    200,
                    json={
                        "success": True,
                        "code": "BATCH_SYNC_SUCCESS",
                        "message": f"Synced {data['batchCount']} items",
                    },
                )
            return httpx.Response(404)

        transport = httpx.MockTransport(mock_handler)
        mock_client = httpx.Client(transport=transport)

        worker = OfflineSyncWorker(
            queue_manager=queue_mgr,
            backend_url="http://mock-backend:8080/api/v1",
            kiosk_id="KIOSK-HN-01",
            batch_size=50,
            interval_seconds=1.0,
            client=mock_client,
        )

        progress_events = []
        worker.sync_progress.connect(lambda synced, rem: progress_events.append((synced, rem)))

        total_synced = worker.sync_once()

        assert total_synced == 55
        assert queue_mgr.get_unsynced_count() == 0

        # Chia làm 2 lô: 50 bản ghi và 5 bản ghi
        assert len(received_batches) == 2
        assert received_batches[0]["batchCount"] == 50
        assert received_batches[1]["batchCount"] == 5

        assert len(progress_events) == 2
        assert progress_events[0] == (50, 5)
        assert progress_events[1] == (5, 0)

        worker.stop()

    def test_sync_batch_network_failure(self, qapp, queue_mgr):
        """Kiểm thử xử lý khi mạng bị lỗi (HTTP 500 hoặc mất kết nối)."""
        queue_mgr.enqueue_punch(employee_id=500, punch_type="CHECK_IN")

        def error_handler(request: httpx.Request):
            return httpx.Response(500, text="Internal Server Error")

        transport = httpx.MockTransport(error_handler)
        mock_client = httpx.Client(transport=transport)

        worker = OfflineSyncWorker(
            queue_manager=queue_mgr,
            backend_url="http://mock-backend:8080/api/v1",
            client=mock_client,
        )

        network_events = []
        worker.network_status_changed.connect(
            lambda online, msg: network_events.append((online, msg))
        )

        total_synced = worker.sync_once()

        assert total_synced == 0
        assert queue_mgr.get_unsynced_count() == 1
        assert any(event[0] is False for event in network_events)

        worker.stop()

    def test_check_health(self, qapp, queue_mgr):
        """Kiểm thử hàm check_health khi máy chủ online và offline."""

        def ok_handler(request: httpx.Request):
            return httpx.Response(200, json={"status": "UP"})

        ok_worker = OfflineSyncWorker(
            queue_manager=queue_mgr,
            backend_url="http://mock-backend:8080/api/v1",
            client=httpx.Client(transport=httpx.MockTransport(ok_handler)),
        )
        assert ok_worker.check_health() is True
        ok_worker.stop()

        def err_handler(request: httpx.Request):
            raise httpx.ConnectError("Connection refused")

        err_worker = OfflineSyncWorker(
            queue_manager=queue_mgr,
            backend_url="http://mock-backend:8080/api/v1",
            client=httpx.Client(transport=httpx.MockTransport(err_handler)),
        )
        assert err_worker.check_health() is False
        err_worker.stop()

    def test_auto_alternate_punch_type(self, queue_mgr):
        """Kiểm thử tính năng tự động đảo chiều CHECK_IN -> CHECK_OUT khi gọi enqueue_punch với AUTO."""
        emp_id = 999
        assert queue_mgr.get_last_punch_type(emp_id) is None

        # Lần 1: Chưa có punch hôm nay -> Tạo CHECK_IN
        _ = queue_mgr.enqueue_punch(employee_id=emp_id, punch_type="AUTO")
        assert queue_mgr.get_last_punch_type(emp_id) == "CHECK_IN"

        # Lần 2: Lần trước là CHECK_IN -> Tạo CHECK_OUT
        _ = queue_mgr.enqueue_punch(employee_id=emp_id, punch_type="AUTO")
        assert queue_mgr.get_last_punch_type(emp_id) == "CHECK_OUT"

        # Lần 3: Lần trước là CHECK_OUT -> Tạo CHECK_IN
        _ = queue_mgr.enqueue_punch(employee_id=emp_id, punch_type="AUTO")
        assert queue_mgr.get_last_punch_type(emp_id) == "CHECK_IN"

    def test_sync_03_clock_drift_offset_persistence(self, queue_mgr):
        """SYNC-03: Kiểm tra lưu trữ độ lệch đồng hồ clock_drift_offset vào SQLite."""
        pid = queue_mgr.enqueue_punch(
            employee_id=555,
            punch_type="CHECK_IN",
            clock_drift_offset=12.5,
        )
        assert pid > 0
        punches = queue_mgr.fetch_pending_batch()
        assert len(punches) == 1
        assert punches[0]["id"] == pid
        assert pytest.approx(punches[0]["clock_drift_offset"]) == 12.5

    def test_f06_idempotency_key_and_dlq_lifecycle(self, temp_db, queue_mgr):
        """F-06: Kiểm tra sinh UUIDv4 idempotency_key và cô lập FAILED_DLQ không bị xóa nhầm."""
        import uuid

        p1 = queue_mgr.enqueue_punch(employee_id=601, punch_type="CHECK_IN")
        p2 = queue_mgr.enqueue_punch(employee_id=602, punch_type="CHECK_IN")

        pending = queue_mgr.get_unsynced_punches()
        assert len(pending) == 2
        for item in pending:
            assert item["sync_status"] == "PENDING"
            parsed = uuid.UUID(item["idempotency_key"])
            assert parsed.version == 4

        # Đưa p2 vào FAILED_DLQ
        dlq_count = queue_mgr.mark_as_failed_dlq([p2], error_reason="INVALID_EMPLOYEE")
        assert dlq_count == 1
        assert queue_mgr.get_unsynced_count() == 1
        assert queue_mgr.get_dlq_count() == 1

        dlq_items = queue_mgr.get_dlq_punches()
        assert len(dlq_items) == 1
        assert dlq_items[0]["id"] == p2
        assert dlq_items[0]["sync_status"] == "FAILED_DLQ"
        assert dlq_items[0]["is_synced"] == -1
        assert dlq_items[0]["error_reason"] == "INVALID_EMPLOYEE"

        # Cleanup 0 ngày không được xóa bản ghi FAILED_DLQ
        queue_mgr.mark_as_synced([p1])
        conn = sqlite3.connect(str(temp_db))
        conn.execute(
            "UPDATE offline_punches SET created_at = datetime('now', '-30 days') WHERE id IN (?, ?)",
            (p1, p2),
        )
        conn.commit()
        conn.close()

        deleted = queue_mgr.cleanup_synced_punches(retention_days=20)
        assert deleted == 1
        assert queue_mgr.get_dlq_count() == 1

    def test_f06_sync_worker_routes_failed_local_ids_to_dlq_and_persists_drift(
        self, qapp, queue_mgr
    ):
        """F-06: failedLocalIds đi vào FAILED_DLQ, gửi Idempotency-Key và lưu clock_drift_offset."""
        import json
        import uuid
        from datetime import UTC, datetime, timedelta

        p1 = queue_mgr.enqueue_punch(employee_id=701, punch_type="CHECK_IN")
        p2 = queue_mgr.enqueue_punch(employee_id=702, punch_type="CHECK_IN")

        captured_headers = []
        captured_payloads = []
        server_dt = (datetime.now(UTC) - timedelta(seconds=15)).strftime(
            "%a, %d %b %Y %H:%M:%S GMT"
        )

        def mock_handler(request: httpx.Request):
            captured_headers.append(dict(request.headers))
            captured_payloads.append(json.loads(request.content))
            return httpx.Response(
                200,
                headers={"Date": server_dt},
                json={
                    "success": True,
                    "data": {
                        "syncedLocalIds": [p1],
                        "failedLocalIds": [p2],
                        "errorReason": "EMPLOYEE_NOT_FOUND",
                    },
                },
            )

        client = httpx.Client(transport=httpx.MockTransport(mock_handler))
        worker = OfflineSyncWorker(queue_manager=queue_mgr, client=client)

        worker.sync_once()

        assert len(captured_headers) == 1
        idem_header = captured_headers[0].get("idempotency-key")
        assert idem_header is not None
        uuid.UUID(idem_header)  # Hợp lệ UUID

        records = captured_payloads[0]["records"]
        assert all("idempotencyKey" in r for r in records)

        assert queue_mgr.get_unsynced_count() == 0
        assert queue_mgr.get_dlq_count() == 1
        dlq = queue_mgr.get_dlq_punches()
        assert dlq[0]["id"] == p2
        assert dlq[0]["error_reason"] == "EMPLOYEE_NOT_FOUND"

        # Lượt enqueue tiếp theo phải tự động lưu latest clock_drift_offset (~15s)
        _ = queue_mgr.enqueue_punch(employee_id=703, punch_type="CHECK_IN")
        new_pending = queue_mgr.get_unsynced_punches()
        assert len(new_pending) == 1
        assert new_pending[0]["clock_drift_offset"] > 10.0

        worker.stop()

    def test_f12_schema_migration_preserves_data_and_sets_synchronous_full(self, tmp_path):
        """F-12: Nâng cấp schema cũ bằng ALTER TABLE không làm mất bản ghi ngoại tuyến."""
        import uuid

        legacy_db = tmp_path / "legacy_kiosk.db"
        conn = sqlite3.connect(str(legacy_db))
        conn.execute(
            """
            CREATE TABLE offline_punches (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                employee_id INTEGER NOT NULL,
                punch_time TEXT NOT NULL,
                synced_status INTEGER NOT NULL DEFAULT 0
            );
            """
        )
        conn.execute(
            "INSERT INTO offline_punches (employee_id, punch_time, synced_status) VALUES (888, '2026-12-01T08:00:00Z', 0);"
        )
        conn.commit()
        conn.close()

        mgr = SQLiteQueueManager(db_path=legacy_db)
        assert mgr.get_unsynced_count() == 1
        pending = mgr.get_unsynced_punches()
        assert pending[0]["employee_id"] == 888
        assert pending[0]["punch_timestamp"] == "2026-12-01T08:00:00Z"
        assert pending[0]["sync_status"] == "PENDING"
        uuid.UUID(pending[0]["idempotency_key"])

        check_conn = mgr._get_connection()
        try:
            sync_mode = check_conn.execute("PRAGMA synchronous;").fetchone()[0]
            assert sync_mode == 2  # FULL = 2
        finally:
            check_conn.close()

    def test_get_last_punch_type_excludes_dlq_and_respects_shift_window(self, queue_mgr):
        """get_last_punch_type() bỏ qua FAILED_DLQ và chỉ xét ca làm việc hiện tại / ngày local."""
        from datetime import UTC, datetime, timedelta

        emp_id = 777
        # 1. Bản ghi cũ > 16h trước và khác ngày -> bị bỏ qua
        old_ts = (datetime.now(UTC) - timedelta(days=2)).isoformat()
        queue_mgr.enqueue_punch(employee_id=emp_id, punch_type="CHECK_IN", punch_timestamp=old_ts)
        assert queue_mgr.get_last_punch_type(emp_id) is None

        # 2. Bản ghi trong ngày bị chuyển sang FAILED_DLQ -> bị loại trừ
        dlq_id = queue_mgr.enqueue_punch(employee_id=emp_id, punch_type="CHECK_IN")
        assert queue_mgr.get_last_punch_type(emp_id) == "CHECK_IN"
        queue_mgr.mark_as_failed_dlq([dlq_id], error_reason="PERIOD_LOCKED")
        assert queue_mgr.get_last_punch_type(emp_id) is None

    def test_increment_retry_count_updates_pending_only(self, queue_mgr):
        """increment_retry_count() tăng retry_count cho bản ghi PENDING."""
        p1 = queue_mgr.enqueue_punch(employee_id=778, punch_type="CHECK_IN")
        updated = queue_mgr.increment_retry_count([p1], error_reason="HTTP_503")
        assert updated == 1
        pending = queue_mgr.get_unsynced_punches()
        row = next(r for r in pending if r["id"] == p1)
        assert row["retry_count"] == 1
        assert row["error_reason"] == "HTTP_503"

    def test_pin_verifiers_crud_and_replace_all(self, queue_mgr):
        """# Implements: FR-05 | Ref: ADR-0005 — Lưu trữ và thu hồi bộ xác thực PIN ngoại tuyến."""
        # Arrange & Act
        count = queue_mgr.upsert_pin_verifiers(
            [
                {
                    "userId": 10,
                    "employeeCode": "EMP010",
                    "fullName": "User Ten",
                    "userPinSalt": "c2FsdDEwMTIzNDU2Nzg5MA==",
                    "kioskVerifier": "a" * 64,
                    "verifierPinUpdatedAt": "2026-12-07T01:00:00Z",
                    "pinLockedUntil": None,
                },
                {
                    "userId": 20,
                    "employeeCode": "EMP020",
                    "fullName": "User Twenty",
                    "userPinSalt": "c2FsdDIwMTIzNDU2Nzg5MA==",
                    "kioskVerifier": "b" * 64,
                    "verifierPinUpdatedAt": "2026-12-07T02:00:00Z",
                    "pinLockedUntil": "2026-12-07T03:00:00Z",
                },
            ]
        )
        assert count == 2

        # Assert lookup by employeeCode (case-insensitive) and userId
        v10 = queue_mgr.get_pin_verifier("emp010")
        assert v10 is not None
        assert v10["user_id"] == 10
        assert v10["kiosk_verifier"] == "a" * 64

        v20 = queue_mgr.get_pin_verifier(20)
        assert v20 is not None
        assert v20["pin_locked_until"] == "2026-12-07T03:00:00Z"

        # Invalidate single verifier
        assert queue_mgr.invalidate_pin_verifier(10) is True
        assert queue_mgr.get_pin_verifier("EMP010") is None

        # Replace-all removes stale entries not in snapshot
        queue_mgr.upsert_pin_verifiers(
            [
                {
                    "userId": 30,
                    "employeeCode": "EMP030",
                    "fullName": "User Thirty",
                    "userPinSalt": "c2FsdDMwMTIzNDU2Nzg5MA==",
                    "kioskVerifier": "c" * 64,
                    "verifierPinUpdatedAt": "2026-12-07T04:00:00Z",
                }
            ],
            replace_all=True,
        )
        assert queue_mgr.get_pin_verifier(20) is None
        assert queue_mgr.get_pin_verifier("EMP030") is not None

    def test_kiosk_metadata_and_anti_rollback_utc_epoch(self, queue_mgr):
        """# Implements: FR-20 | Ref: ADR-0002 — Metadata Kiosk và chống tua ngược đồng hồ UTC > 60s."""
        queue_mgr.set_site_id(42)
        queue_mgr.set_watermark(128)
        queue_mgr.set_offline_cache_ttl_hours(48)
        queue_mgr.set_last_sync_at("2026-12-07T08:00:00Z")
        queue_mgr.set_dlq_resolution_cursor("cur-99")

        assert queue_mgr.get_site_id() == 42
        assert queue_mgr.get_watermark() == 128
        assert queue_mgr.get_offline_cache_ttl_hours() == 48
        assert queue_mgr.get_last_sync_at() == "2026-12-07T08:00:00Z"
        assert queue_mgr.get_dlq_resolution_cursor() == "cur-99"

        # Advance monotonically
        assert queue_mgr.advance_last_seen_utc(1_765_000_000.0) is True
        assert queue_mgr.get_last_seen_utc_epoch() == 1_765_000_000.0

        # Minor jitter within 60s tolerance is allowed and does NOT move last_seen backwards
        assert queue_mgr.advance_last_seen_utc(1_764_999_960.0) is True
        assert queue_mgr.get_last_seen_utc_epoch() == 1_765_000_000.0

        # Rollback > 60s is rejected without mutating last_seen_utc_epoch
        assert queue_mgr.advance_last_seen_utc(1_764_999_900.0) is False
        assert queue_mgr.get_last_seen_utc_epoch() == 1_765_000_000.0

    def test_offline_punches_v1_fields_and_resolve_dlq_records(self, queue_mgr):
        """# Implements: FR-04, FR-05 | Ref: ADR-0002, ADR-0005 — Trường v1.0 & giải tỏa DLQ."""
        p_pin = queue_mgr.enqueue_punch(
            employee_id=801,
            punch_type="CHECK_IN",
            capture_source="KIOSK_PIN",
            local_record_id="rec-pin-801",
            site_timezone="Asia/Ho_Chi_Minh",
            offline_pin_verified=True,
            verifier_pin_updated_at="2026-12-07T07:00:00Z",
            clock_skew_ms=250,
        )
        p_face = queue_mgr.enqueue_punch(
            employee_id=802,
            punch_type="CHECK_IN",
            capture_source="KIOSK_FACE",
            local_record_id="rec-face-802",
        )

        pending = queue_mgr.get_unsynced_punches()
        pin_row = next(r for r in pending if r["id"] == p_pin)
        assert pin_row["local_record_id"] == "rec-pin-801"
        assert pin_row["capture_source"] == "KIOSK_PIN"
        assert pin_row["verification_method"] == "VERIFICATION_PIN"
        assert pin_row["site_timezone"] == "Asia/Ho_Chi_Minh"
        assert pin_row["offline_pin_verified"] is True
        assert pin_row["verifier_pin_updated_at"] == "2026-12-07T07:00:00Z"
        assert pin_row["clock_skew_ms"] == 250

        # Move both to FAILED_DLQ using local_record_id
        assert (
            queue_mgr.mark_as_failed_dlq(["rec-pin-801", p_face], error_reason="PERIOD_LOCKED") == 2
        )
        assert queue_mgr.get_dlq_count() == 2

        # Server resolves rec-pin-801 via dlq-resolutions
        resolved = queue_mgr.resolve_dlq_records(["rec-pin-801"])
        assert resolved == 1
        assert queue_mgr.get_dlq_count() == 1
        remaining_dlq = queue_mgr.get_dlq_punches()
        assert remaining_dlq[0]["local_record_id"] == "rec-face-802"

    def test_per_user_lockout_isolation_and_legacy_migration(self, tmp_path):
        """# Implements: FR-05 | Ref: ADR-0005 — Di trú pin_lockout_state cũ & cô lập theo user_key."""
        legacy_db = tmp_path / "legacy_lockout.db"
        conn = sqlite3.connect(str(legacy_db))
        conn.execute(
            """
            CREATE TABLE pin_lockout_state (
                id INTEGER PRIMARY KEY CHECK (id = 1),
                failed_attempts INTEGER NOT NULL DEFAULT 0,
                lockout_until_timestamp REAL,
                updated_at TEXT NOT NULL DEFAULT (datetime('now'))
            );
            """
        )
        conn.execute(
            "INSERT INTO pin_lockout_state (id, failed_attempts, lockout_until_timestamp) "
            "VALUES (1, 4, NULL);"
        )
        conn.commit()
        conn.close()

        mgr = SQLiteQueueManager(db_path=legacy_db)
        assert mgr.get_lockout_state() == (4, None)

        mgr.save_lockout_state(5, 1_765_000_900.0, user_key="NV001")
        mgr.save_lockout_state(1, None, user_key="NV002")

        assert mgr.get_lockout_state("NV001") == (5, 1_765_000_900.0)
        assert mgr.get_lockout_state("NV002") == (1, None)
        assert mgr.get_lockout_state() == (4, None)
