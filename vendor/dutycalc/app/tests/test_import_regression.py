"""Packing-list import regression tests (run: python tests/test_import_regression.py)."""
import glob, os, sys
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
from dutycalc.plimport import import_packing_list
S = "/workspace/duty-calculator/samples/packing-lists/"


def _one(pat):
    return glob.glob(S + pat)[0]


def test_honghui_ayg_single_title_row_followed_by_item():
    """29 Nov 2026 (v1.0.2): titles in row 9, first item directly in row 10 -> was read as a 2-row title, 0 lines."""
    r = import_packing_list(os.path.join(HERE, "fixtures", "HONGHUI-QHHQ031-ayg.xlsx"))
    c = r["chosen"]
    assert c["header_row"] == 8 and not c["two_row"]
    assert [i["desc"] for i in c["items"]] == ["STEEL  ROLL", "FILTER ELEMENTS", "NON WOVEN FOR FILTER ELEMENTS",
                                              "PACKAGING MATERIAL", "EQUIPMENT ACCESSORIES", "STEEL PLATE"]
    assert [i["hs"] for i in c["items"]] == ["72123000", "84213100", "56031400", "48191000", "84229000", "72085400"]
    assert r["totals"]["gw"] == 51012 and r["totals"]["amount"] == 28685


def test_honghui_fix_columns_fallback_even_if_two_row_ticked():
    ov = {"row": 8, "two_row": True, "columns": {"desc_en": 2, "hs": 1, "gw": 4, "amount": 5}}
    r = import_packing_list(os.path.join(HERE, "fixtures", "HONGHUI-QHHQ031-ayg.xlsx"), sheet="Sheet1", override=ov)
    assert r["chosen"]["n_items"] == 6 and r["totals"]["gw"] == 51012


def test_known_totals_unchanged():
    assert import_packing_list(_one("HONGHUI-2X40HQ-QHHQ031.xls"))["totals"]["gw"] == 52028
    assert import_packing_list(_one("*SHENGDA-HDMUTAOF94084400*"))["totals"]["gw"] == 85420
    assert abs(import_packing_list(_one("*GETTEL*"))["totals"]["amount"] - 57716.33) < 0.01


def test_vanga_invoice_amount_not_duplicated():
    """Invoice says Wood Formwork total 0, Equipment 38,952 (sheet total 38,952)."""
    assert import_packing_list(_one("*VANGA*"))["totals"]["amount"] == 38952


if __name__ == "__main__":
    for n, f in list(globals().items()):
        if n.startswith("test_"):
            f(); print("PASS", n)
