"""Async HTTP load test harness for the FAS attendance platform.

Pure Python (``asyncio`` + ``httpx``) with zero extra dependencies; designed to run
inside the ``kiosk-e2e-runner`` container against the ``docker-compose.e2e.yml`` stack
via Nginx reverse proxy (``http://fas-web``).

Biometric privacy invariant:
    This script never reads, creates, or uploads face images or raw camera frames.
    ``POST /api/v1/kiosk/punch`` only transmits match metadata (``userId``,
    ``punchTimestamp``, ``captureSource``, ``similarityScore``, ``livenessScore``)
    matching ``KioskPunchRequest`` in the backend contract.
"""

from __future__ import annotations

import argparse
import asyncio
import json
import math
import os
import random
import sys
import time
import uuid
from dataclasses import dataclass, field
from datetime import UTC, datetime
from typing import Any

import httpx

MODE_DEFAULTS: dict[str, dict[str, int]] = {
    "pipe-clean": {"duration": 15, "users": 2},
    "volume": {"duration": 60, "users": 10},
    "stress": {"duration": 60, "users": 30},
    "soak": {"duration": 300, "users": 5},
}

ENDPOINT_HEALTH = "GET /api/v1/kiosk/health"
ENDPOINT_PING = "POST /api/v1/kiosk/ping"
ENDPOINT_PUNCH = "POST /api/v1/kiosk/punch"
ENDPOINT_ADMIN_ATTENDANCE = "GET /api/v1/admin/attendance"
ENDPOINT_ADMIN_DASHBOARD = "GET /api/v1/admin/dashboard/summary"

# Weighted kiosk peak-hour mix (cumulative thresholds)
KIOSK_ACTION_WEIGHTS = (
    (ENDPOINT_HEALTH, 0.15),
    (ENDPOINT_PING, 0.30),
    (ENDPOINT_PUNCH, 1.00),
)


def percentile(values: list[float], pct: float) -> float:
    """Compute linear-interpolated percentile (0..100) for a non-empty list."""
    if not values:
        return 0.0
    ordered = sorted(values)
    if len(ordered) == 1:
        return round(ordered[0], 2)
    rank = (pct / 100.0) * (len(ordered) - 1)
    low = math.floor(rank)
    high = math.ceil(rank)
    if low == high:
        return round(ordered[low], 2)
    weight = rank - low
    return round(ordered[low] + (ordered[high] - ordered[low]) * weight, 2)


@dataclass
class EndpointStats:
    """Mutable accumulator for one HTTP endpoint."""

    latencies_ms: list[float] = field(default_factory=list)
    ok_2xx: int = 0
    err_4xx: int = 0
    err_5xx: int = 0
    err_network: int = 0
    cooldown_409: int = 0

    def record(self, latency_ms: float, status_code: int | None, is_cooldown: bool = False) -> None:
        self.latencies_ms.append(latency_ms)
        if status_code is None:
            self.err_network += 1
        elif 200 <= status_code < 300:
            self.ok_2xx += 1
        elif 400 <= status_code < 500:
            self.err_4xx += 1
            if is_cooldown:
                self.cooldown_409 += 1
        elif status_code >= 500:
            self.err_5xx += 1
        else:
            self.err_network += 1

    @property
    def total(self) -> int:
        return self.ok_2xx + self.err_4xx + self.err_5xx + self.err_network

    @property
    def total_errors(self) -> int:
        return self.err_4xx + self.err_5xx + self.err_network

    def summarize(self, elapsed_s: float) -> dict[str, Any]:
        total = self.total
        safe_elapsed = max(elapsed_s, 1e-6)
        return {
            "total": total,
            "ok2xx": self.ok_2xx,
            "err4xx": self.err_4xx,
            "err5xx": self.err_5xx,
            "errNetwork": self.err_network,
            "cooldown409": self.cooldown_409,
            "errorRate": round(self.total_errors / total, 5) if total else 0.0,
            "rps": round(total / safe_elapsed, 2),
            "minMs": round(min(self.latencies_ms), 2) if self.latencies_ms else 0.0,
            "meanMs": (
                round(sum(self.latencies_ms) / len(self.latencies_ms), 2)
                if self.latencies_ms
                else 0.0
            ),
            "p50Ms": percentile(self.latencies_ms, 50),
            "p95Ms": percentile(self.latencies_ms, 95),
            "p99Ms": percentile(self.latencies_ms, 99),
            "maxMs": round(max(self.latencies_ms), 2) if self.latencies_ms else 0.0,
        }


@dataclass
class RunMetrics:
    """Thread-safe (single event loop) metrics container for a test run or stress step."""

    endpoints: dict[str, EndpointStats] = field(default_factory=dict)

    def record(
        self,
        endpoint: str,
        latency_ms: float,
        status_code: int | None,
        is_cooldown: bool = False,
    ) -> None:
        bucket = self.endpoints.get(endpoint)
        if bucket is None:
            bucket = EndpointStats()
            self.endpoints[endpoint] = bucket
        bucket.record(latency_ms, status_code, is_cooldown=is_cooldown)

    def summarize(self, elapsed_s: float) -> dict[str, Any]:
        all_latencies: list[float] = []
        total = 0
        ok_2xx = 0
        err_4xx = 0
        err_5xx = 0
        err_network = 0
        cooldown_409 = 0
        per_endpoint: dict[str, dict[str, Any]] = {}

        for name in sorted(self.endpoints):
            stats = self.endpoints[name]
            per_endpoint[name] = stats.summarize(elapsed_s)
            all_latencies.extend(stats.latencies_ms)
            total += stats.total
            ok_2xx += stats.ok_2xx
            err_4xx += stats.err_4xx
            err_5xx += stats.err_5xx
            err_network += stats.err_network
            cooldown_409 += stats.cooldown_409

        total_errors = err_4xx + err_5xx + err_network
        safe_elapsed = max(elapsed_s, 1e-6)
        return {
            "elapsedSeconds": round(elapsed_s, 2),
            "totalRequests": total,
            "rps": round(total / safe_elapsed, 2),
            "ok2xx": ok_2xx,
            "err4xx": err_4xx,
            "err5xx": err_5xx,
            "errNetwork": err_network,
            "cooldown409": cooldown_409,
            "errorRate": round(total_errors / total, 5) if total else 0.0,
            "err4xxRate": round(err_4xx / total, 5) if total else 0.0,
            "err5xxRate": round(err_5xx / total, 5) if total else 0.0,
            "errNetworkRate": round(err_network / total, 5) if total else 0.0,
            "p50Ms": percentile(all_latencies, 50),
            "p95Ms": percentile(all_latencies, 95),
            "p99Ms": percentile(all_latencies, 99),
            "maxMs": round(max(all_latencies), 2) if all_latencies else 0.0,
            "endpoints": per_endpoint,
        }


@dataclass(frozen=True)
class BootstrapData:
    """Clean, isolated entities provisioned for a single load test run."""

    run_id: str
    admin_token: str
    site_id: int
    department_id: int
    shift_id: int
    employee_ids: list[int]
    kiosks: list[tuple[str, str]]  # (kiosk_id, kiosk_secret)


class EmployeeRotator:
    """Round-robin employee selector to avoid COOLDOWN_ACTIVE collisions."""

    def __init__(self, employee_ids: list[int]) -> None:
        self._ids = list(employee_ids)
        self._index = 0

    def next_id(self) -> int:
        emp_id = self._ids[self._index % len(self._ids)]
        self._index += 1
        return emp_id


def _api_url(base_url: str, path: str) -> str:
    return f"{base_url.rstrip('/')}/api/v1{path}"


def _auth_headers(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def _pick_kiosk_action(rng: random.Random) -> str:
    roll = rng.random()
    for endpoint, threshold in KIOSK_ACTION_WEIGHTS:
        if roll <= threshold:
            return endpoint
    return ENDPOINT_PUNCH


def _is_cooldown_response(resp: httpx.Response) -> bool:
    if resp.status_code != 409:
        return False
    try:
        body = resp.json()
        return isinstance(body, dict) and body.get("code") == "COOLDOWN_ACTIVE"
    except Exception:
        return False


async def bootstrap_environment(
    client: httpx.AsyncClient,
    base_url: str,
    admin_email: str,
    admin_password: str,
    kiosk_count: int,
    employee_count: int,
) -> BootstrapData:
    """Provision an isolated Site, Department, Shift, Employees, and Kiosks via Admin API."""
    run_id = uuid.uuid4().hex[:8].upper()

    login_resp = await client.post(
        _api_url(base_url, "/auth/login"),
        json={"identifier": admin_email, "password": admin_password},
    )
    if login_resp.status_code != 200:
        raise RuntimeError(
            f"Admin login failed: HTTP {login_resp.status_code} {login_resp.text[:300]}"
        )
    login_body = login_resp.json()
    admin_token = str(login_body["accessToken"])
    headers = _auth_headers(admin_token)

    site_resp = await client.post(
        _api_url(base_url, "/admin/sites"),
        headers=headers,
        json={"siteName": f"LoadTest Site {run_id}", "timezone": "Asia/Ho_Chi_Minh"},
    )
    if site_resp.status_code != 201:
        raise RuntimeError(f"Create site failed: HTTP {site_resp.status_code} {site_resp.text[:300]}")
    site_id = int(site_resp.json()["id"])

    dept_resp = await client.post(
        _api_url(base_url, "/admin/departments"),
        headers=headers,
        json={"departmentName": f"LoadTest Dept {run_id}", "siteId": site_id},
    )
    if dept_resp.status_code != 201:
        raise RuntimeError(
            f"Create department failed: HTTP {dept_resp.status_code} {dept_resp.text[:300]}"
        )
    dept_id = int(dept_resp.json()["id"])

    shift_resp = await client.post(
        _api_url(base_url, "/admin/shifts"),
        headers=headers,
        json={
            "shiftName": f"LoadTest Shift {run_id}",
            "startTime": "08:00:00",
            "endTime": "17:00:00",
            "workingDays": ["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"],
            "gracePeriodMinutes": 15,
        },
    )
    if shift_resp.status_code != 201:
        raise RuntimeError(
            f"Create shift failed: HTTP {shift_resp.status_code} {shift_resp.text[:300]}"
        )
    shift_id = int(shift_resp.json()["id"])

    # Create employees and kiosks sequentially to avoid race conditions on auto-generated
    # EMP-* / KSK-* codes in backend provisioning endpoints.
    employee_ids: list[int] = []
    for idx in range(employee_count):
        resp = await client.post(
            _api_url(base_url, "/admin/employees"),
            headers=headers,
            json={
                "fullName": f"Load Employee {run_id} {idx:03d}",
                "email": f"load.{run_id.lower()}.{idx:03d}@fas.com",
                "siteId": site_id,
                "departmentId": dept_id,
            },
        )
        if resp.status_code != 201:
            raise RuntimeError(
                f"Create employee #{idx} failed: HTTP {resp.status_code} {resp.text[:300]}"
            )
        employee_ids.append(int(resp.json()["employeeId"]))

    kiosks: list[tuple[str, str]] = []
    for idx in range(kiosk_count):
        resp = await client.post(
            _api_url(base_url, "/admin/kiosks"),
            headers=headers,
            json={
                "siteId": site_id,
                "locationName": f"LoadTest Gate {run_id} {idx:02d}",
                "offlineCacheTtlHours": 24,
            },
        )
        if resp.status_code != 201:
            raise RuntimeError(
                f"Create kiosk #{idx} failed: HTTP {resp.status_code} {resp.text[:300]}"
            )
        body = resp.json()
        kiosks.append((str(body["kiosk"]["id"]), str(body["kioskSecret"])))

    return BootstrapData(
        run_id=run_id,
        admin_token=admin_token,
        site_id=site_id,
        department_id=dept_id,
        shift_id=shift_id,
        employee_ids=employee_ids,
        kiosks=kiosks,
    )


async def _timed_request(
    client: httpx.AsyncClient,
    method: str,
    url: str,
    endpoint_label: str,
    metrics: RunMetrics,
    *,
    headers: dict[str, str] | None = None,
    params: dict[str, Any] | None = None,
    json_body: dict[str, Any] | None = None,
) -> None:
    started = time.perf_counter()
    status_code: int | None = None
    is_cooldown = False
    try:
        resp = await client.request(
            method,
            url,
            headers=headers,
            params=params,
            json=json_body,
        )
        status_code = resp.status_code
        is_cooldown = _is_cooldown_response(resp)
    except httpx.HTTPError:
        status_code = None
    elapsed_ms = (time.perf_counter() - started) * 1000.0
    metrics.record(endpoint_label, elapsed_ms, status_code, is_cooldown=is_cooldown)


async def virtual_kiosk_worker(
    worker_idx: int,
    client: httpx.AsyncClient,
    base_url: str,
    kiosk_id: str,
    kiosk_secret: str,
    rotator: EmployeeRotator,
    metrics: RunMetrics,
    stop_at: float,
    skip_think_time: bool,
) -> None:
    """Simulate one Edge Kiosk calling health, ping, and online punch endpoints."""
    rng = random.Random(worker_idx * 9973 + int(time.time()))
    base_headers = {
        "X-Kiosk-Id": kiosk_id,
        "X-Kiosk-Secret": kiosk_secret,
    }
    health_url = _api_url(base_url, "/kiosk/health")
    ping_url = _api_url(base_url, "/kiosk/ping")
    punch_url = _api_url(base_url, "/kiosk/punch")

    while time.monotonic() < stop_at:
        action = _pick_kiosk_action(rng)
        corr_id = str(uuid.uuid4())
        headers = {**base_headers, "X-Correlation-Id": corr_id}

        if action == ENDPOINT_HEALTH:
            await _timed_request(client, "GET", health_url, ENDPOINT_HEALTH, metrics, headers=headers)
        elif action == ENDPOINT_PING:
            await _timed_request(
                client,
                "POST",
                ping_url,
                ENDPOINT_PING,
                metrics,
                headers=headers,
                json_body={"appVersion": "1.0.0-loadtest", "dlqCount": 0, "clockSkewMs": 0},
            )
        else:
            emp_id = rotator.next_id()
            headers["Idempotency-Key"] = f"lt-{uuid.uuid4()}"
            await _timed_request(
                client,
                "POST",
                punch_url,
                ENDPOINT_PUNCH,
                metrics,
                headers=headers,
                json_body={
                    "userId": emp_id,
                    "punchTimestamp": datetime.now(UTC).isoformat(),
                    "captureSource": "KIOSK_FACE",
                    "similarityScore": 0.93,
                    "livenessScore": 0.98,
                },
            )

        if not skip_think_time:
            remaining = stop_at - time.monotonic()
            if remaining <= 0:
                break
            await asyncio.sleep(min(rng.uniform(0.3, 0.8), remaining))


async def virtual_admin_worker(
    client: httpx.AsyncClient,
    base_url: str,
    admin_token: str,
    site_id: int,
    metrics: RunMetrics,
    stop_at: float,
    skip_think_time: bool,
) -> None:
    """Simulate a concurrent HR/Admin user polling attendance logs and dashboard KPIs."""
    headers = _auth_headers(admin_token)
    attendance_url = _api_url(base_url, "/admin/attendance")
    dashboard_url = _api_url(base_url, "/admin/dashboard/summary")
    toggle = False

    while time.monotonic() < stop_at:
        if toggle:
            await _timed_request(
                client,
                "GET",
                attendance_url,
                ENDPOINT_ADMIN_ATTENDANCE,
                metrics,
                headers=headers,
                params={"size": 20},
            )
        else:
            await _timed_request(
                client,
                "GET",
                dashboard_url,
                ENDPOINT_ADMIN_DASHBOARD,
                metrics,
                headers=headers,
                params={"siteId": site_id},
            )
        toggle = not toggle
        remaining = stop_at - time.monotonic()
        if remaining <= 0:
            break
        delay = 0.05 if skip_think_time else random.uniform(0.5, 1.2)
        await asyncio.sleep(min(delay, remaining))


async def run_phase(
    client: httpx.AsyncClient,
    base_url: str,
    data: BootstrapData,
    rotator: EmployeeRotator,
    concurrency: int,
    duration_s: float,
    skip_think_time: bool,
    report_interval_s: float | None = None,
) -> dict[str, Any]:
    """Execute one load phase with ``concurrency`` kiosks plus 1 admin poller."""
    metrics = RunMetrics()
    started = time.monotonic()
    stop_at = started + duration_s

    tasks = [
        asyncio.create_task(
            virtual_kiosk_worker(
                worker_idx=i,
                client=client,
                base_url=base_url,
                kiosk_id=data.kiosks[i % len(data.kiosks)][0],
                kiosk_secret=data.kiosks[i % len(data.kiosks)][1],
                rotator=rotator,
                metrics=metrics,
                stop_at=stop_at,
                skip_think_time=skip_think_time,
            )
        )
        for i in range(concurrency)
    ]
    tasks.append(
        asyncio.create_task(
            virtual_admin_worker(
                client=client,
                base_url=base_url,
                admin_token=data.admin_token,
                site_id=data.site_id,
                metrics=metrics,
                stop_at=stop_at,
                skip_think_time=skip_think_time,
            )
        )
    )

    if report_interval_s is not None and report_interval_s > 0:
        while True:
            remaining = stop_at - time.monotonic()
            if remaining <= 0:
                break
            await asyncio.sleep(min(report_interval_s, remaining))
            snap = metrics.summarize(time.monotonic() - started)
            print(
                f"[soak +{snap['elapsedSeconds']:>6.1f}s] "
                f"reqs={snap['totalRequests']} rps={snap['rps']:.1f} "
                f"p95={snap['p95Ms']:.1f}ms err={snap['errorRate']*100:.2f}% "
                f"5xx={snap['err5xx']}",
                flush=True,
            )

    await asyncio.gather(*tasks)
    elapsed = time.monotonic() - started
    return metrics.summarize(elapsed)


def build_stress_steps(max_users: int) -> list[int]:
    """Build monotonic concurrency steps up to ``max_users``."""
    if max_users <= 3:
        return list(range(1, max_users + 1))
    raw = [
        max(1, max_users // 4),
        max(2, max_users // 2),
        max(3, (max_users * 3) // 4),
        max_users,
    ]
    return sorted(set(raw))


def print_summary_table(report: dict[str, Any]) -> None:
    """Print a concise per-endpoint latency and error summary table."""
    print("")
    print(
        f"Mode: {report['mode']} | Base URL: {report['baseUrl']} | "
        f"Users: {report['users']} | Elapsed: {report['elapsedSeconds']:.2f}s"
    )
    print(
        f"Total: {report['totalRequests']} reqs | RPS: {report['rps']:.2f} | "
        f"2xx: {report['ok2xx']} | 4xx: {report['err4xx']} (409 cooldown: {report['cooldown409']}) | "
        f"5xx: {report['err5xx']} | NetErr: {report['errNetwork']} | "
        f"ErrRate: {report['errorRate']*100:.2f}%"
    )
    print(
        f"Overall Latency (ms): p50={report['p50Ms']:.2f} | "
        f"p95={report['p95Ms']:.2f} | p99={report['p99Ms']:.2f} | max={report['maxMs']:.2f}"
    )

    if report.get("steps"):
        print("")
        print("Stress Ramp Steps:")
        print(f"{'Users':>6} {'Reqs':>8} {'RPS':>8} {'p50(ms)':>9} {'p95(ms)':>9} {'p99(ms)':>9} {'4xx':>5} {'5xx':>5} {'Net':>5} {'Err%':>7}")
        for step in report["steps"]:
            print(
                f"{step['users']:>6} {step['totalRequests']:>8} {step['rps']:>8.2f} "
                f"{step['p50Ms']:>9.2f} {step['p95Ms']:>9.2f} {step['p99Ms']:>9.2f} "
                f"{step['err4xx']:>5} {step['err5xx']:>5} {step['errNetwork']:>5} "
                f"{step['errorRate']*100:>6.2f}%"
            )

    print("")
    print(
        f"{'Endpoint':<38} {'Count':>7} {'RPS':>7} {'p50':>8} {'p95':>8} {'p99':>8} "
        f"{'4xx':>5} {'5xx':>5} {'Net':>5}"
    )
    print("-" * 100)
    for name, stats in report["endpoints"].items():
        print(
            f"{name:<38} {stats['total']:>7} {stats['rps']:>7.2f} "
            f"{stats['p50Ms']:>8.2f} {stats['p95Ms']:>8.2f} {stats['p99Ms']:>8.2f} "
            f"{stats['err4xx']:>5} {stats['err5xx']:>5} {stats['errNetwork']:>5}"
        )
    print("-" * 100)

    if report["slaEnforced"]:
        status_token = "[PASS]" if report["slaPassed"] else "[FAIL]"
        print(
            f"SLA Check {status_token}: p95={report['p95Ms']:.2f}ms (limit {report['p95LimitMs']:.2f}ms), "
            f"errorRate={report['errorRate']*100:.2f}% (limit {report['maxErrorRate']*100:.2f}%)"
        )
    else:
        print(f"SLA Check [INFO]: not enforced in '{report['mode']}' mode.")

    print("")
    print("--- JSON REPORT ---")
    print(json.dumps(report, indent=2))


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="FAS Async HTTP Load Test Harness")
    parser.add_argument(
        "--base-url",
        default=os.getenv("E2E_WEB_URL", "http://fas-web"),
        help="Target base URL (default: $E2E_WEB_URL or http://fas-web)",
    )
    parser.add_argument(
        "--mode",
        choices=("pipe-clean", "volume", "stress", "soak"),
        default="pipe-clean",
        help="Load test mode (default: pipe-clean)",
    )
    parser.add_argument(
        "--duration",
        type=int,
        default=None,
        help="Test duration in seconds (defaults vary by mode)",
    )
    parser.add_argument(
        "--users",
        type=int,
        default=None,
        help="Virtual kiosk users (max concurrency for stress mode)",
    )
    parser.add_argument(
        "--p95-ms",
        type=float,
        default=500.0,
        help="p95 latency SLA threshold in ms (default: 500)",
    )
    parser.add_argument(
        "--max-error-rate",
        type=float,
        default=0.01,
        help="Max allowed error rate 0..1 (default: 0.01)",
    )
    parser.add_argument(
        "--admin-email",
        default=os.getenv("BOOTSTRAP_ADMIN_EMAIL", "admin@fas.com"),
        help="Bootstrap admin email (default: $BOOTSTRAP_ADMIN_EMAIL)",
    )
    parser.add_argument(
        "--admin-password",
        default=os.getenv("BOOTSTRAP_ADMIN_PASSWORD", "Admin@123456"),
        help="Bootstrap admin password (default: $BOOTSTRAP_ADMIN_PASSWORD)",
    )
    parser.add_argument(
        "--kiosk-secret",
        default=os.getenv("KIOSK_SECRET_TOKEN", ""),
        help="Optional fallback kiosk secret env value (provisioned kiosks use per-kiosk secrets)",
    )
    return parser.parse_args(argv)


async def async_main(args: argparse.Namespace) -> int:
    defaults = MODE_DEFAULTS[args.mode]
    duration = args.duration if args.duration is not None else defaults["duration"]
    users = args.users if args.users is not None else defaults["users"]
    if duration <= 0 or users <= 0:
        print("Error: --duration and --users must be positive integers.", file=sys.stderr)
        return 2

    # Size the employee pool so rotating punches stay comfortably outside COOLDOWN_SECONDS.
    cooldown_s = max(1, int(os.getenv("COOLDOWN_SECONDS", "2")))
    if args.mode == "stress":
        employee_count = min(max(users * 5, cooldown_s * users * 2, 40), 150)
    else:
        employee_count = min(max(users * 5, cooldown_s * users * 2, 20), 150)

    limits = httpx.Limits(
        max_connections=max(users * 2 + 10, 50),
        max_keepalive_connections=max(users + 10, 30),
    )
    timeout = httpx.Timeout(15.0, connect=5.0)

    async with httpx.AsyncClient(limits=limits, timeout=timeout) as client:
        print(
            f"Bootstrapping run (mode={args.mode}, users={users}, "
            f"employees={employee_count}, base_url={args.base_url})...",
            flush=True,
        )
        data = await bootstrap_environment(
            client=client,
            base_url=args.base_url,
            admin_email=args.admin_email,
            admin_password=args.admin_password,
            kiosk_count=users,
            employee_count=employee_count,
        )
        print(
            f"Bootstrap complete: runId={data.run_id}, siteId={data.site_id}, "
            f"deptId={data.department_id}, shiftId={data.shift_id}, "
            f"employees={len(data.employee_ids)}, kiosks={len(data.kiosks)}",
            flush=True,
        )

        rotator = EmployeeRotator(data.employee_ids)
        steps_summary: list[dict[str, Any]] = []

        if args.mode == "stress":
            steps = build_stress_steps(users)
            step_duration = max(5.0, duration / len(steps))
            agg_endpoints: dict[str, dict[str, Any]] = {}
            total_reqs = 0
            ok_2xx = 0
            err_4xx = 0
            err_5xx = 0
            err_net = 0
            cooldown_409 = 0
            total_elapsed = 0.0
            peak_p50 = 0.0
            peak_p95 = 0.0
            peak_p99 = 0.0
            peak_max = 0.0

            for step_users in steps:
                print(
                    f"[stress] Running step concurrency={step_users} for {step_duration:.1f}s (no think time)...",
                    flush=True,
                )
                step_res = await run_phase(
                    client=client,
                    base_url=args.base_url,
                    data=data,
                    rotator=rotator,
                    concurrency=step_users,
                    duration_s=step_duration,
                    skip_think_time=True,
                )
                step_res["users"] = step_users
                steps_summary.append(step_res)

                total_reqs += step_res["totalRequests"]
                ok_2xx += step_res["ok2xx"]
                err_4xx += step_res["err4xx"]
                err_5xx += step_res["err5xx"]
                err_net += step_res["errNetwork"]
                cooldown_409 += step_res["cooldown409"]
                total_elapsed += step_res["elapsedSeconds"]
                peak_p50 = max(peak_p50, step_res["p50Ms"])
                peak_p95 = max(peak_p95, step_res["p95Ms"])
                peak_p99 = max(peak_p99, step_res["p99Ms"])
                peak_max = max(peak_max, step_res["maxMs"])
                for ep, st in step_res["endpoints"].items():
                    agg_endpoints[ep] = st

            total_errors = err_4xx + err_5xx + err_net
            safe_elapsed = max(total_elapsed, 1e-6)
            summary: dict[str, Any] = {
                "elapsedSeconds": round(total_elapsed, 2),
                "totalRequests": total_reqs,
                "rps": round(total_reqs / safe_elapsed, 2),
                "ok2xx": ok_2xx,
                "err4xx": err_4xx,
                "err5xx": err_5xx,
                "errNetwork": err_net,
                "cooldown409": cooldown_409,
                "errorRate": round(total_errors / total_reqs, 5) if total_reqs else 0.0,
                "err4xxRate": round(err_4xx / total_reqs, 5) if total_reqs else 0.0,
                "err5xxRate": round(err_5xx / total_reqs, 5) if total_reqs else 0.0,
                "errNetworkRate": round(err_net / total_reqs, 5) if total_reqs else 0.0,
                "p50Ms": round(peak_p50, 2),
                "p95Ms": round(peak_p95, 2),
                "p99Ms": round(peak_p99, 2),
                "maxMs": round(peak_max, 2),
                "endpoints": agg_endpoints,
            }
        else:
            report_interval = min(30.0, max(5.0, duration / 5.0)) if args.mode == "soak" else None
            summary = await run_phase(
                client=client,
                base_url=args.base_url,
                data=data,
                rotator=rotator,
                concurrency=users,
                duration_s=float(duration),
                skip_think_time=False,
                report_interval_s=report_interval,
            )

    sla_enforced = args.mode in ("pipe-clean", "volume")
    sla_passed = (
        summary["totalRequests"] > 0
        and summary["p95Ms"] <= args.p95_ms
        and summary["errorRate"] <= args.max_error_rate
    )

    report = {
        "runId": data.run_id,
        "mode": args.mode,
        "baseUrl": args.base_url,
        "users": users,
        "configuredDurationSeconds": duration,
        "p95LimitMs": args.p95_ms,
        "maxErrorRate": args.max_error_rate,
        "slaEnforced": sla_enforced,
        "slaPassed": sla_passed,
        "steps": steps_summary,
        **summary,
    }
    print_summary_table(report)

    if sla_enforced and not sla_passed:
        return 1
    return 0


def main() -> None:
    args = parse_args()
    try:
        exit_code = asyncio.run(async_main(args))
    except KeyboardInterrupt:
        exit_code = 130
    except Exception as exc:
        print(f"[FAIL] Load test aborted: {exc}", file=sys.stderr)
        exit_code = 1
    raise SystemExit(exit_code)


if __name__ == "__main__":
    main()
