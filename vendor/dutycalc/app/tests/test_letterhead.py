"""v1.3.2: every PDF on the official Cargoking letterhead – header/footer exactly as the artwork, nothing over them, every page."""
import os, shutil, sys, tempfile
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from dutycalc import letterhead as LH
from dutycalc import loose as LC
from dutycalc.loose_pdf import make_quote_pdf

FIX = os.path.join(os.path.dirname(os.path.abspath(__file__)), "fixtures", "loose")
SCALE = 1.5


def _render(path):
    import pypdfium2 as pdfium
    return [p.render(scale=SCALE).to_pil().convert("RGB") for p in pdfium.PdfDocument(path)]


def _reference():
    from pypdf import PdfWriter
    d = tempfile.mkdtemp(); p = os.path.join(d, "blank.pdf")
    w = PdfWriter(); LH._blank_with_letterhead(w); w.write(p)
    return _render(p)[0]


REF = None


def _zones_untouched(path):
    """Header and footer zones of every page identical to the bare letterhead (no content drawn over them)."""
    global REF
    import numpy as np
    REF = REF or _reference()
    ref = np.asarray(REF).astype(int)
    pages = _render(path)
    H = ref.shape[0]
    top, bot = int(LH.HEADER_PT * SCALE), int(H - LH.FOOTER_PT * SCALE)
    for n, im in enumerate(pages, 1):
        a = np.asarray(im).astype(int)
        assert a.shape == ref.shape, (path, n, a.shape)                 # A4 portrait, every page
        for name, sl in (("header", slice(0, top)), ("footer", slice(bot, H))):
            diff = np.abs(a[sl] - ref[sl]).max(axis=2)
            assert (diff > 24).mean() < 0.0005, (path, n, name, (diff > 24).mean())
        # and the body has content (the page is not just the letterhead)
        body = np.abs(a[top:bot] - ref[top:bot]).max(axis=2)
        assert (body > 24).mean() > 0.005, (path, n, "empty body")
    return len(pages)


def _quote(job, qno):
    d = tempfile.mkdtemp(); p = os.path.join(d, "q.pdf")
    j, res = LC.run(job, LC.DEFAULT_RATES)
    make_quote_pdf(j, res, LC.DEFAULT_RATES, p, qno)
    return p, res


def test_letterhead_asset_bundled_and_vector():
    from pypdf import PdfReader
    assert LH.available() and os.path.getsize(LH.LH_FILE) > 100000
    pg = PdfReader(LH.LH_FILE).pages[0]
    assert round(float(pg.mediabox.width), 1) == 614.4 and round(float(pg.mediabox.height), 1) == 860.7   # A4 + 3.3 mm bleed


def test_ck4590_like_quotation_on_letterhead():
    from pypdf import PdfReader
    crush = LC.parse_packing_list(os.path.join(FIX, "ocr", "client-crushers-packing-list.jpg"))["lines"]
    crush[0]["override"] = 733000; crush[2]["override"] = 600000
    hdr = {"client": "Wantong Overseas Commerce Co., Limited", "bl": "26MBAIM007097824", "description": "CRUSHER MACHINE PARTS", "fx": 129.90,
           "facilitation": 250000, "date": "30/11/2026"}
    p, res = _quote({"header": hdr, "lines": crush}, "CK/4590")
    assert round(res["grand_kes"], 2) == 4455001.82                          # same as AYG's printed CK/4590
    n = _zones_untouched(p)
    assert n == 2
    txt = " ".join(x.extract_text() for x in PdfReader(p).pages)
    for s in ("QUOTATION", "CK/4590", "30/11/2026", "Wantong Overseas Commerce", "4,455,001.82", "info@cargokingexp.co.ke", "Nairobi Office", "Istanbul"):
        assert s in txt, s
    assert "CARGOKING EXPRESS LTD" not in txt and "Clearing & forwarding" not in txt   # old generated header gone
    assert os.path.getsize(p) < 600000                                        # letterhead stored once


def test_long_quotation_every_page_on_letterhead():
    job = {"header": {"client": "X", "fx": 129}, "lines": [{"desc": f"Coils lot {i}", "units": 10, "gw": 25000, "cbm": 18} for i in range(5)],
           "others": [{"name": f"Other {i}", "amount": 1000, "cur": "KES", "vat": True} for i in range(25)]}
    p, _ = _quote(job, "CK/LONG")
    assert _zones_untouched(p) >= 3


def test_duty_sheet_pdf_and_crosscheck_report_on_letterhead():
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    from test_sqm_checks import P, L
    from test_crosscheck import cc
    from dutycalc.server import create_app
    from dutycalc.ccreport import to_pdf
    d = tempfile.mkdtemp(); app = create_app(d, 8796); cl = app.test_client()
    cl.post("/api/setup", json={"pin": "1234"}, environ_base={"REMOTE_ADDR": "127.0.0.1"}); cl.post("/api/login", json={"pin": "1234", "initials": "T"})
    job = {"header": {"consignee": "LETTERHEAD TEST"}, "params": P, "lines": [L("CERAMIC TILES", "69072100", er=0.05), L("FLOAT GLASS", "70052900", 0.25)]}
    methods = ["builtin"] + (["libreoffice"] if shutil.which("soffice") else [])
    for m in methods:
        cl.post("/api/settings", json={"pdf_method": m})
        e = cl.post("/api/export", json={"job": job}).get_json()
        assert e["pdf_method"] == m, e
        _zones_untouched(os.path.join(d, "output", e["pdf"]))
    p = os.path.join(d, "cc.pdf"); to_pdf(cc("MIF-010 1X40FT.pdf"), p)
    _zones_untouched(p)


def test_letterhead_failure_keeps_plain_pdf():
    from dutycalc import pdfout
    d = tempfile.mkdtemp(); p = os.path.join(d, "x.pdf")
    open(p, "wb").write(b"not a pdf")
    assert pdfout.add_letterhead(p) is False and open(p, "rb").read() == b"not a pdf"


if __name__ == "__main__":
    for n, f in list(globals().items()):
        if n.startswith("test_"):
            f(); print("PASS", n)
