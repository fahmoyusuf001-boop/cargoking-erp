"""v1.2.5: optional Excel-style formulas in number fields (AYG 29 Nov 2026). Safe evaluator, references, cycles, errors,
plain numbers unchanged, server calc/export/save."""
import copy, json, os, sys, tempfile
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from dutycalc.formula import evaluate, resolve_job, formula_checks, FormulaError
from dutycalc.engine import calc

P = {"fx": 129.8, "freight": 3000, "vat": 0.16, "idf": 0.035, "mss": 1.5, "global_spec": 0}


def L(**kw):
    l = {"desc": "CERAMIC TILES", "hs": "69072100", "qty": 1200, "gw": 21400, "cbm": 28, "sqm": 0, "fob_mode": "manual", "fob": 0,
         "fob_rate": 0, "duty": 0.35, "spec": 0, "exc_rate": 0.05, "exc_amt": 0, "basis": "kg", "eip": 0}
    l.update(kw); return l


def raises(src, part):
    try: evaluate(src)
    except FormulaError as e:
        assert part in str(e), (src, str(e)); return
    raise AssertionError(f"{src} should fail")


def test_evaluator_maths_and_percent():
    assert evaluate("=1+2*3") == 7 and evaluate("=(1+2)*3") == 9 and evaluate("= 10 / 4") == 2.5
    assert evaluate("=-3+5") == 2 and evaluate("=.5*4") == 2 and evaluate("=2.5e0" if False else "=2.50") == 2.5
    assert abs(evaluate("=35%") - 0.35) < 1e-12 and abs(evaluate("=1000*16%") - 160) < 1e-9
    assert evaluate("=2*(3+(4-1))") == 12


def test_evaluator_errors_and_safety():
    raises("=3.6*", "incomplete"); raises("=", "empty"); raises("=(2+3", ")"); raises("=2+3)", "(")
    raises("=1/0", "division by zero"); raises("=1,5*2", "comma"); raises("=2 3", "operator")
    for bad in ("=__import__('os').system('x')", "=open('f')", "=QTY**2", "=2^3", "=os.getcwd()", "=lambda: 1"):
        try: evaluate(bad)
        except FormulaError: continue
        raise AssertionError(bad)


def test_resolve_line_refs_aliases_and_pct():
    l = L(fob=0, sqm=0); l["_f"] = {"fob": "=3.6*QTY", "sqm": "=qty*1.44", "exc_amt": "=0*SQM", "duty": "=30+5", "exc_rate": "=5%"}
    job, res, err = resolve_job({"params": P, "lines": [l]})
    x = job["lines"][0]
    assert not err, err
    assert x["fob"] == 4320 and abs(x["sqm"] - 1728) < 1e-9 and x["exc_amt"] == 0
    assert abs(x["duty"] - 0.35) < 1e-12 and abs(x["exc_rate"] - 0.05) < 1e-12
    assert res["lines"][0]["fob"] == 4320
    l2 = L(); l2["_f"] = {"fob": "=0.7*Gross Weight", "cbm": "=Tonnes*1.3"}
    x = resolve_job({"params": P, "lines": [l2]})[0]["lines"][0]
    assert abs(x["fob"] - 14980) < 1e-9 and abs(x["cbm"] - 21.4 * 1.3) < 1e-9
    l3 = L(); l3["_f"] = {"fob": "=0.7*kg"}
    assert abs(resolve_job({"params": P, "lines": [l3]})[0]["lines"][0]["fob"] - 14980) < 1e-9


def test_aliases_headings_and_column_letters():
    lines = [L(), L(qty=10, gw=500)]
    def fob(f):
        l = copy.deepcopy(lines); l[0]["_f"] = {"fob": f}
        j, r, e = resolve_job({"params": P, "lines": l})
        return r["lines"][0]["fob"], e
    for f in ("=3.6*quantity", "=3.6*Quantity", "=3.6*QUANTITY", "=3.6*pieces", "=3.6*PCS", "=3.6*Qty", "=3.6*D", "=3.6*D13", "=3.6*d13"):
        assert fob(f) == (4320, []), (f, fob(f))
    assert fob("=0.7*GW (kg)")[0] == 14980 and fob("=0.7*Gross Weight (kg)")[0] == 14980 and fob("=Vol (CBM)*2")[0] == 56
    assert fob("=0.2*E14")[0] == 100
    assert "row 20 is not an item line" in fob("=3.6*D20")[1][0]["msg"]
    assert "only columns D" in fob("=Z13")[1][0]["msg"]
    assert "circular" in fob("=G")[1][0]["msg"]
    l = [L(fob=1000)]; l[0]["_f"] = {"exc_amt": "=CV (KES)/1000"}
    assert resolve_job({"params": P, "lines": l})[1]["lines"][0]["exc_amt"] == 519.2
    e = resolve_job({"params": dict(P), "params_f": {"freight": "=D13*2"}, "lines": [L()]})[2]
    assert "D13 can only be used on an item line" in e[0]["msg"]


def test_derived_refs_freight_cv_cvkes():
    a, b = L(fob=10000), L(gw=21400, fob=0)
    b["_f"] = {"eip": "=0*CV_KES", "exc_amt": "=FREIGHT/GW"}
    job, res, err = resolve_job({"params": P, "lines": [a, b]})
    assert not err, err
    r = calc(job["params"], job["lines"])
    fr = r["lines"][1]["freight"]
    assert abs(fr - 1500) < 1e-6 and abs(job["lines"][1]["exc_amt"] - 1500 / 21400) < 1e-9


def test_params_and_header_formulas():
    job, res, err = resolve_job({"params": dict(P), "params_f": {"freight": "=2*1500", "vat": "=16%", "idf": "=2.5+1"},
                                 "header": {}, "header_f": {"container_count": "=2+1"}, "lines": [L(fob=1000)]})
    assert not err, err
    assert job["params"]["freight"] == 3000 and abs(job["params"]["vat"] - 0.16) < 1e-12 and abs(job["params"]["idf"] - 0.035) < 1e-12
    assert job["header"]["container_count"] == 3


def test_cycles_and_dependent_errors():
    l = L(); l["_f"] = {"fob": "=CV*1.1"}
    job, res, err = resolve_job({"params": P, "lines": [l]})
    assert err and "circular reference" in err[0]["msg"], err
    l = L(); l["_f"] = {"qty": "=GW/2", "gw": "=QTY*2"}
    err = resolve_job({"params": P, "lines": [l]})[2]
    assert any("circular" in e["msg"] for e in err), err
    l = L(); l["_f"] = {"qty": "=3*", "fob": "=3.6*QTY"}
    job, res, err = resolve_job({"params": P, "lines": [l]})
    m = {e["k"]: e["msg"] for e in err}
    assert "incomplete" in m["qty"] and "has an error" in m["fob"], m
    cs = formula_checks(job, err)
    assert cs and all(c["code"] == "formula_error" and c["level"] == "error" for c in cs)
    assert "formula =3* cannot be calculated" in " ".join(c["msg"] for c in cs) and "counted as 0" in cs[0]["msg"]


def test_plain_numbers_unchanged():
    src = {"header": {"consignee": "X"}, "params": dict(P), "lines": [L(fob=8000), L(fob_mode="perkg", fob_rate=0.5)]}
    before = copy.deepcopy(src)
    job, res, err = resolve_job(src)
    assert job == before and not err and src == before
    assert calc(job["params"], job["lines"]) == calc(before["params"], before["lines"])


def test_server_calc_export_save_keep_formulas():
    from dutycalc.server import create_app
    from openpyxl import load_workbook
    d = tempfile.mkdtemp(); app = create_app(d, 8796); cl = app.test_client()
    cl.post("/api/setup", json={"pin": "1234"}, environ_base={"REMOTE_ADDR": "127.0.0.1"})
    cl.post("/api/login", json={"pin": "1234", "initials": "T"})
    l = L(); l["_f"] = {"fob": "=3.6*QTY", "sqm": "=QTY*1.44"}
    bad = L(desc="BAD", fob=0); bad["_f"] = {"fob": "=3.6*"}
    job = {"header": {"consignee": "FORMULA"}, "params": dict(P), "params_f": {"freight": "=2*1500"}, "lines": [l, bad]}
    r = cl.post("/api/calc", json={"job": job, "online": False}).get_json()
    assert r["resolved"]["lines"][0]["fob"] == 4320 and r["resolved"]["params"]["freight"] == 3000
    fe = [c for c in r["comments"] if c["code"] == "formula_error"]
    assert fe and "Line 2 (BAD) FOB (USD): formula =3.6* cannot be calculated" in fe[0]["msg"], fe
    assert any(c["code"] == "confirm_sqm" and "SQM entered: 1,728.00" in c["msg"] for c in r["comments"])
    e = cl.post("/api/export", json={"job": job}).get_json()
    ws = load_workbook(os.path.join(d, "output", e["xlsx"])).active
    vals = [c for row in ws.iter_rows() for c in row if c.value == 4320]
    assert vals, "computed FOB in Excel"
    notes = " ".join(c.comment.text for row in ws.iter_rows() for c in row if c.comment)
    assert "Typed as formula: =3.6*QTY" in notes and "=2*1500" in notes, notes
    txt = " ".join(str(c.value) for w in load_workbook(os.path.join(d, "output", e["xlsx"])) for row in w.iter_rows() for c in row if c.value)
    assert "cannot be calculated" in txt
    s = cl.post("/api/jobs", json=copy.deepcopy(job)).get_json()
    g = cl.get(f"/api/jobs/{s['id']}").get_json()
    gj = g
    assert gj["total"] > 0 and "job" not in gj
    assert gj["lines"][0]["_f"]["fob"] == "=3.6*QTY" and gj["params_f"]["freight"] == "=2*1500"
    # New starts clean: standard params, freight 0 (only the exchange rate is offered again)
    dfl = cl.get("/api/defaults").get_json()["params"]
    assert not dfl.get("freight") and dfl["fx"] == 129.8, dfl


if __name__ == "__main__":
    for n, f in list(globals().items()):
        if n.startswith("test_"):
            f(); print("PASS", n)
