"""Kiểm thử tích hợp xuyên suốt 3 tầng (Web Nginx Proxy -> Spring Boot Backend -> Edge Kiosk).

Chạy trực tiếp trên Docker stack thật (0 mock API, không phụ thuộc seed cứng):
1. Luồng 1: Tự cấp mã (SITE/DEPT/SHF/EMP/KSK) & cấp phát Kiosk qua Nginx Proxy.
2. Luồng 2: KioskHttpClient thật kết nối, tải Gallery/PIN Vault & chấm công trực tuyến (Idempotent).
3. Luồng 3: Hàng đợi SQLite WAL ngoại tuyến (SQLiteQueueManager) & đồng bộ lô (`sync-batch`).
4. Luồng 4: Thu hồi bảo mật tức thì qua STOMP WebSocket (`/ws`) khi xoay vòng `kioskSecret`.
"""

from __future__ import annotations

import os
import time
import uuid
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import httpx
import pytest

from core.offline.sqlite_manager import SQLiteQueueManager
from network.http_client import KioskHttpClient, KioskUnauthorizedError
from network.stomp_worker import KioskStompWorker

E2E_WEB_URL = os.getenv("E2E_WEB_URL", "http://localhost:3000").rstrip("/")
E2E_BACKEND_URL = os.getenv("E2E_BACKEND_URL", "http://localhost:8080").rstrip("/")
E2E_WS_URL = os.getenv("E2E_WS_URL", "ws://localhost:8080/ws").rstrip("/")
BOOTSTRAP_ADMIN_EMAIL = os.getenv("BOOTSTRAP_ADMIN_EMAIL", "admin@fas.com")
BOOTSTRAP_ADMIN_PASSWORD = os.getenv("BOOTSTRAP_ADMIN_PASSWORD", "Admin@123456")
COOLDOWN_SECONDS = int(os.getenv("COOLDOWN_SECONDS", "2"))


def _web_api(path: str) -> str:
    return f"{E2E_WEB_URL}/api/v1{path}"


def _auth_headers(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


@pytest.fixture(scope="module")
def e2e_context() -> dict[str, Any]:
    """Khởi tạo phiên Admin qua Nginx Proxy và cấp phát dữ liệu tổ chức + Kiosk cho bộ test."""
    run_id = uuid.uuid4().hex[:8].upper()
    with httpx.Client(timeout=15.0) as client:
        login_resp = client.post(
            _web_api("/auth/login"),
            json={"identifier": BOOTSTRAP_ADMIN_EMAIL, "password": BOOTSTRAP_ADMIN_PASSWORD},
        )
        assert login_resp.status_code == 200, (
            f"Admin login failed: {login_resp.status_code} {login_resp.text}"
        )
        login_body = login_resp.json()
        admin_token = login_body["accessToken"]
        assert login_body["user"]["role"] == "ADMIN"
        headers = _auth_headers(admin_token)

        # 1. Tạo Site không truyền siteCode
        site_resp = client.post(
            _web_api("/admin/sites"),
            headers=headers,
            json={"siteName": f"Co So E2E {run_id}", "timezone": "Asia/Ho_Chi_Minh"},
        )
        assert site_resp.status_code == 201, f"Create site failed: {site_resp.text}"
        site = site_resp.json()
        assert site["siteCode"].startswith("SITE-"), f"Unexpected siteCode: {site}"

        # 2. Tạo Department không truyền departmentCode
        dept_resp = client.post(
            _web_api("/admin/departments"),
            headers=headers,
            json={"departmentName": f"Phong E2E {run_id}", "siteId": site["id"]},
        )
        assert dept_resp.status_code == 201, f"Create department failed: {dept_resp.text}"
        dept = dept_resp.json()
        assert dept["departmentCode"].startswith("DEPT-"), f"Unexpected departmentCode: {dept}"

        # 3. Tạo Shift không truyền shiftCode
        shift_resp = client.post(
            _web_api("/admin/shifts"),
            headers=headers,
            json={
                "shiftName": f"Ca E2E {run_id}",
                "startTime": "08:00:00",
                "endTime": "17:00:00",
                "workingDays": ["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"],
                "gracePeriodMinutes": 15,
            },
        )
        assert shift_resp.status_code == 201, f"Create shift failed: {shift_resp.text}"
        shift = shift_resp.json()
        assert shift["shiftCode"].startswith("SHF-"), f"Unexpected shiftCode: {shift}"

        # 4. Tạo Employee không truyền employeeCode -> mặc định role=EMPLOYEE
        emp_resp = client.post(
            _web_api("/admin/employees"),
            headers=headers,
            json={
                "fullName": f"Nhan Vien E2E {run_id}",
                "email": f"emp.e2e.{run_id.lower()}@fas.com",
                "siteId": site["id"],
                "departmentId": dept["id"],
            },
        )
        assert emp_resp.status_code == 201, f"Create employee failed: {emp_resp.text}"
        emp = emp_resp.json()
        assert emp["employeeCode"].startswith("EMP-"), f"Unexpected employeeCode: {emp}"
        assert emp["role"] == "EMPLOYEE", f"Privilege escalation detected: {emp}"

        # 5. Tạo Kiosk không truyền id -> trả kioskSecret 1 lần duy nhất
        kiosk_resp = client.post(
            _web_api("/admin/kiosks"),
            headers=headers,
            json={
                "siteId": site["id"],
                "locationName": f"Sanh Chinh E2E {run_id}",
                "offlineCacheTtlHours": 24,
            },
        )
        assert kiosk_resp.status_code == 201, f"Create kiosk failed: {kiosk_resp.text}"
        kiosk_prov = kiosk_resp.json()
        kiosk = kiosk_prov["kiosk"]
        kiosk_secret = kiosk_prov["kioskSecret"]
        assert kiosk["id"].startswith("KSK-"), f"Unexpected kiosk id: {kiosk}"
        assert isinstance(kiosk_secret, str) and len(kiosk_secret) >= 16

        # Xác nhận list kiosks không làm lộ kioskSecret
        list_kiosks_resp = client.get(
            _web_api("/admin/kiosks"),
            headers=headers,
            params={"siteId": site["id"]},
        )
        assert list_kiosks_resp.status_code == 200
        listed = [item for item in list_kiosks_resp.json() if item["id"] == kiosk["id"]]
        assert len(listed) == 1
        assert "kioskSecret" not in listed[0]
        assert "secretTokenHash" not in listed[0]

    return {
        "run_id": run_id,
        "admin_token": admin_token,
        "site": site,
        "department": dept,
        "shift": shift,
        "employee": emp,
        "kiosk": kiosk,
        "kiosk_secret": kiosk_secret,
        "online_punch_id": None,
    }


def test_flow_1_auto_code_generation_and_kiosk_provisioning(e2e_context: dict[str, Any]) -> None:
    """Luồng 1: Xác minh 5 mã tự sinh (SITE/DEPT/SHF/EMP/KSK), chống leo thang quyền và cấp secret 1 lần."""
    assert e2e_context["site"]["siteCode"].startswith("SITE-")
    assert e2e_context["department"]["departmentCode"].startswith("DEPT-")
    assert e2e_context["shift"]["shiftCode"].startswith("SHF-")
    assert e2e_context["employee"]["employeeCode"].startswith("EMP-")
    assert e2e_context["employee"]["role"] == "EMPLOYEE"
    assert e2e_context["kiosk"]["id"].startswith("KSK-")
    assert bool(e2e_context["kiosk_secret"])


def test_flow_2_kiosk_connect_gallery_and_idempotent_online_punch(
    e2e_context: dict[str, Any],
) -> None:
    """Luồng 2: KioskHttpClient thật tải Gallery/PIN Vault & chấm công trực tuyến idempotent."""
    site_id = int(e2e_context["site"]["id"])
    emp_id = int(e2e_context["employee"]["employeeId"])
    kiosk_id = str(e2e_context["kiosk"]["id"])
    kiosk_secret = str(e2e_context["kiosk_secret"])
    admin_token = str(e2e_context["admin_token"])

    kiosk_client = KioskHttpClient(
        base_url=E2E_BACKEND_URL,
        kiosk_id=kiosk_id,
        secret_token=kiosk_secret,
        timeout=10.0,
    )
    try:
        health_res = kiosk_client.health()
        assert health_res["status"] == "UP"

        ping_res = kiosk_client.ping(app_version="1.0.0-e2e")
        assert ping_res["offlineCacheTtlHours"] == 24
        assert ping_res.get("serverTime") is not None

        gallery = kiosk_client.fetch_gallery()
        assert gallery["siteId"] == site_id
        assert isinstance(gallery["templates"], list)

        pin_vault = kiosk_client.fetch_pin_verifiers()
        assert pin_vault["siteId"] == site_id
        assert isinstance(pin_vault["verifiers"], list)

        idem_key = f"e2e-online-{uuid.uuid4()}"
        punch_ts = datetime.now(UTC).isoformat()
        punch_1 = kiosk_client.send_punch(
            user_id=emp_id,
            punch_timestamp=punch_ts,
            capture_source="KIOSK_FACE",
            similarity_score=0.93,
            liveness_score=0.98,
            idempotency_key=idem_key,
        )
        assert punch_1["userId"] == emp_id
        assert int(punch_1["attendanceLogId"]) > 0
        e2e_context["online_punch_id"] = int(punch_1["attendanceLogId"])

        # Gửi lại đúng Idempotency-Key -> không tạo trùng bản ghi
        punch_2 = kiosk_client.send_punch(
            user_id=emp_id,
            punch_timestamp=punch_ts,
            capture_source="KIOSK_FACE",
            similarity_score=0.93,
            liveness_score=0.98,
            idempotency_key=idem_key,
        )
        assert int(punch_2["attendanceLogId"]) == int(punch_1["attendanceLogId"])
    finally:
        kiosk_client.close()

    with httpx.Client(timeout=10.0) as client:
        att_resp = client.get(
            _web_api("/admin/attendance"),
            headers=_auth_headers(admin_token),
            params={"userId": emp_id, "size": 20},
        )
        assert att_resp.status_code == 200, f"Admin attendance query failed: {att_resp.text}"
        att_page = att_resp.json()
        assert att_page["totalElements"] == 1
        assert att_page["content"][0]["recordId"] == e2e_context["online_punch_id"]
        assert att_page["content"][0]["kioskId"] == kiosk_id


def test_flow_3_sqlite_wal_offline_queue_and_sync_batch(
    e2e_context: dict[str, Any],
    tmp_path: Path,
) -> None:
    """Luồng 3: SQLiteQueueManager ghi ngoại tuyến & KioskHttpClient.sync_batch() đồng bộ lên Backend."""
    emp_id = int(e2e_context["employee"]["employeeId"])
    kiosk_id = str(e2e_context["kiosk"]["id"])
    kiosk_secret = str(e2e_context["kiosk_secret"])
    admin_token = str(e2e_context["admin_token"])

    # Chờ vượt cửa sổ COOLDOWN_SECONDS so với lượt chấm công trực tuyến ở Luồng 2
    time.sleep(max(COOLDOWN_SECONDS, 2) + 1.0)

    queue = SQLiteQueueManager(db_path=tmp_path / "kiosk_e2e_wal.db")
    offline_ts = datetime.now(UTC).isoformat()
    local_id = queue.enqueue_punch(
        employee_id=emp_id,
        capture_source="KIOSK_FACE",
        confidence_score=0.91,
        kiosk_id=kiosk_id,
        punch_timestamp=offline_ts,
    )
    assert queue.get_unsynced_count() == 1
    pending = queue.get_unsynced_punches(limit=10)
    assert len(pending) == 1

    kiosk_client = KioskHttpClient(
        base_url=E2E_BACKEND_URL,
        kiosk_id=kiosk_id,
        secret_token=kiosk_secret,
        timeout=10.0,
    )
    try:
        batch_res = kiosk_client.sync_batch(pending)
        assert batch_res["acceptedCount"] == 1, f"Batch sync failed: {batch_res}"
        assert str(local_id) in batch_res["syncedLocalIds"]
        assert batch_res["failedLocalIds"] == []
    finally:
        kiosk_client.close()

    updated = queue.mark_as_synced(batch_res["syncedLocalIds"])
    assert updated == 1
    assert queue.get_unsynced_count() == 0

    with httpx.Client(timeout=10.0) as client:
        att_resp = client.get(
            _web_api("/admin/attendance"),
            headers=_auth_headers(admin_token),
            params={"userId": emp_id, "size": 20},
        )
        assert att_resp.status_code == 200
        att_page = att_resp.json()
        assert att_page["totalElements"] == 2
        assert any(item.get("isOfflineSync") is True for item in att_page["content"])


def test_flow_4_stomp_instant_revocation_on_rotate_secret(e2e_context: dict[str, Any]) -> None:
    """Luồng 4: Xoay vòng kioskSecret thu hồi tức thì kết nối STOMP và vô hiệu hóa secret cũ (401)."""
    site_id = int(e2e_context["site"]["id"])
    kiosk_id = str(e2e_context["kiosk"]["id"])
    old_secret = str(e2e_context["kiosk_secret"])
    admin_token = str(e2e_context["admin_token"])

    received_errors: list[tuple[str, str]] = []
    worker = KioskStompWorker(
        ws_url=E2E_WS_URL,
        site_id=site_id,
        kiosk_id=kiosk_id,
        secret_token=old_secret,
        on_error=lambda code, desc: received_errors.append((code, desc)),
    )

    try:
        worker.start()
        deadline = time.monotonic() + 10.0
        while time.monotonic() < deadline and not worker._is_connected:
            time.sleep(0.1)
        assert worker._is_connected, f"KioskStompWorker không kết nối được tới {E2E_WS_URL}"
        assert worker._subscribed_topic == f"/topic/kiosk-gallery/{site_id}"

        with httpx.Client(timeout=10.0) as client:
            rot_resp = client.post(
                _web_api(f"/admin/kiosks/{kiosk_id}/rotate-secret"),
                headers=_auth_headers(admin_token),
            )
            assert rot_resp.status_code == 200, f"Rotate secret failed: {rot_resp.text}"
            new_secret = rot_resp.json()["kioskSecret"]
            assert new_secret and new_secret != old_secret

        revoke_deadline = time.monotonic() + 10.0
        while time.monotonic() < revoke_deadline and not worker.is_revoked:
            time.sleep(0.1)

        assert worker.is_revoked is True, "KioskStompWorker không nhận cờ thu hồi sau rotate-secret"
        assert any(code == "KIOSK_SECRET_ROTATED" for code, _ in received_errors), (
            f"Thiếu mã lỗi KIOSK_SECRET_ROTATED: {received_errors}"
        )
    finally:
        worker.stop()

    old_client = KioskHttpClient(
        base_url=E2E_BACKEND_URL,
        kiosk_id=kiosk_id,
        secret_token=old_secret,
        timeout=10.0,
    )
    try:
        with pytest.raises(KioskUnauthorizedError) as exc_info:
            old_client.health()
        assert exc_info.value.status_code == 401
    finally:
        old_client.close()

    new_client = KioskHttpClient(
        base_url=E2E_BACKEND_URL,
        kiosk_id=kiosk_id,
        secret_token=new_secret,
        timeout=10.0,
    )
    try:
        assert new_client.health()["status"] == "UP"
        e2e_context["kiosk_secret"] = new_secret
    finally:
        new_client.close()
