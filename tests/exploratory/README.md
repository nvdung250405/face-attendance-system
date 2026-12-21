# Exploratory Testing (SBTM)

This directory contains the Session-Based Test Management (SBTM) workflow and risk-driven charters for the Face Attendance System (FAS). Exploratory sessions complement automated unit, integration, contract, and E2E suites by targeting complex interactions across Edge Kiosk, Central Backend, Web Portal, and compliance workflows.

## 1. 45-Minute Time-Boxed Session Workflow

Each session runs strictly within a 45-minute uninterrupted window against a known test environment (staging or local Docker stack).

| Phase | Duration | Activities |
| --- | --- | --- |
| 1. Setup & Charter Confirmation | 5 min | Pick one charter from [charters.md](charters.md). Verify environment state (PostgreSQL, backend, web portal, kiosk simulator/app, test accounts, seed data). Confirm logging tools (browser DevTools, backend logs, SQLite WAL inspector). |
| 2. Exploration & Execution | 30 min | Execute charter probes dynamically. Vary inputs, timing, ordering, network conditions, and actor roles. Follow anomalies immediately while staying aligned to the charter mission. Record raw notes, timestamps, HTTP status codes, STOMP frames, and screenshots as you go. |
| 3. Bug Investigation & Note Cleanup | 7 min | Reproduce any suspected defect once to isolate minimal steps and check whether it affects other roles/sites/endpoints. Classify severity, attach evidence paths, and separate confirmed bugs from open questions. |
| 4. Wrap-Up & Status Tagging | 3 min | Calculate approximate T/B/S time breakdown (must sum to 100%). Assign session status token (`[PASS]`, `[FAIL]`, or `[BLOCKED]`). Save the completed session note under `tests/reports/exploratory/` (local, gitignored) or attach it to the release ticket. |

### Guardrails

- Do not mix real biometric photos, production secrets, or personal data in exploratory sessions. Use synthetic embeddings and seeded test credentials only.
- Record zero raw face images or AES-256-GCM keys in notes or screenshots. Redact bearer tokens and `X-Kiosk-Secret` values before sharing evidence.
- If a session stalls on an environment outage for more than 10 minutes, stop, mark the session `[BLOCKED]`, and document the blocker.
- If a new high-risk area surfaces mid-session, log it as an "Opportunity / Follow-up Charter" rather than derailing the current time-box.

## 2. Session Notes Template

Copy the block below for each executed session.

```markdown
# SBTM Session Note: <CHARTER-ID> - <Short Title>

- **Status:** [PASS] | [FAIL] | [BLOCKED]
- **Date / Time (UTC+7):** YYYY-MM-DD HH:MM - HH:MM (45 min)
- **Tester:** <Name>
- **Reviewer (Debrief):** <Name>
- **Environment / Commit:** <branch / SHA / Docker or local URL>
- **Accounts / Kiosk IDs Used:** <synthetic identifiers only>

## Charter

Explore <target> With <resources> To discover <information>.

## Task / Time Breakdown (TBS)

- **Test Design & Execution (T):** __%
- **Bug Investigation & Reporting (B):** __%
- **Session Setup (S):** __%
- **On-Charter vs Opportunity:** __% on-charter / __% opportunity

## Risks & Areas Covered

- <Component, endpoint, STOMP topic, or invariant exercised>

## Observations

- <Neutral factual observations with UTC timestamps, HTTP status, or STOMP frame type>

## Questions / Spec Clarifications

- [ ] <Ambiguous behavior or contract gap requiring Product/Backend/DPO confirmation>

## Bugs & Anomalies

| ID | Severity | Status | Summary | Repro / Evidence |
| --- | --- | --- | --- | --- |
| BUG-01 | Critical / High / Medium / Low | Open / Fixed / Duplicate | <Concise impact> | <Steps + log/screenshot path> |

## Evidence & Log Links

- Backend logs: <path or query snippet>
- Kiosk SQLite / runtime logs: <path>
- Web Portal HAR / DevTools / screenshots: <path>
- AuditLog / DB query results: <redacted snippet>

## Follow-Up Charters & Regression Candidates

- <Candidate automated test to add in pytest / Maven / Playwright>
- <New exploratory charter idea>
```

## 3. Debrief Rules Before Release / UAT Sign-Off

Every high-risk release candidate or UAT milestone requires a short (10-15 minute) debrief covering all executed charters before sign-off.

1. **All 6 High-Risk Charters Executed:** Every charter in [charters.md](charters.md) must have a completed session note against the release candidate build (no skipped charter without written waiver from Tech Lead / QA Lead).
2. **Evidence Verification (Past, Results, Obstacles, Outlook, Feelings):**
   - Review what actually ran vs. planned charter scope.
   - Verify concrete evidence exists for every `[PASS]` claim on security, privacy, or concurrency invariants (AuditLog row, HTTP status code, STOMP ERROR frame, or DB state query).
   - Inspect all `[BLOCKED]` items and open questions for hidden release risk.
3. **Zero Unresolved Release-Blocking Defects:**
   - Any Critical or High finding touching biometric privacy (Law 91/2025/QH15, Decree 356/2025/ND-CP), `No Self-Approval` / SoD (`ADR-0007`), payroll integrity, offline queue data loss (`RPO = 0`), or secret/PII leakage blocks release until fixed and re-tested.
   - Medium/Low defects must have an owner, ticket ID, and explicit deferral rationale.
4. **Regression Conversion:**
   - Every confirmed High/Critical bug discovered during exploratory testing must produce a targeted automated regression test in the owning subsystem (`apps/backend-service`, `apps/kiosk-app`, or `apps/web-portal`) or a follow-up task ticket before UAT sign-off.
5. **Sign-Off Record:**
   - Debrief outcome is recorded as `[APPROVED]` or `[REQUEST_CHANGES]` with date, reviewer name, commit SHA, and links to the reviewed session notes.
   - Re-run affected charters whenever fixes touch auth/RBAC, STOMP routing, `sync-batch`, payroll locking, consent withdrawal, or SQLite WAL durability.
