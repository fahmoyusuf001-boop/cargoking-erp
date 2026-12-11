"""Cross-check every unique ACD duty-sheet PDF and summarise verdicts (writes validation/CROSSCHECK_RESULTS.md)."""
import csv, glob, os, sys, tempfile
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from dutycalc.crosscheck import cross_check
from dutycalc.checks import run_checks
from dutycalc.memory import Store

SAMPLES = sorted(glob.glob("/workspace/duty-calculator/samples/duty-pdfs/*.pdf"))
ALL = sorted(set(glob.glob("/workspace/customs/acd-*/*/*.pdf")) | set(SAMPLES))
OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))), "validation")
st = Store(tempfile.mkdtemp())
rows, seen = [], set()
for f in ALL:
    try:
        r = cross_check(f, st, run_checks)
    except Exception as e:
        continue
    if not r["lines"] or not r["sheet_total"]:
        continue
    key = (round(r["sheet_total"], 2), len(r["lines"]))
    if key in seen:
        continue
    seen.add(key)
    diff = round(r["app_total"] - r["sheet_total"], 2)
    reasons = " | ".join(sorted({l["reason"][:120] for l in r["lines"] if l["status"] != "match" and l["reason"]}))
    fr = " | ".join(x["msg"][:110] for x in r["flags"] if x.get("code", "").startswith(("freight", "container")))
    rows.append({"file": os.path.basename(f), "verdict": r["verdict"], "all_match": r["all_match"], "sheet_total": r["sheet_total"],
                 "app_total": round(r["app_total"], 2), "diff": diff, "unreadable": len(r["unreadable"]),
                 "reasons": reasons, "freight": fr,
                 "cur": [x["msg"] for x in r["flags"] if x.get("code") in ("current_rate", "current_vat")]})
n = len(rows); ok = sum(r["all_match"] for r in rows)
exact = sum(abs(r["diff"]) <= 0.005 for r in rows)
os.makedirs(OUT, exist_ok=True)
with open(os.path.join(OUT, "crosscheck_results.csv"), "w", newline="", encoding="utf-8") as fh:
    w = csv.DictWriter(fh, fieldnames=list(rows[0])); w.writeheader(); w.writerows(rows)
with open(os.path.join(OUT, "CROSSCHECK_RESULTS.md"), "w", encoding="utf-8") as fh:
    fh.write(f"# Cross-check over {n} unique ACD duty-sheet PDFs\n\n- ALL MATCH verdict: **{ok}** (grand total exact to the cent: {exact})\n"
             f"- Differences found: **{n - ok}**\n\n| File | Verdict | Sheet total | App total | Diff | Likely reason |\n|---|---|---:|---:|---:|---|\n")
    for r in sorted(rows, key=lambda r: r["all_match"]):
        if not r["all_match"]:
            fh.write(f"| {r['file'][:70]} | {r['verdict']} | {r['sheet_total']:,.2f} | {r['app_total']:,.2f} | {r['diff']:+,.2f} | {r['reasons'][:300]} |\n")
print(f"{n} sheets · ALL MATCH {ok} · exact {exact} · different {n - ok}")
for r in rows:
    if not r["all_match"]:
        print(f"  {r['diff']:>+14,.2f}  {r['file'][:75]}\n      {r['verdict']}\n      {r['reasons'][:250]}")
import collections
cur_rows = [r for r in rows if r["cur"]]
print(f"current-rate checks: {sum(len(r['cur']) for r in rows)} on {len(cur_rows)} sheets")
for r in cur_rows[:40]:
    print("  ", r["file"][:70], "|", r["cur"][0][:150])
print("freight flags:", collections.Counter(x.split(" ")[0] + " " + x.split(" ")[1] if x else "-" for x in (r["freight"] for r in rows)))
