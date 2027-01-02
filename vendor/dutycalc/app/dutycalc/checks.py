"""Live checks for each line -> comments shown under the workings and printed on the Excel/PDF.
Never changes the maths; it only warns and suggests. Online lookups are optional extras."""
import hashlib, re
from . import hscheck
from .memory import cet_line
from .engine import num, fob_of


def _cid(*parts):
    return hashlib.sha1("|".join(str(p) for p in parts).encode()).hexdigest()[:10]


def _pct(x):
    return f"{x * 100:g}%"


def _rate_bits(hs, store):
    cur = store.current(hs) if store is not None and hasattr(store, "current") and len(hs) == 8 else None
    ce = cet_line(hs) if len(hs) == 8 else None
    if cur and cur.get("has_duty"):
        duty, spec = cur.get("duty"), cur.get("spec") or 0
        rate = f"{_pct(duty)}" + (f" + USD {spec:g}/t" if spec else "")
    elif ce:
        duty, spec, rate = ce.get("pct"), ce.get("spec") or 0, ce.get("rate_text") or ""
    else:
        duty, spec, rate = None, 0, ""
    heading = (ce or {}).get("heading") or ""
    tariff = (ce or {}).get("desc") or ""
    return {"duty": duty, "spec": spec, "rate": rate, "heading": heading, "tariff": tariff}


def _words(text):
    return {w for w in re.findall(r"[a-z]{4,}", (text or "").lower())} - {
        "other", "with", "from", "that", "this", "than", "into", "kind", "used"}


def suggest_hs(desc, store=None):
    """Suggest one Kenya/EAC HS code from the description.

    A code is confident only when a tariff keyword, a close past-sheet description,
    or a clear CET wording match points at one 8-digit line. Vague descriptions stay blank.
    """
    desc = (desc or "").strip()
    blank = {"hs": "", "confident": False, "reason": "", "candidates": [], "duty": None, "spec": 0}
    if len(desc) < 3:
        return blank
    if hscheck.GENERIC.match(desc):
        blank["reason"] = f"'{desc}' is too general to choose one HS code. Type the HS code, or a more specific description."
        return blank

    def finish(code, reason, source):
        bits = _rate_bits(code, store)
        detail = reason
        if bits["heading"] or bits["tariff"]:
            detail += f". {code} covers {bits['heading'][:70]}: {bits['tariff'][:40]}".rstrip(": ")
        if bits["rate"]:
            detail += f" Duty {bits['rate']}."
        return {"hs": code, "confident": True, "reason": detail, "candidates": [code], "source": source,
                "duty": bits["duty"], "spec": bits["spec"], "rate": bits["rate"]}

    guess = hscheck.guess_from_desc(desc)
    if guess:
        code = suggest_code(desc, guess[1], store)
        if code and len(re.sub(r"\D", "", code)) == 8:
            return finish(code, f"the description looks like {guess[0]}", "keyword")

    words = _words(desc)
    if store is not None and len(words) >= 2:
        best = None
        for hs, entry in getattr(store, "mem", {}).items():
            hit = hscheck.check_description(desc, hs)
            if hit and hit[0] in ("warn", "error"):
                continue
            for obs in entry.get("obs", []):
                score = len(words & _words(obs.get("desc", "")))
                if score >= 2 and (best is None or score > best[0]):
                    best = (score, hs, obs.get("desc", ""))
        if best:
            return finish(best[1], f"past ACD sheets use this code for a similar description ({best[2][:40]})", "memory")

    if len(words) >= 2:
        from .memory import cet
        scored = []
        for code, entry in cet().items():
            score = len(words & _words((entry.get("d") or "") + " " + (entry.get("h") or "")))
            if score >= 2:
                scored.append((score, code))
        scored.sort(reverse=True)
        if scored and (len(scored) == 1 or scored[0][0] > scored[1][0]):
            return finish(scored[0][1], "the EAC CET tariff wording matches this description", "cet")
        if scored:
            blank["candidates"] = [code for _, code in scored[:3]]
            blank["reason"] = "Several HS codes match this description: " + ", ".join(blank["candidates"]) + ". Choose one."
            return blank

    blank["reason"] = "No single HS code is clear from this description. Type the HS code, or add a more specific description."
    return blank


def suggest_code(desc, prefix, store):
    """Best 8-digit code under a heading prefix (e.g. '7013'): memory first, then CET 'Other' line."""
    raw = re.sub(r"\D", "", prefix.split("/")[0].split("–")[0])
    from .memory import cet
    from .hscheck import NATIONAL_HS
    if len(raw) == 8 and (raw in cet() or raw in NATIONAL_HS):
        return raw
    if len(raw) == 8:
        return raw  # explicit 8-digit suggestion (e.g. 21069091, 39202010)
    prefix = raw[:4]
    if len(prefix) < 2:
        return None
    hit = store.find_by_desc(desc, prefix) if store else None
    if hit:
        return hit
    from .memory import cet
    codes = sorted(c for c in cet() if c.startswith(prefix))
    if not codes:
        return None
    words = set(re.findall(r"[a-z]{4,}", (desc or "").lower()))
    best = None
    for c in codes:
        e = cet()[c]
        sc = len(words & set(re.findall(r"[a-z]{4,}", (e.get("d", "") + " " + e.get("h", "")).lower())))
        if best is None or sc > best[0]:
            best = (sc, c)
    if best and best[0] > 0:
        return best[1]
    others = [c for c in codes if cet()[c].get("d", "").lower().startswith("other")]
    return (others or codes)[-1]


def line_checks(i, l, store, online=False, cache_path=None, rl=None, fx=None, global_spec=0):
    out = []
    n = i + 1
    desc = (l.get("desc") or "").strip()
    hs = re.sub(r"\s", "", str(l.get("hs") or ""))
    duty, spec = num(l.get("duty")), num(l.get("spec"))
    er, ea = num(l.get("exc_rate")), num(l.get("exc_amt"))
    gw, qty = num(l.get("gw")), num(l.get("qty"))
    label = f"Line {n}" + (f" ({desc[:28]})" if desc else "")

    def add(level, code, msg, apply=None, slabel=None):
        out.append({"id": _cid(n, code, hs, desc, duty, spec, er, ea), "line": n, "level": level, "code": code,
                    "msg": f"{label}: {msg}", "raw": msg, "hs": hs, "apply": apply, "apply_label": slabel})

    if not desc and not hs and not gw and not fob_of(l):
        return out
    f = hscheck.check_hs_format(hs)
    if f:
        lvl, msg = f
        ap = {"hs": hs[:8]} if lvl == "warn" and len(hs) > 8 and hs.isdigit() else None
        sl = f"Use {hs[:8]}" if ap else None
        if not hs and desc:
            sug = suggest_hs(desc, store)
            if sug["confident"]:
                msg += f" Suggested HS {sug['hs']} because {sug['reason']} You can edit this HS code."
                ap, sl = {"hs": sug["hs"]}, f"Use {sug['hs']}"
                if sug.get("duty") is not None:
                    ap["duty"] = sug["duty"]
                    ap["spec"] = sug.get("spec") or 0
            elif sug["reason"]:
                msg += " " + sug["reason"]
        elif hs and desc:
            sug = suggest_hs(desc, store)
            if sug["confident"] and sug["hs"] != hs[:8]:
                msg += f" Suggested HS {sug['hs']} because {sug['reason']}"
                ap = ap or {"hs": sug["hs"]}
                sl = sl or f"Use {sug['hs']}"
        add(lvl, "hs_format", msg, ap, sl)
    elif l.get("hs_suggested") and hs and desc:
        sug = suggest_hs(desc, store)
        if sug["confident"] and sug["hs"] == hs[:8]:
            add("info", "hs_suggested", f"HS {hs} was suggested because {sug['reason']} You can edit it.", None, None)
    ce = cet_line(hs) if len(hs) == 8 and hs.isdigit() else None
    if len(hs) == 8 and hs.isdigit() and not ce:
        add("warn", "hs_not_in_cet", f"HS {hs} is not a tariff line in the EAC CET 2022. Check the last digits.")
    from .hswarn import named_warning
    named = named_warning(desc, hs, duty)
    if named:
        add("warn", "hs_named", named)
    d = hscheck.check_description(desc, hs)
    if d:
        lvl, msg, sugg = d
        ap, sl = None, None
        if sugg:
            code = suggest_code(desc, sugg, store)
            if code:
                c2 = cet_line(code)
                ap = {"hs": code}
                sl = f"Use {code}" + (f" ({c2['desc'][:40]})" if c2 else "")
                entered = hscheck.heading_text(hs[:4])[1] or "an unknown heading"
                looks = hscheck.guess_from_desc(desc)[0] if hscheck.guess_from_desc(desc) else "a different tariff heading"
                shown = sugg if ("/" in str(sugg)) else code
                msg = (f"HS {hs} may not be the right code for '{desc}'. "
                       f"HS {hs[:4]} covers \"{entered[:90]}\". "
                       f"The description looks like {looks}. "
                       f"Suggested HS {shown} (TO CONFIRM)" + (f" ({c2['heading'][:60]}: {c2['desc'][:40]})" if c2 and "/" not in str(sugg) else "") + ". You can edit the HS code.")
        if online and len(hs) >= 4:
            txt = hscheck.online_heading(hs[:4], cache_path)
            if txt:
                msg += f" [Online tariff text for {hs[:4]}: \"{txt[:90]}\"]"
        add(lvl, "hs_desc", msg, ap, sl)
    # duty rate vs CET and memory
    mem = store.summary(hs) if store and len(hs) >= 8 else None
    cur = store.current(hs) if store and hasattr(store, "current") and len(hs) == 8 and hs.isdigit() else None
    if cur:
        _current_checks(add, hs, cur, mem, duty, spec, er, ea, l.get("basis") or "kg")
    if store is not None and hasattr(store, "sqm") and len(hs) >= 4 and hs.isdigit():
        sq = store.sqm(hs)
        if sq:
            _sqm_check(add, hs, sq, cur, ce, l, rl, fx)
    cur_duty = bool(cur and cur.get("has_duty"))
    if cur_duty:
        pass  # the EAC CET 2022 book and past sheets are older than the current rate: only the current-rate check speaks
    elif ce and ce["pct"] is not None:
        if abs(duty - ce["pct"]) > 1e-9 or (ce["spec"] and abs(spec - ce["spec"]) > 1e-9):
            cet_txt = ce["rate_text"]
            mem_ok = mem and abs(mem["duty"] - duty) < 1e-9 and abs(mem["spec"] - spec) < 1e-9
            extra = (f" Your past sheets used {_pct(mem['duty'])}" + (f" + USD {mem['spec']:g}/t" if mem['spec'] else "") +
                     f" on {mem['duty_n']} line(s) (EAC duty remission/stay?)." if mem else "")
            add("info" if mem_ok else "warn", "duty_vs_cet",
                f"duty {_pct(duty)}" + (f" + USD {spec:g}/t" if spec else "") + f" differs from EAC CET 2022 for {hs}: {cet_txt}." + extra,
                {"duty": ce["pct"], "spec": ce["spec"] or 0}, f"Use CET {cet_txt[:30]}")
    elif ce and ce["sensitive"]:
        add("info", "sensitive", f"HS {hs} is a sensitive item (Schedule 2): {ce['rate_text']}.")
    if mem and len(mem["combos"]) > 1 and not cur_duty:
        alts = ", ".join(f"{_pct(c['duty'])}" + (f"+{c['spec']:g}/t" if c['spec'] else "") + f" ×{c['n']}" for c in mem["combos"][:4])
        add("info", "hs_conflict", f"HS {hs} has been used with different rates on past sheets: {alts}. Confirm which applies.")
    if mem and (abs(mem["duty"] - duty) > 1e-9 or abs(mem["spec"] - spec) > 1e-9) and not ce and not cur_duty:
        add("warn", "duty_vs_memory", f"duty differs from the usual rate for {hs} ({_pct(mem['duty'])}"
            + (f" + USD {mem['spec']:g}/t" if mem['spec'] else "") + f" on {mem['duty_n']} past line(s)).",
            {"duty": mem["duty"], "spec": mem["spec"]}, "Use usual rate")
    # specific-rate oddities (template maths unchanged)
    if 0 < spec < 50:
        add("warn", "spec_low", f"specific rate {spec:g} is read by the template as USD {spec:g} per TONNE, so it will never "
            f"beat the % duty. Was another unit meant (per kg / per m²)? (Seen on stone 68029300 = 2.00.)")
    if spec > 0 and duty == 0:
        add("warn", "spec_ignored", "specific duty is ignored because Duty Rate % is 0 (template rule: specific only counts when % > 0).")
    if ea > 0 and er > 0:
        add("info", "excise_both", f"both excise {_pct(er)} and specific {ea:g} {l.get('basis') or 'kg'} entered: the calculator charges the "
            f"higher of the ad valorem excise and the specific excise.")
    if ea > 0 and (l.get("basis") or "kg").lower() == "unit" and qty == 0:
        add("warn", "excise_unit_qty0", "excise basis is 'UNIT' but Qty is 0, so the specific excise is 0. Enter the quantity.")
    weight_duty = duty > 0 and (spec > 0 or num(global_spec) > 0)
    if spec > 0 or (ea > 0 and (l.get("basis") or "kg").lower() != "unit"):
        weight_duty = True
    if gw <= 0 and (desc or hs) and weight_duty:
        add("warn", "gw_missing", "weight is required: this line has a weight-based specific duty, and GW (kg) is blank.")
    if fob_of(l) <= 0 and (desc or hs):
        add("warn", "fob_missing", "FOB is 0, so CV and all taxes for this line are 0. Choose invoice FOB, USD/kg × GW or USD/unit × Qty.")
    if l.get("fob_mode") == "perkg" and mem and mem.get("last_usd_per_kg") and num(l.get("fob_rate")) and \
            abs(num(l.get("fob_rate")) - mem["last_usd_per_kg"]) / mem["last_usd_per_kg"] > 0.3:
        add("info", "usdkg", f"USD/kg {num(l.get('fob_rate')):g} differs from the last one used for {hs} ({mem['last_usd_per_kg']:g}).",
            {"fob_rate": mem["last_usd_per_kg"]}, f"Use {mem['last_usd_per_kg']:g}/kg")
    return out


def _same(a, b):
    return abs(float(a or 0) - float(b or 0)) < 1e-9


def _entered(duty, spec, er, ea, basis, show_exc):
    t = f"{_pct(duty)}" + (f" + USD {spec:g}/t" if spec else "")
    if show_exc:
        t += (f", excise KES {ea:g}/{basis}" if ea else (f", {_pct(er)} excise" if er else ", no excise"))
    return t


def _short_src(src):
    first = (src or "").split(" | ")[0]
    return re.split(r" \(| – ", first)[0][:110]


def _current_checks(add, hs, cur, mem, duty, spec, er, ea, basis):
    """Line rate vs the current-rates list (read-only: no button, never changes what was typed)."""
    from .current import rate_text
    bad_duty = cur.get("has_duty") and (not _same(duty, cur["duty"]) or not _same(spec, cur.get("spec")))
    bad_exc = False
    if cur.get("has_exc"):
        if cur.get("exc_amt"):
            bad_exc = not _same(ea, cur["exc_amt"]) or (basis or "kg") != (cur.get("basis") or "kg")
            if bad_exc and not ea and _same(er, cur.get("exc_rate")) and er:
                bad_exc = False  # the % alternative of a "% or KES/kg" rate was used
        else:
            bad_exc = bool(ea) or not _same(er, cur.get("exc_rate"))
    name = (cur["entries"][0].get("desc") or "HS").split(" (")[0]
    head = f"{name} {hs[:4]}" if hs[:4] not in name else name
    if bad_duty or bad_exc:
        msg = (f"{head}: current rate {rate_text(dict(cur, vat=None))} (you entered "
               f"{_entered(duty, spec, er, ea, basis, cur.get('has_exc'))}) — confirm.")
        if cur.get("note"):
            msg += " " + cur["note"]
        if cur.get("source"):
            msg += f" Source: {_short_src(cur['source'])}."
        add("warn", "current_rate", msg)
    elif cur.get("confirm") and cur.get("note"):
        add("info", "current_rate_note", f"{head}: matches the current rate {rate_text(dict(cur, vat=None))}. {cur['note']}")
    if mem and cur.get("has_duty"):
        old = [c for c in mem["combos"] if not (_same(c["duty"], cur["duty"]) and _same(c["spec"], cur.get("spec")))]
        if old:
            alts = ", ".join(f"{_pct(c['duty'])}" + (f" + USD {c['spec']:g}/t" if c['spec'] else "") + f" ×{c['n']}" for c in old[:4])
            add("info", "old_rate", f"past sheets used {alts} for {hs} — old rate; the current rate is "
                f"{rate_text(dict(cur, vat=None))}. Past-sheet rates do not override the current list.")


def _sqm_check(add, hs, sq, cur, ce, l=None, rl=None, fx=None):
    """Read-only 'confirm SQM' comment on every tiles / glass line (AYG 29 Nov 2026): KRA charges these per square metre
    when that is higher, the template has no SQM column, so the % stays the calculation and the per-sqm rate is shown."""
    from .current import _fmt_exc
    if cur and cur.get("has_duty"):
        idp = _pct(cur["duty"]) + (f" or USD {cur['spec']:g}/t" if cur.get("spec") else "")
    elif ce and ce.get("pct") is not None:
        idp = ce["rate_text"] + " (CET 2022)"
    else:
        idp = "?"
    idt = f"ID {idp}" + (f" or {sq['duty']}/sqm" if sq.get("duty") else "")
    if cur and cur.get("has_exc"):
        ext = "excise " + _fmt_exc(cur) + (f" or {sq['excise']}/sqm" if sq.get("excise") else "")
    elif sq.get("excise"):
        ext = f"excise {sq['excise']}/sqm"
    else:
        ext = "no excise on the current-rates list"
    higher = bool(sq.get("duty") or sq.get("excise"))
    if sq.get("duty") and sq.get("excise"):
        ext += " (whichever higher)"
    elif sq.get("duty"):
        idt += " (whichever higher)"
    elif sq.get("excise"):
        ext += " (whichever higher)"
    vat = f", VAT {_pct(cur['vat'])}" if cur and cur.get("vat") is not None else ""
    label = sq.get("label") or "Item"
    msg = (f"{label} {hs[:4]}: {idt}, {ext}{vat} — confirm SQM quantity. "
           + ("The calculator charges the % only (the template has no SQM): work out the per-sqm amount from the "
              "packing list / invoice SQM and use it if it is higher." if higher else
              "Note the SQM from the packing list / invoice on the sheet.")
           + (f" Source: {_short_src(sq['source'])}." if sq.get("source") else ""))
    sqm = num((l or {}).get("sqm"))
    if sqm > 0 and rl and fx:
        msg += " " + _sqm_compare(sq, sqm, rl, fx)
    add("warn", "confirm_sqm", msg)


def _amount(txt, fx):
    """'USD 3' -> (3*fx, 'USD 3'); 'KES 500' -> (500, ...); None when unreadable."""
    m = re.match(r"\s*(USD|KES|KSH)?\s*([\d.,]+)", str(txt or ""), re.I)
    if not m:
        return None
    v = float(m.group(2).replace(",", ""))
    return v * fx if (m.group(1) or "USD").upper() == "USD" else v


def _sqm_compare(sq, sqm, rl, fx):
    """Per-sqm amount vs the % the calculator charges, for a line with SQM entered (shown, never applied)."""
    parts = [f"SQM entered: {sqm:,.2f}."]
    for key, label, pct_val in (("duty", "import duty", rl.get("duty", 0)), ("excise", "excise", rl.get("excise", 0))):
        per = _amount(sq.get(key), fx) if sq.get(key) else None
        if per is None:
            continue
        alt = per * sqm
        parts.append(f"Per-sqm {label} {sq[key]}/sqm × {sqm:,.2f} = KES {alt:,.2f} vs KES {pct_val:,.2f} charged by % – "
                     + ("per-sqm is HIGHER: KRA would charge it." if alt > pct_val + 0.005 else "the % is higher (OK)."))
    return " ".join(parts)


def _ranges(ns):
    ns = sorted(set(ns)); out = []; i = 0
    while i < len(ns):
        j = i
        while j + 1 < len(ns) and ns[j + 1] == ns[j] + 1:
            j += 1
        out.append(str(ns[i]) if i == j else f"{ns[i]}–{ns[j]}"); i = j + 1
    return ", ".join(out)


def _group(comments):
    """Same note for the same HS on several lines -> one comment ('Lines 1, 2, 4–7')."""
    groups, out = {}, []
    for c in comments:
        if c["code"] in ("duty_vs_cet", "hs_conflict", "sensitive", "duty_vs_memory", "hs_not_in_cet", "spec_low",
                         "current_rate", "current_rate_note", "old_rate", "confirm_sqm") and c.get("hs"):
            key = (c["code"], c["level"], c["hs"], c["raw"])
            if key in groups:
                groups[key]["lines"].append(c["line"]); continue
            c["lines"] = [c["line"]]; groups[key] = c
        out.append(c)
    for c in out:
        if len(c.get("lines", [])) > 1:
            c["msg"] = f"Lines {_ranges(c['lines'])} (HS {c['hs']}): {c['raw']}"
            c["id"] = _cid("grp", c["id"], *c["lines"])
            c["line"] = c["lines"][0]
    return out


def run_checks(job, store, online=False, cache_path=None):
    lines = job.get("lines", [])
    comments = []
    try:
        from .engine import calc as _calc
        _r = _calc(job.get("params", {}), lines)
        _rl, _fx = _r["lines"], _r["params"]["fx"]
    except Exception:
        _rl, _fx = [], None
    for i, l in enumerate(lines):
        comments += line_checks(i, l, store, online, cache_path, _rl[i] if i < len(_rl) else None, _fx, (job.get("params") or {}).get("global_spec"))
    comments = _group(comments)
    vat = num(job.get("params", {}).get("vat", 0.16))
    solar = [i + 1 for i, l in enumerate(lines) if re.match(r"(854143|854142|850760|850450|850440)", str(l.get("hs") or ""))
             and re.search(r"solar|photovoltaic|pv\b", str(l.get("desc") or ""), re.I)]
    if solar and vat > 0:
        comments.append({"id": _cid("solarvat", *solar, vat), "line": solar[0], "lines": solar, "level": "info", "code": "solar_vat",
                         "msg": f"Lines {_ranges(solar)}: solar equipment. Past SOLAR sheets were charged VAT 0% (exemption). "
                                f"If this shipment qualifies, set B8 VAT to 0% (the template has one VAT rate for the whole sheet).",
                         "apply": None, "apply_label": None})
    if store is not None and hasattr(store, "current"):
        bad = {}
        for i, l in enumerate(lines):
            c = store.current(re.sub(r"\D", "", str(l.get("hs") or "")))
            if c and c.get("vat") is not None and not _same(c["vat"], vat) and not (solar and (i + 1) in solar):
                bad.setdefault(c["vat"], []).append(i + 1)
        for v, ls in bad.items():
            comments.append({"id": _cid("curvat", v, vat, *ls), "line": ls[0], "lines": ls, "level": "warn", "code": "current_vat",
                             "msg": f"Lines {_ranges(ls)}: current VAT for these HS codes is {_pct(v)} but B8 VAT is {_pct(vat)} — confirm.",
                             "apply": None, "apply_label": None})
    pl_gw = num(job.get("pl_total_gw"))
    cur = sum(num(l.get("gw")) for l in lines)
    if pl_gw and abs(cur - pl_gw) > 0.5:
        comments.append({"id": _cid("gwtotal", round(cur, 2), round(pl_gw, 2)), "line": None, "level": "warn", "code": "gw_total",
                         "msg": f"Total GW is now {cur:,.2f} kg but {job.get('pl_source') or 'the packing list total'} was {pl_gw:,.2f} kg "
                                f"(difference {cur - pl_gw:+,.2f} kg) after merging/splitting/editing lines.",
                         "apply": None, "apply_label": None})
    if len([l for l in lines if l.get("desc") or l.get("gw")]) > 25:
        comments.append({"id": _cid("rows", len(lines)), "line": None, "level": "info", "code": "rows25",
                         "msg": f"{len(lines)} lines: the template has 25 item rows; extra rows will be inserted and all formulas extended.",
                         "apply": None, "apply_label": None})
    # container size/count vs B7 freight (report only – B7 is never changed)
    from .containers import freight_check, rates_of
    rates = job.get("freight_rates") or rates_of(getattr(store, "settings", None))
    for c in freight_check(job.get("header") or {}, job.get("params", {}).get("freight"), rates, job.get("file_hint")):
        comments.append({"id": _cid(c["code"], *c["key"]), "line": None, "level": c["level"], "code": c["code"],
                         "msg": c["msg"], "apply": None, "apply_label": None})
    comments += idf_checks(job)
    # freight blank (B7 = 0) while lines have FOB: open check (B7 is never filled automatically)
    params = job.get("params", {})
    from .containers import parse as _cparse
    freight_raw = params.get("freight")
    freight_blank = freight_raw is None or str(freight_raw).strip() == "" or num(freight_raw) == 0
    if freight_blank:
        comments.append({"id": _cid("freight_blank"), "line": None, "level": "warn", "code": "freight_blank",
                         "msg": "Freight (B7) is required. Enter the freight in USD. Duty is not calculated while freight is blank or zero.",
                         "apply": None, "apply_label": None})
    conf = job.get("confirmations", {})
    for c in comments:
        if c["id"] in conf:
            c["confirmed"] = conf[c["id"]]
    return comments


def idf_checks(job):
    """Checks for a job imported from a KRA IDF (read-only: they only report)."""
    idf = job.get("idf") or {}
    if not idf:
        return []
    out = []
    add = lambda key, level, code, msg: out.append({"id": _cid(code, *key), "line": None, "level": level, "code": code,
                                                    "msg": msg, "apply": None, "apply_label": None})
    tag = f"IDF {idf.get('idf_no') or ''}".strip()
    lines = job.get("lines", [])
    net = num(idf.get("net_total"))
    add((round(net, 2),), "warn", "idf_net_mass",
        f"{tag}: GW is taken from the IDF net mass ({net:,.2f} kg in total) – the IDF has no gross weight. "
        f"Freight share and MSS use GW: type the packing-list gross weights if you have them, or confirm.")
    fx_idf, fx = num(idf.get("fx")), num(job.get("params", {}).get("fx"))
    if fx_idf and abs(fx - fx_idf) > 1e-6:
        add((fx, fx_idf), "warn", "idf_fx",
            f"B6 exchange rate {fx:g} differs from the IDF exchange rate {fx_idf:g} — confirm which rate applies.")
    pf = num(idf.get("prev_fx"))
    if fx_idf and pf and abs(pf - fx_idf) > 1e-6:
        add((pf, fx_idf), "info", "idf_fx_set",
            f"B6 was {pf:g} before the IDF import; it was set to the IDF rate {fx_idf:g}.")
    cur = str(idf.get("currency") or "USD").upper()
    if cur != "USD":
        add((cur,), "error", "idf_currency",
            f"The IDF values are in {cur}, not USD. The FOB values were NOT converted – enter USD FOB values or confirm.")
    for m in idf.get("sum_checks") or []:
        add((m,), "warn", "idf_sum", f"{tag}: {m}")
    fob_idf = num(idf.get("fob_total"))
    cur_fob = sum(num(l.get("fob")) for l in lines if l.get("fob_mode", "invoice") in ("invoice", "manual"))
    if fob_idf and abs(cur_fob - fob_idf) > 0.005 and not idf.get("sum_checks"):
        add((round(cur_fob, 2), fob_idf), "warn", "idf_fob_now",
            f"FOB on the lines now adds up to USD {cur_fob:,.2f}; the IDF FOB Value is USD {fob_idf:,.2f}.")
    for u in idf.get("unreadable") or []:
        add((u.get("no"), u.get("text", "")[:40]), "error", "idf_not_read",
            f"{tag}: NOT READ – {('item ' + str(u['no']) + ': ') if u.get('no') else ''}{u['why']}. "
            f"Type this item in from the IDF (nothing was guessed)." + (f" Text: {u['text'][:120]}" if u.get("text") else ""))
    for k in ("freight", "insurance", "other"):
        v = num(idf.get(k))
        if v:
            add((k, v), "info", "idf_" + k,
                f"The IDF shows {k} {cur} {v:,.2f}" + (" – B7 is not filled automatically; type it in B7 if it is the shipment freight." if k == "freight"
                                                         else " – the template has no field for it (CV = FOB + freight)."))
    return out
