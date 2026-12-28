import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = "vendor/dutycalc/app";

function python(script: string) {
  const out = execFileSync("python3", ["-c", script, root], { encoding: "utf8" });
  return JSON.parse(out.trim().split("\n").pop() || "{}");
}

describe("HS description warnings", () => {
  it("flags staple fibre under a woven-fabric HS code and leaves a matching staple code clean", () => {
    const result = python(`
import json, sys
sys.path.insert(0, sys.argv[1])
from dutycalc.hscheck import check_description, description_warning
flag = description_warning("CHEMICAL FIBRE STAPLE", "55129900")
clean = description_warning("POLYESTER FIBER", "55032000")
fabric = description_warning("WOVEN POLYESTER FABRIC", "55129900")
chairs = check_description("OFFICE CHAIRS", "94017900")
wrong_chairs = description_warning("OFFICE CHAIRS", "39269090")
print(json.dumps({
  "flag": flag,
  "clean": clean,
  "fabric": fabric,
  "chairs": chairs,
  "wrong_chairs": wrong_chairs,
}))
`);
    expect(result.flag).toMatch(/55129900/);
    expect(result.flag).toMatch(/[Ww]oven fabrics/);
    expect(result.flag).toMatch(/staple fibre/);
    expect(result.flag).toMatch(/55032000|5503/);
    expect(result.flag).toMatch(/TO CONFIRM/);
    expect(result.clean).toBeNull();
    expect(result.fabric).toBeNull();
    expect(result.chairs).toBeNull();
    expect(result.wrong_chairs).toMatch(/TO CONFIRM/);
  });

  it("warns on Cross Check ACD without changing rates or totals", { timeout: 15000 }, () => {
    const result = python(`
import json, os, sys, tempfile
sys.path.insert(0, sys.argv[1])
from dutycalc.memory import Store
from dutycalc.checks import run_checks
from dutycalc.crosscheck import cross_check
from dutycalc.ratecheck import expected_for
from dutycalc.template import fill_template
from dutycalc.ccreport import to_xlsx, to_pdf
store = Store(tempfile.mkdtemp())
def line(desc, hs):
    exp = expected_for(hs, store)
    return {"desc": desc, "hs": hs, "gw": 1000, "fob": 800, "duty": exp["duty"] or 0, "spec": exp.get("spec") or 0, "fob_mode": "manual"}
job = {"header": {"consignee": "FIBRE TEST", "containers": "1x40"},
       "params": {"fx": 130, "freight": 3000, "vat": 0.16, "idf": 0.045, "mss": 1.5},
       "lines": [line("CHEMICAL FIBRE STAPLE", "55129900"), line("POLYESTER FIBER", "55032000")]}
folder = tempfile.mkdtemp()
path = os.path.join(folder, "fibre.xlsx")
fill_template(job, path, [])
rep = cross_check(path, store, run_checks)
rows = {row["line"]: row for row in rep["rates"]["rows"]}
xlsx = os.path.join(folder, "r.xlsx")
pdf = os.path.join(folder, "r.pdf")
to_xlsx(rep, xlsx)
to_pdf(rep, pdf)
from openpyxl import load_workbook
book = load_workbook(xlsx)
text = " ".join(str(cell.value or "") for row in book.active.iter_rows() for cell in row)
import subprocess
pdf_text = subprocess.check_output(["pdftotext", "-layout", pdf, "-"], text=True)
print(json.dumps({
  "headline": rep["headline"],
  "level": rep["headline_level"],
  "all_match": rep["all_match"],
  "n_wrong": rep["rates"]["n_wrong"],
  "difference": rep["rates"]["difference"],
  "line1": rows[1].get("hs_warning"),
  "line1_level": rows[1]["level"],
  "line1_hs": rows[1]["hs"],
  "line2": rows[2].get("hs_warning"),
  "line2_level": rows[2]["level"],
  "xlsx": text,
  "pdf": pdf_text,
}))
`);
    expect(result.all_match).toBe(true);
    expect(result.n_wrong).toBe(0);
    expect(Math.abs(result.difference)).toBeLessThan(0.01);
    expect(result.level).toBe("warn");
    expect(result.headline).toMatch(/Arithmetic and rates match/);
    expect(result.headline).toMatch(/HS description warning/);
    expect(result.headline).not.toMatch(/^ALL MATCH/);
    expect(result.line1).toMatch(/woven fabrics/i);
    expect(result.line1).toMatch(/staple fibre/);
    expect(result.line1_hs).toBe("55129900");
    expect(result.line1_level).toBe("ok");
    expect(result.line2).toBeFalsy();
    expect(result.line2_level).toBe("ok");
    expect(result.xlsx).toMatch(/CHECK HS/);
    expect(result.xlsx).toMatch(/CHEMICAL FIBRE STAPLE/);
    expect(result.pdf).toMatch(/CHECK HS/);
    expect(result.pdf).toMatch(/HS description warning/);
  });

  it("warns on Confirm IDF Duty and includes the warning in the IDF report", () => {
    const result = python(`
import json, os, sys, tempfile
sys.path.insert(0, sys.argv[1])
from reportlab.pdfgen import canvas
from dutycalc.server import create_app
folder = tempfile.mkdtemp()
pdf = os.path.join(folder, "idf.pdf")
c = canvas.Canvas(pdf)
y = 800
for line in [
  "IMPORT DECLARATION FORM C.61 A",
  "Exchange Rate 129.50",
  "No 26MBAIM7654321",
  "Item Full description Origi HS Code Net mass Quantity Unit FOB",
  "1 CHEMICAL FIBRE STAPLE CN 55129900 12000 3 KGS 4500",
  "",
  "2 POLYESTER FIBER CN 55032000 8000 2 KGS 3000",
]:
    c.drawString(40, y, line)
    y -= 16
c.save()
app = create_app(folder, 8799)
client = app.test_client()
client.post("/api/setup", json={"pin": "2468", "initials": "AYG"})
client.post("/api/login", json={"pin": "2468", "initials": "AYG"})
with open(pdf, "rb") as handle:
    body = client.post("/api/idf", data={"file": (handle, "idf.pdf")}).get_json()
xlsx = client.get("/api/idf/export?fmt=xlsx")
pdf_out = client.get("/api/idf/export?fmt=pdf")
open(os.path.join(folder, "idf.xlsx"), "wb").write(xlsx.data)
open(os.path.join(folder, "idf-report.pdf"), "wb").write(pdf_out.data)
from openpyxl import load_workbook
book = load_workbook(os.path.join(folder, "idf.xlsx"))
text = " ".join(str(cell.value or "") for row in book.active.iter_rows() for cell in row)
import subprocess
pdf_text = subprocess.check_output(["pdftotext", "-layout", os.path.join(folder, "idf-report.pdf"), "-"], text=True)
items = {item["hs"]: item for item in body["items"]}
print(json.dumps({
  "headline": body["headline"],
  "level": body["headline_level"],
  "hs1": items["55129900"]["hs"],
  "warn1": items["55129900"]["hs_warning"],
  "hs2": items["55032000"]["hs"],
  "warn2": items["55032000"]["hs_warning"],
  "xlsx_status": xlsx.status_code,
  "pdf_status": pdf_out.status_code,
  "xlsx": text,
  "pdf": pdf_text,
}))
`);
    expect(result.level).toBe("warn");
    expect(result.headline).toMatch(/HS description warning/);
    expect(result.hs1).toBe("55129900");
    expect(result.warn1).toMatch(/woven fabrics/i);
    expect(result.warn1).toMatch(/staple fibre/);
    expect(result.warn1).toMatch(/TO CONFIRM/);
    expect(result.hs2).toBe("55032000");
    expect(result.warn2).toBe("");
    expect(result.xlsx_status).toBe(200);
    expect(result.pdf_status).toBe(200);
    expect(result.xlsx).toMatch(/CHECK HS/);
    expect(result.pdf).toMatch(/CHECK HS/);
  });
});
