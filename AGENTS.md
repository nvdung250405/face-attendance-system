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
