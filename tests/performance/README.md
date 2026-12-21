# FAS Performance & Load Testing

Pure Python (`asyncio` + `httpx`) load test harness targeting the full-stack Docker staging environment (`docker-compose.e2e.yml`: Nginx `fas-web` -> Spring Boot `fas-backend` -> PostgreSQL 16 `fas-postgres`). Zero extra dependencies are required; it runs directly inside the `kiosk-e2e-runner` container.

## Modes

| Mode | Default Duration | Default Users | Think Time | SLA Exit Gate | Purpose |
| --- | ---: | ---: | --- | --- | --- |
| `pipe-clean` | 15s | 2 | 0.3s–0.8s (kiosk), 0.5s–1.2s (admin) | Enforced (`exit 1` on breach) | Quick sanity check confirming bootstrap, routing, headers, and baseline latency |
| `volume` | 60s | 10 | 0.3s–0.8s (kiosk), 0.5s–1.2s (admin) | Enforced (`exit 1` on breach) | Sustained peak-hour attendance traffic simulation |
| `stress` | 60s | 30 (max) | None (0s kiosk, 0.05s admin) | Informational only | Ramps concurrency in steps to identify saturation and degradation thresholds |
| `soak` | 300s | 5 | 0.3s–0.8s (kiosk), 0.5s–1.2s (admin) | Informational only | Extended steady load with periodic snapshots to spot latency drift or leaks |

Default SLA thresholds: `--p95-ms 500` and `--max-error-rate 0.01` (1%).

## One-Command Execution

Run against the local `docker-compose.e2e.yml` staging stack (PowerShell):

```powershell
# 1. Start the staging stack (add --build if images are not built yet)
docker compose -f docker-compose.e2e.yml up -d fas-postgres fas-backend fas-web --wait

# 2. Run pipe-clean (15s, 2 users)
docker compose -f docker-compose.e2e.yml run --rm -v "${PWD}/tests/performance:/tests/performance:ro" kiosk-e2e-runner python /tests/performance/load_test.py --mode pipe-clean --duration 15 --users 2

# 3. Run volume (20s, 10 users)
docker compose -f docker-compose.e2e.yml run --rm -v "${PWD}/tests/performance:/tests/performance:ro" kiosk-e2e-runner python /tests/performance/load_test.py --mode volume --duration 20 --users 10

# 4. Run stress ramp (60s, up to 30 users)
docker compose -f docker-compose.e2e.yml run --rm -v "${PWD}/tests/performance:/tests/performance:ro" kiosk-e2e-runner python /tests/performance/load_test.py --mode stress --duration 60 --users 30

# 5. Run soak (300s, 5 users)
docker compose -f docker-compose.e2e.yml run --rm -v "${PWD}/tests/performance:/tests/performance:ro" kiosk-e2e-runner python /tests/performance/load_test.py --mode soak --duration 300 --users 5

# 6. Tear down stack and clean up tmpfs state
docker compose -f docker-compose.e2e.yml down -v --remove-orphans
```

### CLI Options

| Flag | Default | Description |
| --- | --- | --- |
| `--base-url` | `$E2E_WEB_URL` or `http://fas-web` | Target base URL (routes through Nginx reverse proxy) |
| `--mode` | `pipe-clean` | `pipe-clean`, `volume`, `stress`, or `soak` |
| `--duration` | Per mode | Total test duration in seconds |
| `--users` | Per mode | Virtual kiosk users (peak step for `stress`) |
| `--p95-ms` | `500` | Maximum allowed overall p95 latency (ms) |
| `--max-error-rate` | `0.01` | Maximum allowed error rate (`0..1`) |
| `--admin-email` | `$BOOTSTRAP_ADMIN_EMAIL` | Admin account used for bootstrap and polling |
| `--admin-password` | `$BOOTSTRAP_ADMIN_PASSWORD` | Admin password used for bootstrap login |
| `--kiosk-secret` | `$KIOSK_SECRET_TOKEN` | Accepted for env compatibility; newly provisioned kiosks use their own one-time secret returned by `POST /api/v1/admin/kiosks` |

## Load Model

1. **Isolated Auto-Bootstrap (via Nginx `http://fas-web`):**
   - Logs in via `POST /api/v1/auth/login`.
   - Creates a unique `Site`, `Department`, and `Shift` using auto-generated backend codes (`SITE-*`, `DEPT-*`, `SHF-*`).
   - Provisions a pool of unique `Employee` records (`EMP-*`) and per-virtual-user `Kiosk` stations (`KSK-*`) with one-time `kioskSecret` credentials.
2. **Virtual Kiosk Users (`N` concurrent coroutines):**
   - Authenticate via `X-Kiosk-Id` and `X-Kiosk-Secret`, plus `X-Correlation-Id` on every request.
   - Weighted action mix modeling peak check-in/check-out hour:
     - `GET /api/v1/kiosk/health` (15%)
     - `POST /api/v1/kiosk/ping` (15%)
     - `POST /api/v1/kiosk/punch` (70%) — sends a unique `Idempotency-Key` per punch and rotates across employees round-robin to avoid `COOLDOWN_ACTIVE` (`409`) collisions under staging cooldown (`COOLDOWN_SECONDS=2`).
   - **Zero photo upload invariant:** Only match metadata (`userId`, `punchTimestamp`, `captureSource`, `similarityScore`, `livenessScore`) is sent to `/api/v1/kiosk/punch`; raw frames or photos are never created or transmitted.
3. **Virtual Admin User (1 concurrent coroutine):**
   - Alternates `GET /api/v1/admin/attendance?size=20` and `GET /api/v1/admin/dashboard/summary?siteId=<id>` while kiosks punch.
4. **Output:**
   - Prints a concise summary table (total requests, RPS, `2xx`/`4xx`/`5xx`/network errors, `409 COOLDOWN_ACTIVE` count, and `p50`/`p95`/`p99`/`max` latency per endpoint), followed by a machine-readable JSON report after `--- JSON REPORT ---`.

## Infrastructure KPIs to Monitor

Run these alongside `volume`, `stress`, or `soak` tests in a separate terminal:

- **Container CPU / Memory / Network:**
  ```powershell
  docker stats fas-postgres-e2e fas-backend-e2e fas-web-e2e
  ```
- **Spring Boot Actuator & Prometheus metrics (`staging` profile):**
  `application-staging.yml` exposes `health`, `info`, `metrics`, and `prometheus` on port `8080` inside the Docker network (`hikaricp` pool size is configured to `maximum-pool-size: 10`, `minimum-idle: 10`). Note that `SecurityConfig` permits `/actuator/health` and `/actuator/info` unauthenticated; authenticated access is required for `/actuator/metrics` and `/actuator/prometheus`:
  - `hikaricp_connections_active` / `hikaricp_connections_pending` (watch for pool saturation > 0 pending)
  - `hikaricp_connections_acquire_seconds_max`
  - `http_server_requests_seconds` (latency distribution & 5xx counts)
  - `jvm_memory_used_bytes` / `jvm_gc_pause_seconds` (watch for upward trend during `soak`)
  - `process_cpu_usage` / `system_cpu_usage`
- **PostgreSQL Advisory Lock & Connection Pressure:**
  ```powershell
  docker exec fas-postgres-e2e psql -U fas_e2e -d fas_e2e_db -c "SELECT state, wait_event_type, count(*) FROM pg_stat_activity GROUP BY 1,2;"
  ```
  Each `POST /api/v1/kiosk/punch` acquires `pg_advisory_xact_lock(user_id)` inside PostgreSQL to enforce the cooldown authoritatively. Sustained lock waits indicate employee hot-spotting or under-sized DB resources.
