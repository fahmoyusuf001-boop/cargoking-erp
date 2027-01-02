import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { dutyJobWarnings, dutyWarningKey } from "../src/server/duty-warnings";

const root = "vendor/dutycalc/app";

function python(script: string) {
  const out = execFileSync("python3", ["-c", script, root], { encoding: "utf8" });
  return JSON.parse(out.trim().split("\n").pop() || "{}");
}

describe("duty HS warnings stay warnings", () => {
  it("turns HS format problems into warnings and flags the named HS rules", () => {
    const result = python(`
import json, sys
sys.path.insert(0, sys.argv[1])
from dutycalc.hscheck import check_hs_format
from dutycalc.checks import run_checks
from dutycalc.memory import Store
import tempfile
store = Store(tempfile.mkdtemp())
short = check_hs_format("8463")
named = run_checks({"lines": [
  {"desc": "WIRE DRAWING DIE", "hs": "84631000", "qty": 1, "gw": 10, "fob": 100, "duty": 0, "spec": 0},
  {"desc": "COPPER CABLE", "hs": "72171000", "qty": 1, "gw": 10, "fob": 100, "duty": 0.25, "spec": 0},
  {"desc": "STEEL PIPE", "hs": "73079200", "qty": 1, "gw": 10, "fob": 100, "duty": 0.25, "spec": 0},
  {"desc": "WIRE DRAWING LUBRICANT", "hs": "84229000", "qty": 1, "gw": 10, "fob": 100, "duty": 0.25, "spec": 0},
  {"desc": "WIRE DRAWING MACHINE", "hs": "84631000", "qty": 1, "gw": 10, "fob": 100, "duty": 0, "spec": 0},
]}, store, False)
print(json.dumps({
  "short": short,
  "named": [c["msg"] for c in named if c["code"] == "hs_named"],
  "levels": [c["level"] for c in named if str(c["code"]).startswith("hs")],
}))
`);
    expect(result.short[0]).toBe("warn");
    expect(result.named.join(" ")).toMatch(/wire drawing machines/);
    expect(result.named.join(" ")).toMatch(/steel wire only/);
    expect(result.named.join(" ")).toMatch(/sleeves only/);
    expect(result.named.join(" ")).toMatch(/catch-all/);
    expect(result.named.join(" ")).not.toMatch(/WIRE DRAWING MACHINE/);
    expect(result.levels.every((level: string) => level === "warn")).toBe(true);
  });

  it("shows HS warnings inline and replaces the export confirm with a banner", () => {
    const js = readFileSync("vendor/dutycalc/app/dutycalc/static/app.js", "utf8");
    const html = readFileSync("vendor/dutycalc/app/dutycalc/static/index.html", "utf8");
    expect(js).toContain("hs-inline");
    expect(js).not.toContain("Export anyway?");
    expect(js).toContain("exportAnywayBtn");
    expect(html).toContain("exportWarn");
    expect(js).toContain("Freight is required");
  });

  it("deduplicates the same job and warnings and keeps the dashboard alert for Super Admin", () => {
    const job = { id: "job-1", lines: [{ desc: "WIRE DRAWING DIE", hs: "84631000", duty: 0 }] };
    const warnings = dutyJobWarnings(job);
    expect(warnings[0]?.warning).toMatch(/wire drawing machines/);
    expect(dutyWarningKey("job-1", warnings)).toBe(dutyWarningKey("job-1", warnings));
    expect(dutyWarningKey("job-1", warnings)).not.toBe(dutyWarningKey("job-2", warnings));
    const dash = readFileSync("src/server/flow-store.ts", "utf8");
    expect(dash).toContain('kind: "DUTY_HS_WARNING"');
    expect(dash).toContain("if (isSuperAdmin(user))");
    const proxy = readFileSync("src/app/api/customs/engine/[[...path]]/route.ts", "utf8");
    expect(proxy).toContain('joined === "jobs" || joined === "export" || joined === "estimate"');
    expect(proxy).not.toContain('joined === "calc"');
  });
});
