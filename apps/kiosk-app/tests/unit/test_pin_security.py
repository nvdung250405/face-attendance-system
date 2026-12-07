"""Bộ ca kiểm thử đơn vị cho PinSecurityManager (Logic chống Brute-Force 15 phút - TC-KIOSK-12).

Tài liệu tham chiếu:
- BP-KIOSK-01 (Mục 1.2 & FR-04)
- TP-KIOSK-01 (Mục 6.2 & TC-KIOSK-12)
"""

from core.security.pin_security import PinLockoutStatus, PinSecurityManager


def test_pin_security_initial_state():
    """Kiểm tra trạng thái ban đầu của bộ quản lý bảo mật PIN."""
    manager = PinSecurityManager(max_attempts=5, lockout_minutes=15)
    status = manager.get_status()

    assert isinstance(status, PinLockoutStatus)
    assert status.is_locked is False
    assert status.remaining_seconds == 0
    assert status.failed_attempts == 0


def test_pin_security_consecutive_failures_lockout():
    """Kiểm tra khóa cưỡng bức 15 phút sau 5 lần nhập sai liên tiếp (TC-KIOSK-12)."""
    manager = PinSecurityManager(max_attempts=5, lockout_minutes=15)
    t0 = 2000.0

    # Lần 1 đến 4: Chưa khóa
    for i in range(1, 5):
        st = manager.record_failure(current_time=t0)
        assert st.is_locked is False
        assert st.failed_attempts == i

    # Lần 5: Đạt ngưỡng -> Kích hoạt khóa 15 phút (900 giây)
    st5 = manager.record_failure(current_time=t0)
    assert st5.is_locked is True
    assert st5.failed_attempts == 5
    assert st5.remaining_seconds == 900

    # Kiểm tra sau 300 giây (5 phút): Vẫn còn khóa 600 giây (10 phút)
    st_mid = manager.get_status(current_time=t0 + 300.0)
    assert st_mid.is_locked is True
    assert st_mid.remaining_seconds == 600

    # Kiểm tra sau 901 giây: Tự động hết hạn khóa và reset số lần sai
    st_end = manager.get_status(current_time=t0 + 901.0)
    assert st_end.is_locked is False
    assert st_end.remaining_seconds == 0
    assert st_end.failed_attempts == 0


def test_pin_security_reset_on_success():
    """Kiểm tra nhập đúng mã PIN trước 5 lần thì reset bộ đếm lỗi về 0."""
    manager = PinSecurityManager(max_attempts=5, lockout_minutes=15)
    t0 = 2000.0

    # Nhập sai 3 lần
    manager.record_failure(current_time=t0)
    manager.record_failure(current_time=t0)
    manager.record_failure(current_time=t0)
    assert manager.get_status(current_time=t0).failed_attempts == 3

    # Lần tiếp theo nhập đúng
    manager.record_success()
    st = manager.get_status(current_time=t0)
    assert st.failed_attempts == 0
    assert st.is_locked is False


def test_pin_security_sqlite_persistence_across_restarts(tmp_path):
    """FIND-SEC-003: Kiểm tra lưu trữ trạng thái khóa PIN vào SQLite qua các lần khởi động lại app."""
    from core.offline.sqlite_manager import SQLiteQueueManager

    db_path = tmp_path / "pin_lockout_test.db"
    queue_mgr = SQLiteQueueManager(db_path=db_path)

    t0 = 5000.0
    # 1. Khởi tạo phiên thứ nhất, nhập sai 2 lần
    mgr1 = PinSecurityManager(max_attempts=5, lockout_minutes=15, sqlite_manager=queue_mgr)
    mgr1.record_failure(current_time=t0)
    mgr1.record_failure(current_time=t0)
    assert mgr1.failed_attempts == 2

    # 2. Giả lập khởi động lại ứng dụng (tạo instance mới kết nối cùng database)
    mgr2 = PinSecurityManager(max_attempts=5, lockout_minutes=15, sqlite_manager=queue_mgr)
    assert mgr2.failed_attempts == 2
    assert mgr2.get_status(current_time=t0).failed_attempts == 2

    # 3. Tiếp tục nhập sai 3 lần nữa -> kích hoạt khóa 15 phút (900s)
    mgr2.record_failure(current_time=t0)
    mgr2.record_failure(current_time=t0)
    st = mgr2.record_failure(current_time=t0)
    assert st.is_locked is True
    assert st.failed_attempts == 5

    # 4. Giả lập khởi động lại ứng dụng trong lúc đang bị khóa
    mgr3 = PinSecurityManager(max_attempts=5, lockout_minutes=15, sqlite_manager=queue_mgr)
    # 300s sau: Vẫn phải bị khóa (còn 600s)
    st_mid = mgr3.get_status(current_time=t0 + 300.0)
    assert st_mid.is_locked is True
    assert st_mid.remaining_seconds == 600
    assert st_mid.failed_attempts == 5

    # 5. Giả lập khởi động lại ứng dụng sau khi hết thời hạn khóa (901s sau)
    mgr4 = PinSecurityManager(max_attempts=5, lockout_minutes=15, sqlite_manager=queue_mgr)
    st_end = mgr4.get_status(current_time=t0 + 901.0)
    assert st_end.is_locked is False
    assert st_end.remaining_seconds == 0
    assert st_end.failed_attempts == 0

    # 6. Kiểm tra lại SQLite cũng đã được giải phóng
    mgr5 = PinSecurityManager(max_attempts=5, lockout_minutes=15, sqlite_manager=queue_mgr)
    assert mgr5.failed_attempts == 0
    assert mgr5.get_status(current_time=t0 + 901.0).is_locked is False


def test_pin_security_persists_utc_epoch_timestamp_across_restarts(monkeypatch, tmp_path):
    """Kiểm tra pin_lockout_state.lockout_until_timestamp lưu UTC epoch (time.time()), không lưu time.monotonic()."""
    import core.security.pin_security as pin_sec_mod
    from core.offline.sqlite_manager import SQLiteQueueManager

    wall_now = 1_765_000_000.0
    mono_now = 500.0
    monkeypatch.setattr(pin_sec_mod.time, "time", lambda: wall_now)
    monkeypatch.setattr(pin_sec_mod.time, "monotonic", lambda: mono_now)

    db_path = tmp_path / "pin_utc_restart.db"
    queue_mgr = SQLiteQueueManager(db_path=db_path)

    mgr1 = PinSecurityManager(max_attempts=2, lockout_minutes=5, sqlite_manager=queue_mgr)
    mgr1.record_failure()
    st = mgr1.record_failure()
    assert st.is_locked is True
    assert st.remaining_seconds == 300

    # Giá trị lưu trong SQLite phải là UTC wall-clock epoch (1_765_000_000 + 300), KHÔNG phải monotonic (800)
    attempts, persisted_ts = queue_mgr.get_pin_lockout_state()
    assert attempts == 2
    assert persisted_ts == wall_now + 300.0

    # Giả lập khởi động lại máy: monotonic reset về 0, wall-clock trôi qua 120s
    mono_now = 0.0
    wall_now += 120.0
    mgr2 = PinSecurityManager(max_attempts=2, lockout_minutes=5, sqlite_manager=queue_mgr)
    st_after = mgr2.get_status()
    assert st_after.is_locked is True
    assert st_after.remaining_seconds == 180

    # Sau khi qua 300s tổng cộng: tự động mở khóa
    wall_now += 181.0
    st_unlocked = mgr2.get_status()
    assert st_unlocked.is_locked is False
    assert st_unlocked.failed_attempts == 0


def _build_verifier_entry(
    *,
    user_id: int,
    employee_code: str,
    full_name: str,
    pin: str,
    kiosk_secret: str,
    kiosk_id: str,
    salt_bytes: bytes = b"0123456789abcdef",
    pin_updated_at: str = "2026-12-07T08:00:00Z",
    pin_locked_until: str | None = None,
) -> dict:
    import base64
    import hashlib
    import hmac

    from core.security.pin_security import derive_offline_pin_device_key, derive_pin_base_kdf

    device_key = derive_offline_pin_device_key(kiosk_secret, kiosk_id)
    base_kdf = derive_pin_base_kdf(pin, salt_bytes)
    verifier_hex = hmac.new(device_key, base_kdf, hashlib.sha256).hexdigest()
    return {
        "userId": user_id,
        "employeeCode": employee_code,
        "fullName": full_name,
        "userPinSalt": base64.b64encode(salt_bytes).decode("ascii"),
        "kioskVerifier": verifier_hex,
        "verifierPinUpdatedAt": pin_updated_at,
        "pinLockedUntil": pin_locked_until,
    }


def test_derive_offline_pin_device_key_matches_rfc5869_hkdf():
    """# Implements: FR-05 | Ref: PR-04, ADR-0005 — HKDF-SHA256 khớp BiometricCryptoService."""
    import hashlib
    import hmac

    from core.security.pin_security import derive_offline_pin_device_key

    secret = "kiosk-secret-xyz"
    kiosk_id = "KIOSK-HN-01"

    # Arrange: tính kỳ vọng RFC 5869 (Extract -> Expand 1 block)
    prk = hmac.new(kiosk_id.encode("utf-8"), secret.encode("utf-8"), hashlib.sha256).digest()
    expected = hmac.new(prk, b"fas-offline-pin-v1\x01", hashlib.sha256).digest()

    # Act
    actual = derive_offline_pin_device_key(secret, kiosk_id)

    # Assert
    assert len(actual) == 32
    assert actual == expected


def test_verify_offline_pin_success_and_per_user_lockout_isolation(tmp_path):
    """# Implements: FR-05 | Ref: PR-04, ADR-0005 — Xác thực Argon2id + khóa 15p cô lập từng nhân viên."""
    from core.offline.sqlite_manager import SQLiteQueueManager

    now = 1_765_000_000.0
    queue_mgr = SQLiteQueueManager(db_path=tmp_path / "offline_pin.db")
    kiosk_secret = "Secret_For_Kiosk_01!"
    kiosk_id = "KIOSK-01"

    queue_mgr.upsert_pin_verifiers(
        [
            _build_verifier_entry(
                user_id=101,
                employee_code="NV001",
                full_name="Nguyen Van A",
                pin="123456",
                kiosk_secret=kiosk_secret,
                kiosk_id=kiosk_id,
            ),
            _build_verifier_entry(
                user_id=102,
                employee_code="NV002",
                full_name="Tran Thi B",
                pin="654321",
                kiosk_secret=kiosk_secret,
                kiosk_id=kiosk_id,
            ),
        ]
    )

    mgr = PinSecurityManager(
        max_attempts=5,
        lockout_minutes=15,
        sqlite_manager=queue_mgr,
        clock=lambda: now,
    )

    # Act & Assert: NV001 nhập sai 5 lần -> chỉ NV001 bị khóa 15 phút
    for attempt in range(1, 5):
        res = mgr.verify_offline_pin("NV001", "000000", kiosk_secret, kiosk_id)
        assert res.verified is False
        assert res.status_code == "INVALID_PIN"
        assert res.lockout_status is not None
        assert res.lockout_status.failed_attempts == attempt

    res5 = mgr.verify_offline_pin("NV001", "000000", kiosk_secret, kiosk_id)
    assert res5.verified is False
    assert res5.status_code == "PIN_LOCKED"
    assert res5.lockout_status is not None
    assert res5.lockout_status.is_locked is True
    assert res5.lockout_status.remaining_seconds == 900

    # NV002 vẫn chấm công PIN thành công bình thường
    ok_res = mgr.verify_offline_pin("NV002", "654321", kiosk_secret, kiosk_id)
    assert ok_res.verified is True
    assert ok_res.status_code == "OK"
    assert ok_res.user_id == 102
    assert ok_res.employee_code == "NV002"
    assert ok_res.verifier_pin_updated_at == "2026-12-07T08:00:00Z"

    # Sau khi hết 15 phút (900s), NV001 mở khóa và xác thực đúng
    now += 900.0
    unlocked_ok = mgr.verify_offline_pin("NV001", "123456", kiosk_secret, kiosk_id)
    assert unlocked_ok.verified is True
    assert unlocked_ok.status_code == "OK"


def test_verify_offline_pin_anti_rollback_and_stale_server_lockout(tmp_path):
    """# Implements: FR-05, FR-20 | Ref: ADR-0002, ADR-0005 — Chặn tua ngược đồng hồ & bỏ qua pinLockedUntil đã hết hạn."""
    from datetime import UTC, datetime, timedelta

    from core.offline.sqlite_manager import SQLiteQueueManager

    now = 1_765_000_000.0
    queue_mgr = SQLiteQueueManager(db_path=tmp_path / "offline_pin_guard.db")
    kiosk_secret = "Secret_For_Kiosk_02!"
    kiosk_id = "KIOSK-02"

    # Case 1: pinLockedUntil từ server vẫn còn hiệu lực (+10 phút)
    future_lock = datetime.fromtimestamp(now + 600, tz=UTC).isoformat()
    # Case 2: pinLockedUntil từ server đã quá hạn (-5 phút, stale)
    stale_lock = (datetime.fromtimestamp(now, tz=UTC) - timedelta(minutes=5)).isoformat()

    queue_mgr.upsert_pin_verifiers(
        [
            _build_verifier_entry(
                user_id=201,
                employee_code="NV201",
                full_name="Locked User",
                pin="112233",
                kiosk_secret=kiosk_secret,
                kiosk_id=kiosk_id,
                pin_locked_until=future_lock,
            ),
            _build_verifier_entry(
                user_id=202,
                employee_code="NV202",
                full_name="Stale Lock User",
                pin="445566",
                kiosk_secret=kiosk_secret,
                kiosk_id=kiosk_id,
                pin_locked_until=stale_lock,
            ),
        ]
    )

    mgr = PinSecurityManager(sqlite_manager=queue_mgr, clock=lambda: now)

    # Server lockout còn hạn -> bị chặn PIN_LOCKED
    locked_res = mgr.verify_offline_pin("NV201", "112233", kiosk_secret, kiosk_id)
    assert locked_res.verified is False
    assert locked_res.status_code == "PIN_LOCKED"

    # Server lockout đã hết hạn (stale) -> vẫn cho phép xác thực bình thường
    stale_res = mgr.verify_offline_pin("NV202", "445566", kiosk_secret, kiosk_id)
    assert stale_res.verified is True
    assert stale_res.status_code == "OK"

    # Tua ngược đồng hồ > 60s -> bị chặn CLOCK_ROLLBACK
    now -= 120.0
    rollback_res = mgr.verify_offline_pin("NV202", "445566", kiosk_secret, kiosk_id)
    assert rollback_res.verified is False
    assert rollback_res.status_code == "CLOCK_ROLLBACK"


def test_verify_offline_pin_ttl_expired_guard(tmp_path):
    """# Implements: FR-20 | Ref: PR-03, ADR-0002 — Chặn xác thực PIN khi vượt Offline Cache TTL."""
    from datetime import UTC, datetime

    from core.offline.sqlite_manager import SQLiteQueueManager

    now = 1_765_100_000.0
    queue_mgr = SQLiteQueueManager(db_path=tmp_path / "offline_pin_ttl.db")
    kiosk_secret = "Secret_For_Kiosk_03!"
    kiosk_id = "KIOSK-03"

    queue_mgr.upsert_pin_verifiers(
        [
            _build_verifier_entry(
                user_id=301,
                employee_code="NV301",
                full_name="TTL User",
                pin="998877",
                kiosk_secret=kiosk_secret,
                kiosk_id=kiosk_id,
            )
        ]
    )
    queue_mgr.set_offline_cache_ttl_hours(24)
    queue_mgr.set_last_sync_at(datetime.fromtimestamp(now, tz=UTC).isoformat())

    mgr = PinSecurityManager(sqlite_manager=queue_mgr, clock=lambda: now)

    # Sau 25 giờ (> 24h TTL) -> phải trả OFFLINE_CACHE_EXPIRED
    now += 25 * 3600
    expired_res = mgr.verify_offline_pin("NV301", "998877", kiosk_secret, kiosk_id)
    assert expired_res.verified is False
    assert expired_res.status_code == "OFFLINE_CACHE_EXPIRED"


def test_pin_security_exact_15m_unlock_and_fourth_vs_fifth_boundary():
    """# Implements: FR-04, FR-05 | Ref: ADR-0005 — Boundary at 4th vs 5th failure and exact 900s unlock."""
    # Arrange
    now = 10_000.0
    manager = PinSecurityManager(max_attempts=5, lockout_minutes=15, clock=lambda: now)

    # Act: 4th failure does not lock; 5th failure locks for 900s
    for _ in range(4):
        st4 = manager.record_failure()
    st5 = manager.record_failure()

    # Assert: 4th vs 5th boundary
    assert st4.is_locked is False
    assert st4.failed_attempts == 4
    assert st5.is_locked is True
    assert st5.failed_attempts == 5
    assert st5.remaining_seconds == 900

    # Act: 1s before 15m vs exact 15m (900.0s)
    now = 10_000.0 + 899.0
    st_before = manager.get_status()
    now = 10_000.0 + 900.0
    st_exact = manager.get_status()

    # Assert
    assert st_before.is_locked is True
    assert st_before.remaining_seconds == 1
    assert st_exact.is_locked is False
    assert st_exact.remaining_seconds == 0
    assert st_exact.failed_attempts == 0


def test_pin_security_per_user_key_isolation_in_get_status(tmp_path):
    """# Implements: FR-05 | Ref: ADR-0005 — Locking one user_key leaves other users and global key unlocked."""
    # Arrange
    from core.offline.sqlite_manager import SQLiteQueueManager

    now = 20_000.0
    queue_mgr = SQLiteQueueManager(db_path=tmp_path / "pin_user_iso.db")
    mgr = PinSecurityManager(
        max_attempts=5,
        lockout_minutes=15,
        sqlite_manager=queue_mgr,
        clock=lambda: now,
    )

    # Act
    for _ in range(5):
        st_u1 = mgr.record_failure(user_key="NV001")
    st_u2 = mgr.get_status(user_key="NV002")
    st_global = mgr.get_status()

    # Assert
    assert st_u1.is_locked is True
    assert st_u1.failed_attempts == 5
    assert st_u2.is_locked is False
    assert st_u2.failed_attempts == 0
    assert st_global.is_locked is False
    assert st_global.failed_attempts == 0


def test_verify_offline_pin_exact_ttl_and_clock_rollback_boundaries(tmp_path):
    """# Implements: FR-05, FR-20 | Ref: ADR-0002, ADR-0005 — Exact 24h TTL and 60s rollback boundaries."""
    # Arrange
    from datetime import UTC, datetime

    from core.offline.sqlite_manager import SQLiteQueueManager

    t0 = 1_765_200_000.0
    now = t0
    queue_mgr = SQLiteQueueManager(db_path=tmp_path / "pin_boundaries.db")
    kiosk_secret = "Secret_For_Kiosk_Boundary!"
    kiosk_id = "KIOSK-BND-01"
    queue_mgr.upsert_pin_verifiers(
        [
            _build_verifier_entry(
                user_id=401,
                employee_code="NV401",
                full_name="Boundary User",
                pin="246810",
                kiosk_secret=kiosk_secret,
                kiosk_id=kiosk_id,
            )
        ]
    )
    queue_mgr.set_offline_cache_ttl_hours(24)
    queue_mgr.set_last_sync_at(datetime.fromtimestamp(t0, tz=UTC).isoformat())
    mgr = PinSecurityManager(sqlite_manager=queue_mgr, clock=lambda: now)

    # Act & Assert: 60s rollback is tolerated; 61s rollback is rejected
    assert mgr.verify_offline_pin("NV401", "246810", kiosk_secret, kiosk_id).status_code == "OK"
    now = t0 - 60.0
    within_tol = mgr.verify_offline_pin("NV401", "246810", kiosk_secret, kiosk_id)
    assert within_tol.verified is True
    assert within_tol.status_code == "OK"

    now = t0 - 61.0
    past_tol = mgr.verify_offline_pin("NV401", "246810", kiosk_secret, kiosk_id)
    assert past_tol.verified is False
    assert past_tol.status_code == "CLOCK_ROLLBACK"

    # Act & Assert: exact 24h TTL is valid; 24h + 1s expires
    now = t0 + 24 * 3600
    at_ttl = mgr.verify_offline_pin("NV401", "246810", kiosk_secret, kiosk_id)
    assert at_ttl.verified is True
    assert at_ttl.status_code == "OK"

    now = t0 + 24 * 3600 + 1.0
    past_ttl = mgr.verify_offline_pin("NV401", "246810", kiosk_secret, kiosk_id)
    assert past_ttl.verified is False
    assert past_ttl.status_code == "OFFLINE_CACHE_EXPIRED"
