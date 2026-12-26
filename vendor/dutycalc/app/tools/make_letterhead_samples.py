"""v1.3.2 letterhead samples: CK/4590-like quotation, crusher quotation (flags), a long multi-page quotation; page PNGs."""
import os, subprocess, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from dutycalc import loose as LC
from dutycalc.loose_pdf import make_quote_pdf

OUT = sys.argv[1] if len(sys.argv) > 1 else "/workspace/duty-calculator/letterhead/samples"
os.makedirs(OUT, exist_ok=True)
R = LC.DEFAULT_RATES
crush = LC.parse_packing_list(os.path.join(os.path.dirname(__file__), "..", "tests", "fixtures", "loose", "ocr", "client-crushers-packing-list.jpg"))["lines"]
hdr = {"client": "Wantong Overseas Commerce Co., Limited", "bl": "26MBAIM007097824", "destination": "Nairobi", "description": "CRUSHER MACHINE PARTS",
       "fx": 129.90, "default_type": "Loose Package", "facilitation": 250000, "date": "30/11/2026"}
ck = [dict(l) for l in crush]; ck[0]["override"] = 733000; ck[2]["override"] = 600000
jobs = {"CK-4590-sample": ({"header": hdr, "lines": ck}, "CK/4590"),
        "crushers-sample": ({"header": dict(hdr, facilitation=None, date=""), "lines": [dict(l) for l in crush]}, "CK/4591"),
        "multipage-sample": ({"header": dict(hdr, description="CRUSHERS + SPARES (long test)"), "lines": ck,
                              "others": [{"name": f"Other charge {i} – escort / permit / storage", "amount": 1000 + i * 37, "cur": "KES" if i % 2 else "USD",
                                          "vat": bool(i % 3)} for i in range(1, 19)]}, "CK/4592")}
for name, (job, qno) in jobs.items():
    j, res = LC.run(job, R)
    pdf = os.path.join(OUT, name + ".pdf")
    make_quote_pdf(j, res, R, pdf, qno)
    print(name, "grand KES", f"{res['grand_kes']:,.2f}", "USD", f"{res['grand_usd']:,.2f}")
    subprocess.run(["pdftoppm", "-r", "110", "-png", pdf, os.path.join(OUT, name)], check=True)

# ---- duty calculator PDFs (sheet via LibreOffice here / Excel on Windows, built-in fallback) and cross-check report
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "tests"))
import tempfile
from test_sqm_checks import P, L
from dutycalc.server import create_app
d = tempfile.mkdtemp(); app = create_app(d, 8799); cl = app.test_client()
cl.post("/api/setup", json={"pin": "1234"}, environ_base={"REMOTE_ADDR": "127.0.0.1"}); cl.post("/api/login", json={"pin": "1234", "initials": "T"})
lines = [L("CERAMIC TILES", "69072100", er=0.05), L("FLOAT GLASS", "70052900", 0.25, 0.35)] + [L(f"STEEL PIPES LOT {i}", "73063000", 0.10) for i in range(1, 9)]
job = {"header": {"consignee": "WANTONG OVERSEAS COMMERCE", "containers": "2x40", "bl": "26MBAIM007097824"}, "params": P, "lines": lines}
import shutil
for method in ("libreoffice", "builtin"):
    cl.post("/api/settings", json={"pdf_method": method})
    from dutycalc import pdfout
    from dutycalc.server import create_app as _c  # noqa
    e = cl.post("/api/export", json={"job": job}).get_json()
    src = os.path.join(d, "output", e["pdf"]) if e.get("pdf") else None
    if src:
        dst = os.path.join(OUT, f"duty-sheet-{e.get('pdf_method') or method}.pdf"); shutil.copy(src, dst)
        print("duty pdf", method, "->", e.get("pdf_method"), dst)
        subprocess.run(["pdftoppm", "-r", "110", "-png", dst, dst[:-4]], check=True)
from test_crosscheck import cc
from dutycalc.ccreport import to_pdf
p = os.path.join(OUT, "crosscheck-report.pdf"); to_pdf(cc("MIF-010 1X40FT.pdf"), p)
subprocess.run(["pdftoppm", "-r", "110", "-png", p, p[:-4]], check=True); print("cross-check", p)
