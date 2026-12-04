#!/usr/bin/env python3
"""SDLC Documentation and Contract Integrity Gate (SWEBOK V4.0 Layer-1).

Validates:
1. Target docs/ structure & TOC parity (G-02): README.md, analysis/prd.md,
   analysis/srs.md, design/architecture.md, design/adr/ADR-xxxx-*.md (4-digit MADR),
   and design/contracts/{openapi.yaml,schema.sql,ui-ux.yaml,stomp-websocket.yaml}
   (forbidding legacy root contracts/, data-contract.json, and contracts/README.md).
2. YAML Frontmatter & DAG (G-01): every .md file in docs/ has valid status,
   owner, and inputs; architecture.md never cites ADRs or downstream contracts.
3. Pure English unnumbered ##/### headings & Markdown Link Integrity.
4. Traceability & SRS Schema (G-03): every FR-xx has 8 required fields and traces
   to PR-xx; every NFR-xx traces to PR-xx and uses an ISO/IEC 25010 category.
5. Machine Contracts Integrity & Parity (G-04): openapi.yaml, stomp-websocket.yaml,
   ui-ux.yaml, and schema.sql parse cleanly with Overview, inputs, [FR-xx] traces,
   and 100% OpenAPI <-> UI-UX operation & screen_id parity.
6. ADR MADR Structure (G-05): Context and Problem Statement, >= 2 Considered Options,
   Decision Outcome + Consequences.
7. Zero Source-Code Path Leaks: no references to apps/, .java, .py, .tsx, or .qml in docs/.

Usage:
    python scripts/check_sdlc_docs.py
"""

import argparse
import json
import re
import sys
from pathlib import Path
from urllib.parse import unquote

try:
    import yaml  # type: ignore

    HAVE_YAML = True
except ImportError:
    HAVE_YAML = False


DOC_STATUS_VALUES = {"draft", "approved", "deprecated"}
ADR_STATUS_VALUES = {"proposed", "accepted", "deprecated", "superseded"}
ADR_FILENAME_PATTERN = re.compile(r"^ADR-(\d{4})-[a-z0-9-]+\.md$")
REQUIRED_ADR_IDS = {
    "ADR-0001",
    "ADR-0002",
    "ADR-0003",
    "ADR-0004",
    "ADR-0005",
    "ADR-0006",
    "ADR-0007",
}
ISO_25010_CATEGORIES = {
    "Functional Suitability",
    "Performance Efficiency",
    "Compatibility",
    "Interaction Capability",
    "Usability",
    "Reliability",
    "Security",
    "Maintainability",
    "Flexibility",
    "Portability",
    "Safety",
}
REQUIRED_FR_FIELDS = (
    "Statement",
    "Preconditions",
    "Business Rules",
    "Main Flow",
    "Alternative Flows",
    "Edge Cases & Errors",
    "Access Rules",
    "Postconditions",
)
INPUT_TOKEN_MAP = {
    "prd": "analysis/prd.md",
    "srs": "analysis/srs.md",
    "architecture": "design/architecture.md",
    "openapi": "design/contracts/openapi.yaml",
}
ALLOWED_SPECIAL_INPUT_TOKENS = {"affected docs"}


def check_docs_structure(docs_dir: Path, repo_root: Path, check_legacy_contracts: bool = True) -> bool:
    """Verify the required SDLC documentation layout, TOC parity, MADR structure, and DAG rules."""
    print("Checking Target docs/ Structure, TOC Parity & ADR MADR (G-02, G-05)...")
    if not docs_dir.is_dir():
        print(f"  [FAIL] Docs directory does not exist: {docs_dir}")
        return False

    failed = False
    if check_legacy_contracts and (repo_root / "contracts").exists():
        print("  [FAIL] Legacy root 'contracts/' directory still exists; migrate to docs/design/contracts/")
        failed = True

    required_files = [
        docs_dir / "README.md",
        docs_dir / "analysis" / "prd.md",
        docs_dir / "analysis" / "srs.md",
        docs_dir / "design" / "architecture.md",
        docs_dir / "design" / "contracts" / "openapi.yaml",
        docs_dir / "design" / "contracts" / "schema.sql",
        docs_dir / "design" / "contracts" / "ui-ux.yaml",
        docs_dir / "design" / "contracts" / "stomp-websocket.yaml",
    ]

    forbidden_files = [
        docs_dir / "glossary.md",
        docs_dir / "analysis" / "glossary.md",
        docs_dir / "design" / "contracts" / "data-contract.json",
        docs_dir / "design" / "contracts" / "README.md",
    ]
    for forbidden in forbidden_files:
        if forbidden.exists():
            print(f"  [FAIL] Forbidden file exists: {forbidden.relative_to(repo_root)}")
            failed = True

    for fpath in required_files:
        if not fpath.is_file():
            print(f"  [FAIL] Missing required document: {fpath.relative_to(repo_root)}")
            failed = True
        elif fpath.stat().st_size == 0:
            print(f"  [FAIL] Empty required document: {fpath.relative_to(repo_root)}")
            failed = True

    # G-02: README TOC matches actual files in docs/
    readme_path = docs_dir / "README.md"
    if readme_path.is_file():
        readme_content = readme_path.read_text(encoding="utf-8")
        toc_links = set(re.findall(r"\]\(([^)]+\.(?:md|yaml|sql))\)", readme_content))
        actual_files = {
            p.relative_to(docs_dir).as_posix()
            for p in docs_dir.rglob("*")
            if p.is_file() and p != readme_path
        }
        missing_in_toc = sorted(actual_files - toc_links)
        extra_in_toc = sorted(toc_links - actual_files)
        if missing_in_toc:
            print(f"  [FAIL] Files missing from docs/README.md TOC: {missing_in_toc}")
            failed = True
        if extra_in_toc:
            print(f"  [FAIL] Non-existent files listed in docs/README.md TOC: {extra_in_toc}")
            failed = True

    srs_path = docs_dir / "analysis" / "srs.md"
    if srs_path.is_file():
        srs_content = srs_path.read_text(encoding="utf-8")
        if not re.search(r"^##\s+Glossary\b", srs_content, re.MULTILINE):
            print("  [FAIL] docs/analysis/srs.md must contain a '## Glossary' section heading")
            failed = True

    adr_dir = docs_dir / "design" / "adr"
    adr_files = sorted(adr_dir.glob("ADR-*.md")) if adr_dir.is_dir() else []
    adr_ids: set[str] = set()
    if not adr_files:
        print("  [FAIL] No ADR-*.md files found in docs/design/adr/")
        failed = True
    else:
        for adr in adr_files:
            if adr.stat().st_size == 0:
                print(f"  [FAIL] Empty ADR file: {adr.name}")
                failed = True
                continue
            match = ADR_FILENAME_PATTERN.match(adr.name)
            if not match:
                print(f"  [FAIL] ADR filename must use 4-digit ADR-xxxx-<slug>.md format: {adr.name}")
                failed = True
                continue
            adr_id = f"ADR-{match.group(1)}"
            adr_ids.add(adr_id)
            adr_text = adr.read_text(encoding="utf-8")
            fm = parse_frontmatter(adr_text)
            if fm and fm.get("status") == "accepted":
                inputs_val = fm.get("inputs")
                if not isinstance(inputs_val, list) or not any(
                    x in ("architecture", "design/architecture.md") for x in inputs_val
                ):
                    print(f"  [FAIL] Accepted {adr_id} frontmatter inputs must include 'architecture'")
                    failed = True
            # G-05: MADR structure check
            has_ctx = "## Context and Problem Statement" in adr_text
            has_opt = "## Considered Options" in adr_text
            opt_count = len(re.findall(r"^- \*\*Phương án [A-Z]", adr_text, re.MULTILINE))
            has_out = "## Decision Outcome" in adr_text and "### Consequences" in adr_text
            if not (has_ctx and has_opt and opt_count >= 2 and has_out):
                print(f"  [FAIL] {adr.name} violates MADR structure (G-05: ctx={has_ctx}, opt={has_opt}, options={opt_count}, out={has_out})")
                failed = True

    missing_required_adrs = sorted(REQUIRED_ADR_IDS - adr_ids)
    if missing_required_adrs:
        print(f"  [FAIL] Missing required ADR files (ADR-0001..0007): {missing_required_adrs}")
        failed = True

    # Strict DAG rule: architecture.md must NEVER cite ADR-xxxx or downstream contracts
    arch_path = docs_dir / "design" / "architecture.md"
    if arch_path.is_file():
        arch_content = arch_path.read_text(encoding="utf-8")
        forbidden_arch_refs = sorted(
            set(re.findall(r"\bADR-\d{3,4}\b|contracts/|openapi\.yaml|schema\.sql|stomp-websocket\.yaml|ui-ux\.yaml", arch_content))
        )
        if forbidden_arch_refs:
            print(f"  [FAIL] architecture.md violates 'References to inputs only' (cites downstream/ADR): {forbidden_arch_refs}")
            failed = True

    # Pure English unnumbered ## and ### headings across all Markdown files
    bad_headings = []
    for md_file in sorted(docs_dir.rglob("*.md")):
        in_fence = False
        for idx, line in enumerate(md_file.read_text(encoding="utf-8").splitlines(), start=1):
            if line.startswith("```"):
                in_fence = not in_fence
                continue
            if in_fence:
                continue
            if re.match(r"^#{2,3}\s+", line):
                if re.match(r"^#{2,3}\s+\d+\.", line) or any(ord(ch) > 127 for ch in line):
                    bad_headings.append(f"{md_file.relative_to(repo_root)}:{idx}: {line}")
    if bad_headings:
        print(f"  [FAIL] Found {len(bad_headings)} non-English or numbered ##/### heading(s):")
        for h in bad_headings[:10]:
            print(f"    - {h}")
        failed = True

    if failed:
        return False

    print(
        f"  [PASS] Target docs/ structure verified ({len(required_files)} core docs, "
        f"{len(adr_files)} MADR ADRs, 100% TOC & DAG parity)"
    )
    return True


def parse_frontmatter(content: str) -> dict | None:
    """Extract YAML frontmatter from the top of a Markdown file."""
    match = re.match(r"^---\s*\r?\n(.*?)\r?\n---\s*(?:\r?\n|$)", content, re.DOTALL)
    if not match:
        return None
    raw_yaml = match.group(1)
    if HAVE_YAML:
        data = yaml.safe_load(raw_yaml)
        return data if isinstance(data, dict) else None

    result: dict[str, object] = {}
    current_list_key: str | None = None
    for line in raw_yaml.splitlines():
        stripped = line.strip()
        if not stripped or stripped.startswith("#"):
            continue
        if line.startswith((" ", "\t")) and stripped.startswith("- ") and current_list_key:
            lst = result.setdefault(current_list_key, [])
            if isinstance(lst, list):
                lst.append(stripped[2:].strip().strip("\"'"))
        elif ":" in line and not line.startswith((" ", "\t", "-")):
            key, val = line.split(":", 1)
            key = key.strip()
            val = val.strip()
            if val == "[]":
                result[key] = []
                current_list_key = None
            elif val.startswith("[") and val.endswith("]"):
                items = [item.strip().strip("\"'") for item in val[1:-1].split(",") if item.strip()]
                result[key] = items
                current_list_key = None
            elif val == "":
                result[key] = []
                current_list_key = key
            else:
                result[key] = val.strip("\"'")
                current_list_key = None
    return result


def check_yaml_frontmatter(docs_dir: Path) -> bool:
    """Verify every .md file in docs/ has valid status, owner, and docs-relative inputs."""
    print("Checking YAML Frontmatter (status | owner | inputs)...")
    md_files = sorted(docs_dir.rglob("*.md"))
    required_keys = {"status", "owner", "inputs"}
    failures = []
    docs_root = docs_dir.resolve()
    adr_dir = (docs_dir / "design" / "adr").resolve()

    for md_file in md_files:
        content = md_file.read_text(encoding="utf-8")
        fm = parse_frontmatter(content)
        rel = md_file.relative_to(docs_dir.parent)
        if fm is None:
            failures.append(f"{rel}: missing YAML frontmatter block")
            continue

        missing = required_keys - set(fm.keys())
        if missing:
            failures.append(f"{rel}: missing frontmatter key(s): {sorted(missing)}")
            continue

        status_val = fm.get("status")
        is_adr = md_file.resolve().parent == adr_dir
        allowed_statuses = ADR_STATUS_VALUES if is_adr else DOC_STATUS_VALUES
        if not isinstance(status_val, str) or status_val not in allowed_statuses:
            failures.append(
                f"{rel}: invalid status '{status_val}'; expected one of {sorted(allowed_statuses)}"
            )

        owner_val = fm.get("owner")
        if not isinstance(owner_val, str) or not owner_val.strip():
            failures.append(f"{rel}: owner must be a non-empty string")

        inputs_val = fm.get("inputs")
        if not isinstance(inputs_val, list):
            failures.append(f"{rel}: inputs must be a list of tokens or docs-relative paths")
        else:
            for item in inputs_val:
                if not isinstance(item, str) or not item.strip():
                    failures.append(f"{rel}: empty or non-string entry in inputs")
                    continue
                token = item.strip().lower()
                if token in ALLOWED_SPECIAL_INPUT_TOKENS:
                    continue
                mapped_path = INPUT_TOKEN_MAP.get(token, item.strip())
                target = (docs_root / mapped_path).resolve()
                try:
                    target.relative_to(docs_root)
                except ValueError:
                    failures.append(f"{rel}: input '{item}' escapes docs/ root (must be token or docs-relative)")
                    continue
                if not target.exists():
                    failures.append(f"{rel}: input '{item}' -> '{mapped_path}' does not exist in docs/")

    if failures:
        print(f"  [FAIL] Frontmatter validation failed for {len(failures)} issue(s):")
        for msg in failures:
            print(f"    - {msg}")
        return False

    print(f"  [PASS] All {len(md_files)} markdown files in docs/ have valid frontmatter")
    return True


def check_markdown_links(docs_dir: Path) -> bool:
    """Scan all .md files in docs_dir and verify relative links resolve to existing files."""
    print("Checking Markdown Link Integrity...")
    md_files = sorted(docs_dir.rglob("*.md"))
    if not md_files:
        print(f"  [FAIL] No markdown files found in {docs_dir}")
        return False

    link_pattern = re.compile(r"!?\[([^\]]*)\]\(([^)]+)\)")
    total_links = 0
    broken_links = []

    for md_file in md_files:
        content = md_file.read_text(encoding="utf-8")
        for match in link_pattern.finditer(content):
            raw_url = match.group(2).strip()
            url = raw_url.split()[0].strip("<>")
            if not url or url.startswith(("http://", "https://", "mailto:", "ftp://", "tel:", "data:", "#")):
                continue

            clean_url = unquote(url.split("#")[0].split("?")[0])
            if not clean_url:
                continue

            target = (md_file.parent / clean_url).resolve()
            total_links += 1
            if not target.exists():
                broken_links.append((str(md_file.relative_to(docs_dir.parent)), url, str(target)))

    if broken_links:
        print(f"  [FAIL] Found {len(broken_links)} broken relative link(s):")
        for src, href, target in broken_links:
            print(f"    - In '{src}': '{href}' -> '{target}' (not found)")
        return False

    print(f"  [PASS] Scanned {len(md_files)} markdown files, validated {total_links} relative links (0 broken)")
    return True


def check_traceability(prd_file: Path, srs_file: Path) -> bool:
    """Verify FR-xx in srs.md traces to valid PR-xx in prd.md."""
    print("Checking FR-xx -> PR-xx Traceability...")
    if not prd_file.is_file() or not srs_file.is_file():
        print("  [FAIL] Missing prd.md or srs.md for traceability check")
        return False

    prd_content = prd_file.read_text(encoding="utf-8")
    srs_content = srs_file.read_text(encoding="utf-8")

    pr_ids = set(re.findall(r"\bPR-\d+\b", prd_content))
    fr_ids = set(re.findall(r"\bFR-\d+\b", srs_content))

    if not pr_ids:
        print("  [FAIL] No PR-xx identifiers found in prd.md")
        return False
    if not fr_ids:
        print("  [FAIL] No FR-xx identifiers found in srs.md")
        return False

    srs_pr_refs = set(re.findall(r"\bPR-\d+\b", srs_content))
    if not srs_pr_refs:
        print("  [FAIL] No PR-xx trace references found in srs.md")
        return False

    unknown_prs = srs_pr_refs - pr_ids
    if unknown_prs:
        print(f"  [FAIL] srs.md references unknown PR IDs not in prd.md: {sorted(unknown_prs)}")
        return False

    untraced_frs = []
    lines = srs_content.splitlines()
    for fr_id in sorted(fr_ids):
        fr_pattern = re.compile(rf"\b{re.escape(fr_id)}\b")
        traced = False
        for idx, line in enumerate(lines):
            if fr_pattern.search(line):
                window = "\n".join(lines[idx : min(len(lines), idx + 8)])
                if re.search(r"\bPR-\d+\b", window):
                    traced = True
                    break
        if not traced:
            untraced_frs.append(fr_id)

    if untraced_frs:
        print(f"  [FAIL] FR IDs without nearby PR-xx trace in srs.md: {untraced_frs}")
        return False

    nfr_ids = set(re.findall(r"\bNFR-\d+\b", srs_content))
    if not nfr_ids:
        print("  [FAIL] No NFR-xx identifiers found in srs.md")
        return False

    untraced_nfrs = []
    for nfr_id in sorted(nfr_ids):
        nfr_pattern = re.compile(rf"\b{re.escape(nfr_id)}\b")
        traced = False
        for idx, line in enumerate(lines):
            if nfr_pattern.search(line):
                window = "\n".join(lines[idx : min(len(lines), idx + 8)])
                if re.search(r"(\bPR-\d+\b|\[Constraint[^\]]*\])", window, re.IGNORECASE):
                    traced = True
                    break
        if not traced:
            untraced_nfrs.append(nfr_id)

    if untraced_nfrs:
        print(f"  [FAIL] NFR IDs without nearby PR-xx or [Constraint] trace in srs.md: {untraced_nfrs}")
        return False

    # G-03: Every FR has all 8 required fields and every NFR uses an ISO/IEC 25010 category
    fr_headers = re.findall(r"^#### (FR-\d+) \[([^\]]+)\]:", srs_content, re.MULTILINE)
    for field in REQUIRED_FR_FIELDS:
        cnt = len(re.findall(rf"^- \*\*{re.escape(field)}:\*\*", srs_content, re.MULTILINE))
        if cnt != len(fr_headers):
            print(f"  [FAIL] G-03: FR field '**{field}:**' count ({cnt}) != FR count ({len(fr_headers)})")
            return False

    nfr_rows = re.findall(r"^\| \*\*(NFR-\d+)[^|]*\| ([^|]+) \| ([^|]+) \| ([^|]+) \|", srs_content, re.MULTILINE)
    bad_iso_cats = [(r[0], r[1].strip()) for r in nfr_rows if r[1].strip() not in ISO_25010_CATEGORIES]
    if bad_iso_cats:
        print(f"  [FAIL] G-03: Non-ISO/IEC 25010 NFR categories found: {bad_iso_cats}")
        return False

    print(
        f"  [PASS] All {len(fr_ids)} FR-xx (8 fields each) and {len(nfr_ids)} ISO/IEC 25010 NFR-xx "
        f"trace cleanly to {len(pr_ids)} PR-xx goals (G-03)"
    )
    return True


def check_risks_boundary(prd_file: Path, arch_file: Path) -> bool:
    """Verify prd.md has a Risks section and architecture.md has Risks and Technical Debt."""
    print("Checking Risks Boundary (PRD Risks vs Architecture Risks and Technical Debt)...")
    if not prd_file.is_file() or not arch_file.is_file():
        print("  [FAIL] Missing prd.md or architecture.md for risks boundary check")
        return False

    prd_content = prd_file.read_text(encoding="utf-8")
    arch_content = arch_file.read_text(encoding="utf-8")

    has_prd_risks = bool(re.search(r"^#{1,3}\s+.*(?:Product\s+Risks|Risks)\b", prd_content, re.MULTILINE | re.IGNORECASE))
    has_arch_risks = bool(
        re.search(r"^#{1,3}\s+.*Risks\s*(?:and|&)\s*Technical\s*Debt\b", arch_content, re.MULTILINE | re.IGNORECASE)
    )

    failed = False
    if not has_prd_risks:
        print("  [FAIL] prd.md is missing a Risks section heading")
        failed = True
    if not has_arch_risks:
        print("  [FAIL] architecture.md is missing a 'Risks and Technical Debt' section heading")
        failed = True

    if failed:
        return False

    print("  [PASS] Risks boundary verified (PRD Risks + Architecture Risks and Technical Debt)")
    return True


def check_contracts_integrity(contracts_dir: Path) -> bool:
    """Verify contract manifests exist, parse cleanly, and satisfy G-04 parity."""
    print("Checking Machine Contracts Integrity & Parity (G-04)...")
    if not contracts_dir.is_dir():
        print(f"  [FAIL] Contracts directory not found: {contracts_dir}")
        return False

    required_manifests = {
        "openapi.yaml": "yaml",
        "stomp-websocket.yaml": "yaml",
        "ui-ux.yaml": "yaml",
        "schema.sql": "sql",
    }

    parsed_yaml: dict[str, dict] = {}
    success = True
    for fname, ftype in required_manifests.items():
        fpath = contracts_dir / fname
        if not fpath.is_file():
            print(f"  [FAIL] Missing contract manifest: {fname}")
            success = False
            continue
        if fpath.stat().st_size == 0:
            print(f"  [FAIL] Contract manifest is empty: {fname}")
            success = False
            continue

        content = fpath.read_text(encoding="utf-8")
        has_overview = bool(re.search(r"\boverview\b", content, re.IGNORECASE))
        has_inputs = bool(re.search(r"\binputs?\s*:", content, re.IGNORECASE))
        has_fr_trace = bool(re.search(r"\[FR-\d+\]", content))
        if not (has_overview and has_inputs and has_fr_trace):
            print(f"  [FAIL] {fname}: Missing required Overview, Inputs, or [FR-xx] trace")
            success = False
            continue

        try:
            if ftype == "yaml":
                if HAVE_YAML:
                    data = yaml.safe_load(content)
                    if not isinstance(data, dict):
                        print(f"  [FAIL] {fname}: Root element must be a YAML mapping")
                        success = False
                        continue
                    parsed_yaml[fname] = data
                    if fname == "openapi.yaml":
                        info_desc = str(data.get("info", {}).get("description", ""))
                        if not (
                            "Overview" in info_desc
                            and re.search(r"\binputs?\s*:", info_desc, re.IGNORECASE)
                            and re.search(r"\[FR-\d+\]", info_desc)
                        ):
                            print(f"  [FAIL] {fname}: info.description must contain Overview, inputs, and [FR-xx]")
                            success = False
                            continue
                        version = data.get("openapi", "unknown")
                        paths_count = len(data.get("paths", {}))
                        print(f"  [PASS] {fname}: Valid OpenAPI v{version} ({paths_count} paths) with Overview + Inputs + [FR-xx]")
                    elif fname == "ui-ux.yaml":
                        missing_keys = [k for k in ("meta", "navigation", "screens", "components") if k not in data]
                        if missing_keys:
                            print(f"  [FAIL] {fname}: missing top-level key(s): {missing_keys}")
                            success = False
                            continue
                        meta = data.get("meta")
                        screens = data.get("screens")
                        components = data.get("components")
                        if not isinstance(meta, dict) or not str(meta.get("overview", "")).strip():
                            print(f"  [FAIL] {fname}: meta.overview must be a non-empty string")
                            success = False
                            continue
                        if not isinstance(meta.get("inputs"), list) or "openapi" not in meta["inputs"]:
                            print(f"  [FAIL] {fname}: meta.inputs must include 'openapi'")
                            success = False
                            continue
                        if not isinstance(screens, list) or not screens:
                            print(f"  [FAIL] {fname}: screens must be a non-empty list")
                            success = False
                            continue
                        invalid_screens = [
                            s for s in screens
                            if not isinstance(s, dict)
                            or not re.fullmatch(r"UI-\d+", str(s.get("id", "")))
                            or not (s.get("route") or s.get("surface"))
                            or not isinstance(s.get("roles"), list)
                            or not isinstance(s.get("states"), list)
                            or not isinstance(s.get("components"), list)
                        ]
                        if invalid_screens:
                            print(f"  [FAIL] {fname}: {len(invalid_screens)} screen(s) missing required id(UI-xx)/route/roles/states/components")
                            success = False
                            continue
                        if not isinstance(components, dict) or not components:
                            print(f"  [FAIL] {fname}: components must be a non-empty mapping")
                            success = False
                            continue
                        print(f"  [PASS] {fname}: Valid UI/UX contract ({len(screens)} screens) with meta + navigation + screens + components")
                    else:
                        print(f"  [PASS] {fname}: Valid YAML manifest with Overview + Inputs + [FR-xx]")
                else:
                    if fname == "openapi.yaml" and ("openapi:" not in content or "paths:" not in content):
                        print(f"  [FAIL] {fname}: Missing OpenAPI keys")
                        success = False
                        continue
                    if fname == "ui-ux.yaml" and not all(k in content for k in ("meta:", "navigation:", "screens:", "components:")):
                        print(f"  [FAIL] {fname}: Missing UI/UX contract keys")
                        success = False
                        continue
                    print(f"  [PASS] {fname}: Valid YAML structure with Overview + Inputs + [FR-xx]")
            elif ftype == "sql":
                top_comment_lines = []
                for line in content.splitlines():
                    stripped = line.strip()
                    if stripped.startswith("--") or not stripped:
                        top_comment_lines.append(line)
                    else:
                        break
                top_comment = "\n".join(top_comment_lines)
                if not (
                    "Overview" in top_comment
                    and re.search(r"\binputs?\s*:", top_comment, re.IGNORECASE)
                    and re.search(r"\[FR-\d+\]", top_comment)
                ):
                    print(f"  [FAIL] {fname}: Top header comment must contain Overview, inputs, and [FR-xx]")
                    success = False
                    continue
                if "CREATE TABLE" not in content:
                    print(f"  [FAIL] {fname}: Missing CREATE TABLE DDL statements")
                    success = False
                    continue
                print(f"  [PASS] {fname}: Valid physical SQL data contract with Overview + Inputs + [FR-xx]")
        except Exception as e:
            print(f"  [FAIL] {fname}: Parse error: {e}")
            success = False

    # G-04 cross-check: OpenAPI operations <-> UI-UX api_operations & screen_id parity
    if HAVE_YAML and "openapi.yaml" in parsed_yaml and "ui-ux.yaml" in parsed_yaml:
        oa_ops = {
            f"{m.upper()} {p}"
            for p, ms in parsed_yaml["openapi.yaml"].get("paths", {}).items()
            for m in ms
            if m.lower() in ("get", "post", "put", "patch", "delete")
        }
        ui_ops = {
            op.strip()
            for s in parsed_yaml["ui-ux.yaml"].get("screens", [])
            for op in s.get("api_operations", [])
        }
        missing_in_oa = sorted(ui_ops - oa_ops)
        uncovered_in_ui = sorted(oa_ops - ui_ops)
        if missing_in_oa or uncovered_in_ui:
            print(f"  [FAIL] G-04 OpenAPI <-> UI-UX parity failed (missing_in_oa={len(missing_in_oa)}, uncovered_in_ui={len(uncovered_in_ui)})")
            success = False
        else:
            print(f"  [PASS] G-04 OpenAPI <-> UI-UX operation parity verified ({len(oa_ops)}/{len(ui_ops)} operations)")

    return success


def check_no_source_leaks(docs_dir: Path, contracts_dir: Path) -> bool:
    """Ensure docs/ and docs/design/contracts/ contain zero reverse references to source code."""
    print("Checking Zero Source-Code Path Leaks in docs/ & contracts/...")
    leak_pattern = re.compile(r"(?:apps/|\.(?:java|py|tsx|qml)\b)")
    leaks = []

    scan_files = sorted(
        set(docs_dir.rglob("*.md")) | {p for p in contracts_dir.rglob("*") if p.is_file()}
    )
    repo_root = docs_dir.parent

    for fpath in scan_files:
        content = fpath.read_text(encoding="utf-8")
        for idx, line in enumerate(content.splitlines(), start=1):
            if leak_pattern.search(line):
                leaks.append(f"{fpath.relative_to(repo_root)}:{idx}: {line.strip()[:100]}")

    if leaks:
        print(f"  [FAIL] Found {len(leaks)} source-code reference leak(s):")
        for leak in leaks[:15]:
            print(f"    - {leak}")
        return False

    print(f"  [PASS] Scanned {len(scan_files)} files in docs/ & contracts/ (0 source-code path leaks)")
    return True


def main() -> int:
    parser = argparse.ArgumentParser(description="SDLC Documentation and Contract Integrity Gate")
    parser.add_argument("--docs-dir", help="Path to docs directory (default: repo root / docs)")
    parser.add_argument(
        "--contracts-dir",
        help="Path to contracts directory (default: docs/design/contracts)",
    )
    args = parser.parse_args()

    repo_root = Path(__file__).resolve().parent.parent
    docs_dir = Path(args.docs_dir).resolve() if args.docs_dir else (repo_root / "docs")
    contracts_dir = (
        Path(args.contracts_dir).resolve()
        if args.contracts_dir
        else (docs_dir / "design" / "contracts")
    )

    print("======================================================================")
    print("SDLC Documentation & Contract Gate: Quality Verification")
    print("======================================================================")

    results = [
        check_docs_structure(docs_dir, repo_root, check_legacy_contracts=not args.contracts_dir),
        check_yaml_frontmatter(docs_dir),
        check_markdown_links(docs_dir),
        check_traceability(docs_dir / "analysis" / "prd.md", docs_dir / "analysis" / "srs.md"),
        check_risks_boundary(docs_dir / "analysis" / "prd.md", docs_dir / "design" / "architecture.md"),
        check_contracts_integrity(contracts_dir),
        check_no_source_leaks(docs_dir, contracts_dir),
    ]

    print("======================================================================")
    if all(results):
        print("Verification Result: ALL GATES PASSED [PASS]")
        print("======================================================================")
        return 0
    else:
        print("Verification Result: VERIFICATION FAILED [FAIL]")
        print("======================================================================")
        return 1


if __name__ == "__main__":
    sys.exit(main())
