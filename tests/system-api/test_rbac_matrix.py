"""Kiểm thử Ma trận Phân quyền RBAC 4 vai trò (ADMIN, HR_MANAGER, DPO, EMPLOYEE) + Unauthenticated.

Tự khởi tạo tài khoản cho từng vai trò từ tài khoản Admin bootstrap (không phụ thuộc seed cứng),
khẳng định chính xác mã HTTP 200 vs 401 vs 403 và chuẩn RFC 9457 `application/problem+json`.
"""

from __future__ import annotations

import os
import uuid
from typing import Any

import httpx
import pytest

E2E_WEB_URL = os.getenv("E2E_WEB_URL", "http://localhost:3000").rstrip("/")
BOOTSTRAP_ADMIN_EMAIL = os.getenv("BOOTSTRAP_ADMIN_EMAIL", "admin@fas.com")
BOOTSTRAP_ADMIN_PASSWORD = os.getenv("BOOTSTRAP_ADMIN_PASSWORD", "Admin@123456")

ACTORS = ("UNAUTHENTICATED", "ADMIN", "HR_MANAGER", "DPO", "EMPLOYEE")

# Ma trận kỳ vọng theo @PreAuthorize và SecurityConfig của Backend + OpenAPI v1.0
RBAC_GET_MATRIX: list[tuple[str, dict[str, int]]] = [
    (
        "/admin/employees",
        {
            "UNAUTHENTICATED": 401,
            "ADMIN": 200,
            "HR_MANAGER": 200,
            "DPO": 403,
            "EMPLOYEE": 403,
        },
    ),
    (
        "/admin/sites",
        {
            "UNAUTHENTICATED": 401,
            "ADMIN": 200,
            "HR_MANAGER": 200,
            "DPO": 403,
            "EMPLOYEE": 403,
        },
    ),
    (
        "/admin/shifts",
        {
            "UNAUTHENTICATED": 401,
            "ADMIN": 200,
            "HR_MANAGER": 200,
            "DPO": 403,
            "EMPLOYEE": 403,
        },
    ),
    (
        "/admin/kiosks",
        {
            "UNAUTHENTICATED": 401,
            "ADMIN": 200,
            "HR_MANAGER": 403,
            "DPO": 403,
            "EMPLOYEE": 403,
        },
    ),
    (
        "/admin/audit-logs",
        {
            "UNAUTHENTICATED": 401,
            "ADMIN": 200,
            "HR_MANAGER": 403,
            "DPO": 403,
            "EMPLOYEE": 403,
        },
    ),
    (
        "/dpo/consents",
        {
            "UNAUTHENTICATED": 401,
            "ADMIN": 200,
            "HR_MANAGER": 403,
            "DPO": 200,
            "EMPLOYEE": 403,
        },
    ),
    (
        "/dpo/retention-schedule",
        {
            "UNAUTHENTICATED": 401,
            "ADMIN": 200,
            "HR_MANAGER": 403,
            "DPO": 200,
            "EMPLOYEE": 403,
        },
    ),
    (
        "/employee/attendance",
        {
            "UNAUTHENTICATED": 401,
            "ADMIN": 200,
            "HR_MANAGER": 200,
            "DPO": 200,
            "EMPLOYEE": 200,
        },
    ),
    (
        "/employee/excuse-requests",
        {
            "UNAUTHENTICATED": 401,
            "ADMIN": 200,
            "HR_MANAGER": 200,
            "DPO": 200,
            "EMPLOYEE": 200,
        },
    ),
]


def _web_api(path: str) -> str:
    return f"{E2E_WEB_URL}/api/v1{path}"


def _login(client: httpx.Client, identifier: str, password: str) -> dict[str, Any]:
    resp = client.post(
        _web_api("/auth/login"),
        json={"identifier": identifier, "password": password},
    )
    assert resp.status_code == 200, f"Login failed for {identifier}: {resp.status_code} {resp.text}"
    return resp.json()


def _assert_problem_json(resp: httpx.Response, expected_status: int) -> None:
    content_type = resp.headers.get("content-type", "")
    assert "application/problem+json" in content_type.lower(), (
        f"Expected application/problem+json for HTTP {expected_status}, got '{content_type}' body={resp.text}"
    )
    payload = resp.json()
    assert payload.get("status") == expected_status
    assert bool(payload.get("detail") or payload.get("title") or payload.get("code"))


@pytest.fixture(scope="module")
def role_tokens() -> dict[str, str]:
    """Tạo mới 3 tài khoản (HR_MANAGER, DPO, EMPLOYEE) từ Admin bootstrap và thu thập JWT thật."""
    run_id = uuid.uuid4().hex[:8].lower()
    tokens: dict[str, str] = {}

    with httpx.Client(timeout=15.0) as client:
        admin_login = _login(client, BOOTSTRAP_ADMIN_EMAIL, BOOTSTRAP_ADMIN_PASSWORD)
        admin_token = admin_login["accessToken"]
        tokens["ADMIN"] = admin_token
        admin_headers = {"Authorization": f"Bearer {admin_token}"}

        site_resp = client.post(
            _web_api("/admin/sites"),
            headers=admin_headers,
            json={"siteName": f"RBAC Site {run_id}", "timezone": "Asia/Ho_Chi_Minh"},
        )
        assert site_resp.status_code == 201, f"Create site failed: {site_resp.text}"
        site_id = int(site_resp.json()["id"])

        for target_role in ("HR_MANAGER", "DPO", "EMPLOYEE"):
            email = f"rbac.{target_role.lower()}.{run_id}@fas.com"
            create_resp = client.post(
                _web_api("/admin/employees"),
                headers=admin_headers,
                json={
                    "fullName": f"RBAC {target_role} {run_id}",
                    "email": email,
                    "siteId": site_id,
                },
            )
            assert create_resp.status_code == 201, (
                f"Create employee for {target_role} failed: {create_resp.text}"
            )
            emp_body = create_resp.json()
            user_id = int(emp_body["employeeId"])
            temp_password = emp_body["temporaryPassword"]
            assert temp_password, f"Missing temporaryPassword for {email}"
            assert emp_body["role"] == "EMPLOYEE"

            if target_role != "EMPLOYEE":
                role_resp = client.patch(
                    _web_api(f"/admin/users/{user_id}/role"),
                    headers=admin_headers,
                    json={"role": target_role},
                )
                assert role_resp.status_code == 200, (
                    f"Promote role {target_role} failed: {role_resp.status_code} {role_resp.text}"
                )
                assert role_resp.json()["role"] == target_role

            user_login = _login(client, email, temp_password)
            assert user_login["user"]["role"] == target_role
            tokens[target_role] = user_login["accessToken"]

    return tokens


@pytest.mark.parametrize("endpoint,expected_by_actor", RBAC_GET_MATRIX)
def test_rbac_get_matrix_and_rfc9457_errors(
    role_tokens: dict[str, str],
    endpoint: str,
    expected_by_actor: dict[str, int],
) -> None:
    """Khẳng định chính xác HTTP 200/401/403 và Content-Type application/problem+json trên mọi endpoint."""
    with httpx.Client(timeout=10.0) as client:
        for actor in ACTORS:
            headers = {}
            if actor != "UNAUTHENTICATED":
                headers["Authorization"] = f"Bearer {role_tokens[actor]}"

            resp = client.get(_web_api(endpoint), headers=headers)
            expected_status = expected_by_actor[actor]
            assert resp.status_code == expected_status, (
                f"RBAC mismatch for {actor} GET {endpoint}: "
                f"expected={expected_status}, actual={resp.status_code}, body={resp.text}"
            )
            if expected_status in (401, 403):
                _assert_problem_json(resp, expected_status)


def test_rbac_admin_only_site_creation_denied_for_non_admin(role_tokens: dict[str, str]) -> None:
    """Khẳng định endpoint độc quyền ADMIN (`POST /api/v1/admin/sites`) từ chối HR_MANAGER/DPO/EMPLOYEE (403) và Unauth (401)."""
    payload = {"siteName": f"Unauthorized Site {uuid.uuid4().hex[:6]}", "timezone": "Asia/Ho_Chi_Minh"}
    with httpx.Client(timeout=10.0) as client:
        unauth_resp = client.post(_web_api("/admin/sites"), json=payload)
        assert unauth_resp.status_code == 401
        _assert_problem_json(unauth_resp, 401)

        for role in ("HR_MANAGER", "DPO", "EMPLOYEE"):
            resp = client.post(
                _web_api("/admin/sites"),
                headers={"Authorization": f"Bearer {role_tokens[role]}"},
                json=payload,
            )
            assert resp.status_code == 403, f"Expected 403 for {role}, got {resp.status_code}: {resp.text}"
            _assert_problem_json(resp, 403)
