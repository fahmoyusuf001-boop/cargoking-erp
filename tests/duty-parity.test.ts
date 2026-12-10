import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";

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

describe("duty calculator parity with the standalone engine", () => {
  it("imports HONGHUI-QHHQ031 the same way in the vendored engine and the source tree", () => {
    const vendored = honghui("vendor/dutycalc/app");
    const source = honghui("/tmp/dutycalc/app");
    expect(vendored).toEqual(source);
    expect(vendored.n).toBe(6);
    expect(vendored.gw).toBe(51012);
    expect(vendored.amount).toBe(28685);
    expect(vendored.hs).toEqual(["72123000", "84213100", "56031400", "48191000", "84229000", "72085400"]);
    expect(vendored.total).toBe(2241927.09);
  });
});
