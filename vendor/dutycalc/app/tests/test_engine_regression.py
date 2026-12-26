"""Engine regression tests for the 29 Nov 2026 bug report (freight share 0, duty edit not applied)."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from dutycalc.engine import calc

P = {"fx": 129.39, "freight": 3000, "vat": 0.16, "idf": 0.045, "global_spec": 0, "mss": 1.5}
LINES = [{"desc": "PIPE THREADING MACHINE", "hs": "84597000", "gw": 2602, "fob_mode": "invoice", "fob": 1400, "duty": 0},
         {"desc": "GRINDING WHEEL", "hs": "68042200", "gw": 1000, "fob_mode": "invoice", "fob": 250, "duty": 0.25},
         {"desc": "OTHER", "hs": "73089099", "gw": 24144, "fob_mode": "invoice", "fob": 15678.8, "duty": 0.35, "spec": 350}]


def test_freight_shared_by_gw():
    r = calc(P, LINES)
    tot_gw = sum(l["gw"] for l in LINES)
    assert abs(sum(x["freight"] for x in r["lines"]) - 3000) < 1e-6
    for l, x in zip(LINES, r["lines"]):
        assert abs(x["freight"] - l["gw"] / tot_gw * 3000) < 1e-9
        assert abs(x["cv_usd"] - (l["fob"] + x["freight"])) < 1e-9


def test_duty_0_to_35_updates_import_duty():
    before = calc(P, LINES)["lines"][0]
    lines = [dict(LINES[0], duty=0.35)] + LINES[1:]
    after = calc(P, lines)["lines"][0]
    assert before["adval"] == 0 and before["duty"] == 0
    assert abs(after["adval"] - 0.35 * after["cv_kes"]) < 1e-6 and after["duty"] == max(after["spec_kes"], after["adval"]) > 0


def test_string_inputs_with_commas():
    r = calc({**P, "freight": "3,000"}, [dict(LINES[0], gw="2,602", fob="1,400")])
    assert abs(r["lines"][0]["freight"] - 3000) < 1e-9 and abs(r["lines"][0]["cv_usd"] - 4400) < 1e-9


if __name__ == "__main__":
    for n, f in list(globals().items()):
        if n.startswith("test_"):
            f(); print("PASS", n)
