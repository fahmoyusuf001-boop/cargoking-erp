"""Cross-check (v1.1.0) and container/freight check tests."""
import hashlib, json, os, shutil, subprocess, sys, tempfile
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
from dutycalc.containers import parse, expected, freight_check, DEFAULT_RATES
from dutycalc.crosscheck import cross_check, read_pdf
from dutycalc.checks import run_checks
from dutycalc.memory import Store
from dutycalc.template import fill_template

FX = os.path.join(HERE, "fixtures", "crosscheck")
STORE = Store(tempfile.mkdtemp())


def cc(name):
    return cross_check(os.path.join(FX, name), STORE, run_checks)


# ---------------- containers / freight
def test_expected_freight_2x40_5x40_mixed():
    assert expected(parse("2x40"), DEFAULT_RATES)[0] == 6000
    assert expected(parse("5X40FT"), DEFAULT_RATES)[0] == 15000
    assert expected(parse("1x20+1x40"), DEFAULT_RATES)[0] == 5000
    assert expected(parse("1x20+2x40"), DEFAULT_RATES) == (8000, [], 3)
    assert expected(parse("1x20"), DEFAULT_RATES)[0] == 2000


def test_freight_mismatch_flag_and_confirm():
    job = {"header": {"containers": "2x40"}, "params": {"fx": 129.39, "freight": 3000, "vat": 0.16, "idf": 0.045, "mss": 1.5},
           "lines": [{"desc": "STEEL PIPE", "hs": "73063000", "gw": 1000, "fob": 1000, "duty": 0.25, "fob_mode": "manual"}]}
    cs = [c for c in run_checks(job, STORE) if c["code"] == "freight_expected"]
    assert len(cs) == 1 and cs[0]["level"] == "warn"
    assert cs[0]["msg"].startswith("Freight USD 3,000 entered but 2x40 expects USD 6,000")
    assert job["params"]["freight"] == 3000                                   # B7 never changed
    job["confirmations"] = {cs[0]["id"]: {"by": "AK", "at": "29/11/26 09:00"}}
    assert [c for c in run_checks(job, STORE) if c["code"] == "freight_expected"][0]["confirmed"]["by"] == "AK"
    job["params"]["freight"] = 6000
    assert not [c for c in run_checks(job, STORE) if c["code"] == "freight_expected"]


def test_container_count_mismatch_and_unknown_size():
    out = freight_check({"containers": "2x40", "container_count": "3"}, 6000, DEFAULT_RATES)
    assert [c["code"] for c in out] == ["container_count"]
    out = freight_check({"container_count": "2"}, 6000, DEFAULT_RATES)
    assert out[0]["code"] == "freight_size_unknown" and "size is not shown" in out[0]["msg"]
    out = freight_check({"containers": "1x45"}, 3000, DEFAULT_RATES)
    assert out[0]["code"] == "freight_size_unknown"


def test_custom_rates_from_settings():
    st = Store(tempfile.mkdtemp())
    st.save_settings(freight_rate_40=3500, freight_rate_20=2200)
    job = {"header": {"containers": "1x20+1x40"}, "params": {"freight": 5000}, "lines": []}
    c = [c for c in run_checks(job, st) if c["code"] == "freight_expected"][0]
    assert "expects USD 5,700" in c["msg"]


def test_d47_from_container_text():
    from openpyxl import load_workbook
    d = tempfile.mkdtemp()
    job = {"header": {"containers": "1x20+2x40"}, "params": {"fx": 129.39, "freight": 8000, "vat": 0.16, "idf": 0.045, "mss": 1.5},
           "lines": [{"desc": "TILES", "hs": "69072100", "gw": 20000, "fob": 9000, "duty": 0.35, "fob_mode": "manual"}]}
    fill_template(job, os.path.join(d, "t.xlsx"), [], inject_values=False)
    assert load_workbook(os.path.join(d, "t.xlsx"))["Duty Calculator"]["D47"].value == 3


# ---------------- cross-check: PDFs
def test_bolesi_all_match():
    r = cc("BOLESI 1X40FT.pdf")
    assert r["all_match"] and r["verdict"].startswith("ALL MATCH")
    assert round(r["app_total"], 2) == 905581.15 == r["sheet_total"]
    assert any(f["code"] == "freight_ok" for f in r["flags"])


def test_mif010_excise_typed_over():
    r = cc("MIF-010 1X40FT.pdf")
    assert not r["all_match"] and "GRAND TOTAL by KES -72,426.93" in r["verdict"]
    bad = [l for l in r["lines"] if l["status"] == "different"]
    assert len(bad) == 1 and bad[0]["desc"] == "GLASS" and "Excise does not follow" in bad[0]["reason"]


def test_apo004_excise_typed_over():
    r = cc("APOCALYPSE 2X40FT APO-004.pdf")
    assert "GRAND TOTAL by KES -108,864.84" in r["verdict"]
    bad = [l for l in r["lines"] if l["status"] == "different"]
    assert len(bad) == 1 and "GLASS" in bad[0]["desc"] and "Excise does not follow" in bad[0]["reason"]


def test_solar_vat0_reason():
    r = cc("SOLAR 1X40FT DY20261104A.pdf")
    assert not r["all_match"] and "B8 = 0% the whole sheet matches" in r["lines"][0]["reason"]
    assert "VAT (B8) is 0%" in r["sheet_reason"]


def test_kingtop_bebehope_read_and_match():
    for n in ("KINGTOP 1X40FT.pdf", "BEBEHOPE 1X40FT 003.pdf"):
        r = cc(n)
        assert r["all_match"] and not r["unreadable"], n


def test_apocalypse_10x20_rounding_only():
    r = cc("APOCALYPSE 10X20FT.pdf")
    assert r["all_match"]
    assert any(f["code"] == "freight_ok" and "10x20" in f["msg"] for f in r["flags"])


def test_youlin_freight_mismatch_in_crosscheck():
    r = cc("YOULIN 4800 3X40 FT DUTY ACD.pdf")
    f = [f for f in r["flags"] if f["code"] == "freight_expected"]
    assert f and "3x40 expects USD 9,000" in f[0]["msg"]


def test_read_only_no_apply():
    p = os.path.join(FX, "MIF-010 1X40FT.pdf")
    h = hashlib.sha256(open(p, "rb").read()).hexdigest()
    r = cc("MIF-010 1X40FT.pdf")
    assert hashlib.sha256(open(p, "rb").read()).hexdigest() == h
    assert all("apply" not in f for f in r["flags"])
    assert "apply" not in json.dumps(r["flags"])


# ---------------- cross-check: Excel
def _bolesi_job():
    s = read_pdf(os.path.join(FX, "BOLESI 1X40FT.pdf"))
    return {"header": {"consignee": "BOLESI", "containers": "1x40"}, "params": s["params"],
            "lines": [{k: v for k, v in l.items() if not k.startswith("_")} for l in s["lines"]]}


def test_xlsx_roundtrip_all_match():
    d = tempfile.mkdtemp()
    fill_template(_bolesi_job(), os.path.join(d, "b.xlsx"), [])
    r = cross_check(os.path.join(d, "b.xlsx"), STORE, run_checks)
    assert r["all_match"] and round(r["app_total"], 2) == 905581.15
    assert r["header"]["containers"].startswith("1x40") and r["header"]["container_count"] == 1


def test_xlsx_typed_over_excise_detected():
    if not shutil.which("soffice"):
        return
    from openpyxl import load_workbook
    d = tempfile.mkdtemp()
    fill_template(_bolesi_job(), os.path.join(d, "raw.xlsx"), [], inject_values=False)
    wb = load_workbook(os.path.join(d, "raw.xlsx"))
    wb["Duty Calculator"]["T13"] = 50000
    wb.save(os.path.join(d, "typed.xlsx"))
    subprocess.run(["soffice", "--headless", "--calc", "--convert-to", "xlsx:Calc MS Excel 2007 XML", "--outdir",
                    os.path.join(d, "lo"), os.path.join(d, "typed.xlsx")], capture_output=True, timeout=180)
    r = cross_check(os.path.join(d, "lo", "typed.xlsx"), STORE, run_checks)
    bad = [l for l in r["lines"] if l["status"] == "different"]
    assert len(bad) == 1 and "T13 is a typed number" in bad[0]["reason"]


def test_xlsx_changed_formula_detected():
    from openpyxl import load_workbook
    d = tempfile.mkdtemp()
    fill_template(_bolesi_job(), os.path.join(d, "b.xlsx"), [], inject_values=False)
    wb = load_workbook(os.path.join(d, "b.xlsx"))
    wb["Duty Calculator"]["I13"] = "=IF(OR(G13=\"\",G13=0),0,G13+H13+50)"
    wb.save(os.path.join(d, "c.xlsx"))
    from dutycalc.crosscheck import read_excel
    s = read_excel(os.path.join(d, "c.xlsx"))
    assert "cv_usd" in s["lines"][0].get("_changed", {})


def test_report_export():
    from dutycalc.ccreport import to_xlsx, to_pdf
    from openpyxl import load_workbook
    r = cc("MIF-010 1X40FT.pdf")
    d = tempfile.mkdtemp()
    to_xlsx(r, os.path.join(d, "r.xlsx")); to_pdf(r, os.path.join(d, "r.pdf"))
    assert load_workbook(os.path.join(d, "r.xlsx")).active["A1"].value.startswith("VERDICT: 4 differences")
    assert os.path.getsize(os.path.join(d, "r.pdf")) > 2000



def test_sheet_priced_in_cny_is_read_and_flagged():
    """v1.2.3: a sheet with 'Exchange Rate (KES/CYN)' and freight in CNY no longer crashes; it is recalculated as it stands
    and gets a currency check (MSS = USD 1.50 x B6 x t is understated with a KES/CNY rate); the learner skips it."""
    import tempfile
    from dutycalc.memory import Store
    from dutycalc.checks import run_checks
    f = os.path.join(os.path.dirname(os.path.abspath(__file__)), "fixtures", "crosscheck", "KILIMA-CNY-1x40.pdf")
    r = cross_check(f, Store(tempfile.mkdtemp()), run_checks)
    assert r["currency"] == "CYN" and r["all_match"], r["verdict"]
    assert abs(r["app_total"] - 1023135.20) < 0.5
    fl = [x for x in r["flags"] if x["code"] == "currency_not_usd"]
    assert fl and "MSS" in fl[0]["msg"] and "461.91" in fl[0]["msg"]
    assert not [x for x in r["flags"] if x["code"].startswith("freight")]
    sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "tools"))
    import learn_rates
    st, why, _ = learn_rates.judge(f)
    assert st == "skip" and "CYN" in why, (st, why)


# ---------------- v1.3.7: arithmetic matches, rates wrong (AYG's BORAKEN sheet, machinery set to 35% on purpose)
def test_boraken_wrong_rates_v137():
    r = cc("boraken-wrong-rates-v137.xlsx")
    assert r["all_match"] and r["verdict"].startswith("ALL MATCH")          # the arithmetic alone adds up …
    assert round(r["sheet_total"], 2) == 4032373.67
    R = r["rates"]
    assert r["headline_level"] == "bad" and r["headline"].startswith("WRONG RATE on 5 lines")   # … but it is not green
    assert "Machinery charged import duty: line 1 BOTTLE RINSING MACHINE 35% → 0%" in r["headline"]
    assert "line 2 MIXING MACHINE AND ACCESSORIES 25% → 0%" in r["headline"]
    rows = {x["line"]: x for x in R["rows"]}
    exp = {1: (0.35, 0.0), 2: (0.25, 0.0), 3: (0.10, 0.35), 4: (0.0, 0.25), 5: (0.35, 0.10)}
    for n, (sheet, want) in exp.items():
        x = rows[n]
        assert x["level"] == "wrong" and x["duty_ok"] is False, n
        assert abs(x["sheet_duty"] - sheet) < 1e-9 and abs(x["exp_duty"] - want) < 1e-9, n
        assert x["exc_ok"] is True, n                                     # 10% excise on 3923 lines matches past ACDs
    assert "EAC CET 2022: 0%" in rows[1]["duty_src"] and "EAC/160/2026" in rows[3]["duty_src"]
    assert round(rows[1]["exp_total"], 2) == 367491.30 and round(rows[2]["exp_total"], 2) == 400996.74
    assert round(R["corrected_total"], 2) == 3788931.96 and round(R["difference"], 2) == -243441.71
    C = R["corrected_totals"]
    assert round(C["duty"], 2) == 1339302.18 and round(C["excise"], 2) == 502947.98 and round(C["vat"], 2) == 1573109.85
    assert round(C["idf"], 2) == 359535.89 and round(C["mss"], 2) == 14036.06
    assert R["fx_note"]["app_fx"] == 130 and round(R["fx_note"]["corrected_total_at_app_fx"], 2) == 3777888.90
    assert R["spec_items"] == []


def test_rates_ok_sheet_stays_green_v137():
    """A sheet whose rates are the expected ones keeps a green ALL MATCH (arithmetic and rates)."""
    from dutycalc.template import fill_template
    d = tempfile.mkdtemp()
    job = {"header": {"consignee": "T", "containers": "1x40"}, "params": {"fx": 130, "freight": 3000, "vat": 0.16, "idf": 0.045, "mss": 1.5},
           "lines": [{"desc": "BOTTLE RINSING MACHINE", "hs": "84222000", "gw": 10000, "fob": 8000, "duty": 0, "fob_mode": "manual"},
                     {"desc": "PET BOTTLE WITH CAPS", "hs": "39233000", "gw": 2000, "fob": 1500, "duty": 0.25, "exc_rate": 0.1, "fob_mode": "manual"}]}
    fill_template(job, os.path.join(d, "ok.xlsx"), [])
    r = cross_check(os.path.join(d, "ok.xlsx"), STORE, run_checks)
    assert r["rates"]["n_wrong"] == 0 and r["rates"]["n_check"] == 0, r["rates"]["rows"]
    assert abs(r["rates"]["difference"]) < 0.01
    if r["all_match"]:
        assert r["headline_level"] == "ok" and r["headline"].startswith("ALL MATCH – arithmetic and rates")
    # one machine line typed at 35% -> red, corrected without that duty
    job["lines"][0]["duty"] = 0.35
    fill_template(job, os.path.join(d, "bad.xlsx"), [])
    r = cross_check(os.path.join(d, "bad.xlsx"), STORE, run_checks)
    assert r["headline_level"] == "bad" and r["rates"]["rows"][0]["level"] == "wrong"
    assert r["rates"]["difference"] < 0 and "Machinery charged import duty" in r["headline"]


def test_cc_report_shows_rates_v137():
    from dutycalc.ccreport import to_xlsx, to_pdf
    r = cc("boraken-wrong-rates-v137.xlsx")
    d = tempfile.mkdtemp()
    to_xlsx(r, os.path.join(d, "r.xlsx")); to_pdf(r, os.path.join(d, "r.pdf"))
    from openpyxl import load_workbook
    ws = load_workbook(os.path.join(d, "r.xlsx")).active
    txt = " ".join(str(c.value) for row in ws.iter_rows() for c in row if c.value is not None)
    assert ws["A1"].value.startswith("VERDICT: WRONG RATE") and "Rates check" in txt and "3,788,931.96" in txt
    out = subprocess.run(["pdftotext", "-layout", os.path.join(d, "r.pdf"), "-"], capture_output=True, text=True).stdout
    assert "WRONG RATE" in out and "35% -> 0%" in out and "3,788,931.96" in out


if __name__ == "__main__":
    for n, f in list(globals().items()):
        if n.startswith("test_"):
            f(); print("PASS", n)
