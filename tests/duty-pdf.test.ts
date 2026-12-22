import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = "vendor/dutycalc/app";

function python(script: string, args: string[] = []) {
  const out = execFileSync("python3", ["-c", script, root, ...args], { encoding: "utf8" });
  return JSON.parse(out.trim().split("\n").pop() || "{}");
}

function pdf(name: string, lines: string[]) {
  const dir = mkdtempSync(path.join(tmpdir(), "duty-pdf-"));
  const file = path.join(dir, name);
  const script = `
from reportlab.pdfgen import canvas
import sys
c = canvas.Canvas(sys.argv[1])
y = 800
for line in sys.argv[2:]:
    c.drawString(40, y, line)
    y -= 16
c.save()
`;
  execFileSync("python3", ["-c", script, file, ...lines]);
  return file;
}

function importPdf(file: string) {
  return python(`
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
`, [file]);
}

describe("duty calculator PDF import and checks", () => {
  it("imports a PDF packing list with weights into the workings lines", () => {
    const file = pdf("packing.pdf", [
      "PACKING LIST",
      "Description          HS Code    Qty    GW kg    Amount",
      "Steel plate          72085100   3      12000    4500",
      "Ceramic tiles        69072100   10     800      900",
    ]);
    const result = importPdf(file);
    expect(result.status).toBe(200);
    expect(result.body.lines).toHaveLength(2);
    expect(result.body.lines[0]).toMatchObject({ desc: "Steel plate", hs: "72085100", qty: 3, gw: 12000, fob: 4500 });
    expect(result.body.lines[1].gw).toBe(800);
  });

  it("imports a PDF invoice with no weights and leaves GW blank", () => {
    const file = pdf("PI OF MPR invoice.pdf", [
      "PROFORMA INVOICE",
      "Description          HS Code    Qty    Amount",
      "Office chairs        94013000   20     1600",
      "Steel cabinet        94031000   4      800",
    ]);
    const result = importPdf(file);
    expect(result.status).toBe(200);
    expect(result.body.lines).toHaveLength(2);
    expect(result.body.lines[0].desc).toContain("Office chairs");
    expect(result.body.lines[0].gw).toBe("");
    expect(result.body.lines[0].fob).toBe(1600);
    expect(result.body.notes.join(" ")).toMatch(/invoice/i);
  });

  it("still imports an IDF PDF and rejects a finished duty sheet", () => {
    const idf = pdf("idf.pdf", [
      "IMPORT DECLARATION FORM C.61 A",
      "Exchange Rate 129.50",
      "No 26MBAIM1234567",
      "Item Full description Origi HS Code Net mass Quantity Unit FOB",
      "1 STEEL PLATE CN 72085100 12000 3 KGS 4500",
    ]);
    const idfResult = importPdf(idf);
    expect(idfResult.status).toBe(200);
    expect(idfResult.body.kind).toBe("idf");
    expect(idfResult.body.lines[0].hs).toBe("72085100");

    const sheet = pdf("duty-sheet.pdf", [
      "KENYA IMPORT DUTY",
      "GRAND TOTAL PAYABLE KES 1000",
    ]);
    const sheetResult = importPdf(sheet);
    expect(sheetResult.status).toBe(400);
    expect(sheetResult.body.error).toMatch(/Cross Check ACD/);
  });

  it("warns about blank weight only when a weight-based specific duty applies", () => {
    const result = python(`
import json, sys
sys.path.insert(0, sys.argv[1])
from dutycalc.checks import run_checks
blank = {"desc": "Steel plate", "hs": "72085100", "qty": 3, "gw": "", "fob": 4500, "duty": 0.25, "spec": 0}
spec = dict(blank, spec=200)
plain = run_checks({"params": {"fx": 130, "freight": 100, "global_spec": 0}, "lines": [blank]}, None, False)
needed = run_checks({"params": {"fx": 130, "freight": 100, "global_spec": 0}, "lines": [spec]}, None, False)
print(json.dumps({
  "plain": [c["code"] for c in plain if c["code"] == "gw_missing"],
  "needed": [c["msg"] for c in needed if c["code"] == "gw_missing"],
}))
`);
    expect(result.plain).toEqual([]);
    expect(result.needed[0]).toMatch(/weight is required/i);
  });

  it("requires freight and shares it by FOB when every weight is blank", () => {
    const result = python(`
import json, sys
sys.path.insert(0, sys.argv[1])
from dutycalc.checks import run_checks
from dutycalc.engine import calc
lines = [
  {"desc": "Chairs", "hs": "94013000", "qty": 20, "gw": "", "fob": 1600, "duty": 0.25, "spec": 0},
  {"desc": "Cabinet", "hs": "94031000", "qty": 4, "gw": "", "fob": 800, "duty": 0.25, "spec": 0},
]
blank = run_checks({"params": {"fx": 130, "freight": "", "global_spec": 0}, "lines": lines}, None, False)
zero = run_checks({"params": {"fx": 130, "freight": 0, "global_spec": 0}, "lines": lines}, None, False)
shared = calc({"fx": 130, "freight": 300, "vat": 0.16, "idf": 0.045, "global_spec": 0, "mss": 1.5}, lines)
print(json.dumps({
  "blank": any(c["code"] == "freight_blank" for c in blank),
  "zero": any(c["code"] == "freight_blank" for c in zero),
  "freight": [round(line["freight"], 2) for line in shared["lines"]],
  "total_freight": round(shared["totals"]["freight"], 2),
}))
`);
    expect(result.blank).toBe(true);
    expect(result.zero).toBe(true);
    expect(result.freight).toEqual([200, 100]);
    expect(result.total_freight).toBe(300);
  });

  it("reads only the goods table on a cluttered proforma invoice and fills freight", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "duty-invoice-"));
    const file = path.join(dir, "cluttered-proforma.pdf");
    const script = `
from reportlab.pdfgen import canvas
import sys
c = canvas.Canvas(sys.argv[1], pagesize=(612, 792))
y = 760
def line(text, x=36):
    global y
    c.drawString(x, y, text)
    y -= 14
for text in [
    "EXAMPLE POLYMERS PRIVATE LIMITED",
    "SURVEY NO. 370/1 (2), KACHIGAM, NANI DAMAN-396210 INDIA",
    "PROFORMA INVOICE",
    "Exporter: EXAMPLE POLYMERS PVT. LTD.    Invoice No MPR U3 220/26-27 Dtd.21.12.2026",
    "Consignee: SAMPLE INDUSTRIES LIMITED, MOMBASA, MOI AVENUE",
    "PIN : P000000000X    TEL. NO.: 9000000000",
    "Payment : 30% ADVANCE USD 21600.00 AND REMAINING 70%",
    "USD 50400.00 AGAINST BL",
    "Vessel BY SEA    Port of Loading NHAVA SHEVA /INDIA",
    "Port of Discharge MOMBASA, KENYA",
]:
    line(text)
y -= 8
c.drawString(36, y, "Marks & Nos")
c.drawString(150, y, "Description of Goods")
c.drawString(360, y, "Quantity")
c.drawString(450, y, "Rate")
c.drawString(520, y, "Amount")
y -= 14
c.drawString(70, y, "(1040 BAGS)")
c.drawString(360, y, "Net. Wt/Kgs")
c.drawString(450, y, "USD")
c.drawString(530, y, "USD")
y -= 16
c.drawString(36, y, "MADE IN INDIA")
c.drawString(150, y, "MASTERBATCH")
c.drawString(300, y, "H.S.CODE")
y -= 14
c.drawString(150, y, "3206.19.00")
y -= 16
rows = [
    ("1", "KP RTN BLUE SPL 1% (ROB BLUE LANCEE188)", "14000", "2.85", "39900.00"),
    ("2", "CHOCOLATE BROWN 2005 1% KP", "4000", "2.45", "9800.00"),
    ("3", "OIL LIBYA GREY", "4000", "2.95", "11800.00"),
    ("4", "ORANGE S", "4000", "2.00", "8000.00"),
]
for no, desc, wt, rate, amount in rows:
    c.drawString(120, y, no)
    c.drawString(150, y, desc)
    c.drawString(370, y, wt)
    c.drawString(455, y, rate)
    c.drawString(520, y, amount)
    y -= 14
y -= 10
c.drawString(430, y, "TOTAL FOB")
c.drawString(520, y, "69500.00")
y -= 14
c.drawString(400, y, "ADD: FREIGHT(MOMBASA)")
c.drawString(520, y, "2500.00")
y -= 14
c.drawString(430, y, "TOTAL CFR")
c.drawString(520, y, "72000.00")
y -= 16
for text in [
    "NET WEIGHT: 26000.000 KGS",
    "GROSS WEIGHT : 26093.600 KGS",
    "CONTAINER : 1 X 20 FT",
    "Bank details for Remittance are as hereunder:",
    "USD account No. 100200300 with Example Bank, No 1, Wall Street",
    "FED ABA 021000018 CHIPS UID 402260",
    "Account No. 700800900 With EXAMPLE ROAD Branch",
    "ADDRESS: EXAMPLE TOWERS, MUMBAI - 400092",
]:
    line(text)
c.save()
`;
    execFileSync("python3", ["-c", script, file]);
    const result = importPdf(file);
    expect(result.status).toBe(200);
    expect(result.body.lines).toHaveLength(4);
    expect(result.body.lines.map((line: { desc: string }) => line.desc)).toEqual([
      "KP RTN BLUE SPL 1% (ROB BLUE LANCEE188)",
      "CHOCOLATE BROWN 2005 1% KP",
      "OIL LIBYA GREY",
      "ORANGE S",
    ]);
    expect(result.body.lines.map((line: { hs: string }) => line.hs)).toEqual(["32061900", "32061900", "32061900", "32061900"]);
    expect(result.body.lines.map((line: { gw: number }) => line.gw)).toEqual([14000, 4000, 4000, 4000]);
    expect(result.body.lines.map((line: { fob: number }) => line.fob)).toEqual([39900, 9800, 11800, 8000]);
    expect(result.body.lines.every((line: { qty: number | string }) => line.qty === "")).toBe(true);
    expect(result.body.freight).toBe(2500);
    expect(result.body.totals.fob).toBe(69500);
    expect(result.body.totals.cfr).toBe(72000);
    const blob = JSON.stringify(result.body.lines);
    expect(blob).not.toMatch(/SURVEY|PIN|BANK|NHAVA|396210|21600|50400|KACHIGAM/i);
    const app = execFileSync("python3", ["-c", "print(open('vendor/dutycalc/app/dutycalc/static/app.js').read())"], { encoding: "utf8" });
    expect(app).toContain("job.params.freight = Number(imp.freight)");
  });

  it("no longer tells staff that packing lists must be Excel files", () => {
    const html = execFileSync("python3", ["-c", "print(open('vendor/dutycalc/app/dutycalc/static/index.html').read())"], { encoding: "utf8" });
    const server = execFileSync("python3", ["-c", "print(open('vendor/dutycalc/app/dutycalc/server.py').read())"], { encoding: "utf8" });
    expect(html).toContain("or PDF");
    expect(html).not.toContain("Packing lists must be Excel");
    expect(server).not.toContain("Packing lists must be Excel files");
  });
});
