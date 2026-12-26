"""Accuracy of the picture / PDF import against the spreadsheet (ground truth). Usage: python tools/ocr_accuracy.py"""
import os, re, sys, time
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from dutycalc.loose import parse_packing_list

FIX = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "tests", "fixtures", "loose")
O = os.path.join(FIX, "ocr")
CRUSH = [{"desc": "items1 cone crusher", "units": 1, "gw": 53000, "cbm": 283.085, "l": 19.2, "w": 3.8, "h": 3.88},
         {"desc": "items2 jaw crusher", "units": 1, "gw": 42000, "cbm": 208.494, "l": 16.2, "w": 3.3, "h": 3.9},
         {"desc": "items3 vibrating screen", "units": 1, "gw": 29000, "cbm": 219.336, "l": 14.8, "w": 3.9, "h": 3.8}]
CASES = [("client-crushers-packing-list.jpg", None, "real client screenshot"),
         ("crushers-photo.jpg", None, "client list, phone-photo version"),
         ("sample-screenshot.png", "sample-loose-packing-list.xlsx", "synthetic list, screenshot"),
         ("sample-photo.jpg", "sample-loose-packing-list.xlsx", "synthetic list, phone photo"),
         ("sample-text.pdf", "sample-loose-packing-list.xlsx", "synthetic list, text PDF"),
         ("sample-scanned.pdf", "sample-loose-packing-list.xlsx", "synthetic list, scanned PDF (photo)"),
         ("elong-screenshot.png", "ELONG-LOOSE-CARGO-HHD20261120.xls", "ELONG real list, screenshot (CN+EN)"),
         ("elong-photo.jpg", "ELONG-LOOSE-CARGO-HHD20261120.xls", "ELONG real list, phone photo"),
         ("heldout-crushers-photo2.jpg", None, "HELD-OUT crushers photo (-8°, blurrier)"),
         ("heldout-sample-photo2.jpg", "sample-loose-packing-list.xlsx", "HELD-OUT synthetic photo (-7°, q45)"),
         ("heldout-elong-photo2.jpg", "ELONG-LOOSE-CARGO-HHD20261120.xls", "HELD-OUT ELONG photo (6.5°, q50)")]
NUM = ("units", "gw", "cbm", "l", "w", "h")


def norm(s):
    return re.sub(r"[^a-z0-9\u4e00-\u9fff]", "", (s or "").lower())


def eq(a, b):
    if a is None and b is None: return True
    if a is None or b is None: return False
    return abs(float(a) - float(b)) <= max(0.0015, 0.001 * abs(float(b)))


def score(img, truth):
    t0 = time.time(); r = parse_packing_list(os.path.join(O, img)); dt = time.time() - t0
    got = r["lines"]
    tot = ok = silent = flagged = flag_ok = 0
    for i, t in enumerate(truth):
        g = got[i] if i < len(got) else {}
        chk = set(g.get("check") or [])
        for f in ("desc",) + NUM:
            tv = t.get(f)
            if f == "units" and tv is None: tv = 1
            if f != "desc" and tv is None and g.get(f) is None:
                continue
            tot += 1
            # descriptions: the first 20 letters must match (screenshots cut long text at the cell edge, as Excel does)
            good = (norm(g.get("desc"))[:20] == norm(tv)[:20]) if f == "desc" else eq(g.get(f), tv)
            ok += good
            if f in chk: flagged += 1; flag_ok += good
            if not good and f not in chk: silent += 1
    return dict(rows=f"{len(got)}/{len(truth)}", cells=f"{ok}/{tot}", pct=100.0 * ok / max(tot, 1), silent=silent, flagged=flagged,
                flag_ok=flag_ok, secs=dt, gw=sum(l.get("gw") or 0 for l in got), src=r.get("source"))


def main():
    print(f"{'file':38} {'what':38} {'rows':>6} {'cells right':>12} {'%':>6} {'wrong & NOT flagged':>20} {'flagged':>8} {'s':>5}")
    out = []
    for img, gt, what in CASES:
        truth = CRUSH if gt is None else parse_packing_list(os.path.join(FIX, gt))["lines"]
        s = score(img, truth); out.append((img, what, s))
        print(f"{img:38} {what:38} {s['rows']:>6} {s['cells']:>12} {s['pct']:6.1f} {s['silent']:>20} {s['flagged']:>8} {s['secs']:5.1f}")
    return out


if __name__ == "__main__":
    main()
