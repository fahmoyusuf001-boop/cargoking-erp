"""v1.3.3: used machinery duty (Loose Cargo tab, section 4), mandatory freight, default exchange rate 130.
v1.3.4: duty by weight – cargo types with editable presets (coils, billets), per ton freight."""
import os, sys, tempfile
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from dutycalc import machduty as MD, engine, loose as LC
from dutycalc.memory import Store

STORE = Store(tempfile.mkdtemp())


def _job(freight=3000, **row):
    r = {"desc": "Used Excavator", "hs": "", "gw": 33000}; r.update(row)
    return {"header": {"fx": 130}, "mach": {"freight": freight, "rows": [r]}}


def test_defaults_130():
    assert engine.DEFAULT_PARAMS["fx"] == 130.0 and LC.DEFAULT_RATES["fx"] == 130.0 and MD.DEFAULT_USD_KG == 0.829


def test_excavator_sample():
    m = MD.calc(_job(), STORE)
    r, T = m["rows"][0], m["totals"]
    assert r["hs"] == "84295200" and r["hs_suggested"] and r["duty_rate"] == 0.0 and r["duty_src"] == "EAC CET 2022"
    assert abs(r["fob"] - 27357) < 1e-9 and abs(T["cif_usd"] - 30357) < 1e-9 and abs(T["cif_kes"] - 3946410) < 1e-6
    assert abs(T["vat"] - 631425.60) < 0.01 and abs(T["idf"] - 177588.45) < 0.01 and abs(T["mss"] - 6435) < 0.01
    assert abs(T["total"] - 815449.05) < 0.01 and abs(T["total_usd"] - 6272.68) < 0.01


def test_same_as_duty_engine():
    m = MD.calc(_job(hs="84295200", duty_pct=10), STORE)
    e = engine.calc({"fx": 130, "freight": 3000}, [{"gw": 33000, "fob": 27357, "duty": 0.10, "qty": 1}])["totals"]
    assert abs(m["totals"]["total"] - e["total"]) < 1e-6 and abs(m["totals"]["duty"] - 394641) < 0.01


def test_freight_mandatory():
    m = MD.calc(_job(freight=None), STORE)
    assert m["blocked"] and "FREIGHT" in m["blocked"] and m["totals"] is None
    assert MD.calc(_job(freight=0), STORE)["blocked"] is None          # 0 typed counts
    assert MD.calc(_job(freight=""), STORE)["blocked"]


def test_fob_always_weight_times_price():
    m = MD.calc({"header": {"fx": 130}, "mach": {"freight": 0, "usd_kg": 1.0, "rows": [{"desc": "Used grader", "gw": 15000, "fob": 999}, {"desc": "x", "gw": 1000, "usd_kg": 0.5}]}}, STORE)
    assert [r["fob"] for r in m["rows"]] == [15000.0, 500.0] and m["rows"][0]["hs"] == "84292000"


def test_gw_from_packing_list_and_unknown_hs():
    job = {"header": {"fx": 130}, "lines": [{"desc": "Used Excavator", "gw": 33000}], "mach": {"freight": 3000, "rows": [{"src": 0, "hs": "99999999"}]}}
    m = MD.calc(job, STORE, job["lines"])
    r = m["rows"][0]
    assert r["gw"] == 33000 and r["gw_from"] == "packing list" and r["desc"] == "Used Excavator"
    assert "TO CONFIRM" in r["flag"] and m["flags"]
    assert "TO CONFIRM" in MD.calc(_job(desc="Mystery item"), STORE)["rows"][0]["flag"]


def test_server_quote_and_dutycalc_freight():
    from dutycalc.server import create_app
    d = tempfile.mkdtemp(); cl = create_app(d).test_client()
    cl.post("/api/setup", json={"pin": "1234"}); cl.post("/api/login", json={"pin": "1234", "initials": "T"})
    job = {"header": {"client": "T", "fx": 130}, "lines": [{"desc": "Used Excavator", "type": "Machinery", "units": 1, "gw": 33000, "cbm": 60}],
           "mach": {"freight": 3000, "rows": [{"src": 0}]}}
    r = cl.post("/api/loose/calc", json={"job": job}).get_json()
    assert abs(r["mach"]["totals"]["total"] - 815449.05) < 0.01
    j0, r0 = LC.run({k: v for k, v in job.items() if k != "mach"}, LC.DEFAULT_RATES)
    assert abs(r["grand_kes"] - r0["grand_kes"]) < 1e-6                 # loose costing untouched
    q = cl.post("/api/loose/quote", json={"job": job}).get_json()
    from pypdf import PdfReader
    txt = "".join(p.extract_text() for p in PdfReader(os.path.join(d, "output", q["pdf"])).pages)
    for s in ("USED MACHINERY", "COST OF GOODS (FOB)", "CFR", "HS 8429.52.00", "TOTAL DUTY", "815,449.05"):
        assert s in txt, s
    assert txt.index("COST OF GOODS") < txt.index("FREIGHT", txt.index("COST OF GOODS")) < txt.index("CFR", txt.index("COST OF GOODS")) < txt.index("HS 8429")
    d0 = cl.get("/api/defaults").get_json()["params"]
    assert d0["freight"] == "" and d0["fx"] == 130.0
    line = {"desc": "X", "hs": "84295200", "qty": 1, "gw": 1000, "fob": 1000, "duty": 0}
    c = cl.post("/api/calc", json={"job": {"header": {}, "params": d0, "lines": [line]}}).get_json()
    assert c["freight_missing"] is True
    e = cl.post("/api/export", json={"job": {"header": {}, "params": d0, "lines": [line]}})
    assert e.status_code == 400 and "FREIGHT" in e.get_json()["error"]
    p0 = dict(d0, freight=0)
    assert cl.post("/api/calc", json={"job": {"header": {}, "params": p0, "lines": [line]}}).get_json()["freight_missing"] is False
    assert cl.post("/api/export", json={"job": {"header": {}, "params": p0, "lines": [line]}}).status_code == 200


def _w(ct, desc, gw=25000, **m):
    mm = {"cargo_type": ct, "rows": [{"desc": desc, "gw": gw}]}; mm.update(m)
    return MD.calc({"header": {"fx": 130}, "mach": mm}, STORE)


def test_hot_rolled_coils_preset():
    r = _w("hr_coils", "Hot rolled steel coils"); T = r["totals"]
    assert r["freight_mode"] == "per_ton" and r["rows"][0]["usd_kg"] == 0.502 and r["rows"][0]["freight_ton"] == 50
    assert abs(T["fob"] - 12550) < 1e-9 and abs(T["freight"] - 1250) < 1e-9 and abs(T["cif_usd"] - 13800) < 1e-9
    assert r["rows"][0]["hs"] == "72083900" and r["rows"][0]["duty_rate"] == 0 and abs(T["total"] - 372645.0) < 0.01


def test_galvanized_coils_specific_duty():
    r = _w("galv_coils", "Galvanized coils"); T, x = r["totals"], r["rows"][0]
    assert abs(T["fob"] - 19000) < 1e-9 and abs(T["freight"] - 1250) < 1e-9 and abs(T["cif_usd"] - 20250) < 1e-9
    assert x["hs"] == "72104900" and x["duty_rate"] == 0.35 and x["spec"] == 300 and x["duty_spec"]
    assert abs(T["duty"] - 975000) < 0.01 and abs(T["total"] - 1675537.5) < 0.01     # USD 300/t x 25 t beats 35 % of CFR


def test_billets_need_price_and_freight():
    r = _w("billets", "Steel billets")
    assert r["blocked"] and "UNIT PRICE" in r["blocked"] and "TO CONFIRM" in r["rows"][0]["flag"]
    r = _w("billets", "Steel billets", usd_kg=0.55)
    assert r["blocked"] and "FREIGHT" in r["blocked"]
    r = _w("billets", "Steel billets", usd_kg=0.55, freight_ton=45)
    assert not r["blocked"] and abs(r["totals"]["cif_usd"] - (13750 + 1125)) < 1e-9 and r["rows"][0]["hs"] == "72071100"


def test_editable_overrides_and_lump_sum():
    r = _w("hr_coils", "HR coils", usd_kg=0.53, freight_ton=48)
    assert abs(r["totals"]["fob"] - 13250) < 1e-9 and abs(r["totals"]["freight"] - 1200) < 1e-9
    r = _w("hr_coils", "HR coils", freight_mode="lump", freight=None)
    assert r["blocked"] and "FREIGHT" in r["blocked"]
    r = _w("hr_coils", "HR coils", freight_mode="lump", freight=1500)
    assert abs(r["totals"]["freight"] - 1500) < 1e-9
    mixed = MD.calc({"header": {"fx": 130}, "mach": {"cargo_type": "hr_coils", "rows": [{"desc": "HR coils", "gw": 25000},
                     {"desc": "GI coils", "gw": 10000, "cargo_type": "galv_coils"}]}}, STORE)
    assert [x["usd_kg"] for x in mixed["rows"]] == [0.502, 0.760] and abs(mixed["totals"]["freight"] - 1750) < 1e-9


def test_types_file_saved_and_used():
    d = tempfile.mkdtemp()
    t = MD.load_types(d); t[1]["usd_kg"] = 0.6; t[3]["usd_kg"] = "0.58"; t[3]["freight_ton"] = 40
    MD.save_types(d, t)
    t2 = MD.load_types(d)
    assert t2[1]["usd_kg"] == 0.6 and t2[3]["usd_kg"] == 0.58 and os.path.exists(os.path.join(d, MD.TYPES_FILE))
    r = MD.calc({"header": {"fx": 130}, "mach": {"cargo_type": "billets", "rows": [{"desc": "Billets", "gw": 1000}]}}, STORE, None, t2)
    assert not r["blocked"] and abs(r["totals"]["fob"] - 580) < 1e-9 and abs(r["totals"]["freight"] - 40) < 1e-9


def test_v133_job_still_used_machinery():
    r = MD.calc(_job(), STORE)
    assert r["cargo_type"] == "used_machinery" and r["freight_mode"] == "lump" and abs(r["totals"]["total"] - 815449.05) < 0.01


if __name__ == "__main__":
    for n, f in list(globals().items()):
        if n.startswith("test_"):
            f(); print("PASS", n)
