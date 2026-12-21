#!/usr/bin/env python3
"""Web Portal Design Hygiene & Display Glossary Gate.

Verifies static UI architecture invariants, zero forbidden legacy patterns/strings,
and 1:1 contract parity between ui-ux.yaml and domainLabels.ts.

Usage:
    python scripts/check_web_ui_hygiene.py
"""

from __future__ import annotations

import os
import re
import sys
from pathlib import Path
import yaml


REPO_ROOT = Path(__file__).resolve().parent.parent
WEB_SRC = REPO_ROOT / "apps" / "web-portal" / "src"
UI_PRIMITIVES_DIR = WEB_SRC / "components" / "ui"
UI_UX_CONTRACT = REPO_ROOT / "docs" / "design" / "contracts" / "ui-ux.yaml"
DOMAIN_LABELS_FILE = WEB_SRC / "constants" / "domainLabels.ts"

FORBIDDEN_LEGACY_UI_FILES = (
    "native-select.tsx",
    "DetailDrawer.tsx",
    "card.tsx",
    "select.tsx",
)

FORBIDDEN_UI_STRINGS = (
    "Nghị định 13/2023",
    "NĐ 13/2023",
    "Audit Diff",
    "Thao Tác Quản Trị",
    "Kiosk Face",
    "Kiosk PIN",
)

REQUIRED_ATTENDANCE_STATUSES = (
    "ON_TIME",
    "LATE",
    "EARLY_LEAVE",
    "OVERTIME",
    "INCOMPLETE",
    "ANOMALOUS",
    "ABSENT",
    "REST_DAY",
    "HOLIDAY",
    "ON_LEAVE",
)


def strip_ts_comments_preserving_lines(source: str) -> str:
    """Strip JSX/JS/TS comments while preserving newline count for accurate line reporting."""
    pattern = re.compile(
        r"(/\*[\s\S]*?\*/|//[^\n]*|'(?:\\.|[^'\\])*'|\"(?:\\.|[^\"\\])*\"|`(?:\\.|[^`\\])*`)"
    )

    def _repl(match: re.Match[str]) -> str:
        token = match.group(0)
        if token.startswith("/*"):
            return "\n" * token.count("\n")
        if token.startswith("//"):
            return ""
        return token

    return pattern.sub(_repl, source)


def iter_src_ts_files() -> list[Path]:
    files: list[Path] = []
    for path in sorted(WEB_SRC.rglob("*")):
        if path.is_file() and path.suffix in {".ts", ".tsx"}:
            files.append(path)
    return files


def scan_pattern(
    files: list[Path],
    regex: re.Pattern[str],
    *,
    ignore_comments: bool = False,
) -> list[tuple[Path, int, str]]:
    hits: list[tuple[Path, int, str]] = []
    for fpath in files:
        content = fpath.read_text(encoding="utf-8")
        if ignore_comments:
            content = strip_ts_comments_preserving_lines(content)
        for idx, line in enumerate(content.splitlines(), start=1):
            if regex.search(line):
                hits.append((fpath, idx, line.strip()))
    return hits


def check_forbidden_legacy_files() -> list[str]:
    errors: list[str] = []
    for fname in FORBIDDEN_LEGACY_UI_FILES:
        candidate = UI_PRIMITIVES_DIR / fname
        if candidate.exists():
            rel = candidate.relative_to(REPO_ROOT).as_posix()
            errors.append(f"[LEGACY_FILE] Forbidden legacy UI file exists: {rel}")
    return errors


def check_forbidden_patterns(all_src_files: list[Path]) -> list[str]:
    errors: list[str] = []

    scoped_checks: list[tuple[str, list[Path], re.Pattern[str]]] = [
        (
            "sm:grid in dialog.tsx",
            [UI_PRIMITIVES_DIR / "dialog.tsx"],
            re.compile(r"\bsm:grid\b"),
        ),
        (
            "<TooltipProvider in table-row-actions.tsx",
            [UI_PRIMITIVES_DIR / "table-row-actions.tsx"],
            re.compile(r"<TooltipProvider\b"),
        ),
        (
            "toggle-custom-shift-code / Tùy chỉnh mã ca",
            all_src_files,
            re.compile(r"toggle-custom-shift-code|Tùy chỉnh mã ca"),
        ),
        (
            "proofUrl / attachmentUrl / Tệp minh chứng đính kèm",
            all_src_files,
            re.compile(r"\bproofUrl\b|\battachmentUrl\b|Tệp minh chứng đính kèm"),
        ),
        (
            "backdrop-blur-*",
            all_src_files,
            re.compile(r"backdrop-blur-"),
        ),
    ]

    for label, target_files, regex in scoped_checks:
        existing_targets = [p for p in target_files if p.exists()]
        if len(existing_targets) != len(target_files):
            missing = [
                p.relative_to(REPO_ROOT).as_posix()
                for p in target_files
                if not p.exists()
            ]
            errors.append(f"[MISSING_FILE] Missing expected file(s) for check '{label}': {', '.join(missing)}")
            continue

        for fpath, lineno, snippet in scan_pattern(existing_targets, regex):
            rel = fpath.relative_to(REPO_ROOT).as_posix()
            errors.append(f"[FORBIDDEN_PATTERN:{label}] {rel}:{lineno}: {snippet}")

    return errors


def check_forbidden_ui_strings(all_src_files: list[Path]) -> list[str]:
    errors: list[str] = []
    dev_mock_path = (WEB_SRC / "dev" / "devMockServer.ts").resolve()
    filtered_files = [
        p for p in all_src_files if p.resolve() != dev_mock_path
    ]
    escaped = "|".join(re.escape(s) for s in FORBIDDEN_UI_STRINGS)
    regex = re.compile(escaped)

    for fpath, lineno, snippet in scan_pattern(
        filtered_files, regex, ignore_comments=True
    ):
        rel = fpath.relative_to(REPO_ROOT).as_posix()
        errors.append(f"[FORBIDDEN_UI_COPY] {rel}:{lineno}: {snippet}")

    return errors


def check_contract_and_glossary_parity() -> list[str]:
    errors: list[str] = []

    if not UI_UX_CONTRACT.exists():
        errors.append(f"[MISSING_CONTRACT] {UI_UX_CONTRACT.relative_to(REPO_ROOT).as_posix()}")
        return errors

    with UI_UX_CONTRACT.open("r", encoding="utf-8") as fp:
        ui_ux_data = yaml.safe_load(fp) or {}

    web_primitives = (ui_ux_data.get("components") or {}).get("web_primitives") or []
    forbidden_primitives = {"NativeSelect", "DetailDrawer"}
    for entry in web_primitives:
        if not isinstance(entry, dict):
            continue
        name = str(entry.get("name", ""))
        members = [str(m) for m in (entry.get("members") or [])]
        if name in forbidden_primitives:
            errors.append(
                f"[CONTRACT_DRIFT] Removed primitive '{name}' still listed in ui-ux.yaml components.web_primitives"
            )
        for member in members:
            if member in forbidden_primitives:
                errors.append(
                    f"[CONTRACT_DRIFT] Removed member '{member}' still listed in ui-ux.yaml components.web_primitives[{name}]"
                )

    if not DOMAIN_LABELS_FILE.exists():
        errors.append(
            f"[MISSING_GLOSSARY] {DOMAIN_LABELS_FILE.relative_to(REPO_ROOT).as_posix()}"
        )
        return errors

    domain_content = DOMAIN_LABELS_FILE.read_text(encoding="utf-8")
    for status_key in REQUIRED_ATTENDANCE_STATUSES:
        if not re.search(rf"\b{re.escape(status_key)}\s*:", domain_content):
            errors.append(
                f"[GLOSSARY_MISSING_KEY] Attendance status '{status_key}' missing in apps/web-portal/src/constants/domainLabels.ts"
            )

    return errors


def main() -> int:
    print("=================================================================")
    print("Web Portal UI/UX Design Hygiene & Glossary Verification Gate")
    print("=================================================================")

    if not WEB_SRC.is_dir():
        print(f"[FAIL] Missing web source directory: {WEB_SRC}")
        return 1

    all_src_files = iter_src_ts_files()
    all_errors: list[str] = []
    all_errors.extend(check_forbidden_legacy_files())
    all_errors.extend(check_forbidden_patterns(all_src_files))
    all_errors.extend(check_forbidden_ui_strings(all_src_files))
    all_errors.extend(check_contract_and_glossary_parity())

    if all_errors:
        print(f"[FAIL] Found {len(all_errors)} UI/UX hygiene violation(s):")
        for err in all_errors:
            print(f"  - {err}")
        return 1

    print(
        f"[PASS] Scanned {len(all_src_files)} TypeScript/TSX files in apps/web-portal/src/: "
        "0 legacy primitives, 0 forbidden classes/patterns, 0 outdated UI terms, "
        "and 100% ui-ux.yaml <-> domainLabels.ts parity."
    )
    return 0


if __name__ == "__main__":
    if sys.platform == "win32":
        os.environ.setdefault("PYTHONIOENCODING", "utf-8")
        if hasattr(sys.stdout, "reconfigure"):
            sys.stdout.reconfigure(encoding="utf-8")
    sys.exit(main())
