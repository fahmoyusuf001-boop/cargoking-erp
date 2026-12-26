import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";

const VENDORED = "vendor/dutycalc/app";

function honghui(root: string) {
  const out = execFileSync("python3", ["-c", `
import json, sys
sys.path.insert(0, ${JSON.stringify(root)})
from dutycalc.plimport import import_packing_list
from dutycalc.engine import calc
r = import_packing_list(${JSON.stringify(root + "/tests/fixtures/HONGHUI-QHHQ031-ayg.xlsx")})
lines = [{"gw": i.get("gw") or 0, "cbm": i.get("cbm") or 0, "qty": i.get("qty") or 0, "fob": i.get("amount") or 0, "duty": 0.25, "fob_mode": "manual"} for i in r["chosen"]["items"]]
res = calc({"fx": 130, "freight": 6000, "vat": 0.16, "idf": 0.045, "global_spec": 0, "mss": 1.5}, lines)
print(json.dumps({"n": len(lines), "gw": r["totals"]["gw"], "amount": r["totals"]["amount"], "hs": [i.get("hs") for i in r["chosen"]["items"]], "total": round(res["totals"]["total"], 2)}))
`], { encoding: "utf8" });
  return JSON.parse(out.trim().split("\n").pop() || "{}") as { n: number; gw: number; amount: number; hs: string[]; total: number };
}

function sourceTree(path: string) {
  return existsSync(`${path}/dutycalc/plimport.py`) ? path : null;
}

describe("duty calculator parity with the standalone engine", () => {
  it("imports HONGHUI-QHHQ031 the same way in the vendored engine and the source tree", () => {
    const vendored = honghui(VENDORED);
    const sourceRoot = sourceTree("/tmp/dutycalc/app");
    if (sourceRoot) expect(vendored).toEqual(honghui(sourceRoot));
    expect(vendored.n).toBe(6);
    expect(vendored.gw).toBe(51012);
    expect(vendored.amount).toBe(28685);
    expect(vendored.hs).toEqual(["72123000", "84213100", "56031400", "48191000", "84229000", "72085400"]);
    expect(vendored.total).toBe(2241927.09);
  });

  it("imports HONGHUI through the screen path and reaches the same payable total", () => {
    const script = `
import json, os, sys, tempfile
sys.path.insert(0, sys.argv[1])
from dutycalc.server import create_app
xlsx = sys.argv[2]
data = tempfile.mkdtemp()
app = create_app(data, 8799)
client = app.test_client()
client.post("/api/setup", json={"pin": "2468", "initials": "AYG"})
client.post("/api/login", json={"pin": "2468", "initials": "AYG"})
with open(xlsx, "rb") as handle:
    imported = client.post("/api/import", data={"file": (handle, "HONGHUI-QHHQ031-ayg.xlsx")}).get_json()
job = {"header": {"consignee": "HONGHUI", "bl": "QHHQ031", "containers": "2x40", "container_count": "2"},
       "params": {"fx": 130, "freight": 6000, "vat": 0.16, "idf": 0.045, "global_spec": 0, "mss": 1.5},
       "lines": imported["lines"], "note": "", "confirmations": {}}
calc = client.post("/api/calc", json={"job": job, "online": False}).get_json()
print(json.dumps({"n": len(imported["lines"]), "gw": imported["totals"]["gw"], "amount": imported["totals"]["amount"],
                  "duty": [line.get("duty") for line in imported["lines"]], "total": round(calc["res"]["totals"]["total"], 2)}))
`;
    const run = (root: string) => JSON.parse(execFileSync("python3", ["-c", script, root, `${root}/tests/fixtures/HONGHUI-QHHQ031-ayg.xlsx`], { encoding: "utf8" }).trim().split("\n").pop() || "{}") as { n: number; gw: number; amount: number; duty: number[]; total: number };
    const vendored = run(VENDORED);
    const sourceRoot = sourceTree("/tmp/dc-src/app");
    if (sourceRoot) expect(vendored).toEqual(run(sourceRoot));
    expect(vendored).toMatchObject({ n: 6, gw: 51012, amount: 28685, duty: [0.35, 0.25, 0.1, 0.35, 0.1, 0.1], total: 2716665.15 });
  });
});
