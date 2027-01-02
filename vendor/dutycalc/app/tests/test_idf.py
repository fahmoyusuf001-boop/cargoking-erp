"""Confirm IDF DUTY (v1.2.0): KRA IDF reader, checks and endpoints."""
import io, os, subprocess, shutil, sys, tempfile
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
from dutycalc.idf import parse_idf, parse_pages, pdf_pages, clean_desc
from dutycalc.checks import run_checks
from dutycalc.memory import Store

SAMPLE = os.path.join(HERE, "fixtures", "IDF-26MBAIM007097824.pdf")
EXPECT = [(1, "JAW CRUSHER", "CN", "84742000", 42000, 1, "UNT", 31500),
          (2, "CONE CRUSHER", "CN", "84742000", 53000, 1, "UNT", 40000),
          (3, "VIBRATING SCREEN", "CN", "84741000", 29000, 1, "UNT", 15700)]


def _items(d):
    return [(i["no"], i["desc"], i["origin"], i["hs"], i["net"], i["qty"], i["unit"], i["fob"]) for i in d["items"]]


def test_sample_header_and_all_items():
    d = parse_idf(SAMPLE)
    h = d["header"]
    assert h["idf_no"] == "26MBAIM007097824" and h["importer"].startswith("Wantong Overseas Commerce")
    assert h["seller"].startswith("JINGDEZHEN PINGTU") and h["invoice_no"] == "2600JD" and h["invoice_date"] == "22/10/2026"
    assert h["incoterm"] == "FOB" and h["currency"] == "USD" and h["fx"] == 129.890001353 and h["fob_total"] == 87200
    assert h["freight"] is None and h["insurance"] is None
    assert _items(d) == EXPECT
    assert d["totals"] == {"fob": 87200, "net": 124000, "printed_total": 87200, "n": 3}
    assert not d["unreadable"] and not d["sum_checks"]


def test_sample_with_pdftotext_layout_too():
    if not shutil.which("pdftotext"):
        return
    t = subprocess.run(["pdftotext", "-layout", SAMPLE, "-"], capture_output=True, text=True).stdout
    assert _items(parse_pages(t.split("\f"))) == EXPECT


def test_clean_desc():
    assert clean_desc("1; 1;  JAW CRUSHER; 1; 1; 1; 1; 1; 1; 1; 1;") == "JAW CRUSHER"
    assert clean_desc("1; 1; STEEL PIPE DN50; 2.5; STEEL PIPE DN50; 1;") == "STEEL PIPE DN50"


def _sample_text():
    return pdf_pages(SAMPLE)[0]


def test_unreadable_item_flagged_not_guessed():
    d = parse_pages([_sample_text().replace("40,000.0000", "40,0O0.0000")])
    assert [i["no"] for i in d["items"]] == [1, 3]
    assert d["unreadable"][0]["no"] == 2 and "CONE CRUSHER" in d["unreadable"][0]["text"]
    assert any("header FOB Value is 87,200.00" in m for m in d["sum_checks"])


def test_fob_header_mismatch():
    d = parse_pages([_sample_text().replace("87,200.0000                     \n", "88,200.0000                     \n", 1)
                     .replace("129.890001353                     87,200.0000", "129.890001353                     88,200.0000")])
    assert any("88,200.00" in m for m in d["sum_checks"])


def _multipage_pdf(path):
    """Two-page IDF: item 2's description starts at the bottom of page 1 and its figures are on page 2."""
    from reportlab.pdfgen import canvas
    t = _sample_text().split("\n")
    head = [ln for ln in t[:t.index(next(l for l in t if "Item" in l and "HS Code" in l)) + 1]]
    hdr_line = head[-1]
    it1 = [l for l in t if "JAW CRUSHER" in l] + ["                                             1; 1; 1;"]
    it2a = ["                         1; 1;  CONE CRUSHER; 1; 1; 1; 1;"]
    l2 = next(l for l in t if "CONE CRUSHER" in l)
    it2b = ["   2" + " " * (l2.index("CN") - 4) + l2[l2.index("CN"):], "                                           1; 1; 1; 1;"]
    it3 = [l for l in t if "VIBRATING SCREEN" in l] + ["                                          1; 1; 1; 1; 1;"]
    tot = [l for l in t if l.strip().startswith("TOTAL")] + ["Observations:"]
    pages = [head + [""] + it1 + [""] + it2a, ["IMPORT DECLARATION FORM (continued)", "", hdr_line, ""] + it2b + [""] + it3 + [""] + tot]
    c = canvas.Canvas(path, pagesize=(1300, 1200))
    for pg in pages:
        c.setFont("Courier", 6)
        y = 1180
        for ln in pg:
            c.drawString(10, y, ln); y -= 9
        c.showPage()
    c.save()


def test_multipage_item_spanning_pages():
    p = os.path.join(tempfile.mkdtemp(), "idf2.pdf")
    _multipage_pdf(p)
    d = parse_idf(p)
    assert len(pdf_pages(p)) == 2
    assert _items(d) == EXPECT, _items(d)
    assert not d["unreadable"] and d["totals"]["fob"] == 87200


def _job(**kw):
    d = parse_idf(SAMPLE)
    lines = [{"desc": i["desc"], "hs": i["hs"], "qty": i["qty"], "gw": i["net"], "fob_mode": "invoice", "fob": i["fob"], "duty": 0}
             for i in d["items"]]
    job = {"header": {"consignee": "Wantong"}, "params": {"fx": 129.890001353, "freight": "", "vat": 0.16, "idf": 0.035, "mss": 1.5},
           "lines": lines, "pl_total_gw": 124000, "pl_source": "the IDF net mass total",
           "idf": {"idf_no": "26MBAIM007097824", "fx": 129.890001353, "prev_fx": 129.39, "currency": "USD", "fob_total": 87200,
                   "net_total": 124000, "sum_checks": [], "unreadable": []}}
    job.update(kw)
    return job


def codes(job):
    return {c["code"]: c for c in run_checks(job, Store(tempfile.mkdtemp()))}


def test_checks_freight_blank_net_mass_fx():
    c = codes(_job())
    assert c["freight_blank"]["level"] == "warn" and "IDF has no container size" in c["freight_blank"]["msg"]
    assert c["idf_net_mass"]["level"] == "warn" and "124,000.00 kg" in c["idf_net_mass"]["msg"]
    assert "idf_fx" not in c and c["idf_fx_set"]["level"] == "info"
    j = _job(); j["params"]["fx"] = 129.5
    assert "idf_fx" in codes(j)


def test_checks_container_then_freight():
    j = _job(); j["header"]["containers"] = "2x40"
    c = codes(j)
    assert "freight_blank" not in c and "2x40 expects USD 6,000" in c["freight_expected"]["msg"]
    j["params"]["freight"] = 6000
    c = codes(j)
    assert "freight_expected" not in c and "freight_blank" not in c


def test_checks_not_read_and_currency():
    j = _job(); j["idf"]["unreadable"] = [{"no": 2, "text": "CONE CRUSHER ...", "why": "no readable figures"}]
    j["idf"]["currency"] = "EUR"
    c = codes(j)
    assert c["idf_not_read"]["level"] == "error" and "NOT READ" in c["idf_not_read"]["msg"]
    assert c["idf_currency"]["level"] == "error"


def test_endpoints_idf_and_autodetect():
    from dutycalc.server import create_app
    d = tempfile.mkdtemp()
    app = create_app(d, 8799)
    cl = app.test_client()
    cl.post("/api/setup", json={"pin": "1234"}); cl.post("/api/login", json={"pin": "1234", "initials": "T"})
    for ep in ("/api/idf", "/api/import"):
        r = cl.post(ep, data={"file": (open(SAMPLE, "rb"), "IDF.pdf")}, content_type="multipart/form-data").get_json()
        assert r["kind"] == "idf" and len(r["lines"]) == 3 and r["idf"]["fx"] == 129.890001353, ep
        assert [l["gw"] for l in r["lines"]] == [42000, 53000, 29000] and [l["fob"] for l in r["lines"]] == [31500, 40000, 15700]
        assert all(l["fob_mode"] == "invoice" for l in r["lines"])
    other = os.path.join(HERE, "fixtures", "crosscheck", "BOLESI 1X40FT.pdf")
    r = cl.post("/api/idf", data={"file": (open(other, "rb"), "x.pdf")}, content_type="multipart/form-data")
    assert r.status_code == 400 and "not a KRA Import Declaration Form" in r.get_json()["error"]


if __name__ == "__main__":
    for n, f in list(globals().items()):
        if n.startswith("test_"):
            f(); print("PASS", n)
