#!/usr/bin/env python3
"""Backend OpenAPI Parity Verifier.

Compares the authoritative OpenAPI contract (docs/design/contracts/openapi.yaml)
against the Springdoc-generated OpenAPI spec (apps/backend-service/target/openapi.json)
to detect API drift: missing paths/methods, query parameter mismatches, and
requestBody schema/required-field divergences.

Usage:
    python scripts/check_backend_openapi_parity.py
    python scripts/check_backend_openapi_parity.py \
        --contract docs/design/contracts/openapi.yaml \
        --generated apps/backend-service/target/openapi.json
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path
from typing import Any

import yaml

REPO_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_CONTRACT = REPO_ROOT / "docs" / "design" / "contracts" / "openapi.yaml"
DEFAULT_GENERATED = REPO_ROOT / "apps" / "backend-service" / "target" / "openapi.json"

HTTP_METHODS = ("get", "post", "put", "patch", "delete", "head", "options")
PATH_PARAM_RE = re.compile(r"\{[^}]+\}")
PAGINATION_PARAMS = frozenset({"page", "size", "sort"})


def normalize_path(path: str) -> str:
    """Normalize template parameter names so /sites/{id} matches /sites/{siteId}."""
    trimmed = path.rstrip("/") or "/"
    return PATH_PARAM_RE.sub("{}", trimmed)


def resolve_pointer(doc: dict[str, Any], ref: str) -> Any:
    """Resolve an internal JSON pointer (#/components/...) within doc."""
    if not ref.startswith("#/"):
        return {}
    parts = ref[2:].split("/")
    cur: Any = doc
    for raw in parts:
        key = raw.replace("~1", "/").replace("~0", "~")
        if isinstance(cur, dict) and key in cur:
            cur = cur[key]
        else:
            return {}
    return cur


def resolve_ref(
    doc: dict[str, Any],
    obj: Any,
    seen: frozenset[str] | None = None,
) -> dict[str, Any]:
    """Recursively dereference $ref dictionaries with cycle protection."""
    if not isinstance(obj, dict):
        return {}
    seen = seen or frozenset()
    cur: dict[str, Any] = obj
    while isinstance(cur, dict) and "$ref" in cur:
        ref = cur["$ref"]
        if not isinstance(ref, str) or ref in seen:
            break
        seen = seen | {ref}
        target = resolve_pointer(doc, ref)
        if not isinstance(target, dict):
            break
        merged = dict(target)
        for k, v in cur.items():
            if k != "$ref":
                merged[k] = v
        cur = merged
    return cur


def extract_schema_shape(
    doc: dict[str, Any],
    schema: Any,
    seen: frozenset[str] | None = None,
) -> tuple[dict[str, Any], set[str]]:
    """Return (properties_dict, required_set) for a schema, resolving $ref and allOf."""
    seen = seen or frozenset()
    if not isinstance(schema, dict):
        return {}, set()

    next_seen = seen
    if "$ref" in schema and isinstance(schema["$ref"], str):
        ref = schema["$ref"]
        if ref in seen:
            return {}, set()
        next_seen = seen | {ref}
    resolved = resolve_ref(doc, schema, seen)

    props: dict[str, Any] = {}
    required: set[str] = set()

    if isinstance(resolved.get("properties"), dict):
        props.update(resolved["properties"])
    if isinstance(resolved.get("required"), list):
        required.update(str(r) for r in resolved["required"])

    for sub in resolved.get("allOf", []) or []:
        sub_props, sub_req = extract_schema_shape(doc, sub, next_seen)
        props.update(sub_props)
        required.update(sub_req)

    return props, required


def collect_operations(
    doc: dict[str, Any],
) -> dict[tuple[str, str], dict[str, Any]]:
    """Collect normalized (norm_path, METHOD) -> operation metadata."""
    ops: dict[tuple[str, str], dict[str, Any]] = {}
    paths = doc.get("paths") or {}
    for raw_path, path_item in paths.items():
        if not isinstance(path_item, dict):
            continue
        path_item = resolve_ref(doc, path_item)
        path_params = path_item.get("parameters") or []
        norm = normalize_path(raw_path)

        for method in HTTP_METHODS:
            op = path_item.get(method)
            if not isinstance(op, dict):
                continue
            op = resolve_ref(doc, op)
            merged_params: dict[tuple[str, str], dict[str, Any]] = {}
            for p_raw in list(path_params) + list(op.get("parameters") or []):
                p = resolve_ref(doc, p_raw)
                pname = p.get("name")
                pin = p.get("in")
                if pname and pin:
                    merged_params[(str(pin), str(pname))] = p

            ops[(norm, method.upper())] = {
                "raw_path": raw_path,
                "method": method.upper(),
                "params": merged_params,
                "requestBody": op.get("requestBody"),
            }
    return ops


def get_json_request_body_schema(
    doc: dict[str, Any],
    op_info: dict[str, Any],
) -> tuple[bool, bool, dict[str, Any], set[str]]:
    """Return (has_json_body, body_required, properties, required_fields)."""
    rb_raw = op_info.get("requestBody")
    if not rb_raw:
        return False, False, {}, set()
    rb = resolve_ref(doc, rb_raw)
    content = rb.get("content") or {}
    media = content.get("application/json")
    if not isinstance(media, dict):
        # Match wildcard or charset-qualified json content types if present
        for k, v in content.items():
            if "application/json" in str(k) and isinstance(v, dict):
                media = v
                break
    if not isinstance(media, dict):
        return False, False, {}, set()

    schema = media.get("schema") or {}
    props, req_fields = extract_schema_shape(doc, schema)
    return True, bool(rb.get("required", False)), props, req_fields


def verify_parity(contract_doc: dict[str, Any], generated_doc: dict[str, Any]) -> tuple[list[str], list[str], dict[str, int]]:
    errors: list[str] = []
    warnings: list[str] = []

    contract_ops = collect_operations(contract_doc)
    generated_ops = collect_operations(generated_doc)

    matched_count = 0

    # 1. Missing contract operations in generated spec (ERROR)
    for key, c_op in sorted(contract_ops.items()):
        norm_path, method = key
        c_label = f"{method} {c_op['raw_path']}"
        if key not in generated_ops:
            errors.append(f"[MISSING_ENDPOINT] {c_label} is defined in openapi.yaml but missing in target/openapi.json")
            continue

        matched_count += 1
        g_op = generated_ops[key]

        # 2. Query & Path parameters parity
        c_query = {name: p for (pin, name), p in c_op["params"].items() if pin == "query"}
        g_query = {name: p for (pin, name), p in g_op["params"].items() if pin == "query"}
        gen_has_pageable = "pageable" in g_query or any(
            name in PAGINATION_PARAMS for name in g_query
        )

        # Spring requires query param that contract marks optional or omits
        for q_name, g_param in sorted(g_query.items()):
            if bool(g_param.get("required", False)):
                c_param = c_query.get(q_name)
                if c_param is None or not bool(c_param.get("required", False)):
                    errors.append(
                        f"[REQUIRED_QUERY_PARAM] {c_label}: query param '{q_name}' is required=true in Spring but optional/absent in openapi.yaml"
                    )

        # Contract defines query param missing in Spring controller
        for q_name in sorted(c_query.keys()):
            if q_name not in g_query:
                if gen_has_pageable and q_name in PAGINATION_PARAMS:
                    continue
                errors.append(
                    f"[MISSING_QUERY_PARAM] {c_label}: query param '{q_name}' in openapi.yaml is missing in Spring controller"
                )

        # Extra query params in Spring not in contract (excluding Springdoc pageable artifact)
        for q_name in sorted(g_query.keys()):
            if q_name not in c_query:
                if q_name == "pageable" and any(p in c_query for p in PAGINATION_PARAMS):
                    continue
                warnings.append(
                    f"[EXTRA_QUERY_PARAM] {c_label}: query param '{q_name}' in Spring controller is not documented in openapi.yaml"
                )

        # 3. Request Body required & fields parity
        c_has_body, c_body_req, c_props, c_req = get_json_request_body_schema(contract_doc, c_op)
        g_has_body, g_body_req, g_props, g_req = get_json_request_body_schema(generated_doc, g_op)

        if c_has_body and not g_has_body:
            errors.append(
                f"[MISSING_REQUEST_BODY] {c_label}: openapi.yaml expects application/json requestBody but target/openapi.json has none"
            )
            continue

        if c_has_body and g_has_body:
            if g_body_req and not c_body_req:
                errors.append(
                    f"[REQUEST_BODY_REQUIRED] {c_label}: requestBody is required=true in Spring but required=false in openapi.yaml"
                )

            # Fields required by Spring (@NotNull/@NotBlank/@NotEmpty) but NOT required by openapi.yaml
            for field in sorted(g_req - c_req):
                errors.append(
                    f"[STRICT_REQUIRED_FIELD] {c_label}: field '{field}' is required in target/openapi.json but optional in openapi.yaml"
                )

            # Fields required by openapi.yaml but absent from Spring DTO properties
            for field in sorted(c_req - set(g_props.keys())):
                errors.append(
                    f"[MISSING_REQUIRED_FIELD] {c_label}: required field '{field}' in openapi.yaml is missing in Spring DTO properties"
                )

            # Informational warnings for optional/extra field drift
            for field in sorted(set(c_props.keys()) - set(g_props.keys()) - c_req):
                warnings.append(
                    f"[MISSING_OPTIONAL_FIELD] {c_label}: optional field '{field}' in openapi.yaml is not in Spring DTO properties"
                )
            for field in sorted(set(g_props.keys()) - set(c_props.keys())):
                warnings.append(
                    f"[EXTRA_DTO_FIELD] {c_label}: field '{field}' in Spring DTO is not in openapi.yaml"
                )

    # Extra /api/v1/** endpoints in Spring not in openapi.yaml (WARN)
    for key, g_op in sorted(generated_ops.items()):
        raw_path = g_op["raw_path"]
        if (raw_path == "/api/v1" or raw_path.startswith("/api/v1/")) and key not in contract_ops:
            warnings.append(
                f"[UNDOCUMENTED_ENDPOINT] {g_op['method']} {raw_path} exists in Spring but not in openapi.yaml"
            )

    stats = {
        "contract_paths": len(contract_doc.get("paths") or {}),
        "contract_operations": len(contract_ops),
        "generated_paths": len(generated_doc.get("paths") or {}),
        "generated_operations": len(generated_ops),
        "matched_operations": matched_count,
    }
    return errors, warnings, stats


def main() -> int:
    parser = argparse.ArgumentParser(description="Verify parity between openapi.yaml and Springdoc target/openapi.json")
    parser.add_argument("--contract", type=Path, default=DEFAULT_CONTRACT, help="Path to openapi.yaml")
    parser.add_argument("--generated", type=Path, default=DEFAULT_GENERATED, help="Path to target/openapi.json")
    args = parser.parse_args()

    if not args.contract.is_file():
        print(f"[ERROR] Contract file not found: {args.contract}", file=sys.stderr)
        return 1
    if not args.generated.is_file():
        print(f"[ERROR] Generated OpenAPI file not found: {args.generated}", file=sys.stderr)
        return 1

    with args.contract.open("r", encoding="utf-8") as f:
        contract_doc = yaml.safe_load(f)
    with args.generated.open("r", encoding="utf-8") as f:
        generated_doc = json.load(f)

    errors, warnings, stats = verify_parity(contract_doc, generated_doc)

    print("=== Backend OpenAPI Parity Report ===")
    print(
        f"Contract: {stats['contract_paths']} paths / {stats['contract_operations']} operations | "
        f"Generated: {stats['generated_paths']} paths / {stats['generated_operations']} operations | "
        f"Matched: {stats['matched_operations']}"
    )
    print(f"Summary: {len(errors)} ERROR(s), {len(warnings)} WARN(s)")

    if warnings:
        print("\n--- WARNINGS ---")
        for w in warnings:
            print(f"  [WARN] {w}")

    if errors:
        print("\n--- ERRORS ---")
        for e in errors:
            print(f"  [ERROR] {e}")
        print("\nBackend OpenAPI parity check: [FAIL]")
        return 1

    print("\nBackend OpenAPI parity check: [PASS]")
    return 0


if __name__ == "__main__":
    sys.exit(main())
