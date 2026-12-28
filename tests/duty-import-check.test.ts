import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = "vendor/dutycalc/app";

function importFile(file: string) {
  const out = execFileSync("python3", ["-c", `
import json, sys, tempfile
sys.path.insert(0, sys.argv[1])
from dutycalc.server import create_app
data = tempfile.mkdtemp()
app = create_app(data, 8799)
client = app.test_client()
client.post("/api/setup", json={"pin": "2468", "initials": "AYG"})
client.post("/api/login", json={"pin": "2468", "initials": "AYG"})
with open(sys.argv[2], "rb") as handle:
    response = client.post("/api/import", data={"file": (handle, sys.argv[2].split("/")[-1])})
print(json.dumps({"status": response.status_code, "body": response.get_json()}))
`, root, file], { encoding: "utf8" });
  return JSON.parse(out.trim().split("\n").pop() || "{}");
}

function writePdf(file: string, lines: string[]) {
  execFileSync("python3", ["-c", `
from reportlab.pdfgen import canvas
import sys
c = canvas.Canvas(sys.argv[1])
y = 800
for line in sys.argv[2:]:
    c.drawString(40, y, line)
    y -= 16
c.save()
`, file, ...lines]);
}

function writeExcel(file: string, rows: string[][]) {
  execFileSync("python3", ["-c", `
from openpyxl import Workbook
import json, sys
wb = Workbook(); ws = wb.active
for row in json.loads(sys.argv[2]):
    ws.append(row)
wb.save(sys.argv[1])
`, file, JSON.stringify(rows)]);
}

describe("duty calculator import re-check", () => {
  it("stays silent for a clean PDF invoice and a clean Excel packing list", { timeout: 15000 }, () => {
    const dir = mkdtempSync(path.join(tmpdir(), "duty-clean-"));
    const invoice = path.join(dir, "clean-invoice.pdf");
    writePdf(invoice, [
      "PROFORMA INVOICE",
      "Description          HS Code    Qty    Amount",
      "Office chairs        94013000   20     1600",
      "Steel cabinet        94031000   4      800",
      "TOTAL FOB                              2400",
    ]);
    const pdf = importFile(invoice);
    expect(pdf.status).toBe(200);
    expect(pdf.body.lines).toHaveLength(2);
    expect(pdf.body.import_checks).toEqual([]);

    const merit = "/home/ubuntu/.cursor/projects/agent-repos-cargoking-erp/uploads/3613e2c8ed0edbd6861da960c7f9443bab572377a1615e95c537083345dff67e_1386.pdf";
    if (existsSync(merit)) {
      const real = importFile(merit);
      expect(real.body.import_checks).toEqual([]);
      expect(real.body.lines).toHaveLength(4);
    }

    const sheet = path.join(dir, "clean-packing.xlsx");
    writeExcel(sheet, [
      ["Description", "HS Code", "Qty", "GW kg", "Amount"],
      ["Steel plate", "72085100", "3", "12000", "4500"],
      ["Ceramic tiles", "69072100", "10", "800", "900"],
      ["", "", "", "12800", "5400"],
    ]);
    const excel = importFile(sheet);
    expect(excel.status).toBe(200);
    expect(excel.body.lines).toHaveLength(2);
    expect(excel.body.import_checks).toEqual([]);

    const honghui = importFile("vendor/dutycalc/app/tests/fixtures/HONGHUI-QHHQ031-ayg.xlsx");
    expect(honghui.body.lines).toHaveLength(6);
    expect(honghui.body.import_checks).toEqual([]);
  });

  it("asks for a re-check when the FOB total, skipped rows, scan, or columns do not add up", { timeout: 15000 }, () => {
    const dir = mkdtempSync(path.join(tmpdir(), "duty-messy-"));

    const mismatch = path.join(dir, "mismatch.pdf");
    writePdf(mismatch, [
      "PROFORMA INVOICE",
      "Description          HS Code    Qty    Amount",
      "Office chairs        94013000   20     1600",
      "Steel cabinet        94031000   4      800",
      "TOTAL FOB                              3000",
    ]);
    const mismatchResult = importFile(mismatch);
    expect(mismatchResult.body.lines).toHaveLength(2);
    expect(mismatchResult.body.import_checks.join(" ")).toMatch(/2,400\.00/);
    expect(mismatchResult.body.import_checks.join(" ")).toMatch(/3,000\.00/);
    expect(mismatchResult.body.import_checks.join(" ")).toMatch(/difference/i);

    const skipped = path.join(dir, "skipped.pdf");
    writePdf(skipped, [
      "PROFORMA INVOICE",
      "Description          HS Code    Qty    Amount",
      "Office chairs        94013000   20     1600",
      "Broken lamp                    4",
      "TOTAL FOB                              1600",
    ]);
    const skippedResult = importFile(skipped);
    expect(skippedResult.body.import_checks.join(" ")).toMatch(/skipped/i);
    expect(skippedResult.body.import_checks.join(" ")).toMatch(/Broken lamp/);

    const scanned = path.join(dir, "scanned.pdf");
    execFileSync("python3", ["-c", `
from reportlab.pdfgen import canvas
import sys
c = canvas.Canvas(sys.argv[1])
c.rect(40, 40, 200, 200, fill=1)
c.save()
`, scanned]);
    const scannedResult = importFile(scanned);
    expect(scannedResult.body.lines).toEqual([]);
    expect(scannedResult.body.import_checks.join(" ")).toMatch(/scanned image/i);

    const noAmount = path.join(dir, "no-amount.xlsx");
    writeExcel(noAmount, [
      ["Description", "Qty", "GW kg"],
      ["Steel plate", "3", "12000"],
    ]);
    const noAmountResult = importFile(noAmount);
    expect(noAmountResult.body.import_checks.join(" ")).toMatch(/FOB|Amount|column/i);

    const excelMismatch = path.join(dir, "mismatch.xlsx");
    writeExcel(excelMismatch, [
      ["Description", "Qty", "Amount"],
      ["Steel plate", "3", "4500"],
      ["Ceramic tiles", "10", "900"],
      ["TOTAL FOB", "", "6000"],
    ]);
    const excelMismatchResult = importFile(excelMismatch);
    expect(excelMismatchResult.body.lines).toHaveLength(2);
    expect(excelMismatchResult.body.import_checks.join(" ")).toMatch(/5,400\.00/);
    expect(excelMismatchResult.body.import_checks.join(" ")).toMatch(/6,000\.00/);

    const html = execFileSync("python3", ["-c", "print(open('vendor/dutycalc/app/dutycalc/static/index.html').read())"], { encoding: "utf8" });
    const app = execFileSync("python3", ["-c", "print(open('vendor/dutycalc/app/dutycalc/static/app.js').read())"], { encoding: "utf8" });
    expect(html).toContain('id="importCheck"');
    expect(app).toContain("Please confirm or re-check on the packing list");
    expect(app).toContain("showImportCheck(imp.import_checks || [])");
  });
});
