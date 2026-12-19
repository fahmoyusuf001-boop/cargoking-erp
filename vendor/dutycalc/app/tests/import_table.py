"""Import every sample packing list and tabulate what was detected."""
import glob, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from dutycalc.plimport import import_packing_list
OUT = "/workspace/duty-calculator/validation/IMPORT_RESULTS.md"
md = ["# Packing-list import test", "", "| # | File | Type | Sheets | Sheet used | Header row | Lines | Total GW kg | CBM | Invoice USD | Lines with HS | Notes |",
      "|---|---|---|---|---|---|---|---|---|---|---|---|"]
for i, f in enumerate(sorted(glob.glob("/workspace/duty-calculator/samples/packing-lists/*")), 1):
    try:
        r = import_packing_list(f)
        c = r["chosen"] or {}
        notes = "; ".join((r["notes"] + c.get("warnings", []))[:2])[:140]
        name = os.path.basename(f)
        name = name.split("_", 2)[-1] if name.count("_") >= 2 else name
        md.append(f"| {i} | {name[:45]} | {os.path.splitext(f)[1]} | {len(r['sheets'])} | {c.get('name','')} | "
                  f"{(c.get('header_row') or 0) + 1}{' (2-row)' if c.get('two_row') else ''} | {c.get('n_items',0)} | {r['totals']['gw']:,.2f} | "
                  f"{r['totals']['cbm']:,.3f} | {r['totals']['amount']:,.2f} | {sum(1 for it in c.get('items',[]) if it.get('hs'))}/{c.get('n_items',0)} | {notes} |")
    except Exception as e:
        md.append(f"| {i} | {os.path.basename(f)[:45]} | | | | | ERROR {e} | | | | | |")
open(OUT, "w").write("\n".join(md) + "\n")
print("\n".join(md))
