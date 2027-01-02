"""tools/learn_rates.py: learns only from clean sheets, idempotent, duplicates, conflicts; app merges a newer seed."""
import json, os, shutil, subprocess, sys, tempfile
HERE = os.path.dirname(os.path.abspath(__file__))
APP = os.path.dirname(HERE)
sys.path.insert(0, APP)
FX = os.path.join(HERE, "fixtures", "crosscheck")
PY = sys.executable

GETTEL_DIR = "/workspace/customs/acd-kaish/2026-12-03"
GETTEL_PDF = "Muhaj-mansoor_1734EAT_GETTEL 1X40FT 3.12.26 JT8261102.pdf"
GETTEL_PL = "Bella-quoted-packinglist_GETTEL-1X40-JT8261102.xls"


def run(env, *args):
    e = dict(os.environ, **env)
    return subprocess.run([PY, os.path.join(APP, "tools", "learn_rates.py"), "--quiet", *args], env=e, capture_output=True, text=True)


def setup(seed=None):
    d = tempfile.mkdtemp()
    sd, ld, src = os.path.join(d, "seed"), os.path.join(d, "learn"), os.path.join(d, "acd-test", "2026-11-29")
    os.makedirs(sd); os.makedirs(src)
    json.dump(seed or {}, open(os.path.join(sd, "hs_memory_seed.json"), "w"))
    for f in os.listdir(FX):
        shutil.copy(os.path.join(FX, f), src)
    env = {"LEARN_SEED_DIR": sd, "LEARN_DIR": ld, "LEARN_SOURCES": os.path.join(d, "acd-*", "**", "*")}
    return d, sd, ld, src, env


def test_first_run_clean_only_then_idempotent():
    d, sd, ld, src, env = setup()
    r = run(env)
    assert r.returncode == 10, r.stderr
    last = open(os.path.join(ld, "last-run.md")).read()
    assert "Sheets learned: **5**" in last and "skipped (Cross Check ACD not clean): **5**" in last
    assert "boraken-wrong-rates-v137" in last.split("## Not learned")[1]
    assert "MIF-010" in last.split("## Not learned")[1] and "APO-004" in last.split("## Not learned")[1]
    assert "KILIMA" in last.split("## Not learned")[1]
    mem = json.load(open(os.path.join(sd, "hs_memory_seed.json")))
    assert all(o["src"] not in ("MIF-010 1X40FT.pdf", "APOCALYPSE 2X40FT APO-004.pdf") for v in mem.values() for o in v["obs"])
    solar = [o for v in mem.values() for o in v["obs"] if o["src"].startswith("SOLAR")]
    assert solar and all(o["vat"] == 0 for o in solar)
    meta = json.load(open(os.path.join(sd, "rates_meta.json")))
    assert meta["rates_updated"] and meta["hs_codes"] == len(mem)
    before = open(os.path.join(sd, "hs_memory_seed.json")).read()
    r = run(env)
    assert r.returncode == 0 and open(os.path.join(sd, "hs_memory_seed.json")).read() == before
    assert "new/changed: **0**" in open(os.path.join(ld, "last-run.md")).read()
    assert open(os.path.join(ld, "history.md")).read().count("\n| 2026") + open(os.path.join(ld, "history.md")).read().count("\n| ") >= 2


def test_new_copy_is_duplicate_and_new_sheet_learned_with_conflict():
    d, sd, ld, src, env = setup()
    run(env)
    n0 = sum(len(v["obs"]) for v in json.load(open(os.path.join(sd, "hs_memory_seed.json"))).values())
    # same sheet re-sent (different bytes) -> duplicate sheet, nothing learned
    with open(os.path.join(src, "BOLESI resent.pdf"), "wb") as f:
        f.write(open(os.path.join(FX, "BOLESI 1X40FT.pdf"), "rb").read() + b"\n%resent")
    r = run(env)
    assert r.returncode == 0, open(os.path.join(ld, "last-run.md")).read()
    assert sum(len(v["obs"]) for v in json.load(open(os.path.join(sd, "hs_memory_seed.json"))).values()) == n0
    # an existing HS learned before with another rate -> conflict reported, nothing overwritten
    mem = json.load(open(os.path.join(sd, "hs_memory_seed.json")))
    hs = next(h for h, v in mem.items() if any(o["src"] == "KINGTOP 1X40FT.pdf" for o in v["obs"]))
    mem[hs]["obs"] = [dict(o, duty=0.99) for o in mem[hs]["obs"]]
    json.dump(mem, open(os.path.join(sd, "hs_memory_seed.json"), "w"))
    os.makedirs(os.path.join(d, "acd-new", "2026-11-30"))
    shutil.copy(os.path.join(FX, "KINGTOP 1X40FT.pdf"), os.path.join(d, "acd-new", "2026-11-30", "x.pdf"))
    led = json.load(open(os.path.join(ld, "ledger.json")))
    led["sheets"] = {}; led["files"] = {k: v for k, v in led["files"].items() if "KINGTOP" not in k}
    json.dump(led, open(os.path.join(ld, "ledger.json"), "w"))
    # KINGTOP is now a duplicate file by hash of the original? remove that too so it is learned again
    os.remove(os.path.join(src, "KINGTOP 1X40FT.pdf"))
    r = run(env)
    mem2 = json.load(open(os.path.join(sd, "hs_memory_seed.json")))
    assert all(o["duty"] == 0.99 for o in mem2[hs]["obs"] if o["src"] != "x.pdf")   # old observations untouched
    last = open(os.path.join(ld, "last-run.md")).read()
    assert any(o["src"] == "x.pdf" for v in mem2.values() for o in v["obs"]), last[:600]
    kt = {h for h, v in mem2.items() if any(o["src"] == "x.pdf" for o in v["obs"])}
    assert hs in kt and "## Conflicts" in last and hs in last.split("## Conflicts")[1]


def test_dry_run_changes_nothing():
    d, sd, ld, src, env = setup()
    r = run(env, "--dry-run")
    assert r.returncode == 10 and json.load(open(os.path.join(sd, "hs_memory_seed.json"))) == {}
    assert not os.path.exists(os.path.join(sd, "rates_meta.json"))


def test_store_merges_newer_seed_keeps_office_records():
    import importlib
    from dutycalc import memory
    d = tempfile.mkdtemp()
    sd = os.path.join(d, "seed"); os.makedirs(sd)
    shutil.copy(os.path.join(memory.SEED, "eac_cet2022.json"), sd)
    json.dump({"11111111": {"obs": [{"desc": "OLD SEED", "duty": 0.1, "spec": 0, "exc_rate": 0, "exc_amt": 0, "basis": "kg", "src": "old.pdf"}]}},
              open(os.path.join(sd, "hs_memory_seed.json"), "w"))
    old = memory.SEED
    memory.SEED = sd
    try:
        data = os.path.join(d, "data")
        st = memory.Store(data)
        st.record([{"hs": "22222222", "desc": "OFFICE JOB", "duty": 0.25, "gw": 1}], "MY-JOB 1X40")
        json.dump({"33333333": {"obs": [{"desc": "NEW SEED", "duty": 0.35, "spec": 0, "exc_rate": 0, "exc_amt": 0, "basis": "kg",
                                         "src": "new.pdf", "sha": "abc"}]}}, open(os.path.join(sd, "hs_memory_seed.json"), "w"))
        json.dump({"rates_updated": "2026-11-29 12:00", "replaced_srcs": ["old.pdf"]}, open(os.path.join(sd, "rates_meta.json"), "w"))
        st2 = memory.Store(data)
        assert "11111111" not in st2.mem and "33333333" in st2.mem and "22222222" in st2.mem
        assert st2.settings["seed_rates"] == "2026-11-29 12:00"
        m = json.dumps(st2.mem); memory.Store(data)
        assert json.dumps(memory.Store(data).mem) == m                     # merged once only
    finally:
        memory.SEED = old


def test_gettel_integrity_flags():
    """GETTEL JT8261102: BOPP under PET, flat USD 0.75/kg vs invoice CIF, stale FX 129.39."""
    import os
    sys.path.insert(0, APP)
    from dutycalc.crosscheck import cross_check
    from dutycalc.tradecheck import sheet_integrity_flags, find_companion, HOUSE_FX
    pdf = os.path.join(GETTEL_DIR, GETTEL_PDF)
    pl = os.path.join(GETTEL_DIR, GETTEL_PL)
    assert os.path.isfile(pdf) and os.path.isfile(pl)
    assert os.path.basename(find_companion(pdf)) == GETTEL_PL
    r = cross_check(pdf)
    assert r["all_match"], "arithmetic of the filed sheet still adds up; the new flags must catch the substance"
    flags = sheet_integrity_flags(pdf, r)
    codes = {f["code"] for f in flags}
    assert "pl_hs_mismatch" in codes, flags
    assert "fob_flat_vs_invoice" in codes, flags
    assert "fx_off" in codes, flags
    assert any(f["block"] for f in flags)
    text = " ".join(f["msg"] for f in flags)
    assert "BOPP" in text and "3920" in text
    assert "0.75" in text and "57,716.33" in text
    assert "129.39" in text or "129.3899" in text
    assert "ALL MATCH" not in r["verdict"] or "check" in r["verdict"].lower()


def test_gettel_is_flagged_not_learned():
    """The learner must skip GETTEL (not report ALL MATCH / not write 3920.62 from this sheet)."""
    d, sd, ld, src, env = setup()
    # isolate: only the GETTEL duty PDF + packing list
    for fn in os.listdir(src):
        os.remove(os.path.join(src, fn))
    shutil.copy(os.path.join(GETTEL_DIR, GETTEL_PDF), src)
    shutil.copy(os.path.join(GETTEL_DIR, GETTEL_PL), src)
    r = run(env)
    last = open(os.path.join(ld, "last-run.md")).read()
    mem = json.load(open(os.path.join(sd, "hs_memory_seed.json")))
    assert "GETTEL" in last or "JT8261102" in last, last[:800]
    assert "Sheets learned: **0**" in last, last[:800]
    skipped = last.split("## Not learned")[-1] if "## Not learned" in last else ""
    assert "GETTEL" in skipped or "JT8261102" in skipped, last
    assert "BOPP" in skipped or "mismatch" in skipped.lower() or "0.75" in skipped
    assert "(ALL MATCH)" not in skipped
    # packing list is not a duty sheet; the duty PDF must not have been learned
    for v in mem.values():
        assert all("JT8261102" not in (o.get("src") or "") and "GETTEL" not in (o.get("src") or "") for o in v.get("obs", []))
    # exit 0: rates unchanged (nothing learned)
    assert r.returncode == 0, last[:800]


def test_official_desk_rates():
    """Customs Desk: 21069091 @ 0%, 21069099 @ 25%, 82021000 @ 35%, 84137000 @ 0%."""
    sys.path.insert(0, APP)
    from dutycalc.ratecheck import OfficialRates, expected_for
    from dutycalc.hscheck import INVALID_HS
    store = OfficialRates()
    assert "21069090" in INVALID_HS
    e = expected_for("21069091", store)
    assert e["duty"] == 0 and e["duty_official"]
    e = expected_for("21069099", store)
    assert abs(e["duty"] - 0.25) < 1e-9 and e["duty_official"]
    e = expected_for("21069090", store)
    assert e.get("invalid")
    e = expected_for("82021000", store)
    assert abs(e["duty"] - 0.35) < 1e-9 and e["duty_official"]
    e = expected_for("84137000", store)
    assert e["duty"] == 0 and e["duty_official"]

if __name__ == "__main__":
    for n, f in list(globals().items()):
        if n.startswith("test_"):
            f(); print("PASS", n)




