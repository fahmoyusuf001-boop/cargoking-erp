"""Build the HS rate memory seed from all past duty-template PDFs on the box."""
import glob, json, os, re, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from tools.pdf_sheet_parser import parse_pdf

def main(out="dutycalc/data_seed/hs_memory_seed.json"):
    mem = {}
    files = sorted(glob.glob("/workspace/customs/acd-*/*/*.pdf"))
    n = 0
    for f in files:
        d = parse_pdf(f)
        if not d:
            continue
        n += 1
        m = re.search(r"/(\d{4}-\d{2}-\d{2})/", f)
        date = m.group(1) if m else ""
        for l in d["lines"]:
            hs = l["hs"]
            if not hs:
                continue
            e = mem.setdefault(hs, {"obs": []})
            gw = l["gw"]
            e["obs"].append({"desc": l["desc"].upper(), "duty": round(l["duty"], 4), "spec": l["spec"],
                             "exc_rate": round(l["exc_rate"], 4), "exc_amt": l["exc_amt"], "basis": l["basis"],
                             "usd_per_kg": round(l["fob"] / gw, 4) if gw else None,
                             "src": os.path.basename(f)[:80], "date": date})
    json.dump(mem, open(out, "w"), ensure_ascii=False, indent=0)
    print(f"{n} sheets, {len(mem)} HS codes, {sum(len(v['obs']) for v in mem.values())} lines -> {out}")

if __name__ == "__main__":
    main()
