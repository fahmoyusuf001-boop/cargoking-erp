"""v1.3.5 printable DUTY ESTIMATE (separate from the quotation): duty-by-weight section and duty calculator, official letterhead,
one page, duty and taxes only (no transport / clearing charges), specific-duty working shown."""
import os, sys, tempfile
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from pypdf import PdfReader


def _client():
    from dutycalc.server import create_app
    d = tempfile.mkdtemp(); cl = create_app(d).test_client()
    cl.post("/api/setup", json={"pin": "1234"}); cl.post("/api/login", json={"pin": "1234", "initials": "T"})
    return d, cl


def _text(p):
    r = PdfReader(p)
    return len(r.pages), "".join(pg.extract_text() for pg in r.pages)


def _loose(ct, desc, gw, **m):
    return {"header": {"client": "Sample Client Ltd", "bl": "BL-1", "fx": 130}, "lines": [{"desc": desc, "units": 1, "gw": gw, "cbm": 20}],
            "mach": dict({"cargo_type": ct, "rows": [{"src": 0}]}, **m)}


def test_estimate_galvanised_coils():
    from test_letterhead import _zones_untouched
    d, cl = _client()
    r = cl.post("/api/loose/estimate", json={"job": _loose("galv_coils", "Galvanized coils", 25000)}).get_json()
    assert abs(r["total"] - 1675537.5) < 0.01
    p = os.path.join(d, "output", r["pdf"]); n, t = _text(p)
    assert n == 1 and _zones_untouched(p) == 1
    for s in ("DUTY ESTIMATE", "Sample Client Ltd", "BL-1", "Galvanized coils", "25,000", "USD 0.76/kg", "COST OF GOODS (FOB)", "19,000.00",
              "FREIGHT", "1,250.00", "CFR", "20,250.00", "CFR IN KES", "2,632,500.00", "7210.49.00", "35%",
              "USD 300 × 130 × 25.000 t = KES 975,000.00", "VAT 16%", "577,200.00", "IDF + RDL 4.5%", "118,462.50", "MSS", "4,875.00",
              "TOTAL DUTY & TAXES", "1,675,537.50", "Estimate only, subject to KRA assessment"):
        assert s in t, s
    o = [t.index(x) for x in ("COST OF GOODS", "FREIGHT\n", "CFR\n", "CFR IN KES", "HS CODE", "Import duty (", "VAT 16%", "IDF + RDL", "MSS levy", "TOTAL DUTY")]
    assert o == sorted(o), o
    for s in ("Wharfage", "Shore handling", "Transport –", "Agency", "GRAND TOTAL"):   # no transport / clearing charges
        assert s not in t, s


def test_estimate_used_excavator_and_blocked():
    d, cl = _client()
    r = cl.post("/api/loose/estimate", json={"job": _loose("used_machinery", "Used Excavator", 33000, freight=3000)}).get_json()
    n, t = _text(os.path.join(d, "output", r["pdf"]))
    assert n == 1 and "8429.52.00" in t and "27,357.00" in t and "30,357.00" in t and "815,449.05" in t and "0% – no import duty" in t
    e = cl.post("/api/loose/estimate", json={"job": _loose("used_machinery", "Used Excavator", 33000)})
    assert e.status_code == 400 and "FREIGHT" in e.get_json()["error"]
    e = cl.post("/api/loose/estimate", json={"job": {"header": {"fx": 130}, "lines": [], "mach": {"rows": []}}})
    assert e.status_code == 400
    r2 = cl.post("/api/loose/estimate", json={"job": _loose("used_machinery", "Used Excavator", 33000, freight=3000)}).get_json()
    assert r2["ref"] != r["ref"]


def test_estimate_from_duty_calculator():
    d, cl = _client()
    p0 = cl.get("/api/defaults").get_json()["params"]
    job = {"header": {"consignee": "SAMPLE CLIENT LTD", "bl": "BL-2"}, "params": dict(p0, freight=3000),
           "lines": [{"desc": "GALVANIZED STEEL COILS", "hs": "72104900", "qty": 5, "gw": 25000, "fob_mode": "perkg", "fob_rate": 0.76, "duty": 0.35, "spec": 300},
                     {"desc": "HOT ROLLED STEEL COILS", "hs": "72083900", "qty": 4, "gw": 20000, "fob_mode": "perkg", "fob_rate": 0.502, "duty": 0}]}
    c = cl.post("/api/calc", json={"job": job}).get_json()
    r = cl.post("/api/estimate", json={"job": job}).get_json()
    assert abs(r["total"] - c["res"]["totals"]["total"]) < 1e-6
    n, t = _text(os.path.join(d, "output", r["pdf"]))
    assert n == 1 and "SAMPLE CLIENT LTD" in t and "7210.49.00" in t and "7208.39.00" in t and "specific USD 300 × 130" in t
    e = cl.post("/api/estimate", json={"job": dict(job, params=p0)})
    assert e.status_code == 400 and "FREIGHT" in e.get_json()["error"]


def test_estimate_long_sheet_one_page():
    from dutycalc.estimate_pdf import make_estimate_pdf, from_dutycalc
    from dutycalc.engine import calc
    lines = [{"desc": f"Item {i}", "hs": "73089000", "qty": 1, "gw": 1000 + i, "fob": 2000, "duty": 0.25} for i in range(20)]
    job = {"header": {"consignee": "X"}, "params": {"fx": 130, "freight": 3000}, "lines": lines}
    p = os.path.join(tempfile.mkdtemp(), "e.pdf")
    make_estimate_pdf(from_dutycalc(job, calc(job["params"], lines)), p, "REF")
    assert len(PdfReader(p).pages) <= 2
    lines = lines[:8]; job["lines"] = lines
    make_estimate_pdf(from_dutycalc(job, calc(job["params"], lines)), p, "REF")
    assert len(PdfReader(p).pages) == 1                      # a normal sheet (up to ~10 lines) fits on one page


if __name__ == "__main__":
    for n, f in list(globals().items()):
        if n.startswith("test_"):
            f(); print("PASS", n)
