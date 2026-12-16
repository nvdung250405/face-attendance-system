#!/usr/bin/env python3
"""Backend OpenAPI Parity Verifier.

Compares the authoritative OpenAPI contract (docs/design/contracts/openapi.yaml)
against the Springdoc-generated OpenAPI spec (apps/backend-service/target/openapi.json)
to detect API drift across:
  - Paths and HTTP methods
  - Query/path parameters (presence, requiredness, types, enums)
  - JSON requestBody schemas (requiredness, field parity, types, enums)
  - HTTP 2xx status codes and JSON response schemas (required fields, types, enums)
  - Strict legacy-compatibility allowlist enforcement (--strict-allowlist)

Usage:
    python scripts/check_backend_openapi_parity.py
    python scripts/check_backend_openapi_parity.py --strict-allowlist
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
MAX_SCHEMA_DEPTH = 8

# Explicit allowlist of legacy backward-compatibility endpoints/params/fields that are
# actively consumed by web-portal or kiosk-app and intentionally retained until the
# next contract update cycle. Any item outside this map fails --strict-allowlist.
# Key: (FINDING_TAG, TARGET_KEY) -> consumer justification
LEGACY_COMPAT_ALLOWLIST: dict[tuple[str, str], str] = {}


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


def resolve_schema(
    doc: dict[str, Any],
    schema: Any,
    seen: frozenset[str] | None = None,
) -> dict[str, Any]:
    """Resolve $ref and merge allOf schemas recursively, inferring object type when properties exist."""
    seen = seen or frozenset()
    if not isinstance(schema, dict):
        return {}

    next_seen = seen
    if "$ref" in schema and isinstance(schema["$ref"], str):
        ref = schema["$ref"]
        if ref in seen:
            return {}
        next_seen = seen | {ref}
    resolved = resolve_ref(doc, schema, seen)

    if "allOf" in resolved:
        merged: dict[str, Any] = {k: v for k, v in resolved.items() if k != "allOf"}
        props: dict[str, Any] = dict(merged.get("properties") or {})
        req: list[str] = [str(r) for r in (merged.get("required") or [])]
        for sub in resolved.get("allOf") or []:
            sub_resolved = resolve_schema(doc, sub, next_seen)
            if not merged.get("type") and sub_resolved.get("type"):
                merged["type"] = sub_resolved["type"]
            if isinstance(sub_resolved.get("properties"), dict):
                props.update(sub_resolved["properties"])
            if isinstance(sub_resolved.get("required"), list):
                req.extend(str(r) for r in sub_resolved["required"])
            if "items" in sub_resolved and "items" not in merged:
                merged["items"] = sub_resolved["items"]
            if "enum" in sub_resolved and "enum" not in merged:
                merged["enum"] = sub_resolved["enum"]
        if props:
            merged["properties"] = props
        if req:
            merged["required"] = list(dict.fromkeys(req))
        if not merged.get("type") and props:
            merged["type"] = "object"
        return merged

    if not resolved.get("type") and isinstance(resolved.get("properties"), dict):
        copy_res = dict(resolved)
        copy_res["type"] = "object"
        return copy_res
    return resolved


def extract_schema_shape(
    doc: dict[str, Any],
    schema: Any,
    seen: frozenset[str] | None = None,
) -> tuple[dict[str, Any], set[str]]:
    """Return (properties_dict, required_set) for a schema, resolving $ref and allOf."""
    resolved = resolve_schema(doc, schema, seen)
    props = dict(resolved.get("properties") or {}) if isinstance(resolved.get("properties"), dict) else {}
    required = {str(r) for r in (resolved.get("required") or [])} if isinstance(resolved.get("required"), list) else set()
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
                "responses": op.get("responses") or {},
            }
    return ops


def get_json_media_schema(
    doc: dict[str, Any],
    container: dict[str, Any],
) -> tuple[bool, Any]:
    """Extract application/json schema from a requestBody or response object."""
    content = container.get("content") or {}
    if not isinstance(content, dict):
        return False, None
    media = content.get("application/json")
    if not isinstance(media, dict):
        for k, v in content.items():
            if "application/json" in str(k) and isinstance(v, dict):
                media = v
                break
    if not isinstance(media, dict):
        return False, None
    return True, media.get("schema")


def get_json_request_body_schema(
    doc: dict[str, Any],
    op_info: dict[str, Any],
) -> tuple[bool, bool, Any, dict[str, Any], set[str]]:
    """Return (has_json_body, body_required, raw_schema, properties, required_fields)."""
    rb_raw = op_info.get("requestBody")
    if not rb_raw:
        return False, False, None, {}, set()
    rb = resolve_ref(doc, rb_raw)
    has_json, schema = get_json_media_schema(doc, rb)
    if not has_json:
        return False, False, None, {}, set()
    schema = schema or {}
    props, req_fields = extract_schema_shape(doc, schema)
    return True, bool(rb.get("required", False)), schema, props, req_fields


def _check_enum_parity(
    ctx: str,
    c_schema: dict[str, Any],
    g_schema: dict[str, Any],
    errors: list[str],
) -> None:
    c_enum = c_schema.get("enum")
    g_enum = g_schema.get("enum")
    if isinstance(c_enum, list) and isinstance(g_enum, list):
        c_set = {str(x) for x in c_enum}
        g_set = {str(x) for x in g_enum}
        if c_set != g_set:
            missing = sorted(c_set - g_set)
            extra = sorted(g_set - c_set)
            errors.append(
                f"[ENUM_MISMATCH] {ctx}: missing_in_spring={missing}, extra_in_spring={extra}"
            )


def _compare_schema_recursive(
    ctx: str,
    contract_doc: dict[str, Any],
    generated_doc: dict[str, Any],
    c_raw_schema: Any,
    g_raw_schema: Any,
    direction: str,
    errors: list[str],
    warnings: list[str],
    depth: int = 0,
    seen_refs: frozenset[tuple[str, str]] | None = None,
) -> None:
    """Recursively verify field presence (for response), basic type parity, and enum parity."""
    if depth > MAX_SCHEMA_DEPTH:
        return
    seen_refs = seen_refs or frozenset()
    c_ref = c_raw_schema.get("$ref", "") if isinstance(c_raw_schema, dict) else ""
    g_ref = g_raw_schema.get("$ref", "") if isinstance(g_raw_schema, dict) else ""
    if c_ref and g_ref:
        pair = (c_ref, g_ref)
        if pair in seen_refs:
            return
        seen_refs = seen_refs | {pair}

    c_sch = resolve_schema(contract_doc, c_raw_schema)
    g_sch = resolve_schema(generated_doc, g_raw_schema)
    if not c_sch or not g_sch:
        return

    c_type = c_sch.get("type")
    g_type = g_sch.get("type")
    if c_type and g_type and c_type != g_type:
        tag = "RESPONSE_TYPE_MISMATCH" if direction == "response" else "REQUEST_TYPE_MISMATCH"
        errors.append(f"[{tag}] {ctx}: contract={c_type}, spring={g_type}")
        return

    _check_enum_parity(ctx, c_sch, g_sch, errors)

    if c_type == "array" and g_type == "array":
        _compare_schema_recursive(
            f"{ctx}[]",
            contract_doc,
            generated_doc,
            c_sch.get("items"),
            g_sch.get("items"),
            direction,
            errors,
            warnings,
            depth + 1,
            seen_refs,
        )
        return

    c_props = c_sch.get("properties") if isinstance(c_sch.get("properties"), dict) else None
    g_props = g_sch.get("properties") if isinstance(g_sch.get("properties"), dict) else None

    if c_props is not None:
        c_req = {str(r) for r in (c_sch.get("required") or [])}
        if g_props is None:
            # e.g., Spring controller returns raw Map<String, Object> instead of typed DTO
            if direction == "response":
                for field in sorted(c_req):
                    errors.append(
                        f"[MISSING_RESPONSE_FIELD] {ctx}.{field}: required in openapi.yaml but Spring returns untyped object/map"
                    )
                for field in sorted(set(c_props.keys()) - c_req):
                    warnings.append(
                        f"[MISSING_OPTIONAL_RESPONSE_FIELD] {ctx}.{field}: optional in openapi.yaml but Spring returns untyped object/map"
                    )
            return

        if direction == "response":
            for field in sorted(c_req - set(g_props.keys())):
                errors.append(
                    f"[MISSING_RESPONSE_FIELD] {ctx}.{field}: required in openapi.yaml but missing in Spring response DTO"
                )
            for field in sorted(set(c_props.keys()) - set(g_props.keys()) - c_req):
                warnings.append(
                    f"[MISSING_OPTIONAL_RESPONSE_FIELD] {ctx}.{field}: optional in openapi.yaml but missing in Spring response DTO"
                )
            for field in sorted(set(g_props.keys()) - set(c_props.keys())):
                warnings.append(
                    f"[EXTRA_RESPONSE_FIELD] {ctx}.{field}: field in Spring response DTO is not in openapi.yaml"
                )

        for field in sorted(set(c_props.keys()) & set(g_props.keys())):
            _compare_schema_recursive(
                f"{ctx}.{field}",
                contract_doc,
                generated_doc,
                c_props[field],
                g_props[field],
                direction,
                errors,
                warnings,
                depth + 1,
                seen_refs,
            )


def _record_allowlisted_finding(
    tag: str,
    target_key: str,
    message: str,
    strict_allowlist: bool,
    errors: list[str],
    warnings: list[str],
    allowlisted: list[str],
) -> None:
    reason = LEGACY_COMPAT_ALLOWLIST.get((tag, target_key))
    if reason:
        allowlisted.append(f"[{tag}] {target_key} ({reason})")
    elif strict_allowlist:
        errors.append(f"[{tag}] {message} (not in LEGACY_COMPAT_ALLOWLIST)")
    else:
        warnings.append(f"[{tag}] {message}")


def verify_parity(
    contract_doc: dict[str, Any],
    generated_doc: dict[str, Any],
    strict_allowlist: bool = False,
) -> tuple[list[str], list[str], list[str], dict[str, int]]:
    errors: list[str] = []
    warnings: list[str] = []
    allowlisted: list[str] = []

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
                continue
            # Parameter enum parity (skip pageable sort)
            c_p_schema = resolve_schema(contract_doc, c_query[q_name].get("schema") or {})
            g_p_schema = resolve_schema(generated_doc, g_query[q_name].get("schema") or {})
            _check_enum_parity(f"{c_label} param '{q_name}'", c_p_schema, g_p_schema, errors)
            if q_name != "sort":
                ct, gt = c_p_schema.get("type"), g_p_schema.get("type")
                if ct and gt and ct != gt:
                    errors.append(
                        f"[PARAM_TYPE_MISMATCH] {c_label} param '{q_name}': contract={ct}, spring={gt}"
                    )

        # Extra query params in Spring not in contract (excluding Springdoc pageable artifact)
        for q_name in sorted(g_query.keys()):
            if q_name not in c_query:
                if q_name == "pageable" and any(p in c_query for p in PAGINATION_PARAMS):
                    continue
                _record_allowlisted_finding(
                    "EXTRA_QUERY_PARAM",
                    f"{c_label}:{q_name}",
                    f"{c_label}: query param '{q_name}' in Spring controller is not documented in openapi.yaml",
                    strict_allowlist,
                    errors,
                    warnings,
                    allowlisted,
                )

        # 3. Request Body required, fields, types & enums parity
        c_has_body, c_body_req, c_body_schema, c_props, c_req = get_json_request_body_schema(contract_doc, c_op)
        g_has_body, g_body_req, g_body_schema, g_props, g_req = get_json_request_body_schema(generated_doc, g_op)

        if c_has_body and not g_has_body:
            errors.append(
                f"[MISSING_REQUEST_BODY] {c_label}: openapi.yaml expects application/json requestBody but target/openapi.json has none"
            )
        elif c_has_body and g_has_body:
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
                _record_allowlisted_finding(
                    "EXTRA_DTO_FIELD",
                    f"{c_label}:{field}",
                    f"{c_label}: field '{field}' in Spring DTO is not in openapi.yaml",
                    strict_allowlist,
                    errors,
                    warnings,
                    allowlisted,
                )

            # Nested type & enum parity for shared request fields
            _compare_schema_recursive(
                f"{c_label} REQUEST",
                contract_doc,
                generated_doc,
                c_body_schema,
                g_body_schema,
                "request",
                errors,
                warnings,
            )

        # 4. HTTP 2xx status codes & JSON response schema parity
        c_responses = c_op.get("responses") or {}
        g_responses = g_op.get("responses") or {}
        c_2xx = sorted(str(code) for code in c_responses if str(code).startswith("2"))
        g_2xx = sorted(str(code) for code in g_responses if str(code).startswith("2"))

        if c_2xx and not (set(c_2xx) & set(g_2xx)):
            errors.append(
                f"[MISSING_2XX_STATUS] {c_label}: openapi.yaml defines 2xx status {c_2xx} but Spring emits {g_2xx}"
            )
            continue

        for status_code in c_2xx:
            if status_code not in g_responses:
                errors.append(
                    f"[MISSING_2XX_STATUS] {c_label}: status {status_code} in openapi.yaml is missing in Spring responses {g_2xx}"
                )
                continue
            c_resp = resolve_ref(contract_doc, c_responses[status_code])
            g_resp = resolve_ref(generated_doc, g_responses[status_code])
            c_has_json, c_resp_schema = get_json_media_schema(contract_doc, c_resp)
            g_has_json, g_resp_schema = get_json_media_schema(generated_doc, g_resp)
            if c_has_json and c_resp_schema:
                if not g_has_json or not g_resp_schema:
                    errors.append(
                        f"[MISSING_RESPONSE_JSON] {c_label} {status_code}: openapi.yaml defines application/json response but Spring does not"
                    )
                    continue
                _compare_schema_recursive(
                    f"{c_label} {status_code}",
                    contract_doc,
                    generated_doc,
                    c_resp_schema,
                    g_resp_schema,
                    "response",
                    errors,
                    warnings,
                )

    # 5. Extra /api/v1/** endpoints in Spring not in openapi.yaml
    for key, g_op in sorted(generated_ops.items()):
        raw_path = g_op["raw_path"]
        if (raw_path == "/api/v1" or raw_path.startswith("/api/v1/")) and key not in contract_ops:
            ep_label = f"{g_op['method']} {raw_path}"
            _record_allowlisted_finding(
                "UNDOCUMENTED_ENDPOINT",
                ep_label,
                f"{ep_label} exists in Spring but not in openapi.yaml",
                strict_allowlist,
                errors,
                warnings,
                allowlisted,
            )

    stats = {
        "contract_paths": len(contract_doc.get("paths") or {}),
        "contract_operations": len(contract_ops),
        "generated_paths": len(generated_doc.get("paths") or {}),
        "generated_operations": len(generated_ops),
        "matched_operations": matched_count,
    }
    return errors, warnings, allowlisted, stats


def main() -> int:
    parser = argparse.ArgumentParser(description="Verify parity between openapi.yaml and Springdoc target/openapi.json")
    parser.add_argument("--contract", type=Path, default=DEFAULT_CONTRACT, help="Path to openapi.yaml")
    parser.add_argument("--generated", type=Path, default=DEFAULT_GENERATED, help="Path to target/openapi.json")
    parser.add_argument(
        "--strict-allowlist",
        "--strict-warnings",
        dest="strict_allowlist",
        action="store_true",
        help="Promote any undocumented endpoint/query/request-field not in LEGACY_COMPAT_ALLOWLIST to ERROR",
    )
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

    errors, warnings, allowlisted, stats = verify_parity(
        contract_doc, generated_doc, strict_allowlist=args.strict_allowlist
    )

    print("=== Backend OpenAPI Parity Report ===")
    print(
        f"Contract: {stats['contract_paths']} paths / {stats['contract_operations']} operations | "
        f"Generated: {stats['generated_paths']} paths / {stats['generated_operations']} operations | "
        f"Matched: {stats['matched_operations']}"
    )
    print(f"Summary: {len(errors)} ERROR(s), {len(warnings)} WARN(s), {len(allowlisted)} Allowlisted")

    if allowlisted:
        print("\n--- ALLOWLISTED LEGACY COMPAT ---")
        for a in allowlisted:
            print(f"  [ALLOW] {a}")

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
