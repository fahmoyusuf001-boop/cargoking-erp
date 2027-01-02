"""Current-rates layer (v1.2.2): bundled list from EAC Gazette No. 16/2026 + Finance Act excise, editable DATA file,
checks are read-only, current rates win over the CET 2022 book and over past-sheet rates."""
import json, os, sys, tempfile
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from dutycalc.memory import Store
from dutycalc.checks import run_checks
from dutycalc.current import rate_text

def base(**kw):
    l = {"desc": "", "hs": "", "qty": 10, "gw": 1000, "fob_mode": "manual", "fob": 1000, "duty": 0.25, "spec": 0,
         "exc_rate": 0, "exc_amt": 0, "basis": "kg", "eip": 0}
    l.update(kw); return l

def find(cs, code):
    return [c for c in cs if c["code"] == code]

def new_store():
    return Store(tempfile.mkdtemp())

def test_furniture_current_rate_check_wording():
    s = new_store()
    l = base(desc="Office desk", hs="94033000", duty=0.35)
    before = dict(l)
    cs = run_checks({"lines": [l], "params": {"vat": 0.16}}, s)
    c = find(cs, "current_rate")
    assert c, cs
    m = c[0]["msg"]
    assert "current rate 45% ID + 30% excise (you entered 35%, no excise) — confirm" in m, m
    assert c[0]["apply"] is None and c[0]["level"] == "warn"
    assert l == before, "checks must never change the line"
    # CET 2022 note is not shown when a current rate exists
    assert not find(cs, "duty_vs_cet")

def test_furniture_matching_line_is_clean():
    s = new_store()
    cs = run_checks({"lines": [base(desc="Wardrobe", hs="94035000", duty=0.45, exc_rate=0.30)], "params": {"vat": 0.16}}, s)
    assert not find(cs, "current_rate") and not find(cs, "current_rate_note"), cs
    cs = run_checks({"lines": [base(desc="Wardrobe", hs="94035000", duty=0.45, exc_rate=0.35)], "params": {"vat": 0.16}}, s)
    assert find(cs, "current_rate"), "35% excise is now flagged (AYG confirmed 30%)"

def test_past_sheet_rates_marked_old_and_do_not_override():
    s = new_store()
    s.mem["94036000"] = {"obs": [{"desc": "SIDE TABLE", "duty": 0.35, "spec": 0, "exc_rate": 0, "exc_amt": 0, "basis": "kg"}] * 3}
    cs = run_checks({"lines": [base(desc="side table", hs="94036000", duty=0.35)], "params": {"vat": 0.16}}, s)
    assert find(cs, "current_rate")
    o = find(cs, "old_rate")
    assert o and "old rate" in o[0]["msg"] and "45% ID" in o[0]["msg"], cs
    assert not find(cs, "duty_vs_memory")

def test_lookup_prefix_exclude_and_only_if_cet():
    s = new_store()
    assert s.current("85447000")["duty"] == 0.10          # own line, not the 8544 heading stay
    assert s.current("85444900")["duty"] == 0.35          # 8544 heading stay (CET 25% lines)
    v = s.current("87032390")
    assert v and v["duty"] == 0.35                        # vehicles at CET 25% -> 35%
    from dutycalc.memory import cet_line
    zero = [c for c in ("87021011", "87031010", "87041011", "87042111") if cet_line(c) and cet_line(c)["pct"] == 0]
    for c in zero:
        cur = s.current(c)
        assert not cur or not cur.get("has_duty"), c   # CKD lines at 0% are not caught by the heading stay
    assert s.current("52081100")["spec"] == 750           # Table III textiles 25% or USD 0.75/kg
    assert s.current("62114210") is None or not s.current("62114210").get("has_duty")  # excluded sensitive items
    t = s.current("44101100")
    assert t["duty"] == 0.35 and t["spec"] == 140 and t["exc_rate"] == 0.30  # duty + excise from two entries

def test_unchanged_codes_have_no_current_rate():
    s = new_store()
    assert s.current("84181000") is None   # refrigerators: not on the list -> CET 2022 applies (BOLESI)

def test_data_file_editable_and_merge_keeps_edits():
    d = tempfile.mkdtemp()
    s = Store(d)
    p = os.path.join(d, "current_rates.json")
    assert os.path.exists(p)
    ents = json.load(open(p, encoding="utf-8"))["entries"]
    for e in ents:
        if e["id"] == "furniture-9403-excise":
            e["exc_rate"] = 0.25
    ents = [e for e in ents if e["id"] != "eac26-I-19"]       # office deletes mobile phones
    ents.append({"id": "", "hs": "85044000", "desc": "Inverters", "duty": 0.10, "source": "test"})
    s.cur.replace_all(ents)
    assert s.current("94033000")["exc_rate"] == 0.25
    assert s.current("85044000")["duty"] == 0.10
    # a newer bundled list arrives: edits and deletions survive
    doc = json.load(open(p, encoding="utf-8")); doc["version"] = "2000-01-01"
    json.dump(doc, open(p, "w", encoding="utf-8"))
    s2 = Store(d)
    assert s2.current("94033000")["exc_rate"] == 0.25
    assert s2.current("85171300") is None or not s2.current("85171300").get("has_duty")
    assert s2.current("85044000")["duty"] == 0.10

def test_broken_file_falls_back_to_bundled():
    d = tempfile.mkdtemp()
    Store(d)
    open(os.path.join(d, "current_rates.json"), "w").write("{not json")
    s = Store(d)
    assert s.current("94031000")["duty"] == 0.45
    assert any(f.startswith("current_rates.json.bad-") for f in os.listdir(d))

def test_vat_check_and_rate_text():
    s = new_store()
    cs = run_checks({"lines": [base(desc="desk", hs="94033000", duty=0.45, exc_rate=0.30)], "params": {"vat": 0.0}}, s)
    assert find(cs, "current_vat")
    assert rate_text(s.current("94033000")) == "45% ID + 30% excise + 16% VAT"

def test_expired_or_future_entries_ignored():
    d = tempfile.mkdtemp(); s = Store(d)
    ents = [dict(e) for e in s.cur.entries]
    for e in ents:
        if e["id"] == "eac26-I-219":
            e["expires"] = "2020-01-01"
    s.cur.replace_all(ents)
    assert not s.current("94031000").get("has_duty"), "an ended stay falls back to the CET book"
    assert s.current("08041000") is None or not s.current("08041000").get("has_duty") or s.current("08041000")["duty"] == 0


def test_update_refreshes_untouched_furniture_entry():
    """An office that installed the 35% list gets 30% on update (entry not edited by the office)."""
    d = tempfile.mkdtemp(); Store(d)
    p = os.path.join(d, "current_rates.json"); doc = json.load(open(p, encoding="utf-8"))
    for e in doc["entries"]:
        if e["id"] == "furniture-9403-excise":
            e["exc_rate"] = 0.35
    doc["version"] = "2026-11-29"
    json.dump(doc, open(p, "w", encoding="utf-8"))
    assert Store(d).current("94033000")["exc_rate"] == 0.30


def test_every_bundled_entry_has_a_source():
    from dutycalc.current import _seed
    for e in _seed()["entries"]:
        assert e.get("source") and e.get("hs"), e["id"]

def test_endpoints_host_edit_only_and_import_defaults():
    from dutycalc.server import create_app
    d = tempfile.mkdtemp()
    app = create_app(d, 8798)
    cl = app.test_client()
    cl.post("/api/setup", json={"pin": "1234"}, environ_base={"REMOTE_ADDR": "127.0.0.1"})
    cl.post("/api/login", json={"pin": "1234", "initials": "T"})
    r = cl.get("/api/current_rates", environ_base={"REMOTE_ADDR": "127.0.0.1"}).get_json()
    assert r["can_edit"] and len(r["entries"]) > 150
    ents = r["entries"] + [{"hs": "8504.40", "desc": "Inverters", "duty": 0.1, "source": "AYG"}]
    lan = cl.post("/api/current_rates", json={"entries": ents}, environ_base={"REMOTE_ADDR": "192.168.1.20"})
    assert lan.status_code == 403
    ok = cl.post("/api/current_rates", json={"entries": ents}, environ_base={"REMOTE_ADDR": "127.0.0.1"}).get_json()
    assert ok["ok"] and any(e["hs"] == ["850440"] for e in ok["entries"])
    h = cl.get("/api/hs/94033000").get_json()
    assert h["current"]["text"].startswith("45% ID + 30% excise")
    sr = cl.get("/api/hs_search?q=9403").get_json()["results"]
    assert any(x["src"] == "current rate" for x in sr)


if __name__ == "__main__":
    for n, f in list(globals().items()):
        if n.startswith("test_"):
            f(); print("PASS", n)
