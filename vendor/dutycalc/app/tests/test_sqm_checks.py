"""v1.2.4: read-only 'confirm SQM' check on tiles (6907/6908, stone 6802) and glass (7003-7008) lines (AYG 29 Nov 2026).
Tiles rates from iCMS HS 69072100: ID 35% or USD 3/sqm, excise 5% or USD 400/sqm, VAT 16%. The % stays the calculation;
the per-sqm rate is never applied. Shown in the calculator, Cross Check ACD, Confirm IDF DUTY and the Excel/PDF."""
import json, os, sys, tempfile
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from dutycalc.memory import Store
from dutycalc.checks import run_checks
from dutycalc.engine import calc

P = {"fx": 129.8, "freight": 3000, "vat": 0.16, "idf": 0.035, "mss": 1.5, "global_spec": 0}


def L(desc, hs, duty=0.35, er=0.0, ea=0.0):
    return {"desc": desc, "hs": hs, "qty": 100, "gw": 20000, "cbm": 20, "fob_mode": "manual", "fob": 8000, "fob_rate": 0,
            "duty": duty, "spec": 0, "exc_rate": er, "exc_amt": ea, "basis": "kg", "eip": 0}


def sqm(cs):
    return [c for c in cs if c["code"] == "confirm_sqm"]


def test_tiles_wording_read_only_every_line():
    s = Store(tempfile.mkdtemp())
    lines = [L("CERAMIC WALL TILES", "69072100", er=0.05), L("PORCELAIN FLOOR TILES 60X60", "69072200", er=0.05)]
    before = json.dumps(lines)
    cs = run_checks({"params": P, "lines": lines}, s)
    c = sqm(cs)
    assert len(c) == 2, c          # different HS -> one comment per line
    m = c[0]["msg"]
    assert "Tiles 6907: ID 35% or USD 3/sqm, excise 5% or USD 400/sqm (whichever higher), VAT 16% — confirm SQM quantity" in m, m
    assert "iCMS HS 69072100, confirmed by AYG 29 Nov 2026" in m
    assert c[0]["level"] == "warn" and c[0]["apply"] is None
    assert json.dumps(lines) == before, "checks never change the line"
    # same HS on several lines -> grouped
    cs = run_checks({"params": P, "lines": [L("TILES A", "69072100", er=0.05), L("TILES B", "69072100", er=0.05)]}, s)
    assert len(sqm(cs)) == 1 and sqm(cs)[0]["msg"].startswith("Lines 1–2 (HS 69072100)")


def test_old_6908_and_stone_6802():
    s = Store(tempfile.mkdtemp())
    cs = run_checks({"params": P, "lines": [L("GLAZED TILES", "69089000", er=0.05), L("MARBLE TILES", "68029100")]}, s)
    m = [c["msg"] for c in sqm(cs)]
    assert any("Tiles 6908: ID 35% or USD 3/sqm, excise 5% or USD 400/sqm" in x for x in m), m
    assert any("Stone tiles 6802: ID 35% or USD 2/sqm (whichever higher)" in x for x in m), m


def test_glass_lines_quote_current_rates():
    s = Store(tempfile.mkdtemp())
    hs = ["70031900", "70042000", "70052900", "70060000", "70071900", "70072900", "70080000"]
    cs = run_checks({"params": P, "lines": [L("GLASS", h, 0.25, 0.35) for h in hs]}, s)
    got = {c["hs"][:4]: c["msg"] for c in sqm(cs)}
    assert set(got) == {"7003", "7004", "7005", "7006", "7007", "7008"}, got
    assert "Glass 7005:" in got["7005"] and "excise 35% or KES 500/sqm (whichever higher)" in got["7005"]
    assert "confirm SQM quantity" in got["7003"] and "no excise on the current-rates list" in got["7003"]
    # vehicle safety glass 7007.11 / 7007.21, glass bottles 7010, sanitary ware 6910: no SQM check
    cs = run_checks({"params": P, "lines": [L("WINDSCREEN", "70071100"), L("BOTTLE", "70109000"), L("WC", "69101000")]}, s)
    assert not sqm(cs), sqm(cs)


def test_percent_is_the_calculation_specific_never_applied():
    s = Store(tempfile.mkdtemp())
    cur = s.current("69072100")
    assert cur["duty"] == 0.35 and not cur["spec"] and cur["exc_rate"] == 0.05 and not cur["exc_amt"] and cur["vat"] == 0.16
    assert "iCMS HS 69072100, confirmed by AYG 29 Nov 2026" in cur["source"]
    l = L("TILES", "69072100", er=0.05)
    r = calc(P, [l])["lines"][0]
    assert abs(r["duty"] - r["cv_kes"] * 0.35) < 0.01 and abs(r["excise"] - 0.05 * (r["cv_kes"] + r["duty"])) < 0.01
    # a tiles line typed exactly at the current % has no current-rate warning (only the SQM check)
    cs = run_checks({"params": P, "lines": [l]}, s)
    assert not [c for c in cs if c["code"] == "current_rate"], cs


def test_endpoints_calc_import_export_excel_pdf():
    from dutycalc.server import create_app
    from openpyxl import load_workbook
    d = tempfile.mkdtemp(); app = create_app(d, 8797); cl = app.test_client()
    cl.post("/api/setup", json={"pin": "1234"}, environ_base={"REMOTE_ADDR": "127.0.0.1"})
    cl.post("/api/login", json={"pin": "1234", "initials": "T"})
    h = cl.get("/api/hs/69072100").get_json()
    assert h["current"]["text"] == "35% ID + 5% excise + 16% VAT", h["current"]
    job = {"header": {"consignee": "TILES TEST", "containers": "1x40"}, "params": P, "lines": [L("CERAMIC TILES", "69072100", er=0.05)]}
    r = cl.post("/api/calc", json={"job": job, "online": False}).get_json()
    assert sqm(r["comments"])
    e = cl.post("/api/export", json={"job": job}).get_json()
    wb = load_workbook(os.path.join(d, "output", e["xlsx"]))
    txt = " ".join(str(c.value) for ws in wb for row in ws.iter_rows() for c in row if c.value)
    assert "confirm SQM quantity" in txt and "USD 3/sqm" in txt
    if e.get("pdf"):
        from pypdf import PdfReader
        pt = " ".join(p.extract_text() for p in PdfReader(os.path.join(d, "output", e["pdf"])).pages)
        assert "SQM" in pt and "USD 400/sqm" in pt.replace("\n", " "), pt[-800:]


def test_cross_check_and_idf_show_it():
    from dutycalc.template import fill_template
    from dutycalc.crosscheck import cross_check
    s = Store(tempfile.mkdtemp())
    d = tempfile.mkdtemp(); f = os.path.join(d, "tiles.xlsx")
    job = {"header": {"consignee": "TILES"}, "params": P, "lines": [L("CERAMIC TILES", "69072100", er=0.05), L("FLOAT GLASS", "70052900", 0.25, 0.35)]}
    fill_template(job, f, [])
    r = cross_check(f, s, run_checks)
    m = [x["msg"] for x in r["flags"] if x["code"] == "confirm_sqm"]
    assert any("Tiles 6907" in x for x in m) and any("Glass 7005" in x for x in m), r["flags"]
    assert r["all_match"], r["verdict"]
    # Confirm IDF DUTY: the IDF job runs the same checks
    idf_job = dict(job, idf={"idf_no": "26MBAIM000000001", "fx": 129.8, "currency": "USD", "fob_total": 16000, "lines": 2})
    assert len(sqm(run_checks(idf_job, s))) == 2


def test_update_retires_replaced_entry_keeps_office_entries():
    d = tempfile.mkdtemp(); Store(d)
    p = os.path.join(d, "current_rates.json"); doc = json.load(open(p, encoding="utf-8"))
    doc["entries"] = [e for e in doc["entries"] if e["id"] != "tiles-6907-icms"]
    doc["entries"].append({"id": "fa26-6907", "hs": ["6907"], "desc": "Imported ceramic tiles", "exc_rate": 0.05, "exc_amt": 0,
                           "basis": "kg", "source": "Finance Act 2026", "confirm": False})
    doc["entries"].append({"id": "user-1", "hs": ["850440"], "desc": "Inverters", "duty": 0.1, "spec": 0, "source": "AYG"})
    doc["version"] = "2026-11-29.2"
    json.dump(doc, open(p, "w", encoding="utf-8"))
    s = Store(d)
    ids = {e["id"] for e in s.cur.entries}
    assert "fa26-6907" not in ids and "tiles-6907-icms" in ids and "user-1" in ids
    assert s.sqm("69072100")["excise"] == "USD 400"


if __name__ == "__main__":
    for n, f in list(globals().items()):
        if n.startswith("test_"):
            f(); print("PASS", n)
