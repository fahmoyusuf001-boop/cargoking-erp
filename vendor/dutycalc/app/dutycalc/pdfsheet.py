"""Read a PDF printout of AYG's duty template back into inputs + printed results (read-only).
Text extraction: pypdf (pure Python, works on Windows) first, poppler `pdftotext -layout` if pypdf fails.
Lines that cannot be read with certainty are reported in `unreadable`, never guessed."""
import re, shutil, subprocess


def _f(s):
    return float(s.replace(",", "").replace("%", ""))


def _d(v, default):
    return default if v is None else v


def pdf_text(path):
    txt = ""
    try:
        from pypdf import PdfReader
        txt = "\n".join(p.extract_text(extraction_mode="layout") or "" for p in PdfReader(path).pages)
    except Exception:
        txt = ""
    if "KENYA IMPORT DUTY" not in txt and shutil.which("pdftotext"):
        try:
            txt = subprocess.run(["pdftotext", "-layout", path, "-"], capture_output=True, text=True, timeout=60).stdout
        except Exception:
            pass
    return txt


NUMTOK = re.compile(r"-?[\d,]+(\.\d+)?%?$")


def parse_text(t):
    if "KENYA IMPORT DUTY" not in t:
        return None

    def g(pat):
        m = re.search(pat, t)
        return _f(m.group(1)) if m else None
    mc = re.search(r"Exchange Rate \(KES/([A-Z]{3})\)", t)
    params = {"fx": g(r"Exchange Rate \(KES/[A-Z]{3}\)\s+([\d,.]+)"),
              "freight": g(r"Total Freight \([A-Z]{3}\)\s+([\d,.]+)"),
              "currency": mc.group(1) if mc else "USD",
              "vat": _d(g(r"VAT Rate\s+([\d.]+)%"), 16) / 100,
              "idf": _d(g(r"IDF/RDL Rate\s+([\d.]+)%"), 4.5) / 100,
              "global_spec": g(r"Global Spec\. Duty \(USD/tonne\)\s+([\d,.]+)") or 0,
              "mss": g(r"MSS Levy \(USD/tonne\)\s+([\d,.]+)") or 0}
    printed = {"grand_total": g(r"GRAND TOTAL PAYABLE\s+KES ([\d,.]+)"),
               "cv_kes": g(r"Total CV \(KES\)\s+KES ([\d,.]+)"),
               "cv_usd": g(r"Total CV \([A-Z]{3}\)\s+[A-Z]{3} ([\d,.]+)"),
               "duty": g(r"Total Import Duty\s+KES ([\d,.]+)"),
               "excise": g(r"Total Excise Duty\s+KES ([\d,.]+)"),
               "vat": g(r"Total VAT\s+KES ([\d,.]+)"),
               "idf": g(r"Total IDF/RDL\s+KES ([\d,.]+)"),
               "mss": g(r"Total MSS Levy\s+KES ([\d,.]+)"),
               "containers": g(r"No\. of Containers\s+([\d,.]+)"),
               "per_container": g(r"Payable per Container\s+(?:KES\s*)?([\d,.]+)")}
    lines, unreadable, notes_rows, seen_idx = [], [], [], []
    in_table = False
    for raw in t.splitlines():
        if re.search(r"\bNo\.\s+Description\b", raw):
            in_table = True
            continue
        if re.match(r"^\s*TOTALS\b", raw):
            in_table = False
            continue
        m = re.match(r"^\s+(\d+)\s{2,}(.*)$", raw)
        if not m or not in_table:
            continue
        idx = int(m.group(1))
        toks = []
        for x in raw.split():
            mm = re.fullmatch(r"(-?[\d,]*\.\d{3})(-?[\d,]*\.\d{2}%)", x)       # '0.0000.00%' = tonnes + duty %
            mg = re.fullmatch(r"(.*[A-Za-z)\].])(\d{8,10})", x)                   # 'ACCESSORIES84289000' = text + HS
            if mm:
                toks += [mm.group(1), mm.group(2)]
            elif mg:
                toks += [mg.group(1), mg.group(2)]
            else:
                toks.append(x)
        seen_idx.append(idx)
        nonzero = [x for x in toks[1:] if NUMTOK.match(x) and _f(x) != 0]
        if not any(str(x).strip().lower() in ("kg", "unit") for x in toks):
            if len(nonzero) >= 2:
                unreadable.append({"no": idx, "text": raw.strip()[:200], "why": "the kg/unit column could not be found on this row"})
            continue
        bi = max(i for i, x in enumerate(toks) if str(x).strip().lower() in ("kg", "unit"))
        after, before = toks[bi + 1:], toks[:bi]
        try:
            exc, vat, idf, mss, eipr, eipa, tot = after[-7:]
            excs, excr, imp, adv, speckes, spec, duty, tonnes, cvkes, cvusd, fr = [before[-i] for i in range(1, 12)]
            vals = dict(tonnes=_f(tonnes), cv_kes=_f(cvkes), cv_usd=_f(cvusd), freight=_f(fr),
                        duty_rate=_f(duty) / 100, spec=_f(spec), spec_kes=_f(speckes), adval=_f(adv), duty=_f(imp),
                        exc_rate=_f(excr) / 100, exc_amt=_f(excs), excise=_f(exc), vat=_f(vat), idf=_f(idf),
                        mss=_f(mss), eip_rate=_f(eipr) / 100, eip=_f(eipa), total=_f(tot))
            if len(after) != 7:
                raise ValueError
        except (ValueError, IndexError):
            if nonzero:
                unreadable.append({"no": idx, "text": raw.strip()[:200], "why": "the figures on this row could not be split into the template columns"})
            continue
        if vals["cv_usd"]:
            try:
                vals["fob"] = _f(before[-12])
            except (ValueError, IndexError):
                unreadable.append({"no": idx, "text": raw.strip()[:200], "why": "FOB could not be read"})
                continue
            head = before[1:-12]
        else:
            vals["fob"] = 0.0
            head = before[1:-11]
        nums, words, hs = [], [], ""
        for x in head:
            if not hs and re.fullmatch(r"\d{6,10}", x) and not nums:
                hs = x
            elif re.fullmatch(r"-?[\d,]+(\.\d+)?", x) and (hs or not words or nums or True):
                nums.append(_f(x))
            else:
                if nums and not hs:      # a word after figures: layout broken
                    nums = []
                words.append(x)
        T = vals["tonnes"]
        qty = gw = vol = 0.0
        uncertain = False
        if T:
            hit = [k for k, v in enumerate(nums) if abs(round(v / 1000, 3) - T) < 0.0015]
            if hit:
                k = hit[-1] if len(nums) == 2 and len(hit) == 2 else hit[0]
                gw = nums[k]
                qty = nums[k - 1] if k >= 1 else 0.0
                vol = nums[k + 1] if k + 1 < len(nums) else 0.0
            else:
                uncertain = True
        elif nums:
            qty = nums[0]
        money = any(vals[k] for k in ("cv_kes", "total", "duty", "vat"))
        if not money and not gw:
            if words or hs or nums:
                notes_rows.append({"no": idx, "text": " ".join(words + ([hs] if hs else []) + [f"{n:g}" for n in nums])})
            continue
        line = {"no": idx, "desc": " ".join(words), "hs": hs, "qty": qty, "gw": gw, "cbm": vol,
                "fob_mode": "manual", "fob": vals["fob"], "duty": vals["duty_rate"], "spec": vals["spec"],
                "exc_rate": vals["exc_rate"], "exc_amt": vals["exc_amt"], "basis": str(toks[bi]).strip().lower(),
                "eip": vals["eip_rate"], "_printed": vals}
        if uncertain:
            unreadable.append({"no": idx, "text": raw.strip()[:200],
                               "why": "Qty / GW / Vol could not be told apart with certainty (no figure matches Tonnes)"})
            line["_uncertain"] = True
        lines.append(line)
    # do the printed lines add up to the printed grand total?  (a hidden/lost row shows up here)
    s_lines = sum(l["_printed"]["total"] for l in lines)
    gap = round((printed["grand_total"] or 0) - s_lines, 2)
    if printed["grand_total"] and abs(gap) > 0.5:
        unreadable.append({"no": None, "text": "", "why": f"the rows read add up to {s_lines:,.2f} but the sheet's GRAND TOTAL is "
                           f"{printed['grand_total']:,.2f} (difference {gap:+,.2f}): at least one row is missing or could not be read"})
    if seen_idx:
        hidden = [n for n in range(1, max(seen_idx)) if n not in seen_idx]
        if hidden:
            notes_rows.append({"no": None, "text": f"Row number(s) {', '.join(map(str, hidden))} are not shown in the PDF (hidden or deleted rows)"
                               + ("; the totals still add up." if abs(gap) <= 0.5 else ".")})
    tot_fob = sum(l["fob"] for l in lines)
    if printed["cv_kes"] and (tot_fob + (params["freight"] or 0)) > 0 and not unreadable:
        params["fx_exact"] = printed["cv_kes"] / (tot_fob + (params["freight"] or 0))
        if printed.get("cv_usd"):
            params["fx_exact_alt"] = printed["cv_kes"] / printed["cv_usd"]
    return {"params": params, "printed": printed, "lines": lines, "notes_rows": notes_rows,
            "unreadable": sorted(unreadable, key=lambda u: (u["no"] is None, u["no"] or 0))}


def best_fx(d):
    """The PDF prints FX rounded to 2 decimals. Pick the exact rate that best reproduces the printed per-line CV (KES):
    total CV KES / (FOB + freight), / printed CV USD, or / the exact CV USD of the lines read."""
    from .engine import calc, DEFAULT_PARAMS
    pr, pa = d.get("printed", {}), d.get("params", {})
    cands = [pa.get(k) for k in ("fx_exact", "fx_exact_alt") if pa.get(k)]
    if not cands or not pr.get("cv_kes"):
        return
    p = dict(DEFAULT_PARAMS)
    p.update({k: v for k, v in pa.items() if k in DEFAULT_PARAMS and v is not None})
    cu = calc(p, d["lines"])["totals"]["cv_usd"]
    if cu:
        cands.append(pr["cv_kes"] / cu)

    def err(fx):
        r = calc(dict(p, fx=fx), d["lines"])
        return sum(abs(a["cv_kes"] - l["_printed"]["cv_kes"]) for a, l in zip(r["lines"], d["lines"]))
    pa["fx_exact"] = min(cands, key=err)


def parse_pdf(path):
    d = parse_text(pdf_text(path))
    if d and d.get("lines"):
        best_fx(d)
    return d
