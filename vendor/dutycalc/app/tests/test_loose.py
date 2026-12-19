"""v1.3.0 Loose Cargo tab: same logic as /workspace/loose-cargo-calculator/Loose-Cargo-Cost-Calculator.xlsx (totals checked against
the workbook recalculated in LibreOffice), manual facilitation, other charges, formulas, rates file, packing-list reading, server."""
import json, os, sys, tempfile
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from dutycalc import loose as LC

FIX = os.path.join(os.path.dirname(os.path.abspath(__file__)), "fixtures", "loose")
R = LC.DEFAULT_RATES


def S(res, key):
    return next(x for x in res["summary"] if x["key"] == key)


def mach(kg, L, w=3, h=3, **kw):
    return dict({"desc": f"M{kg}", "type": "Machinery", "units": 1, "gw": kg, "cbm": L * 9, "l": L, "w": w, "h": h}, **kw)


def test_excel_loose_case_25t_18cbm_coils():
    j, r = LC.run({"header": {"fx": 129, "destination": "Nairobi"}, "lines": [{"desc": "Coils", "units": 10, "gw": 25000, "cbm": 18}]}, R)
    assert r["lines"][0]["chargeable"] == 25 and r["lines"][0]["type"] == "Loose Package"
    assert round(S(r, "wharfage")["usd"], 2) == 207.50 and round(S(r, "shore")["usd"], 2) == 225.00
    assert S(r, "agency_loose")["kes"] == 8750 and S(r, "shipping")["usd"] == 150
    assert S(r, "wharfage")["vat"] and S(r, "shore")["vat"] and not S(r, "shipping")["vat"]
    assert round(r["grand_kes"], 2) == 92819.30          # Excel T_Loose sheet (LibreOffice recalculation)
    assert "CONFIRM RATE" in S(r, "transport_loose")["flag"]


def test_excel_machinery_tiers_and_not_covered():
    lines = [mach(30000, 10), mach(38000, 10), mach(40000, 15), mach(55000, 15), mach(47000, 10)]
    j, r = LC.run({"header": {"fx": 129, "default_type": "Machinery"}, "lines": lines}, R)
    got = [(x["tier"], x["transport"]) for x in r["lines"]]
    assert got == [("T1", 250000), ("T2", 500000), ("T3", 600000), ("T4", 950000), ("NOT COVERED", 0)], got
    assert r["lines"][4]["flag"] == "NOT COVERED – CONFIRM RATE" and r["lines"][4]["level"] == "error"
    assert S(r, "transport_mach")["kes"] == 2300000 and S(r, "transport_mach")["vat_kes"] == 368000
    assert S(r, "agency_mach")["kes"] == 150000 and "Enter fuel amount" in S(r, "fuel")["flag"]
    assert round(r["grand_kes"], 2) == 4235286.88        # Excel T_Mach sheet
    lines[4]["override"] = 700000
    r = LC.run({"header": {"fx": 129}, "lines": lines}, R)[1]
    assert r["lines"][4]["flag"] == "Not covered – override used" and r["lines"][4]["transport"] == 700000


def test_excel_example_sheet_total():
    ex = {"header": {"fx": 129, "default_type": "Loose Package", "destination": "Nairobi", "fuel": 40000}, "lines": [
        {"desc": "Excavator #1", "type": "Machinery", "units": 1, "gw": 30000, "cbm": 112, "l": 10, "w": 3.2, "h": 3.5},
        {"desc": "Excavator #2", "type": "Machinery", "units": 1, "gw": 38000, "cbm": 112, "l": 10, "w": 3.2, "h": 3.5},
        {"desc": "Steel coils", "units": 88, "gw": 220000, "cbm": 60}]}
    r = LC.run(ex, R)[1]
    assert round(r["grand_kes"], 3) == 2215764.768       # Excel Example sheet
    assert [S(r, k)["total"] for k in ("agency_loose", "agency_mach", "fuel", "transport_mach")] == [77000, 60000, 40000, 870000]


def test_tier_boundaries_like_excel():
    t = lambda kg, L, w=3, h=3: LC.run({"header": {"fx": 129}, "lines": [mach(kg, L, w, h)]}, R)[1]["lines"][0]["tier"]
    assert t(33000, 10) == "T2" and t(32999, 12.99) == "T1" and t(40000, 13) == "T3" and t(45000, 10) == "NOT COVERED"
    assert t(50000, 15) == "T4" and t(49000, 15) == "NOT COVERED" and t(30000, 15) == "NOT COVERED" and t(30000, 19) == "NOT COVERED"
    assert t(30000, 10, w=4) == "NOT COVERED" and t(30000, 10, h=4) == "NOT COVERED"
    r = LC.run({"header": {"fx": 129}, "lines": [{"desc": "Excavator", "type": "Machinery", "units": 1, "gw": 30000}]}, R)[1]
    assert r["lines"][0]["tier"] == "MISSING DATA" and "MISSING" in r["lines"][0]["flag"]


def test_facilitation_manual_and_other_charges():
    job = {"header": {"fx": 130, "facilitation": 25000}, "lines": [{"desc": "Coils", "units": 10, "gw": 25000, "cbm": 18}],
           "others": [{"name": "Escort", "amount": 300, "cur": "USD", "vat": True}, {"name": "Storage", "amount": 12000, "cur": "KES", "vat": False},
                      {"name": "", "amount": None}, {"name": "", "amount": 500}]}
    r = LC.run(job, R)[1]
    assert S(r, "facilitation")["kes"] == 25000 and not S(r, "facilitation")["flag"]
    esc = next(x for x in r["summary"] if x["name"] == "Escort")
    assert esc["kes"] == 39000 and esc["vat_kes"] == 6240 and esc["total"] == 45240 and esc["custom"]
    assert next(x for x in r["summary"] if x["name"] == "Storage")["total"] == 12000
    assert any("Give this charge a name" in f for f in r["flags"])
    base = LC.run(dict(job, others=[]), R)[1]["grand_kes"]
    assert round(r["grand_kes"] - base, 6) == 45240 + 12000 + 500
    r0 = LC.run({"header": {"fx": 130}, "lines": job["lines"]}, R)[1]
    assert S(r0, "facilitation")["kes"] == 0 and not any("acilitation" in f for f in r0["flags"])   # no rate required


def test_transport_loose_and_extra_distance_rules():
    rates = json.loads(json.dumps(R))
    rates["charges"]["transport_loose"]["rate"] = 1500
    L = [{"desc": "Coils", "units": 10, "gw": 25000, "cbm": 18}]
    r = LC.run({"header": {"fx": 129}, "lines": L}, rates)[1]
    assert S(r, "transport_loose")["kes"] == 37500 and not S(r, "transport_loose")["flag"]
    rates["charges"]["transport_loose"]["basis"] = "Per truck"
    r = LC.run({"header": {"fx": 129}, "lines": L}, rates)[1]
    assert S(r, "transport_loose")["flag"] == "Enter no. of trucks"
    r = LC.run({"header": {"fx": 129, "loose_trucks": 2}, "lines": L}, rates)[1]
    assert S(r, "transport_loose")["kes"] == 3000
    r = LC.run({"header": {"fx": 129, "destination": "Nakuru"}, "lines": L}, R)[1]
    assert S(r, "extra_km")["flag"] == "ENTER EXTRA DISTANCE"
    r = LC.run({"header": {"fx": 129, "destination": "Nakuru", "extra_km": 160}, "lines": L}, R)[1]
    assert "CONFIRM KES/km" in S(r, "extra_km")["flag"]
    rates["charges"]["extra_km"]["rate"] = 100
    r = LC.run({"header": {"fx": 129, "destination": "Nakuru", "extra_km": 160, "loose_trucks": 2}, "lines": L}, rates)[1]
    assert S(r, "extra_km")["kes"] == 160 * 100 * 2
    r = LC.run({"header": {"fx": 129, "destination": "Nakuru", "extra_manual": 45000}, "lines": L}, R)[1]
    assert S(r, "extra_km")["kes"] == 45000 and not S(r, "extra_km")["flag"]


def test_missing_weight_or_cbm_flags():
    r = LC.run({"header": {"fx": 129}, "lines": [{"desc": "Pipes", "units": 30, "gw": 18000}, {"desc": "Cases", "units": 6, "cbm": 14.4},
                                                 {"desc": "Bundles", "units": 2}]}, R)[1]
    assert [x["level"] for x in r["lines"]] == ["error", "error", "error"]
    assert "MISSING CBM" in r["lines"][0]["flag"] and "MISSING weight" in r["lines"][1]["flag"] and r["lines"][2]["flag"] == "MISSING weight/CBM"


def test_formulas_lines_header_others():
    job = {"header": {"fx": 129}, "header_f": {"facilitation": "=2*15000", "fx": "=125+4"},
           "lines": [{"desc": "Coils", "_f": {"units": "=600*2", "gw": "=25*1000", "cbm": "=L*W*H*QTY/100"}, "l": 2, "w": 1, "h": 0.75},
                     {"desc": "Bad", "units": 1, "gw": 1000, "_f": {"cbm": "=3*"}}, {"desc": "Cyc", "_f": {"gw": "=CBM*2", "cbm": "=GW/2"}}],
           "others": [{"name": "Escort", "cur": "KES", "_f": {"amount": "=100*FX"}}]}
    j, r = LC.run(job, R)
    l = j["lines"][0]
    assert l["units"] == 1200 and l["gw"] == 25000 and l["cbm"] == 18 and j["header"]["facilitation"] == 30000 and j["header"]["fx"] == 129
    assert j["others"][0]["amount"] == 12900 and r["resolved"]["others"][0]["amount"] == 12900
    msg = " ".join(r["flags"])
    assert "Line 2 CBM: formula =3* cannot be calculated" in msg and "circular reference" in msg
    assert r["status"].startswith("⚠")
    for bad in ("=__import__('os')", "=open('x')", "=D13*2"):
        e = LC.run({"header": {"fx": 1}, "lines": [{"desc": "x", "gw": 1, "_f": {"cbm": bad}}]}, R)[1]["errors"]
        assert e, bad


def test_rates_file_saved_and_kept():
    d = tempfile.mkdtemp()
    assert LC.load_rates(d)["charges"]["wharfage"]["rate"] == 8.3
    r = json.loads(json.dumps(R)); r["charges"]["wharfage"]["rate"] = "8.5"; r["charges"]["transport_loose"]["rate"] = "1,800"
    r["vat"] = 16; r["tiers"][4].update({"w": 4, "h": 4, "l_from": 0, "l_to": 13, "t_from": 45, "t_to": 50, "rate": 700000})
    LC.save_rates(d, r)
    assert os.path.exists(os.path.join(d, "loose_cargo_rates.json"))
    x = LC.load_rates(d)
    assert x["charges"]["wharfage"]["rate"] == 8.5 and x["charges"]["transport_loose"]["rate"] == 1800 and x["vat"] == 0.16
    t = LC.run({"header": {"fx": 129}, "lines": [mach(47000, 10)]}, x)[1]["lines"][0]
    assert t["tier"] == "T5" and t["transport"] == 700000


def test_packing_list_sample_xlsx():
    r = LC.parse_packing_list(os.path.join(FIX, "sample-loose-packing-list.xlsx"))
    L = r["lines"]
    assert len(L) == 6 and r["header_row"] == 6
    assert [l["type"] for l in L] == ["Machinery", "Machinery", "Loose Package", "Loose Package", "Loose Package", "Machinery"]
    assert L[0]["l"] == 11.2 and L[0]["w"] == 3.35 and L[0]["cbm"] == round(11.2 * 3.35 * 3.45, 3)     # cm -> m, CBM from L×W×H
    assert L[2]["cbm"] == 60 and L[2]["gw"] == 220000 and L[3]["units"] == 40
    assert L[5]["gw"] is None
    assert sum(l["gw"] or 0 for l in L) == 326100 and any("cm in the file" in n for n in r["notes"])
    res = LC.run({"header": {"fx": 129}, "lines": L}, R)[1]
    assert res["lines"][5]["level"] == "error" and res["lines"][0]["tier"] == "T2" and res["lines"][1]["tier"] == "T1"


def test_packing_list_csv_tonnes_and_dimension_text():
    r = LC.parse_packing_list(os.path.join(FIX, "sample-loose.csv"))
    L = r["lines"]
    assert [l["desc"] for l in L] == ["Steel plates", "Mobile crane XCT25", "Steel pipes"]
    assert L[0]["gw"] == 24500 and L[0]["cbm"] == 72 and L[1]["type"] == "Machinery" and L[1]["l"] == 12.7 and L[2]["cbm"] is None


def test_packing_list_real_elong_loose_cargo():
    r = LC.parse_packing_list(os.path.join(FIX, "ELONG-LOOSE-CARGO-HHD20261120.xls"))
    L = r["lines"]
    assert len(L) == 18                                          # numbered items 1–18; parts kept with item 4
    assert round(sum(l["gw"] for l in L), 3) == 136700 and round(sum(l["cbm"] for l in L), 3) == 745.06   # = the file's 合计 row
    assert L[0]["desc"].startswith("Used Threaded Pipes") and L[13]["units"] == 6 and L[13]["cbm"] == 276
    assert "incl. Used Mixing Pump" in L[3]["desc"]


def test_server_endpoints():
    from dutycalc.server import create_app
    from openpyxl import load_workbook
    d = tempfile.mkdtemp(); app = create_app(d, 8795); cl = app.test_client()
    assert b"Loose Cargo" in cl.get("/").data and b'href="/loose"' in cl.get("/").data
    pg = cl.get("/loose"); assert pg.status_code == 200 and b"loose.js?v=" in pg.data and pg.headers["Cache-Control"].startswith("no-store")
    assert cl.post("/api/loose/calc", json={"job": {}}).status_code == 401
    cl.post("/api/setup", json={"pin": "1234"}, environ_base={"REMOTE_ADDR": "127.0.0.1"})
    cl.post("/api/login", json={"pin": "1234", "initials": "T"})
    job = {"header": {"client": "Sample Client", "bl": "MSKU1", "fx": 129, "facilitation": 25000}, "header_f": {"fuel": "=2*20000"},
           "lines": [mach(30000, 10), {"desc": "Coils", "units": 10, "gw": 25000, "cbm": 18, "_f": {"units": "=5*2"}}],
           "others": [{"name": "Escort", "amount": 300, "cur": "USD", "vat": True}]}
    r = cl.post("/api/loose/calc", json={"job": job}).get_json()
    assert r["lines"][0]["tier"] == "T1" and any(x["name"] == "Escort" for x in r["summary"]) and r["resolved"]["header"]["fuel"] == 40000
    with open(os.path.join(FIX, "sample-loose-packing-list.xlsx"), "rb") as f:
        im = cl.post("/api/loose/import", data={"file": (f, "sample.xlsx")}, content_type="multipart/form-data").get_json()
    assert len(im["lines"]) == 6
    from io import BytesIO
    bad = cl.post("/api/loose/import", data={"file": (BytesIO(b"%PDF-1.4"), "pl.pdf")}, content_type="multipart/form-data")
    assert bad.status_code == 400 and "PDF" in bad.get_json()["error"]
    s = cl.post("/api/loose/jobs", json=job).get_json()
    g = cl.get(f"/api/loose/jobs/{s['id']}").get_json()
    assert g["others"][0]["name"] == "Escort" and g["header_f"]["fuel"] == "=2*20000" and g["lines"][1]["_f"]["units"] == "=5*2" and g["grand_kes"] > 0
    assert any(x["id"] == s["id"] for x in cl.get("/api/loose/jobs").get_json()["jobs"])
    e = cl.post("/api/loose/export", json={"job": job}).get_json()
    assert e["xlsx"] == "SAMPLE CLIENT MSKU1 LOOSE CARGO COSTING.xlsx"
    ws = load_workbook(os.path.join(d, "output", e["xlsx"])).active
    txt = " ".join(str(c.value) for row in ws.iter_rows() for c in row if c.value is not None)
    assert "Escort" in txt and "Facilitation" in txt and "GRAND TOTAL KES" in txt and "OK – T1" in txt
    assert any(abs(c.value - r["grand_kes"]) < 0.01 for row in ws.iter_rows() for c in row if isinstance(c.value, float))
    notes = " ".join(c.comment.text for row in ws.iter_rows() for c in row if c.comment)
    assert "=5*2" in notes
    rr = json.loads(json.dumps(R)); rr["charges"]["transport_loose"]["rate"] = 1500
    assert cl.post("/api/loose/rates", json={"rates": rr}).get_json()["rates"]["charges"]["transport_loose"]["rate"] == 1500
    assert os.path.exists(os.path.join(d, "loose_cargo_rates.json"))
    assert cl.get("/api/loose/rates").get_json()["rates"]["charges"]["transport_loose"]["rate"] == 1500
    assert cl.post("/api/loose/rates", json={"reset": True}).get_json()["rates"]["charges"]["transport_loose"]["rate"] is None
    # the duty calculator is untouched: its jobs and calc still work
    assert cl.get("/api/jobs").status_code == 200 and not os.listdir(os.path.join(d, "jobs"))


def test_quotation_pdf_every_charge_boxed():
    from dutycalc.server import create_app
    from pypdf import PdfReader
    d = tempfile.mkdtemp(); app = create_app(d, 8794); cl = app.test_client()
    cl.post("/api/setup", json={"pin": "1234"}, environ_base={"REMOTE_ADDR": "127.0.0.1"})
    cl.post("/api/login", json={"pin": "1234", "initials": "T"})
    job = {"header": {"client": "Sample Client", "bl": "MSKU1", "fx": 129, "facilitation": 25000, "description": "Coils and an excavator", "quote_no": "Q-118"},
           "lines": [mach(30000, 10), {"desc": "Coils", "units": 10, "gw": 25000, "cbm": 18}],
           "others": [{"name": "Escort vehicle", "amount": 300, "cur": "USD", "vat": True}]}
    r = cl.post("/api/loose/quote", json={"job": job}).get_json()
    assert r["pdf"] == "SAMPLE CLIENT QUOTATION Q-118.pdf" and r["quote_no"] == "Q-118"
    v = cl.get("/api/loose/view/" + r["pdf"])
    assert v.status_code == 200 and v.mimetype == "application/pdf" and "attachment" not in v.headers.get("Content-Disposition", "")
    txt = " ".join(p.extract_text() for p in PdfReader(os.path.join(d, "output", r["pdf"])).pages)
    calc = LC.run(job, R)[1]
    for row in calc["summary"]:
        assert row["name"] in txt, row["name"]
    for s in ("info@cargokingexp.co.ke", "Nairobi Office", "QUOTATION", "Q-118", "Sample Client", "MSKU1", "Coils and an excavator", "Escort vehicle", "Facilitation",
              "GRAND TOTAL", f"KES {calc['grand_kes']:,.2f}", f"USD {calc['grand_usd']:,.2f}", "Subtotal (excl VAT)", "Valid for 14 days", "TO CONFIRM"):
        assert s in txt, s
    r2 = cl.post("/api/loose/quote", json={"job": dict(job, header=dict(job["header"], quote_no=""))}).get_json()
    assert r2["quote_no"].startswith("CKE-LQ-")


# ------------------------------------------------------------------ v1.3.1 pictures / PDF (offline OCR)
OCR = os.path.join(FIX, "ocr")
CRUSHERS = [("items1 cone crusher", 53000, 19.2, 3.8, 3.88), ("items2 jaw crusher", 42000, 16.2, 3.3, 3.9), ("items3 vibrating screen", 29000, 14.8, 3.9, 3.8)]


def _crushers_ok(r, exact_text=True):
    assert r["source"] == "ocr" and len(r["lines"]) == 3, r
    for l, (d, kg, L, W, H) in zip(r["lines"], CRUSHERS):
        same = l["desc"] == d if exact_text else l["desc"].replace(" ", "") == d.replace(" ", "")   # photos may lose a space
        assert same and l["type"] == "Machinery" and l["units"] == 1, l
        assert l["gw"] == kg and (l["l"], l["w"], l["h"]) == (L, W, H), l
        assert l["cbm"] == round(L * W * H, 3) and l["note"] == "CBM from L×W×H"
    j, res = LC.run({"header": {"fx": 129}, "lines": r["lines"]}, R)
    got = [(x["tier"], x["transport"]) for x in res["lines"]]
    assert got == [("NOT COVERED", 0), ("T3", 600000), ("NOT COVERED", 0)], got


def test_picture_real_client_crushers_screenshot():
    """AYG's real client picture: no title over the item column, tons, no CBM, no pieces column."""
    r = LC.parse_packing_list(os.path.join(OCR, "client-crushers-packing-list.jpg"))
    _crushers_ok(r)
    assert not any(l["check"] for l in r["lines"])
    assert r["columns"]["gw"] == "tons" and r["columns"]["l"] == "Length(m)"
    n = " ".join(r["notes"])
    assert "tonnes – converted to kg" in n and "1 piece per line" in n and "check every value" in n


def test_picture_crushers_phone_photos():
    for f in ("crushers-photo.jpg", "heldout-crushers-photo2.jpg"):
        _crushers_ok(LC.parse_packing_list(os.path.join(OCR, f)), exact_text=False)


def test_machinery_keywords_crusher_screen():
    for d in ("Cone crusher", "jaw crushers", "Vibrating screen", "items1conecrusher", "items3 vibratingscreen", "belt conveyor", "WheelLoaderLW500FN"):
        assert LC.guess_type(d) == "Machinery", d
    assert LC.guess_type("Steel billets") == "Loose Package"


def _cells(got, truth):
    ok = n = silent = 0
    for g, t in zip(got, truth):
        for k in ("units", "gw", "cbm", "l", "w", "h"):
            if t[k] is None and g[k] is None:
                continue
            n += 1
            good = t[k] is not None and g[k] is not None and abs(g[k] - t[k]) <= max(0.0015, 0.001 * abs(t[k]))
            ok += good; silent += (not good and k not in g["check"])
    return ok, n, silent


def test_picture_and_pdf_accuracy_against_spreadsheet():
    sample = LC.parse_packing_list(os.path.join(FIX, "sample-loose-packing-list.xlsx"))["lines"]
    elong = LC.parse_packing_list(os.path.join(FIX, "ELONG-LOOSE-CARGO-HHD20261120.xls"))["lines"]
    # file, truth, min correct share of number cells, max wrong cells that are NOT highlighted
    for f, truth, need, silent_max in (("sample-screenshot.png", sample, 1.0, 0), ("sample-photo.jpg", sample, 1.0, 0),
                                       ("sample-text.pdf", sample, 1.0, 0), ("sample-scanned.pdf", sample, 1.0, 0),
                                       ("heldout-sample-photo2.jpg", sample, 1.0, 0),
                                       ("elong-screenshot.png", elong, 1.0, 0), ("elong-photo.jpg", elong, 0.98, 1),
                                       ("heldout-elong-photo2.jpg", elong, 0.95, 2)):
        r = LC.parse_packing_list(os.path.join(OCR, f))
        assert len(r["lines"]) == len(truth), (f, len(r["lines"]))
        ok, n, silent = _cells(r["lines"], truth)
        assert ok >= need * n and silent <= silent_max, (f, ok, n, silent)
    assert LC.parse_packing_list(os.path.join(OCR, "sample-text.pdf"))["source"] == "pdf-text"
    assert LC.parse_packing_list(os.path.join(OCR, "sample-scanned.pdf"))["source"] == "ocr"


def test_picture_unreadable_and_server_upload():
    from PIL import Image
    from dutycalc.server import create_app
    d = tempfile.mkdtemp()
    blank = os.path.join(d, "blank.png"); Image.new("RGB", (800, 500), "white").save(blank)
    try:
        LC.parse_packing_list(blank); assert False
    except ValueError as e:
        assert "picture" in str(e)
    app = create_app(d, 8795); cl = app.test_client()
    cl.post("/api/setup", json={"pin": "1234"}, environ_base={"REMOTE_ADDR": "127.0.0.1"})
    cl.post("/api/login", json={"pin": "1234", "initials": "T"})
    with open(os.path.join(OCR, "client-crushers-packing-list.jpg"), "rb") as fh:
        r = cl.post("/api/loose/import", data={"file": (fh, "client crushers.jpg")}, content_type="multipart/form-data").get_json()
    _crushers_ok(r)
    assert r["preview"].startswith("/api/loose/upload/") and r["file"] == "client crushers.jpg"
    pv = cl.get(r["preview"]); assert pv.status_code == 200 and pv.mimetype == "image/jpeg"
    assert cl.get("/api/loose/upload/..%2Fsettings.json").status_code == 404
    with open(os.path.join(OCR, "sample-text.pdf"), "rb") as fh:
        r = cl.post("/api/loose/import", data={"file": (fh, "pl.pdf")}, content_type="multipart/form-data").get_json()
    assert r["source"] == "pdf-text" and len(r["lines"]) == 6 and r["preview"]
    r = cl.post("/api/loose/import", data={"file": (open(blank, "rb"), "x.heic")}, content_type="multipart/form-data")
    assert r.status_code == 400 and "HEIC" in r.get_json()["error"]


def test_weight_list_without_headers_v136():
    """AYG 30 Nov 2026 (v1.3.5 error 'No header row with weight / CBM / dimensions'): an old .xls from the mill with no column
    titles – brand / size / spec, lot, pieces, piece weights over several rows (merged cells), group total, grand total."""
    r = LC.parse_packing_list(os.path.join(FIX, "coil-weight-list-no-headers.xls"))
    L = r["lines"]
    assert r["layout"] == "weight-list" and len(L) == 5
    assert [l["units"] for l in L] == [21, 7, 20, 22, 1] and [l["gw"] for l in L] == [149265, 49331, 141573, 156531, 7077]
    assert sum(l["gw"] for l in L) == 503777 and sum(l["units"] for l in L) == 71
    assert all(l["cbm"] is None for l in L) and L[0]["desc"].startswith("Coils") and "630*0.7" in L[0]["desc"] and "lot 9.1" in L[0]["desc"]
    assert any("503,777" in n for n in r["notes"]) and any("no column titles" in n for n in r["notes"])
    j, res = LC.run({"header": {"fx": 130}, "lines": L}, R)
    assert abs(res["sums"]["gw"] - 503777) < 1e-6 and abs(res["sums"]["chargeable"] - 503.777) < 1e-6


def test_weight_list_variants_v136():
    import csv
    d = tempfile.mkdtemp()
    def w(name, rows):
        p = os.path.join(d, name)
        with open(p, "w", newline="", encoding="utf-8") as f:
            csv.writer(f).writerows(rows)
        return p
    # title rows above, no pieces column, a TOTAL row below
    p = w("a.csv", [["PACKING LIST"], ["HR COIL", "2.5*1250", "7100", "7050", "14150"], ["HR COIL", "3.0*1250", "7200", "", "7200"],
                    ["TOTAL", "", "", "", "21350"]])
    r = LC.parse_packing_list(p)
    assert [l["gw"] for l in r["lines"]] == [14150, 7200] and [l["units"] for l in r["lines"]] == [2, 1], r
    # pieces column, weights over two rows, no total column
    p = w("b.csv", [["Billets", 3, 2000, 2010], ["", "", 1990, ""], ["Billets", 1, 2005, ""]])
    r = LC.parse_packing_list(p)
    assert [l["gw"] for l in r["lines"]] == [6000, 2005] and [l["units"] for l in r["lines"]] == [3, 1], r
    # numbers that do not add up are not taken as a weight list
    p = w("c.csv", [["x", 2, 100, 200, 999], ["y", 1, 50, "", 77]])
    try:
        LC.parse_packing_list(p); assert False, "should not read"
    except ValueError as e:
        assert "No header row" in str(e)


if __name__ == "__main__":
    for n, f in list(globals().items()):
        if n.startswith("test_"):
            f(); print("PASS", n)
