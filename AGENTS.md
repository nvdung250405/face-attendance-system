# Behavioral Guidelines (AGENTS.md)

Bias toward caution over speed and toward the smallest complete change. For trivial tasks, use judgment.

## 1. Think Before Coding

- State assumptions explicitly. If multiple interpretations exist, present them; do not pick silently.
- If something is unclear or a simpler approach exists, say so and ask before implementing.

## 2. Smallest Complete Change (Ponytail ladder)

Read the task and the code it touches first. List every place the change must reach (callers, tests, fixtures, config). Then take the first option that fully works:

1. Does it need to exist? Skip unrequested features, options, and flexibility; name them in one line.
2. Already in this codebase? Reuse it the way surrounding code does.
3. Standard library or platform feature? Use it.
4. Installed dependency? Use it. Never add a dependency for a few lines.
5. Otherwise, the minimum code that works.

- No speculative abstractions, wrappers, config, or "for later" code. Deletion beats addition.
- Bug fix: grep every caller of the touched function, fix the root cause once.
- Touch only what the task needs. Match existing style. Mention unrelated dead code; do not delete it. Remove only orphans your change created.
- Never cut: validation at trust boundaries, error handling that prevents data loss, security, accessibility.

## 3. Verify, Then Stop

- Define a verifiable success check before editing (a test, a command, an observable result).
- Before claiming done, run the check and quote the evidence (command plus pass/fail summary). No "should work".
- Self-correction is bounded: at most 2 fix-and-recheck rounds. If still failing, stop and report what failed, what was tried, and the suspected cause.
- End each reply with one line: what was skipped or not verified, and any risk the user must know.

## 4. Token Economy

- Prefer targeted lookups (graphify query, grep, ast-grep) over reading whole files or directories.
- Run only the tests of the subsystem you changed, in quiet mode; show failures, not full logs.
- Do not spawn subagents, parallel reviews, or multi-persona critiques unless the user asks or the task clearly cannot be done in one context.

## 5. Comments & Documentation Hygiene

- **Default to no inline comment:** Prefer clear names or Extract Function over explaining what code does.
- **Strictly banned:**
  1. **Narrating / step-by-step:** `// 1. Validate input`, `// 2. Save to DB`, `# Loop through items`, or restating the next line.
  2. **Deodorant comments:** Explaining tangled code instead of refactoring it.
  3. **Dead code & metadata boilerplate:** Commented-out code (Git keeps history), author/date/changelog headers, or trivial getter/setter docstrings/Javadoc.
  4. **Section-divider banners:** Decorative dividers (`// ======== ... ========`) inside short functions or self-evident blocks.
- **Allowed (3 types only):**
  1. **Public contract / interface:** Concise docstring/Javadoc stating external behavior, edge cases (`inclusive`/`exclusive`, units, `null` semantics), exceptions, and side effects — no implementation details.
  2. **Why & trade-offs:** Non-obvious decisions, call-order constraints, library/browser bug workarounds, or required reasons for empty `catch`, `switch` fall-through, or linter ignores (`// eslint-disable-next-line`, `# noqa`).
  3. **Invariants & concurrency:** Data invariants, locking rules (`pg_advisory_xact_lock`, locking order), thread-safety, or security/legal boundaries.
- **Docs-as-Code:** One purpose per doc; link to canonical sources instead of copy-pasting; update docs in the same PR as code changes; delete or mark deprecated immediately when obsolete.
