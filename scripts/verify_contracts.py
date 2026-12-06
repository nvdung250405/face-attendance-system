#!/usr/bin/env python3
"""Contract Verification Tool.

Validates OpenAPI, STOMP WebSocket, and JSON Schema contract manifests.
Usage:
    python scripts/verify_contracts.py --dir docs/design/contracts
"""

import argparse
import json
import os
import re
import sys
import yaml


def verify_contracts(contracts_dir: str) -> bool:
    print(f"Verifying contracts in: {contracts_dir}")
    if not os.path.isdir(contracts_dir):
        print(f"Error: Directory '{contracts_dir}' does not exist.")
        return False

    success = True
    for forbidden in ("data-contract.json", "README.md"):
        if os.path.exists(os.path.join(contracts_dir, forbidden)):
            print(f"  [FAIL] Forbidden legacy contract file exists: {forbidden}")
            success = False

    manifests = {
        "openapi.yaml": "yaml",
        "stomp-websocket.yaml": "yaml",
        "ui-ux.yaml": "yaml",
        "schema.sql": "sql",
    }

    for fname, ftype in manifests.items():
        fpath = os.path.join(contracts_dir, fname)
        if not os.path.exists(fpath):
            print(f"  [FAIL] Missing required contract manifest: {fname}")
            success = False
            continue

        try:
            with open(fpath, "r", encoding="utf-8") as fp:
                if ftype == "yaml":
                    data = yaml.safe_load(fp)
                    if not isinstance(data, dict):
                        print(f"  [FAIL] {fname}: Root element must be an object/dict")
                        success = False
                        continue
                    if fname == "openapi.yaml":
                        version = data.get("openapi", "unknown")
                        paths_count = len(data.get("paths", {}))
                        print(f"  [PASS] {fname}: OpenAPI v{version} ({paths_count} paths)")
                    elif fname == "ui-ux.yaml":
                        missing_keys = [k for k in ("meta", "navigation", "screens", "components") if k not in data]
                        screens = data.get("screens", [])
                        if missing_keys or not isinstance(screens, list) or not screens:
                            print(f"  [FAIL] {fname}: Invalid UI/UX contract structure (missing {missing_keys})")
                            success = False
                            continue
                        print(f"  [PASS] {fname}: Valid UI/UX contract ({len(screens)} screens)")
                    else:
                        print(f"  [PASS] {fname}: Valid YAML manifest")
                elif ftype == "json":
                    data = json.load(fp)
                    if not isinstance(data, dict):
                        print(f"  [FAIL] {fname}: Root element must be an object/dict")
                        success = False
                        continue
                    print(f"  [PASS] {fname}: Valid JSON Schema manifest")
                elif ftype == "sql":
                    content = fp.read()
                    if "CREATE TABLE" not in content or not re.search(r"\binputs?\s*:", content, re.IGNORECASE):
                        print(f"  [FAIL] {fname}: Invalid SQL contract (missing CREATE TABLE or inputs header)")
                        success = False
                        continue
                    print(f"  [PASS] {fname}: Valid SQL data contract")
        except Exception as e:
            print(f"  [FAIL] {fname}: Parse error: {e}")
            success = False

    return success


def main() -> int:
    parser = argparse.ArgumentParser(description="Contract Verification Tool")
    parser.add_argument("--dir", default="docs/design/contracts", help="Path to contracts directory")
    args = parser.parse_args()

    passed = verify_contracts(args.dir)
    if passed:
        print("Contract verification completed: ALL MANIFESTS VALID [PASS]")
        return 0
    else:
        print("Contract verification failed [FAIL]")
        return 1


if __name__ == "__main__":
    sys.exit(main())
