"""Cross-check a finished duty sheet (AYG's Excel template .xlsx/.xls, or its PDF printout) against the engine.
STRICTLY READ-ONLY: nothing on the uploaded sheet is changed; findings and suggestions are text only."""
import os, re
from .engine import calc, num, DEFAULT_PARAMS

TOL = 0.50            # KES/USD rounding tolerance
TOL_T = 0.00051       # tonnes (shown to 3 decimals; 531.5 kg prints 0.532)
COLS = [("freight", "H", "Freight share (USD)"), ("cv_usd", "I", "CV (USD)"), ("cv_kes", "J", "CV (KES)"),
        ("tonnes", "K", "Tonnes"), ("spec_kes", "N", "Spec duty (KES)"), ("adval", "O", "Ad valorem (KES)"),
        ("duty", "P", "Import duty (KES)"), ("excise", "T", "Excise duty (KES)"), ("vat", "U", "VAT (KES)"),
        ("idf", "V", "IDF/RDL (KES)"), ("mss", "W", "MSS levy (KES)"), ("eip", "Y", "EIP amount (KES)"),
        ("total", "Z", "Total taxes (KES)")]
SUMMARY = [("cv_usd", "B41", "Total CV (USD)"), ("cv_kes", "B42", "Total CV (KES)"), ("duty", "B43", "Total Import Duty"),
           ("excise", "B44", "Total Excise Duty"), ("vat", "B45", "Total VAT"), ("idf", "B46", "Total IDF/RDL"),
           ("mss", "B47", "Total MSS Levy"), ("total", "B48", "GRAND TOTAL PAYABLE")]
INPUT_KEYS = ["desc", "hs", "qty", "gw", "cbm", "fob", "duty", "spec", "exc_rate", "exc_amt", "basis", "eip"]

# ------------------------------------------------------------------ Excel reading
HDR = [("no", r"^no\.?$"), ("desc", r"description"), ("hs", r"hs\s*code"), ("qty", r"^qty"), ("gw", r"^gw|gross"),
       ("cbm", r"^vol|cbm"), ("fob", r"^fob"), ("ins", r"insurance"), ("freight", r"freight"), ("cv_usd", r"cv\s*\(usd"),
       ("cv_kes", r"cv\s*\(kes"), ("tonnes", r"tonnes"), ("duty_rate", r"duty\s*rate"), ("spec", r"spec\.?\s*duty\s*usd"),
       ("spec_kes", r"spec\.?\s*duty\s*\(kes"), ("adval", r"ad\s*valorem"), ("duty", r"import\s*duty"),
       ("exc_rate", r"excise\s*rate"), ("exc_amt", r"excise\s*spec"), ("basis", r"basis"), ("excise", r"excise\s*duty"),
       ("vat", r"^vat"), ("idf", r"idf"), ("mss", r"mss"), ("eip", r"eip\s*levy\s*amount"), ("eip_rate", r"eip\s*levy"),
       ("total", r"total\s*taxes")]
PARAMS = [("fx", r"exchange\s*rate"), ("freight", r"freight"), ("vat", r"vat\s*rate"), ("idf", r"idf"),
          ("global_spec", r"global\s*spec"), ("mss", r"mss"), ("insurance", r"^(?!.*freight).*insurance")]


_TPL = {}


def _norm_formula(f, row):
    """Make a formula comparable across rows: refs to its own row -> #, absolute range ends -> N (rows may be inserted)."""
    f = re.sub(r"\s+", "", str(f)).upper()
    f = re.sub(r"(?<![A-Z$])([A-Z]{1,3})(\d+)(?!\d)", lambda m: m.group(1) + ("#" if int(m.group(2)) == row else m.group(2)), f)
    f = re.sub(r"\$([C-Z])\$\d+", r"$\1$N", f)
    return f


def template_formulas():
    """Formulas of the official template's first item row (row 13), by column letter."""
    if not _TPL:
        from openpyxl import load_workbook
        from .template import TEMPLATE
        ws = load_workbook(TEMPLATE)["Duty Calculator"]
        for c in range(1, 27):
            v = ws.cell(13, c).value
            if isinstance(v, str) and v.startswith("="):
                _TPL[_letter(c - 1)] = (v, _norm_formula(v, 13))
    return _TPL


def _letter(c):
    s = ""
    c += 1
    while c:
        c, r = divmod(c - 1, 26)
        s = chr(65 + r) + s
    return s


def _grid_xlsx(path):
    from openpyxl import load_workbook
    wf = load_workbook(path, data_only=False)
    wv = load_workbook(path, data_only=True)
    name = next((n for n in wf.sheetnames if "duty" in n.lower()), None) or _find_sheet(wf)
    f, v = wf[name], wv[name]
    R, C = f.max_row, min(f.max_column, 40)
    vals = [[v.cell(r, c).value for c in range(1, C + 1)] for r in range(1, R + 1)]
    forms = [[isinstance(f.cell(r, c).value, str) and str(f.cell(r, c).value).startswith("=") for c in range(1, C + 1)]
             for r in range(1, R + 1)]
    raw = [[f.cell(r, c).value for c in range(1, C + 1)] for r in range(1, R + 1)]
    has_cache = any(vals[r][c] is not None for r in range(R) for c in range(C) if forms[r][c])
    return name, vals, forms, raw, has_cache


def _find_sheet(wb):
    for ws in wb.worksheets:
        for row in ws.iter_rows(min_row=1, max_row=20, values_only=True):
            if any(isinstance(x, str) and "hs code" in x.lower() for x in row):
                return ws.title
    return wb.sheetnames[0]


def _grid_xls(path):
    import xlrd
    bk = xlrd.open_workbook(path)
    sh = next((s for s in bk.sheets() if "duty" in s.name.lower()), bk.sheet_by_index(0))
    vals = [[(sh.cell_value(r, c) if sh.cell_type(r, c) not in (0, 6) else None) for c in range(min(sh.ncols, 40))]
            for r in range(sh.nrows)]
    return sh.name, vals, None, None, True


def _s(x):
    return re.sub(r"\s+", " ", str(x or "")).strip().lower()


def read_excel(path):
    ext = os.path.splitext(path)[1].lower()
    name, vals, forms, raw, has_cache = _grid_xlsx(path) if ext in (".xlsx", ".xlsm") else _grid_xls(path)
    notes = []
    if not has_cache:
        notes.append("This file has no saved results (it was not opened and saved in Excel), so only the inputs can be read. "
                     "Open it in Excel, press Save, and upload again, or upload the PDF.")
    # header row
    hr = None
    for r in range(min(len(vals), 40)):
        texts = [_s(x) for x in vals[r]]
        if any("description" in t for t in texts) and any("hs code" in t for t in texts):
            hr = r
            break
    if hr is None:
        return None
    cols = {}
    for c, x in enumerate(vals[hr]):
        t = _s(x)
        for key, pat in HDR:
            if key not in cols and t and re.search(pat, t):
                cols[key] = c
                break
    # parameters (labels in column A, values in B) above the table
    params, pcells = {}, {}
    for r in range(hr):
        lab = _s(vals[r][0]) if vals[r] else ""
        for key, pat in PARAMS:
            if (key not in params and lab and len(lab) < 60 and re.search(pat, lab) and len(vals[r]) > 1
                    and isinstance(vals[r][1], (int, float)) and not isinstance(vals[r][1], bool)):
                params[key] = num(vals[r][1])
                pcells[key] = f"B{r + 1}"
                break
    currency = "USD"
    for r in range(hr):
        lab = _s(vals[r][0]) if vals[r] else ""
        mcur = re.search(r"exchange\s*rate.*kes\s*/\s*([a-z]{3})", lab or "")
        if mcur:
            currency = mcur.group(1).upper()
            break
    if params.get("insurance"):
        notes.append("This sheet has an insurance setting; the Duty Calculator template has no insurance (CIF = FOB + freight), "
                     "so CV figures will differ.")
    # shipment details block (added by the Duty Calculator) if present
    header = {}
    labmap = {"consignee": "consignee", "bl no.": "bl", "container(s)": "containers", "invoice no.": "invoice",
              "date": "date", "supplier / ref": "supplier"}
    for r in range(hr):
        for c, x in enumerate(vals[r][:-1]):
            k = labmap.get(_s(x))
            if k and vals[r][c + 1] not in (None, ""):
                header[k] = str(vals[r][c + 1])
    # container size written in the title rows (e.g. "4 × 20FT") when there is no Container(s) cell
    from .containers import parse as _cparse
    title_hint = ""
    for r in range(hr):
        for x in vals[r]:
            if isinstance(x, str) and len(x) < 400 and _cparse(x) and re.search(r"\d\s*[x×*]\s*(20|40|45)", x, re.I):
                title_hint = title_hint or x
    # items until TOTALS
    lines, tot_row = [], None
    for r in range(hr + 1, len(vals)):
        a = _s(vals[r][0]) if vals[r] else ""
        if a.startswith("totals"):
            tot_row = r
            break
        row = vals[r]
        g = lambda k: row[cols[k]] if k in cols and cols[k] < len(row) else None
        if not any(num(g(k)) for k in ("gw", "fob", "qty")) and not _s(g("desc")) and not _s(g("hs")) and not num(g("total")):
            continue
        hs = g("hs")
        if isinstance(hs, float) and hs.is_integer():
            hs = int(hs)
        line = {"no": r - hr, "row": r + 1, "desc": str(g("desc") or "").strip(), "hs": re.sub(r"\D", "", str(hs or "")),
                "qty": num(g("qty")), "gw": num(g("gw")), "cbm": num(g("cbm")), "fob_mode": "manual", "fob": num(g("fob")),
                "duty": num(g("duty_rate")), "spec": num(g("spec")), "exc_rate": num(g("exc_rate")),
                "exc_amt": num(g("exc_amt")), "basis": str(g("basis") or "kg").strip() or "kg", "eip": num(g("eip_rate"))}
        pr, typed, changed = {}, {}, {}
        for key, letter, _ in COLS:
            if key in cols:
                c = cols[key]
                pr[key] = num(row[c]) if c < len(row) else 0.0
                if forms is not None and c < len(forms[r]) and not forms[r][c]:
                    typed[key] = {"cell": f"{_letter(c)}{r + 1}", "value": raw[r][c]}
                elif forms is not None and c < len(forms[r]):
                    tpl = template_formulas().get(letter)
                    if tpl and _norm_formula(raw[r][c], r + 1) != tpl[1]:
                        changed[key] = {"cell": f"{_letter(c)}{r + 1}", "formula": str(raw[r][c]),
                                        "template": re.sub(r"(?<![A-Z$])([A-Z]{1,3})13(?!\d)", lambda m: f"{m.group(1)}{r + 1}", tpl[0])}
        if has_cache:
            line["_printed"] = pr
        if typed:
            line["_typed"] = typed
        if changed:
            line["_changed"] = changed
        if forms is not None and "fob" in cols and forms[r][cols["fob"]]:
            line["_fob_formula"] = str(raw[r][cols["fob"]])
        if not num(line["gw"]) and not line["fob"] and not any(pr.values()):
            continue
        lines.append(line)
    printed = {}
    if tot_row is not None and has_cache:
        printed["totals_row"] = {key: num(vals[tot_row][cols[key]]) for key, _, _ in COLS if key in cols}
        printed["totals_row_cell"] = tot_row + 1
    # summary block: labels anywhere in col A below totals, value in col B; containers in C/D
    for r in range((tot_row or hr) + 1, min(len(vals), (tot_row or hr) + 30)):
        row = vals[r]
        lab = _s(row[0]) if row else ""
        for key, cell, label in SUMMARY:
            if lab == label.lower() and has_cache:
                printed[key] = num(row[1])
                printed[key + "_cell"] = f"B{r + 1}"
        for c in range(len(row) - 1):
            t = _s(row[c])
            if t == "no. of containers":
                printed["containers"] = num(row[c + 1])
            if t == "payable per container" and has_cache:
                printed["per_container"] = num(row[c + 1])
    if "total" in printed:
        printed["grand_total"] = printed["total"]
    p = dict(DEFAULT_PARAMS)
    p.update({k: v for k, v in params.items() if k in DEFAULT_PARAMS})
    if "containers" in printed and printed["containers"]:
        header["container_count"] = printed["containers"]
    typed_other = []
    if forms is not None and tot_row is not None:
        for key, _, label in COLS:
            if key in cols and not forms[tot_row][cols[key]] and vals[tot_row][cols[key]] not in (None, ""):
                typed_other.append(f"{_letter(cols[key])}{tot_row + 1} ({label} total)")
        for key, _, label in SUMMARY:
            cell = printed.get(key + "_cell")
            if cell:
                r = int(cell[1:]) - 1
                if not forms[r][1]:
                    typed_other.append(f"{cell} ({label})")
    return {"source": ext.lstrip("."), "sheet": name, "params": p, "param_cells": pcells, "header": header, "lines": lines,
            "currency": currency,
            "printed": printed, "notes": notes, "unreadable": [], "notes_rows": [], "typed_other": typed_other,
            "formulas_known": forms is not None, "has_results": has_cache, "title_hint": title_hint}


def read_pdf(path):
    from .pdfsheet import parse_pdf
    d = parse_pdf(path)
    if not d:
        return None
    notes = []
    p = dict(DEFAULT_PARAMS)
    p.update({k: v for k, v in d["params"].items() if k in DEFAULT_PARAMS and v is not None})
    if d["params"].get("fx_exact") and abs(d["params"]["fx_exact"] - p["fx"]) > 1e-9:
        notes.append(f"The PDF shows the exchange rate rounded ({p['fx']:.2f}); the exact rate used by the sheet "
                     f"({d['params']['fx_exact']:.6f}) was worked out from its printed totals (Total CV KES ÷ CV USD).")
        p["fx"] = d["params"]["fx_exact"]
    header = {}
    if d["printed"].get("containers"):
        header["container_count"] = d["printed"]["containers"]
    return {"source": "pdf", "sheet": "PDF", "params": p, "param_cells": {}, "header": header, "lines": d["lines"],
            "currency": d["params"].get("currency") or "USD",
            "printed": d["printed"], "notes": notes, "unreadable": d["unreadable"], "notes_rows": d.get("notes_rows", []),
            "typed_other": [], "formulas_known": False, "has_results": True}


def read_sheet(path):
    ext = os.path.splitext(path)[1].lower()
    if ext == ".pdf":
        return read_pdf(path)
    if ext in (".xlsx", ".xlsm", ".xls"):
        return read_excel(path)
    raise ValueError("Upload the duty sheet as .xlsx, .xls or .pdf")


# ------------------------------------------------------------------ comparison
def _close(key, a, b):
    return abs(a - b) <= (TOL_T if key == "tonnes" else TOL)


def _fmt(v, key=None):
    return f"{v:,.3f}" if key == "tonnes" else f"{v:,.2f}"


SOLAR = re.compile(r"solar|photovoltaic|\bpv\b|inverter|batter", re.I)


def _line_reason(src, sheet, l, app, diffs, whole_vat0_ok):
    """Plain-language likely reason for a line's differences (first cause first)."""
    keys = [d["key"] for d in diffs]
    typed = l.get("_typed", {})
    pr = l.get("_printed", {})
    first = keys[0]
    ch = l.get("_changed", {})
    ck = [k for k in keys if k in ch]
    if ck:
        k = ck[0]
        label = dict((c[0], c[2]) for c in COLS)[k]
        return (f"The formula in {ch[k]['cell']} ({label}) was changed from the template: it reads {ch[k]['formula']} "
                f"but the template has {ch[k]['template']} (sheet shows {_fmt(pr.get(k, 0), k)}, the template gives {_fmt(app[k], k)})"
                + ("; the other differences on this line follow from it." if len(keys) > 1 else "."))
    tk = [k for k in keys if k in typed]
    if tk:
        k = tk[0]
        label = dict((c[0], c[2]) for c in COLS)[k]
        return (f"{label} in cell {typed[k]['cell']} is a typed number, not the template formula "
                f"(sheet shows {_fmt(pr.get(k, 0), k)}, the formula gives {_fmt(app[k], k)})"
                + ("; the other differences on this line follow from it." if len(keys) > 1 else "."))
    if pr.get("cv_kes", 1) == 0 and app["cv_kes"] > TOL:
        return (f"This row has a weight ({num(l.get('gw')):g} kg) and takes a freight share, but its CV and tax cells show 0: "
                "the formulas on this row were cleared or typed over" + (" (a stray row with no description?)" if not l.get("desc") else "")
                + f". The template would add KES {app['total'] - pr.get('total', 0):,.2f} for it.")
    if first == "vat" and pr.get("vat", 1) == 0 and app["vat"] > 0:
        why = "solar/exempt goods? " if SOLAR.search(l.get("desc", "")) else ""
        return (f"VAT on this line is 0 but the sheet's VAT rate (B8) is {sheet['params']['vat'] * 100:g}%: {why}the VAT cells show 0 instead of the template formula. "
                + ("With B8 = 0% the whole sheet matches to the cent. " if whole_vat0_ok else "")
                + "If the goods are VAT-exempt, set B8 to 0% instead of typing over the VAT cells.")
    if first == "excise":
        return (f"Excise does not follow the template rule from the inputs shown on this line "
                f"(rate {num(l.get('exc_rate')) * 100:g}%, specific {num(l.get('exc_amt')):g} per {l.get('basis') or 'kg'}): "
                f"sheet shows {_fmt(pr.get('excise', 0))}, the template gives {_fmt(app['excise'])}. It looks typed over "
                f"(as on the MIF-010 / APO-004 glass lines)" + ("; VAT and the total follow from it." if len(keys) > 1 else "."))
    if first in ("duty", "adval", "spec_kes"):
        return (f"Import duty does not follow the template rule from the duty rate {num(l.get('duty')) * 100:g}% "
                f"and specific {num(l.get('spec')):g} USD/t shown: it looks typed over, or the rate shown is rounded.")
    if first == "freight":
        return ("Freight share differs: the sheet's total freight (B7) or total gross weight is different from what was read "
                "(a hidden or missing row with weight changes every share).")
    rel = max(abs(d["diff"]) / max(abs(d["sheet"]), 1) for d in diffs)
    if src == "pdf" and rel < 0.002:
        return "Small difference from rounding: the PDF shows inputs (GW, FOB, rates) rounded to 2 decimals; the real cells had more."
    if first in ("cv_kes", "cv_usd"):
        return "CV differs: FOB, freight share or the exchange rate on the sheet is not what is shown (rounded or typed over)."
    return "This line's figures do not follow the template formulas from the inputs shown."


def cross_check(path, store=None, run_checks=None, online=False, cache_path=None, orig_name=None, rates=None):
    sheet = read_sheet(path)
    if not sheet:
        raise ValueError("This does not look like AYG's duty template (no 'Description' / 'HS Code' table with duty columns was found). "
                         "Packing lists and invoices are imported with 'Import packing list' instead.")
    lines = sheet["lines"]
    res = calc(sheet["params"], lines)
    has = sheet["has_results"]
    # whole-sheet alternative: VAT 0 (solar exemption) reproduces the sheet?
    whole_vat0_ok = False
    if has and sheet["params"]["vat"] and sheet["printed"].get("grand_total"):
        r0 = calc(dict(sheet["params"], vat=0), lines)
        whole_vat0_ok = abs(r0["totals"]["total"] - sheet["printed"]["grand_total"]) <= TOL
    unread_nos = {u["no"] for u in sheet["unreadable"] if u.get("no")}
    out_lines, n_diff_lines = [], 0
    for l, a in zip(lines, res["lines"]):
        pr = l.get("_printed") or {}
        diffs, cells = [], []
        for key, letter, label in COLS:
            if key not in pr:
                continue
            ok = _close(key, pr[key], a[key])
            cells.append({"key": key, "col": letter, "label": label, "sheet": pr[key], "app": a[key],
                          "diff": a[key] - pr[key], "ok": ok, "typed": key in l.get("_typed", {}),
                          "changed": key in l.get("_changed", {})})
            if not ok:
                diffs.append(cells[-1])
        uncertain = l.get("_uncertain") or l.get("no") in unread_nos
        status = "unreadable" if uncertain else ("match" if not diffs else "different")
        if not has:
            status = "inputs_only"
        reason = _line_reason(sheet["source"], sheet, l, a, diffs, whole_vat0_ok) if diffs and not uncertain else (
            "Some figures on this row could not be read with certainty, so it is not compared (nothing was guessed)." if uncertain else "")
        typed_note = ""
        if l.get("_changed") and not diffs:
            typed_note = ("Formula changed from the template in " + ", ".join(t["cell"] for t in l["_changed"].values())
                          + " (values agree today, but check why the formula was edited).")
        elif l.get("_typed") and not diffs:
            typed_note = ("Typed numbers instead of formulas in " + ", ".join(t["cell"] for t in l["_typed"].values())
                          + " (values happen to match today, but they will not update if inputs change).")
        if status == "different":
            n_diff_lines += 1
        out_lines.append({"no": l.get("no"), "row": l.get("row"), "desc": l.get("desc"), "hs": l.get("hs"),
                          "inputs": {k: l.get(k) for k in INPUT_KEYS}, "status": status, "cells": cells,
                          "reason": reason, "typed_note": typed_note})
    # totals / summary
    T = res["totals"]
    P = sheet["printed"]
    totals = []
    if P.get("totals_row"):
        for key, letter, label in COLS:
            if key in P["totals_row"]:
                sv, av = P["totals_row"][key], T[key]
                totals.append({"where": f"{letter}{P['totals_row_cell']}", "label": f"TOTALS {label}", "sheet": sv, "app": av,
                               "diff": av - sv, "ok": _close(key, sv, av)})
    for key, cell, label in SUMMARY:
        sv = P.get(key) if key != "total" else P.get("grand_total")
        if sv is None:
            continue
        totals.append({"where": P.get(key + "_cell", cell), "label": label, "sheet": sv, "app": T[key], "diff": T[key] - sv,
                       "ok": _close(key, sv, T[key])})
    cnt = num(sheet["header"].get("container_count"))
    if cnt:
        totals.append({"where": "D47", "label": "No. of Containers", "sheet": cnt, "app": cnt, "diff": 0, "ok": True})
        if P.get("per_container") is not None:
            totals.append({"where": "D48", "label": "Payable per Container", "sheet": P["per_container"], "app": T["total"] / cnt,
                           "diff": T["total"] / cnt - P["per_container"], "ok": abs(T["total"] / cnt - P["per_container"]) <= TOL})
    total_diffs = [t for t in totals if not t["ok"]]
    # HS / rate checks (text only; nothing is applied)
    flags = []
    if run_checks:
        job = {"params": sheet["params"], "lines": lines}
        for c in run_checks(job, store, online, cache_path):
            if c.get("code") in ("fob_missing", "freight_expected", "freight_size_unknown", "container_count",
                                 "freight_blank"):
                continue
            sugg = c.get("apply_label")
            flags.append({"level": c["level"], "line": c.get("line"), "msg": c["msg"], "code": c.get("code", ""),
                          "suggestion": (sugg.replace("Use ", "Suggestion: ") if sugg else "")})
    # container size/count vs B7 freight (text only; nothing on the sheet is changed)
    from .containers import freight_check, rates_of
    rates = rates or rates_of(getattr(store, "settings", None))
    hint = os.path.splitext(orig_name or os.path.basename(path))[0]
    hl = "the file name"
    if sheet.get("title_hint"):
        hint, hl = sheet["title_hint"], "the sheet's title rows"
    cur = sheet.get("currency") or "USD"
    if cur != "USD":
        fx, fr = num(sheet["params"].get("fx")), num(sheet["params"].get("freight"))
        mss_kes = sum(num(a.get("mss")) for a in res["lines"])
        flags.append({"level": "warn", "line": None, "code": "currency_not_usd", "suggestion": "",
                      "msg": f"This sheet is priced in {cur}, not USD (exchange rate KES/{cur} {fx:,.4g}, freight {cur} {fr:,.2f}). "
                             f"The figures were recalculated as the sheet stands, but the template's MSS levy (USD 1.50 × B6 × tonnes) "
                             f"and any specific duty (USD per tonne × B6) then use the KES/{cur} rate, so they come out too low "
                             f"(MSS on this sheet KES {mss_kes:,.2f}). Re-do the sheet in USD with the KRA KES/USD rate, or confirm. "
                             f"The freight-vs-containers check was skipped (freight is in {cur})."})
        fc = []
    else:
        fc = freight_check(sheet["header"], sheet["params"].get("freight"), rates, hint, report_ok=True, hint_label=hl)
    for c in fc:
        flags.append({"level": c["level"], "line": None, "msg": c["msg"], "suggestion": "", "code": c["code"]})
    if cur == "USD" and not fc and not sheet["header"].get("containers") and not sheet["header"].get("container_count"):
        flags.append({"level": "info", "line": None, "code": "freight_size_unknown", "suggestion": "",
                      "msg": f"Container size and count are not shown on the sheet (D47 empty, no container cells) or in the file name, "
                             f"so the expected freight was not checked. B7 freight is USD {num(sheet['params'].get('freight')):,.2f}."})
    # Packing-list / invoice description and value flags (plus FX when those fire). Arithmetic all_match is unchanged.
    try:
        from .tradecheck import sheet_integrity_flags
        integ = sheet_integrity_flags(path, {"lines": out_lines, "params": sheet["params"]})
        blocking = [f for f in integ if f.get("block")]
        if blocking:
            seen = {f.get("code") for f in flags}
            for f in integ:
                if f.get("block") or f.get("code") == "fx_off":
                    if f.get("code") in seen:
                        continue
                    flags.append({"level": f.get("level") or "warn", "line": f.get("line"), "msg": f["msg"],
                                  "code": f.get("code", ""), "suggestion": ""})
                    seen.add(f.get("code"))
    except Exception:
        pass
    # verdict
    unread = sheet["unreadable"]
    parts = []
    if not has:
        verdict = "NOT CHECKED – the file has no saved results"
    else:
        if n_diff_lines:
            parts.append(f"{n_diff_lines} line{'s' if n_diff_lines > 1 else ''} different")
        if total_diffs:
            g = next((t for t in total_diffs if t["label"] == "GRAND TOTAL PAYABLE"), None)
            parts.append(f"{len(total_diffs)} total{'s' if len(total_diffs) > 1 else ''} different"
                         + (f" (GRAND TOTAL by KES {g['diff']:+,.2f})" if g else ""))
        if unread:
            parts.append(f"{len(unread)} row{'s' if len(unread) > 1 else ''} could not be read")
        if sheet["typed_other"]:
            parts.append(f"{len(sheet['typed_other'])} total cell(s) typed over")
        verdict = "ALL MATCH (within KES 0.50)" if not parts else (
            f"{n_diff_lines + len(total_diffs) + len(unread)} difference{'s' if n_diff_lines + len(total_diffs) + len(unread) != 1 else ''}: "
            + "; ".join(parts))
    n_checks = len([f for f in flags if f["level"] in ("warn", "error")])
    if has and n_checks:
        verdict += f" · {n_checks} HS/rate/freight check{'s' if n_checks > 1 else ''} to review (listed separately)"
    sheet_reason = ""
    if whole_vat0_ok and n_diff_lines:
        sheet_reason = ("The whole sheet matches to the cent if VAT (B8) is 0%: the VAT cells show 0 on the lines "
                        "(e.g. VAT-exempt solar). Set B8 to 0% in the template instead of typing over the VAT cells.")
    typed_lines = [o for o in out_lines if o["typed_note"] or any(c["typed"] for c in o["cells"])]
    # v1.3.7: rate review – the sheet's maths can add up while its rates are wrong
    rates_rev, headline, level = None, verdict, ("ok" if has and not parts else ("bad" if has else "info"))
    if store is not None and lines:
        from .ratecheck import review
        app_fx = (getattr(store, "settings", {}) or {}).get("last_params", {}).get("fx") or DEFAULT_PARAMS["fx"]
        rates_rev = review(sheet["params"], lines, store, P.get("grand_total"), app_fx)
        arith = ("arithmetic matches" if has and not parts else
                 ("arithmetic NOT checked (no saved results)" if not has else "arithmetic also differs"))
        bad = [r for r in rates_rev["rows"] if r["level"] == "wrong"]
        chk = [r for r in rates_rev["rows"] if r["level"] == "check"]
        def _li(r):
            what = (f"{r['sheet_duty_text']} → {r['exp_duty_text']}" if r["duty_ok"] is False else
                    f"excise {r['sheet_exc_text']} → {r['exp_exc_text']}" if r["exc_ok"] is False else
                    (r["issues"][0] if r["issues"] else "to confirm"))
            return f"line {r['line']} {(r['desc'] or r['hs'])[:32].strip()} {what}"
        corr = (f"Corrected total KES {rates_rev['corrected_total']:,.2f} vs sheet KES {rates_rev['sheet_total']:,.2f} "
                f"(difference {rates_rev['difference']:+,.2f})")
        if parts and (bad or chk):
            headline = (verdict + f" · Rates: {len(bad)} wrong, {len(chk)} to confirm – " + "; ".join(_li(r) for r in (bad + chk)[:4])
                        + f". {corr}")
        elif bad:
            level = "bad"
            # machinery charged import duty first (AYG: machinery is 0% ID – VAT + IDF/RDL + MSS only)
            mach = [r for r in bad if r["hs"][:2] in ("84", "85") and r["duty_ok"] is False and r["exp_duty"] == 0 and r["sheet_duty"] > 0]
            rest = [r for r in bad if r not in mach]
            headline = f"WRONG RATE on {len(bad)} line{'s' if len(bad) > 1 else ''} – {arith}, but the rates are wrong. "
            if mach:
                extra = sum(r["sheet_total"] - r["exp_total"] for r in mach)
                headline += (f"Machinery charged import duty: " + "; ".join(_li(r) for r in mach)
                             + f" (machinery is 0% ID – only VAT, IDF/RDL and MSS) = KES {extra:,.2f} too much. ")
            if rest:
                headline += ("Other lines: " if mach else "") + "; ".join(_li(r) for r in rest) + ". "
            headline += (f"(+{len(chk)} to confirm) " if chk else "") + corr
        elif chk:
            level = "warn" if level == "ok" else level
            headline = (f"{arith.capitalize()}, but {len(chk)} rate{'s' if len(chk) > 1 else ''} TO CONFIRM: "
                        + "; ".join(_li(r) for r in chk) + f". {corr}")
        elif has and not parts:
            headline = "ALL MATCH – arithmetic and rates (every line uses the expected rate for its HS code)"
    hs_warnings = []
    from . import hscheck
    for i, line in enumerate(lines):
        note = hscheck.description_warning(line.get("desc"), line.get("hs"))
        if not note:
            continue
        hs_warnings.append({"line": i + 1, "desc": line.get("desc") or "", "hs": line.get("hs") or "", "msg": note})
        if rates_rev and i < len(rates_rev["rows"]):
            rates_rev["rows"][i]["hs_warning"] = note
        flags.append({"level": "warn", "line": i + 1, "code": "hs_desc", "msg": note, "suggestion": "TO CONFIRM"})
    if hs_warnings and rates_rev is not None:
        rates_rev["n_hs"] = len(hs_warnings)
        if has and not parts and not rates_rev.get("n_wrong") and not rates_rev.get("n_check"):
            level = "warn"
            headline = (f"Arithmetic and rates match, with {len(hs_warnings)} HS description warning"
                        f"{'s' if len(hs_warnings) > 1 else ''} to confirm: "
                        + "; ".join(f"line {w['line']} {(w['desc'] or w['hs'])[:32]}" for w in hs_warnings[:4]))
        elif "HS description" not in headline:
            headline += (f" · {len(hs_warnings)} HS description warning"
                         f"{'s' if len(hs_warnings) > 1 else ''} to confirm")
    return {"file": orig_name or os.path.basename(path), "source": sheet["source"], "sheet": sheet["sheet"], "verdict": verdict,
            "headline": headline, "headline_level": level, "rates": rates_rev,
            "all_match": has and not parts, "params": sheet["params"], "header": sheet["header"], "notes": sheet["notes"],
            "sheet_reason": sheet_reason, "lines": out_lines, "totals": totals, "unreadable": unread,
            "notes_rows": sheet["notes_rows"], "typed_other": sheet["typed_other"], "flags": flags,
            "app_total": T["total"], "sheet_total": P.get("grand_total"), "currency": sheet.get("currency") or "USD", "n_typed_lines": len(typed_lines),
            "hs_warnings": hs_warnings,
            "job_copy": {"header": dict(sheet["header"]), "params": dict(sheet["params"]),
                         "lines": [{k: l.get(k) for k in INPUT_KEYS + ["fob_mode"]} for l in lines],
                         "confirmations": {}, "note": f"Copied exactly from Cross Check ACD of {os.path.basename(path)}"}}
