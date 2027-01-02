"""Specific excise uses weight by default and quantity when the basis is UNIT."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from dutycalc.engine import calc

P = {"fx": 130, "freight": 3000, "vat": 0.16, "idf": 0.045, "global_spec": 0, "mss": 1.5}
GLASS = {"desc": "GLASS", "hs": "70052900", "qty": 200, "gw": 5000, "fob": 1000, "duty": 0.25, "exc_amt": 500, "exc_rate": 0}


def test_default_weight_basis_multiplies_specific_excise_by_kg():
    blank = calc(P, [dict(GLASS)])["lines"][0]
    kg = calc(P, [dict(GLASS, basis="kg")])["lines"][0]
    assert blank["excise"] == 500 * 5000
    assert kg["excise"] == blank["excise"]


def test_unit_basis_multiplies_glass_excise_by_quantity():
    unit = calc(P, [dict(GLASS, basis="UNIT")])["lines"][0]
    lower = calc(P, [dict(GLASS, basis="unit")])["lines"][0]
    heavier = calc(P, [dict(GLASS, basis="UNIT", gw=9000)])["lines"][0]
    assert unit["excise"] == 500 * 200
    assert lower["excise"] == 100000
    assert heavier["excise"] == 100000
    assert unit["excise"] != 500 * 5000


def test_unit_specific_excise_wins_when_higher_than_ad_valorem():
    line = calc(P, [dict(GLASS, basis="UNIT", exc_rate=0.05)])["lines"][0]
    specific = 500 * 200
    ad_valorem = 0.05 * (line["cv_kes"] + line["duty"])
    assert specific > ad_valorem
    assert line["excise"] == specific


def test_unit_ad_valorem_excise_wins_when_higher_than_quantity_excise():
    line = calc(P, [dict(GLASS, basis="UNIT", exc_rate=0.35)])["lines"][0]
    specific = 500 * 200
    ad_valorem = 0.35 * (line["cv_kes"] + line["duty"])
    assert ad_valorem > specific
    assert abs(line["excise"] - ad_valorem) < 1e-6
    assert abs(line["vat"] - 0.16 * (line["cv_kes"] + line["duty"] + line["excise"])) < 1e-6
    assert abs(line["total"] - (line["duty"] + line["excise"] + line["vat"] + line["idf"] + line["mss"] + line["eip"])) < 1e-6


def test_unit_excise_flows_into_vat_and_total_payable():
    unit = calc(P, [dict(GLASS, basis="UNIT")])["lines"][0]
    weight = calc(P, [dict(GLASS, basis="kg")])["lines"][0]
    assert abs(unit["vat"] - 0.16 * (unit["cv_kes"] + unit["duty"] + unit["excise"])) < 1e-6
    assert abs(unit["total"] - (unit["duty"] + unit["excise"] + unit["vat"] + unit["idf"] + unit["mss"] + unit["eip"])) < 1e-6
    assert unit["vat"] > calc(P, [dict(GLASS, basis="UNIT", exc_amt=0)])["lines"][0]["vat"]
    assert unit["total"] < weight["total"]


if __name__ == "__main__":
    for n, f in list(globals().items()):
        if n.startswith("test_"):
            f(); print("PASS", n)
