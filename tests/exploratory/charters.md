# Exploratory Testing Charters

Six time-boxed (45-minute) charters targeting the highest-risk technical, concurrency, security, and regulatory boundaries of the Face Attendance System (FAS). Follow the workflow, template, and debrief rules in [README.md](README.md).

---

## Charter 01: Kiosk Offline Queue and Secret Rotation

**Explore** Edge Kiosk SQLite WAL offline queue (`kiosk_local.db` / `offline_punches`) and recovery synchronization
**With** Kiosk simulator/app, Admin Web Portal (`/admin/kiosks`, `/admin/offline-sync-conflicts`), `POST /api/v1/admin/kiosks/{id}/rotate-secret`, `PUT /api/v1/admin/kiosks/{id}`, `POST /api/v1/kiosk/sync-batch`, `POST /api/v1/kiosk/ping`, `GET /api/v1/kiosk/dlq-resolutions`, STOMP endpoint `/ws`, and simulated network outage
**To discover** data loss, stuck `PENDING`/`FAILED_DLQ` records, secret-rotation loops, or improper handling when a Kiosk's credentials are rotated or revoked while pending punches exist locally.

### Risk Anchors & Probes

- References: `ADR-0002`, `stomp-websocket.yaml` (`KIOSK_SECRET_ROTATED`, `KIOSK_DEACTIVATED`).
- Queue 5+ punches offline (`idempotency_key`, `site_timezone`, mix of face and `offline_pin_verified` punches, including two punches within the 120-second cooldown window).
- While offline (and again while reconnected with an active STOMP session), trigger `POST /api/v1/admin/kiosks/{id}/rotate-secret` as `ROLE_ADMIN`.
- Repeat by disabling the Kiosk (`isActive=false` via `PUT /api/v1/admin/kiosks/{id}`).
- Verify:
  - Backend sends STOMP `ERROR` with `KIOSK_SECRET_ROTATED` / `KIOSK_DEACTIVATED` and forcibly disconnects the old session immediately.
  - Kiosk distinguishes `401`/`403` auth failures from transient network/`5xx` backoff (`min(10 * 2^min(fail, 5), 60) * U(0.8, 1.2)`) and does not drop or corrupt `PENDING` rows in SQLite WAL (`RPO = 0`).
  - After re-provisioning the new `X-Kiosk-Secret` and re-enabling the Kiosk, `sync-batch` drains idempotently (max 50/batch), enforces the authoritative 120s cooldown in PostgreSQL, and surfaces any rejected entries as `FAILED_DLQ` / `offline_sync_conflicts` (`OPEN`).
  - Verify `dlqResolutionCursor` clears `FAILED_DLQ` state cleanly on subsequent `ping` / `GET /api/v1/kiosk/dlq-resolutions` after HR/Admin resolves the conflict.

---

## Charter 02: Overnight Shifts Across Payroll Period Lock/Unlock Boundaries

**Explore** overnight shift evaluation (`shifts.is_overnight = true`) across payroll period state transitions (`OPEN` -> `LOCKED` -> `OPEN` via `/lock` and `/unlock`)
**With** Admin Web Portal (`/admin/shifts`, `/admin/payroll-periods`, `/admin/attendance`), `POST /api/v1/admin/shifts`, `POST /api/v1/admin/employee-shifts`, `POST /api/v1/admin/payroll-periods/{period}/lock`, `POST /api/v1/admin/payroll-periods/{period}/unlock`, `POST /api/v1/kiosk/punch`, `POST /api/v1/kiosk/sync-batch`, and PostgreSQL queries on `attendance_logs` / `payroll_periods`
**To discover** misattributed `workDate` values, midnight/end-of-month rollover bugs, blocked legitimate check-outs, stale `INCOMPLETE` flags, or RBAC bypasses around locked payroll periods.

### Risk Anchors & Probes

- References: `ADR-0006`, `schema.sql` (`shifts.is_overnight`, `payroll_periods.status IN ('OPEN', 'LOCKED')`).
- Configure an overnight shift crossing midnight (e.g., 22:00 to 06:00 next day) on the last day of a month (e.g., `2026-10-31 22:00` -> `2026-11-01 06:00` in `site_timezone = Asia/Ho_Chi_Minh`).
- Test both on-time and late check-out punches, plus an offline-synced check-out arriving after the period is locked.
- Attempt to lock period `2026-10` as `HR_MANAGER` and `ADMIN`; verify `HR_MANAGER` cannot call `POST /api/v1/admin/payroll-periods/{period}/unlock` (restricted to `ROLE_ADMIN`), while `ADMIN` can unlock with audit trail (`unlocked_by`).
- Verify:
  - Both check-in and check-out anchor to the intended shift `workDate` without timezone skew (UTC vs `Asia/Ho_Chi_Minh`).
  - Manual attendance edits, excuse approvals, and offline sync entries landing in a `LOCKED` period are rejected cleanly (or routed to `offline_sync_conflicts` for `sync-batch`) rather than silently mutating finalized payroll.
  - Unlocking and re-running timeline evaluation reconciles `INCOMPLETE`, `lateMinutes`, and `overtimeMinutes` accurately without duplicating logs.

---

## Charter 03: Biometric Consent Withdrawal with Offline Kiosk Gallery Cache

**Explore** biometric consent withdrawal and revocation propagation while Edge Kiosk holds an active offline gallery cache
**With** Employee Web Portal (`/employee/consent`, `/employee/data-requests`), DPO Portal (`/admin/compliance`), `POST /api/v1/employee/consent/withdraw`, `GET /api/v1/dpo/consent-withdrawals`, `GET /api/v1/dpo/retention-schedule`, `PATCH /api/v1/dpo/data-requests/{id}`, `GET /api/v1/kiosk/gallery`, `GET /api/v1/kiosk/pin-verifiers`, STOMP `/topic/kiosk-gallery/{siteId}`, and Kiosk SQLite clock/TTL controls
**To discover** stale biometric templates remaining active after withdrawal, out-of-order HTTP full-sync overwriting newer revocations, missed legal disposal windows, or offline TTL/clock-rollback bypasses.

### Risk Anchors & Probes

- References: Law 91/2025/QH15, Decree 356/2025/ND-CP, `stomp-websocket.yaml` (`DELETE_VECTOR`, `PIN_VERIFIER_INVALIDATED`, `kiosk_sync_watermark_seq`), `ADR-0002`.
- Enroll a synthetic user at Site A; confirm Kiosk holds their 512D templates in RAM/cache and records the current `watermark`.
- Trigger `POST /api/v1/employee/consent/withdraw` while (a) Kiosk is online and (b) Kiosk is temporarily disconnected.
- Also test an active `DSR ERASURE` flow via `DPO` and confirm immediate deletion vs. 7-day `consent_withdrawals.biometric_disposal_due_at` window (`is_active = false AND created_at <= withdrawn_at`) and 20-day `TERMINATED` window.
- Verify:
  - Online Kiosk receives `DELETE_VECTOR` on `/topic/kiosk-gallery/{siteId}` with a higher `watermark` and immediately stops recognizing the withdrawn user.
  - A delayed/stale `GET /api/v1/kiosk/gallery` response with an older `watermark` cannot resurrect a revoked template.
  - Reconnecting an offline Kiosk pulls updated `watermark` and purges withdrawn vectors before resuming normal recognition.
  - Setting system clock backwards past `last_seen_utc_epoch - 60s` or simulating disconnect beyond `offline_cache_ttl_hours` (default 24h) wipes RAM Gallery and rejects offline PIN verification (`OFFLINE_CACHE_EXPIRED`).
  - Verify `AuditLog` contains `CONSENT_WITHDRAWN` and zero raw embeddings or photos appear in logs/UI.

---

## Charter 04: Concurrency and Race Conditions

**Explore** concurrent administrative mutations on excuses, payroll period locking, and offline batch synchronization
**With** two separate authenticated browser sessions (or parallel HTTP requests via curl/Python), `POST /api/v1/admin/excuse-requests/{id}/approve`, `POST /api/v1/admin/excuse-requests/{id}/reject`, `POST /api/v1/admin/payroll-periods/{period}/lock`, `POST /api/v1/admin/offline-sync-conflicts/{id}/resolve`, and `POST /api/v1/kiosk/sync-batch`
**To discover** double-approval/split-state excuses, duplicate `AttendanceLog` entries, deadlocks across multi-user batches, lost updates when locking a period with pending excuses, or `No Self-Approval` bypasses.

### Risk Anchors & Probes

- References: `ADR-0007` (`NFR-15`), `ADR-0002` (`pg_advisory_xact_lock(user_id)`), `audit_logs.is_fallback_override`.
- Fire simultaneous `approve` and `reject` requests (and two simultaneous `approve` requests) for the exact same pending `excuse_request` from two different `HR_MANAGER`/`ADMIN` accounts.
- Race `POST /api/v1/admin/payroll-periods/{period}/lock` against an in-flight `approve` on an excuse belonging to that period.
- Submit two concurrent `sync-batch` calls containing overlapping `(user_id, punch_timestamp)` records for multiple users sorted in opposite orders to probe for PostgreSQL deadlocks.
- Attempt self-approval (`actorId == targetUserId`) on excuse approval, manual attendance edit, leave record, and `OfflineSyncConflict` resolution as both `HR_MANAGER` and `ADMIN`.
- Verify:
  - Exactly one excuse transition succeeds; the losing request fails deterministically with a conflict response (`409`) and leaves no duplicate `EXCUSE_APPROVED` attendance row.
  - Self-approval is always rejected with `403 SELF_APPROVAL_FORBIDDEN` and audited.
  - When `ADMIN` acts as fallback override on another user's record, `audit_logs.is_fallback_override = true` is persisted.
  - Multi-user concurrent `sync-batch` completes with zero deadlocks and enforces the 120s cooldown authoritatively in PostgreSQL.

---

## Charter 05: Security and Cross-Scope Trust Boundaries

**Explore** authorization boundaries, site isolation, STOMP topic access control, and sensitive data exposure across REST, WebSocket, logs, and UI
**With** four Web Portal accounts (`EMPLOYEE`, `HR_MANAGER`, `DPO`, `ADMIN`), two Sites (Site A and Site B), Kiosk credentials scoped to Site A, browser DevTools / STOMP test client, and backend/kiosk log inspection
**To discover** cross-site IDOR/data leakage, horizontal or vertical privilege escalation, unauthorized STOMP subscriptions, SoD violations, or leaks of keys, raw 512D embeddings, raw face images, PIN hashes, or OTP codes.

### Risk Anchors & Probes

- References: `ADR-0007`, `ADR-0003`, `ADR-0001`, `stomp-websocket.yaml`.
- As a `Kiosk` bound to Site A, attempt to subscribe to `/topic/kiosk-gallery/{siteBId}`, `/topic/live-attendance`, `/topic/kiosk-status`, and `/user/queue/enrollment`.
- As `ADMIN`, `HR_MANAGER`, `DPO`, and `EMPLOYEE` on `/ws-attendance`, attempt to subscribe to `/topic/kiosk-gallery/{siteAId}` (must be blocked so raw 512D vectors never reach Web Portal) and verify `EMPLOYEE`/`DPO` cannot subscribe to `/topic/live-attendance` or `/topic/kiosk-status`.
- Probe REST SoD boundaries:
  - `HR_MANAGER` trying to reset credentials or alter status of another `HR_MANAGER`, `DPO`, or `ADMIN` account (expect `403 SOD_VIOLATION`).
  - `ADMIN` trying to write `PATCH /api/v1/dpo/data-requests/{id}` (expect `403 SOD_VIOLATION`; `DPO` holds exclusive write).
  - Cross-site queries/mutations targeting entities outside `user_allowed_sites`.
  - Submitting tampered role/siteId/userId fields in JSON payloads to `/api/v1/employee/**` or `/api/v1/kiosk/**`.
- Inspect HTTP responses, STOMP frames, browser `localStorage`/`sessionStorage`, console logs, and backend/kiosk logs for:
  - AES-256-GCM master keys or secrets (`X-Kiosk-Secret`, JWT signing key)
  - Raw face frames / JPEG / PNG payloads (zero photo upload invariant)
  - Raw 512D embedding arrays in Web Portal traffic
  - PIN verifier hashes over STOMP (must only travel over HTTPS unicast `GET /api/v1/kiosk/pin-verifiers`)
  - Raw OTP codes in STOMP destination names or `/user/queue/enrollment` payloads

---

## Charter 06: Web Portal Network Resilience and Recovery

**Explore** Web Portal real-time feed, query caching, auth sync, and critical action forms under packet loss, high latency, and abrupt disconnects
**With** Chromium DevTools Network throttling (Slow 3G / Offline / Custom 3s latency), WebSocket close/reconnect testing on `/ws-attendance`, multi-tab browser session, and admin/employee routes (`/admin/dashboard`, `/admin/excuse-requests`, `/admin/payroll-periods`, `/admin/offline-sync-conflicts`, `/admin/kiosks`, `/employee/consent`, `/employee/data-requests`)
**To discover** silent stale dashboards, infinite retry storms, broken STOMP re-subscriptions, double-submitted mutations, lost error feedback, or inconsistent multi-tab auth state.

### Risk Anchors & Probes

- References: `stomp-websocket.yaml` (10s/10s heartbeat, `SESSION_REVOKED`, `ROLE_CHANGED`).
- Open `/admin/dashboard` with live attendance streaming; toggle Offline for 20-30 seconds (exceeding 10s heartbeat), punch on a Kiosk during the drop, then restore connectivity.
- Throttle API responses to 2-3 seconds and rapidly double-click / press Enter multiple times on mutating action buttons:
  - Approve / Reject excuse
  - Lock / Unlock payroll period
  - Resolve DLQ conflict
  - Rotate kiosk secret
  - Withdraw biometric consent / Submit DSR request
- Trigger a `ROLE_CHANGED` or `SESSION_REVOKED` event (e.g., logout or password change) in Tab 1 while Tab 2 is viewing a protected `/admin/**` page.
- Verify:
  - STOMP client reconnects cleanly without duplicate subscriptions (each new punch appears exactly once on the dashboard).
  - TanStack Query handles transient failures with bounded retries and surfaces clear error/retry UI rather than hanging skeletons or empty false-zero states.
  - Mutating buttons disable or guard in-flight requests so rapid clicks send at most one HTTP request and show clear optimistic/confirmed toast feedback.
  - Multi-tab sync logs out or redirects Tab 2 cleanly when the session is revoked, without leaving cached sensitive data visible.
