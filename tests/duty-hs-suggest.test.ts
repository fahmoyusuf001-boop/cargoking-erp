import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";

const root = "vendor/dutycalc/app";

function python(script: string) {
  const out = execFileSync("python3", ["-c", script, root], { encoding: "utf8" });
  return JSON.parse(out.trim().split("\n").pop() || "{}");
}

describe("duty calculator HS suggestion", () => {
  it("suggests an HS code when the description is specific and leaves a vague description blank", () => {
    const result = python(`
import json, sys, tempfile
sys.path.insert(0, sys.argv[1])
from dutycalc.memory import Store
from dutycalc.checks import suggest_hs, run_checks
store = Store(tempfile.mkdtemp())
chairs = suggest_hs("OFFICE CHAIRS", store)
vague = suggest_hs("goods", store)
missing = run_checks({"lines": [{"desc": "OFFICE CHAIRS", "hs": "", "qty": 2, "gw": 20, "fob": 100, "duty": 0.25, "spec": 0}]}, store, False)
blank = run_checks({"lines": [{"desc": "goods", "hs": "", "qty": 2, "gw": 20, "fob": 100, "duty": 0.25, "spec": 0}]}, store, False)
print(json.dumps({
  "chairs": chairs,
  "vague": vague,
  "missing": [c["msg"] for c in missing if c["code"] == "hs_format"],
  "blank": [c["msg"] for c in blank if c["code"] == "hs_format"],
}))
`);
    expect(result.chairs.confident).toBe(true);
    expect(result.chairs.hs).toBe("94017900");
    expect(result.chairs.reason).toMatch(/seats\/chairs/);
    expect(result.chairs.reason).toMatch(/35%/);
    expect(result.vague.confident).toBe(false);
    expect(result.vague.hs).toBe("");
    expect(result.missing[0]).toMatch(/Suggested HS 94017900/);
    expect(result.missing[0]).toMatch(/edit/i);
    expect(result.blank[0]).toMatch(/too general/);
  });

  it("fills a missing HS code on import and keeps the field editable", () => {
    const result = python(`
import json, sys, tempfile
sys.path.insert(0, sys.argv[1])
from dutycalc.server import create_app
data = tempfile.mkdtemp()
app = create_app(data, 8799)
client = app.test_client()
client.post("/api/setup", json={"pin": "2468", "initials": "AYG"})
client.post("/api/login", json={"pin": "2468", "initials": "AYG"})
# Import uses to_line through a saved workbook-like payload: call the same line builder via a tiny packing list.
from openpyxl import Workbook
import os
path = os.path.join(data, "chairs.xlsx")
wb = Workbook(); ws = wb.active
ws.append(["Description", "Qty", "Amount"])
ws.append(["OFFICE CHAIRS", 4, 200])
wb.save(path)
with open(path, "rb") as handle:
    imported = client.post("/api/import", data={"file": (handle, "chairs.xlsx")}).get_json()
line = imported["lines"][0]
calc = client.post("/api/calc", json={"online": False, "job": {"params": {"fx": 130, "freight": 50, "vat": 0.16, "idf": 0.045}, "lines": [dict(line, hs="")]}}).get_json()
print(json.dumps({
  "hs": line.get("hs"),
  "suggested": line.get("hs_suggested"),
  "reason": line.get("hs_reason"),
  "duty": line.get("duty"),
  "manual": calc["suggestions"][0],
}))
`);
    expect(result.hs).toBe("94017900");
    expect(result.suggested).toBe(true);
    expect(result.reason).toMatch(/seats\/chairs/);
    expect(result.duty).toBe(0.35);
    expect(result.manual.hs).toBe("94017900");
    expect(result.manual.confident).toBe(true);
    const app = execFileSync("python3", ["-c", "print(open('vendor/dutycalc/app/dutycalc/static/app.js').read())"], { encoding: "utf8" });
    expect(app).toContain('data-k="hs"');
    expect(app).not.toMatch(/data-k="hs"[^>]*readonly/);
    expect(app).toContain("suggested");
  });

  it("alerts with the reason when the edited HS code does not match the description", () => {
    const result = python(`
import json, sys, tempfile
sys.path.insert(0, sys.argv[1])
from dutycalc.memory import Store
from dutycalc.checks import run_checks
store = Store(tempfile.mkdtemp())
bad = run_checks({"lines": [{"desc": "OFFICE CHAIRS", "hs": "70133700", "qty": 2, "gw": 20, "fob": 100, "duty": 0.25, "spec": 0}]}, store, False)
invalid = run_checks({"lines": [{"desc": "OFFICE CHAIRS", "hs": "123", "qty": 2, "gw": 20, "fob": 100, "duty": 0.25, "spec": 0}]}, store, False)
print(json.dumps({
  "bad": [c["msg"] for c in bad if c["code"] == "hs_desc"],
  "invalid": [c["msg"] for c in invalid if c["code"] == "hs_format"],
}))
`);
    expect(result.bad[0]).toMatch(/may not be the right code/);
    expect(result.bad[0]).toMatch(/7013/);
    expect(result.bad[0]).toMatch(/Glassware/);
    expect(result.bad[0]).toMatch(/seats\/chairs/);
    expect(result.bad[0]).toMatch(/94017900/);
    expect(result.invalid[0]).toMatch(/too short/);
    expect(result.invalid[0]).toMatch(/94017900/);
  });

  it("does not raise a mismatch alert when the HS code fits the description", () => {
    const result = python(`
import json, sys, tempfile
sys.path.insert(0, sys.argv[1])
from dutycalc.memory import Store
from dutycalc.checks import run_checks
store = Store(tempfile.mkdtemp())
ok = run_checks({"lines": [{"desc": "OFFICE CHAIRS", "hs": "94017900", "qty": 2, "gw": 20, "fob": 100, "duty": 0.35, "spec": 0}]}, store, False)
steel = run_checks({"lines": [{"desc": "STEEL ROLL", "hs": "72123000", "qty": 2, "gw": 20, "fob": 100, "duty": 0.35, "spec": 0}]}, store, False)
print(json.dumps({
  "chairs": [c["code"] for c in ok if c["code"] in ("hs_desc", "hs_format")],
  "steel": [c["code"] for c in steel if c["code"] in ("hs_desc", "hs_format")],
}))
`);
    expect(result.chairs).toEqual([]);
    expect(result.steel).toEqual([]);
  });
});
