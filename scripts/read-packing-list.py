#!/usr/bin/env python3
"""Read a packing list for the ACD planner. Prints JSON. Does not write ERP data."""
import json
import os
import sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "vendor", "dutycalc", "app"))
sys.path.insert(0, ROOT)


def num(value):
    try:
        if value in (None, ""):
            return 0.0
        return float(value)
    except (TypeError, ValueError):
        return 0.0


def line_of(item):
    return {
        "desc": str(item.get("desc") or "").strip(),
        "hs": "".join(ch for ch in str(item.get("hs") or "") if ch.isdigit()),
        "qty": num(item.get("qty")),
        "gw": num(item.get("gw") if item.get("gw") not in (None, "") else item.get("nw")),
        "cbm": num(item.get("cbm")),
        "fob": num(item.get("amount") if item.get("amount") not in (None, "") else item.get("fob")),
        "duty": num(item.get("duty")),
    }


def main():
    if len(sys.argv) < 2:
        print(json.dumps({"error": "Choose a packing list file"}))
        return 1
    path = sys.argv[1]
    name = os.path.basename(path)
    lower = name.lower()
    notes = []
    lines = []
    try:
        if lower.endswith(".pdf"):
            from dutycalc.pdfdocs import parse_pdf_document
            parsed = parse_pdf_document(path)
            if parsed.get("kind") == "duty_sheet":
                print(json.dumps({"error": "This PDF is a finished duty sheet. Finished duty sheets go to Cross Check ACD."}))
                return 1
            lines = [line_of(item) for item in parsed.get("items") or []]
            notes.append("PDF packing list" if parsed.get("kind") == "packing" else "PDF invoice")
        else:
            from dutycalc.plimport import import_packing_list
            parsed = import_packing_list(path)
            chosen = parsed.get("chosen") or {}
            lines = [line_of(item) for item in chosen.get("items") or []]
            notes.extend(parsed.get("notes") or [])
            notes.extend(chosen.get("warnings") or [])
    except Exception as exc:
        print(json.dumps({"error": f"Could not read this packing list: {exc}"}))
        return 1
    lines = [line for line in lines if line["desc"] or line["gw"] or line["fob"]]
    if not lines:
        print(json.dumps({"error": "No packing-list lines were found. Check Description, weight and FOB columns."}))
        return 1
    print(json.dumps({"file": name, "lines": lines, "notes": notes}))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
