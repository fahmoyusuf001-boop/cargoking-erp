"""Tests for the HS/description checks (AYG's glass cups / 9403 example + 3 other mismatches)."""
import os, sys, tempfile
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from dutycalc.memory import Store
from dutycalc.checks import run_checks

store = Store(tempfile.mkdtemp())

def codes(line, **job):
    job = {"lines": [line], **job}
    return run_checks(job, store)

def base(**kw):
    l = {"desc": "", "hs": "", "qty": 10, "gw": 1000, "fob_mode": "manual", "fob": 1000, "duty": 0.25, "spec": 0,
         "exc_rate": 0, "exc_amt": 0, "basis": "kg", "eip": 0}
    l.update(kw); return l

def find(cs, code):
    return [c for c in cs if c["code"] == code]

def test_glass_cups_9403():
    cs = find(codes(base(desc="Glass cups", hs="94032000", duty=0.35)), "hs_desc")
    assert cs, "glass cups under 9403 must be flagged"
    m = cs[0]["msg"]
    assert "9403" in m and "furniture" in m.lower() and "7013" in m, m
    assert cs[0]["apply"]["hs"].startswith("7013")

def test_solar_panel_under_inverter_code():
    cs = find(codes(base(desc="SOLAR PANEL 550W", hs="85044000", duty=0)), "hs_desc")
    assert cs and cs[0]["apply"]["hs"].startswith("8541"), cs

def test_office_chair_under_glassware():
    cs = find(codes(base(desc="OFFICE CHAIRS", hs="70133700")), "hs_desc")
    assert cs and cs[0]["apply"]["hs"].startswith("94"), cs

def test_steel_coil_under_plastics():
    cs = find(codes(base(desc="STEEL COIL", hs="39269090")), "hs_desc")
    assert cs and cs[0]["apply"]["hs"][:2] in ("72", "73"), cs

def test_correct_lines_not_flagged():
    for d, h in [("STEEL ROLL", "72123000"), ("GLASS", "70052900"), ("DISTRIBUTION CABINET", "85371000"),
                 ("SOLAR MODULE", "85414300"), ("ANGLE STEEL", "72169900")]:
        assert not find(codes(base(desc=d, hs=h)), "hs_desc"), (d, h)

def test_short_and_invalid_codes():
    assert find(codes(base(desc="PUMP", hs="8413")), "hs_format")[0]["level"] == "error"
    assert find(codes(base(desc="PUMP", hs="8413.70")), "hs_format")[0]["level"] == "error"
    assert find(codes(base(desc="PUMP", hs="7700000")), "hs_format")

def test_stone_spec_2():
    assert find(codes(base(desc="STONE", hs="68029300", duty=0.35, spec=2)), "spec_low")

def test_weight_change_after_merge():
    job = {"lines": [base(desc="STEEL ROLL", hs="72123000", gw=8000)], "pl_total_gw": 8452}
    assert find(run_checks(job, store), "gw_total")

def test_duty_vs_cet():
    cs = find(codes(base(desc="STEEL PLATE", hs="72085400", duty=0.35)), "duty_vs_cet")
    assert cs and cs[0]["apply"]["duty"] == 0.10

def test_bopp_not_mapped_to_pet():
    """BOPP / OPP / polypropylene film must go to 3920.20.10, never PET 3920.62."""
    from dutycalc.hscheck import check_description, guess_from_desc
    for desc in ("BOPP CLEAR FILM", "BOPP film 35 micron", "OPP FILM", "polypropylene film", "PP FILM"):
        hit = check_description(desc, "39206210")
        assert hit and hit[0] == "warn", (desc, hit)
        assert "39202010" in (hit[2] or "") or "3920.20" in (hit[1] or "") or "BOPP" in (hit[1] or ""), hit
        label, sugg = guess_from_desc(desc)
        assert "BOPP" in label or "polypropylene" in label
        assert str(sugg).startswith("392020")
    # unprinted BOPP under the right heading is fine
    assert check_description("BOPP CLEAR FILM", "39202010") is None
    # PET film under 3920.62 is fine; printed PET under unprinted is not required here
    assert check_description("PET FILM", "39206210") is None
    # printed BOPP should prefer 3920.20.90
    hit = check_description("PRINTED BOPP FILM", "39202010")
    assert hit and "39202090" in (hit[2] or "")


def test_21069090_invalid_and_supplements():
    from dutycalc.hscheck import check_hs_format, check_description
    f = check_hs_format("21069090")
    assert f and f[0] == "error" and "21069091" in f[1] and "21069099" in f[1]
    hit = check_description("ETERNAL SPIRULINA", "21069090")
    assert hit and hit[0] in ("warn", "error")
    # after format error, description also points at 21069091
    hit2 = check_description("ETERNAL GLUCOSAMINE CHONDROITIN & CALCIUM", "21069090")
    assert hit2
    assert check_description("ETERNAL SPIRULINA", "21069091") is None


def test_find_by_desc_does_not_offer_pet_for_bopp():
    from dutycalc.memory import Store
    d = tempfile.mkdtemp()
    st = Store(d)
    st.mem["39206210"] = {"obs": [{"desc": "PET FILM", "duty": 0.1, "spec": 0, "exc_rate": 0, "exc_amt": 0, "basis": "kg"}]}
    st.mem["39202010"] = {"obs": [{"desc": "BOPP CLEAR FILM", "duty": 0.1, "spec": 0, "exc_rate": 0, "exc_amt": 0, "basis": "kg"}]}
    assert st.find_by_desc("BOPP CLEAR FILM") == "39202010"
    assert st.find_by_desc("polypropylene film") == "39202010"

if __name__ == "__main__":
    fails = 0
    for k, f in list(globals().items()):
        if k.startswith("test_"):
            try:
                f(); print("PASS", k)
            except AssertionError as e:
                fails += 1; print("FAIL", k, e)
    sys.exit(1 if fails else 0)


