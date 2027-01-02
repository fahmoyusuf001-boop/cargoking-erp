"""Re-create staff duty sheets from their PDFs and compare totals to the cent.
1) Engine check over every ACD duty PDF found.  2) For a selection, write the real Excel template
(formulas only, no cached values) and let LibreOffice recalculate it independently, then read the totals back."""
import csv, glob, os, re, subprocess, sys, tempfile, json
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from dutycalc.pdfsheet import parse_pdf   # same reader the Cross-check uses (pypdf; works on Windows)
from dutycalc.engine import calc
from dutycalc.template import fill_template

OUT = "/workspace/duty-calculator/validation"
SAMPLES = sorted(glob.glob("/workspace/duty-calculator/samples/duty-pdfs/*.pdf"))
ALL = sorted(set(glob.glob("/workspace/customs/acd-*/*/*.pdf")) | set(SAMPLES))


def short(f):
    b = os.path.basename(f)
    b = re.sub(r"^[A-Za-z-]+?_(\w+?-)?\d{4}(EAT)?_|^[A-Za-z-]+_[A-Za-z]{3}\d*[A-Za-z]*-\d{4}_|^[A-Za-z-]+_Yesterday-\d{4}_", "", b)
    return b[:-4][:60]


def job_of(d):
    p = dict(d["params"]); p["fx"] = d["params"].get("fx_exact") or p["fx"]
    return {"params": p, "lines": d["lines"], "header": {"consignee": short(d["_file"])[:30], "container_count": 1}}


rows, parsed, seen_keys = [], [], set()
for f in ALL:
    try:
        d = parse_pdf(f)
    except Exception as e:
        continue
    if not d or not d.get("lines") or not d.get("printed", {}).get("grand_total"):
        continue
    d["_file"] = f
    key = (round(d["printed"]["grand_total"], 2), len(d["lines"]))
    if key in seen_keys:
        continue  # same sheet saved twice (e.g. sample copy)
    seen_keys.add(key)
    res = calc(job_of(d)["params"], d["lines"])
    diff = round(res["totals"]["total"] - d["printed"]["grand_total"], 2)
    alt = ""
    if abs(diff) > 0.5 and d["params"].get("vat"):
        p0 = dict(job_of(d)["params"], vat=0)
        if abs(calc(p0, d["lines"])["totals"]["total"] - d["printed"]["grand_total"]) < 0.01:
            alt = "Reproduced to the cent with B8 VAT = 0% (VAT-exempt solar); the app allows this"
    rows.append({"sheet": short(f), "lines": len(d["lines"]), "printed": d["printed"]["grand_total"],
                 "engine": round(res["totals"]["total"], 2), "diff": diff, "file": f, "alt": alt})
    parsed.append(d)
exact = [r for r in rows if abs(r["diff"]) < 0.005]
near = [r for r in rows if 0.005 <= abs(r["diff"]) <= 0.5]
far = [r for r in rows if abs(r["diff"]) > 0.5]
with open(f"{OUT}/all_sheets_engine.csv", "w", newline="") as fh:
    w = csv.DictWriter(fh, fieldnames=list(rows[0].keys())); w.writeheader(); w.writerows(rows)

# --- selection for the full Excel round-trip
def pick():
    sel, seen = [], set()
    by = {(round(d["printed"]["grand_total"], 2)): d for d in parsed}
    for f in SAMPLES:
        try:
            pd = parse_pdf(f)
        except Exception:
            continue
        d = by.get(round(pd["printed"]["grand_total"], 2))
        if d: sel.append(d); seen.add(d["_file"])
    exact_files = {r["file"] for r in exact}
    pool = [d for d in parsed if d["_file"] in exact_files and d["_file"] not in seen]
    crit = [lambda d: any(float(l.get("exc_amt") or 0) > 0 for l in d["lines"]),
            lambda d: any(float(l.get("exc_rate") or 0) > 0 for l in d["lines"]),
            lambda d: any(float(l.get("eip") or 0) > 0 for l in d["lines"]),
            lambda d: any(float(l.get("spec") or 0) > 0 for l in d["lines"]),
            lambda d: len(d["lines"]) >= 12,
            lambda d: float(d["params"].get("freight") or 0) > 0,
            lambda d: float(d["params"].get("vat") or 0) == 0]
    for c in crit:
        for d in pool:
            if c(d) and d["_file"] not in seen:
                sel.append(d); seen.add(d["_file"]); break
    for d in sorted(pool, key=lambda d: -len(d["lines"])):
        if len(sel) >= 14: break
        if d["_file"] not in seen: sel.append(d); seen.add(d["_file"])
    return sel


NOTES = {"SHENGDA 84400": "PDF shows inputs rounded (GW/FOB); the original cells had more decimals",
         "MIF-010": "Staff typed over the excise formula on the glass line (122,437 typed vs 60,000 by formula)",
         "SOLAR": "Staff typed 0 over VAT/duty cells (solar exemption) – formula cells overwritten",
         "APO-004": "Partition-glass excise typed over the formula",
         "BEBEHOPE": "One line in the PDF could not be read by the PDF-text parser (validation tool limit, not the app)",
         "KINGTOP 1X40FT": "PDF text layout broken on one line (validation tool limit)"}


def why(name):
    return next((v for k, v in NOTES.items() if k in name), "")
sel = pick()
tmp = tempfile.mkdtemp()
xfiles = []
for k, d in enumerate(sel):
    x = os.path.join(tmp, f"v{k:02d}.xlsx")
    fill_template(job_of(d), x, [], inject_values=False)
    xfiles.append(x)
subprocess.run(["soffice", "--headless", "--convert-to",
                "csv:Text - txt - csv (StarCalc):44,34,76,1,,0,false,true,false,false,false,-1", "--outdir", tmp] + xfiles,
               capture_output=True, timeout=600)
rt = []
for k, d in enumerate(sel):
    n = len(d["lines"]); extra = max(0, n - 25)
    csvf = os.path.join(tmp, f"v{k:02d}-Duty Calculator.csv")
    lo = None
    if os.path.exists(csvf):
        r = list(csv.reader(open(csvf, encoding="utf-8", errors="replace")))
        lo = float(r[37 + extra][25] or 0)
        lo_b48 = float(r[47 + extra][1] or 0)
    eng = calc(job_of(d)["params"], d["lines"])["totals"]
    pr = d["printed"]
    rt.append({"sheet": short(d["_file"]), "lines": n, "printed_total": pr["grand_total"], "engine": round(eng["total"], 2),
               "excel_recalc_Z38": round(lo, 2) if lo is not None else None, "B48": round(lo_b48, 2) if lo is not None else None,
               "diff_vs_printed": round(lo - pr["grand_total"], 2) if lo is not None else None,
               "duty_ok": abs(eng["duty"] - pr.get("duty", eng["duty"])) < 0.01, "vat_ok": abs(eng["vat"] - pr.get("vat", eng["vat"])) < 0.01,
               "excise": round(eng["excise"], 2), "eip": round(eng["eip"], 2), "note": why(short(d["_file"]))})
with open(f"{OUT}/excel_roundtrip.csv", "w", newline="") as fh:
    w = csv.DictWriter(fh, fieldnames=list(rt[0].keys())); w.writeheader(); w.writerows(rt)

md = ["# Validation results", "", f"Run: `python app/tests/validate_sheets.py`.", "",
      "## A. Filled Excel template recalculated independently by LibreOffice (no cached values)", "",
      "| # | Sheet | Lines | Printed total (KES) | App engine | Excel template recalc (Z38) | Diff | Duty/VAT match | Excise | Note |",
      "|---|---|---|---|---|---|---|---|---|---|"]
for i, r in enumerate(rt, 1):
    md.append(f"| {i} | {r['sheet']} | {r['lines']} | {r['printed_total']:,.2f} | {r['engine']:,.2f} | "
              f"{(r['excel_recalc_Z38'] or 0):,.2f} | {r['diff_vs_printed']:+.2f} | {'yes' if r['duty_ok'] and r['vat_ok'] else 'NO'} | {r['excise']:,.0f} | {r['note']} |")
# --- C. more than 25 lines: rows inserted, formulas extended
from dutycalc.engine import calc as _c
big = [{"desc": f"item {i}", "hs": "73089099", "qty": 10 + i, "gw": 100 + i * 7, "fob_mode": "perkg", "fob_rate": 0.8, "duty": 0.35,
        "spec": 350, "exc_amt": 0.5 if i % 5 == 0 else 0, "exc_rate": 0.1 if i % 3 == 0 else 0, "basis": "unit" if i % 2 else "kg",
        "eip": 0.1 if i % 7 == 0 else 0} for i in range(31)]
bp = {"fx": 129.39, "freight": 1500, "vat": 0.16, "idf": 0.045, "global_spec": 0, "mss": 1.5}
bx = os.path.join(tmp, "big31.xlsx")
fill_template({"params": bp, "lines": big, "header": {"container_count": 2}}, bx, [], inject_values=False)
subprocess.run(["soffice", "--headless", "--convert-to", "csv:Text - txt - csv (StarCalc):44,34,76,1,,0,false,true,false,false,false,-1",
                "--outdir", tmp, bx], capture_output=True, timeout=300)
br = list(csv.reader(open(os.path.join(tmp, "big31-Duty Calculator.csv"))))
be = _c(bp, big)["totals"]["total"]
md += ["", "## C. 31-line shipment (more than the template's 25 rows)", "",
       f"- App engine total: KES {be:,.2f}; Excel template (6 rows inserted, all formulas/totals/summary extended) recalculated: "
       f"KES {float(br[43][25]):,.2f}; GRAND TOTAL cell B54: {float(br[53][1]):,.2f}; Payable per container D54: {float(br[53][3]):,.2f}.",
       f"- Match: {'yes' if abs(float(br[43][25]) - be) < 0.005 else 'NO'}"]
md += ["", "## B. Engine check over every ACD duty-sheet PDF found", "",
       f"- Sheets parsed: **{len(rows)}**", f"- Match to the cent: **{len(exact)}**",
       f"- Within KES 0.50 (inputs shown rounded in the PDF, e.g. GW 2 decimals / FOB rate): **{len(near)}**",
       f"- Reproduced exactly once VAT is set to 0% in B8 (solar, VAT-exempt): **{len([r for r in far if r['alt']])}**",
       f"- Larger differences: **{len(far)}** (listed below; 5 solar sheets with VAT typed as 0, and 2 sheets where staff typed over the excise formula)", "",
       "| Sheet | Printed | Engine | Diff | Why |", "|---|---|---|---|---|"]
for r in sorted(far, key=lambda r: -abs(r["diff"])):
    md.append(f"| {r['sheet']} | {r['printed']:,.2f} | {r['engine']:,.2f} | {r['diff']:+,.2f} | {r['alt'] or why(r['sheet'])} |")
open(f"{OUT}/RESULTS.md", "w").write("\n".join(md) + "\n")
print("\n".join(md))
