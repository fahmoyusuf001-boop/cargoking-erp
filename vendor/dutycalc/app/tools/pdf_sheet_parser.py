"""Parse a duty-template PDF (exported from AYG's template) back into inputs + printed totals.
Used for validation and for seeding the HS rate memory. Needs `pdftotext` (poppler)."""
import re, subprocess

def _f(s):
    s = s.replace(",", "").replace("%", "")
    return float(s)

def _d(v, default):
    return default if v is None else v

def parse_pdf(path):
    t = subprocess.run(["pdftotext", "-layout", path, "-"], capture_output=True, text=True).stdout
    if "KENYA IMPORT DUTY" not in t:
        return None
    def g(pat):
        m = re.search(pat, t)
        return _f(m.group(1)) if m else None
    params = {"fx": g(r"Exchange Rate \(KES/USD\)\s+([\d,.]+)"),
              "freight": g(r"Total Freight \(USD\)\s+([\d,.]+)"),
              "vat": _d(g(r"VAT Rate\s+([\d.]+)%"), 16) / 100,
              "idf": _d(g(r"IDF/RDL Rate\s+([\d.]+)%"), 4.5) / 100,
              "global_spec": g(r"Global Spec\. Duty \(USD/tonne\)\s+([\d,.]+)") or 0,
              "mss": g(r"MSS Levy \(USD/tonne\)\s+([\d,.]+)") or 0}
    printed = {"grand_total": g(r"GRAND TOTAL PAYABLE\s+KES ([\d,.]+)"),
               "cv_kes": g(r"Total CV \(KES\)\s+KES ([\d,.]+)"),
               "cv_usd": g(r"Total CV \(USD\)\s+USD ([\d,.]+)"),
               "duty": g(r"Total Import Duty\s+KES ([\d,.]+)"),
               "excise": g(r"Total Excise Duty\s+KES ([\d,.]+)"),
               "vat": g(r"Total VAT\s+KES ([\d,.]+)"),
               "idf": g(r"Total IDF/RDL\s+KES ([\d,.]+)"),
               "mss": g(r"Total MSS Levy\s+KES ([\d,.]+)")}
    lines = []
    for raw in t.splitlines():
        m = re.match(r"^\s+(\d+)\s{2,}(.*)$", raw)
        if not m or not re.search(r"\s(kg|unit)\s", raw, re.I):
            continue
        toks = raw.split()
        bi = max(i for i, x in enumerate(toks) if x.lower() in ("kg", "unit"))
        after, before = toks[bi + 1:], toks[:bi]
        if len(after) < 7 or len(before) < 14:
            continue
        try:
            exc, vat, idf, mss, eipr, eipa, tot = after[-7:]
            excs, excr, imp, adv, speckes, spec, duty, tonnes, cvkes, cvusd, fr, fob = [before[-i] for i in range(1, 13)]
            vals = dict(tonnes=_f(tonnes), cv_kes=_f(cvkes), cv_usd=_f(cvusd), fob=_f(fob), duty=_f(duty) / 100,
                        spec=_f(spec), exc_rate=_f(excr) / 100, exc_amt=_f(excs), eip=_f(eipr) / 100,
                        total=_f(tot), excise=_f(exc))
        except (ValueError, IndexError):
            continue
        head = before[1:-12]   # description, HS, qty, gw, vol
        nums, words, hs = [], [], ""
        for x in head:
            if not hs and re.fullmatch(r"\d{4,10}", x) and not nums and len(x) >= 6:
                hs = x; continue
            if hs and re.fullmatch(r"[\d,]+(\.\d+)?", x):
                nums.append(_f(x))
            elif not hs:
                words.append(x)
        T = vals["tonnes"]
        qty = gw = vol = 0.0
        if len(nums) >= 3:
            qty, gw, vol = nums[-3:]
        elif len(nums) == 2:
            if abs(round(nums[1] / 1000, 3) - T) < 0.0015:
                qty, gw = nums
            else:
                gw, vol = nums
        elif len(nums) == 1:
            gw = nums[0]
        if vals["cv_kes"] == 0 and vals["total"] == 0 and gw == 0:
            continue
        lines.append({"desc": " ".join(words), "hs": hs, "qty": qty, "gw": gw, "cbm": vol,
                      "fob_mode": "manual", "fob": vals["fob"], "duty": vals["duty"], "spec": vals["spec"],
                      "exc_rate": vals["exc_rate"], "exc_amt": vals["exc_amt"], "basis": toks[bi],
                      "eip": vals["eip"], "_printed": vals})
    # exact FX: stored rate may have more decimals than printed (e.g. 129.38999)
    tot_fob = sum(l["fob"] for l in lines)
    if printed["cv_kes"] and (tot_fob + (params["freight"] or 0)) > 0:
        params["fx_exact"] = printed["cv_kes"] / (tot_fob + params["freight"])
    return {"params": params, "printed": printed, "lines": lines}
