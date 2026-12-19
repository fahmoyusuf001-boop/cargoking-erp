"""Used machinery duty (v1.3.3, AYG 30 Nov 2026) – a small section of the Loose Cargo tab, separate from the loose costing.

Per item: FOB = gross weight (kg) x unit price USD/kg (KRA accepted value for used machinery, default 0.829).
FREIGHT (USD) MUST be entered (0 typed counts) before anything is calculated – AYG: "Freight should always be specified,
every time before duty calculations".
Duty is worked out with the duty calculator's own engine (engine.calc, the template formulas): freight shared by gross
weight, CV = FOB + freight (+ insurance only if typed – the template has no insurance line), import duty = max(ad valorem,
specific), excise, VAT on (CV + duty + excise), IDF + RDL on CV, MSS levy per tonne.
HS rates come from what the app already knows: the current-rates list, then past sheets (memory), then the EAC CET book;
an HS that is not known is flagged TO CONFIRM and counted at 0 % until a duty % is typed."""
import re
from .engine import calc as engine_calc, DEFAULT_PARAMS, num

DEFAULT_USD_KG = 0.829
TYPES_FILE = "cargo_type_rates.json"
# v1.3.4 cargo types (AYG 30 Nov 2026) – presets only: unit price and freight stay editable on every job; AYG changes the presets
# in "Cargo type rates" (saved in data\cargo_type_rates.json) as client invoices and world steel prices move.
DEFAULT_TYPES = [
    {"key": "used_machinery", "label": "Used machinery", "usd_kg": 0.829, "freight_ton": None, "freight_mode": "lump", "hs": "",
     "note": "KRA accepted value for used machinery; freight typed per job"},
    {"key": "hr_coils", "label": "Hot rolled steel coils", "usd_kg": 0.502, "freight_ton": 50.0, "freight_mode": "per_ton", "hs": "72083900",
     "note": "HS 7208.36–7208.39 depends on thickness"},
    {"key": "galv_coils", "label": "Galvanized coils", "usd_kg": 0.760, "freight_ton": 50.0, "freight_mode": "per_ton", "hs": "72104900", "note": ""},
    {"key": "billets", "label": "Billets", "usd_kg": None, "freight_ton": None, "freight_mode": "per_ton", "hs": "72071100",
     "note": "no preset – type unit price and freight (TO CONFIRM)"},
    {"key": "other", "label": "Other", "usd_kg": None, "freight_ton": None, "freight_mode": "lump", "hs": "", "note": "manual"},
]
TYPE_KEYS = [t["key"] for t in DEFAULT_TYPES]

# item name -> HS (suggestion only, shown as "suggested – confirm")
KEYWORDS = [
    (r"galvani[sz]|\bgi\s*coil|zinc[- ]?coat", "72104900"), (r"hot[- ]?rolled|\bhrc\b", "72083900"), (r"billet", "72071100"),
    (r"excavat", "84295200"), (r"wheel\s*loader|shovel\s*loader|front[- ]?end\s*loader", "84295100"),
    (r"bulldozer|dozer", "84291100"), (r"grader", "84292000"), (r"road\s*roller|compactor|vibratory\s*roller", "84294000"),
    (r"backhoe", "84295900"), (r"crusher", "84742000"), (r"screen(ing)?\s*(plant|machine)?|vibrating\s*screen", "84741000"),
    (r"forklift|fork\s*lift", "84272000"), (r"mobile\s*crane|truck\s*crane", "87051000"), (r"tipper|dump\s*truck", "87041000"),
]


def load_types(data_dir):
    import copy, json, os
    out = copy.deepcopy(DEFAULT_TYPES)
    try:
        saved = {t.get("key"): t for t in json.load(open(os.path.join(data_dir, TYPES_FILE), encoding="utf-8")).get("types", [])}
    except (OSError, ValueError, AttributeError):
        saved = {}
    for t in out:
        o = saved.get(t["key"]) or {}
        for k in ("label", "hs", "note"):
            if isinstance(o.get(k), str):
                t[k] = o[k][:80]
        for k in ("usd_kg", "freight_ton"):
            if k in o:
                t[k] = _n(o[k])
        if o.get("freight_mode") in ("per_ton", "lump"):
            t["freight_mode"] = o["freight_mode"]
    return out


def save_types(data_dir, types):
    import json, os
    clean = []
    by = {t.get("key"): t for t in (types or []) if isinstance(t, dict)}
    for d in DEFAULT_TYPES:
        o = by.get(d["key"]) or d
        clean.append({"key": d["key"], "label": str(o.get("label") or d["label"])[:80], "usd_kg": _n(o.get("usd_kg")),
                      "freight_ton": _n(o.get("freight_ton")), "freight_mode": o.get("freight_mode") if o.get("freight_mode") in ("per_ton", "lump") else d["freight_mode"],
                      "hs": re.sub(r"\D", "", str(o.get("hs") or ""))[:8], "note": str(o.get("note") or "")[:80]})
    p = os.path.join(data_dir, TYPES_FILE)
    with open(p + ".tmp", "w", encoding="utf-8") as f:
        json.dump({"types": clean}, f, indent=1, ensure_ascii=False)
    os.replace(p + ".tmp", p)
    return load_types(data_dir)


def _n(v):
    if v is None or v == "" or isinstance(v, bool):
        return None
    try:
        return float(str(v).replace(",", "").strip())
    except ValueError:
        return None


def suggest_hs(desc):
    d = (desc or "").lower()
    for pat, hs in KEYWORDS:
        if re.search(pat, d):
            return hs
    return None


def hs_rates(store, hs):
    """Duty / excise / VAT for an 8-digit HS from what the app knows. known=False -> TO CONFIRM."""
    from .memory import cet_line
    hs = re.sub(r"\D", "", str(hs or ""))[:8]
    out = {"hs": hs, "duty": None, "spec": 0.0, "exc_rate": 0.0, "exc_amt": 0.0, "basis": "kg", "vat": None,
           "known": False, "src": "", "desc": ""}
    if len(hs) != 8:
        return out
    ce = cet_line(hs)
    if ce:
        out["desc"] = ce.get("desc") or ""
    cur = store.current(hs) if store is not None else None
    mem = store.summary(hs) if store is not None else None
    if cur and cur.get("has_duty"):
        out.update(duty=num(cur.get("duty")), spec=num(cur.get("spec")), known=True, src="current rates list")
    elif mem:
        out.update(duty=num(mem["duty"]), spec=num(mem["spec"]), known=True, src=f"past sheets ({mem['n']}×)")
    elif ce and ce.get("pct") is not None:
        out.update(duty=num(ce["pct"]), spec=num(ce.get("spec")), known=True, src="EAC CET 2022")
    if cur and cur.get("has_exc"):
        out.update(exc_rate=num(cur.get("exc_rate")), exc_amt=num(cur.get("exc_amt")), basis=cur.get("basis") or "kg")
    elif mem:
        out.update(exc_rate=num(mem["exc_rate"]), exc_amt=num(mem["exc_amt"]), basis=mem.get("basis") or "kg")
    if cur and cur.get("vat") is not None:
        out["vat"] = num(cur.get("vat"))
    return out


def calc(job, store=None, lines_res=None, types=None):
    """job = loose job (header.fx, lines, mach). lines_res = resolved loose lines (gross weights from the packing list).
    types = cargo type presets (load_types). Order of the result is AYG's: FOB = kg x unit price, FREIGHT = tonnes x USD/ton
    (or a lump sum shared by weight), CFR = FOB + FREIGHT, HS + duty %, then duty and taxes."""
    import copy
    types = types or copy.deepcopy(DEFAULT_TYPES)
    T_ = {t["key"]: t for t in types}
    m = job.get("mach") or {}
    rows = m.get("rows") or []
    fx = _n((job.get("header") or {}).get("fx"))
    jt = m.get("cargo_type") if m.get("cargo_type") in T_ else "used_machinery"      # v1.3.3 jobs = used machinery
    jp = T_[jt]
    mode = m.get("freight_mode") if m.get("freight_mode") in ("per_ton", "lump") else jp["freight_mode"]
    job_price = _n(m.get("usd_kg"));  job_price_src = "typed" if job_price is not None else "preset"
    job_price = job_price if job_price is not None else jp["usd_kg"]
    job_fton = _n(m.get("freight_ton")); job_fton = job_fton if job_fton is not None else jp["freight_ton"]
    lump = _n(m.get("freight"))
    ins = _n(m.get("insurance")) or 0.0
    vat = _n(m.get("vat")); vat = DEFAULT_PARAMS["vat"] if vat is None else (vat / 100 if vat > 1 else vat)
    idf = _n(m.get("idf")); idf = DEFAULT_PARAMS["idf"] if idf is None else (idf / 100 if idf > 1 else idf)
    mss = _n(m.get("mss")); mss = DEFAULT_PARAMS["mss"] if mss is None else mss
    src_lines = lines_res if lines_res is not None else (job.get("lines") or [])
    out_rows, flags, missing_price, missing_fr = [], [], [], []
    for i, r in enumerate(rows):
        s = r.get("src")
        sl = src_lines[s] if isinstance(s, int) and 0 <= s < len(src_lines) else None
        gw_pl = _n((sl or {}).get("gw"))
        gw = _n(r.get("gw")); gw_from = "typed" if gw is not None else ("packing list" if gw_pl is not None else "")
        gw = gw if gw is not None else (gw_pl or 0.0)
        desc = r.get("desc") or (sl or {}).get("desc") or ""
        rt_key = r.get("cargo_type") if r.get("cargo_type") in T_ else jt
        tp = T_[rt_key]
        price = _n(r.get("usd_kg"))
        price_src = "typed" if price is not None else ("job" if rt_key == jt else "preset")
        if price is None:
            price = job_price if rt_key == jt else tp["usd_kg"]
        fton = _n(r.get("freight_ton"))
        if fton is None:
            fton = job_fton if rt_key == jt else tp["freight_ton"]
        hs = re.sub(r"\D", "", str(r.get("hs") or ""))
        if len(hs) == 6:                      # 8429.52 -> 84295200
            hs += "00"
        hs_sug = bool(r.get("hs_auto")) and bool(hs)
        if not hs:
            sg = suggest_hs(desc) or tp.get("hs") or None
            if sg:
                hs, hs_sug = sg, True
        rt = hs_rates(store, hs)
        duty_typed = _n(r.get("duty_pct"))         # typed in percent (0, 10, 25 ...)
        duty = duty_typed / 100 if duty_typed is not None else rt["duty"]
        fob = gw * price if price is not None else 0.0
        flag = []
        if not gw:
            flag.append("enter gross weight")
        if price is None:
            flag.append(f"unit price TO CONFIRM ({tp['label']} has no preset)"); missing_price.append(i + 1)
        if mode == "per_ton" and fton is None:
            flag.append("freight per ton TO CONFIRM"); missing_fr.append(i + 1)
        if len(hs) != 8:
            flag.append("HS TO CONFIRM")
        elif not rt["known"] and duty_typed is None:
            flag.append("HS not known to the app – duty % TO CONFIRM (counted 0 %)")
        elif hs_sug:
            flag.append("HS suggested – confirm" + (f" ({tp['note']})" if tp.get("note") and tp.get("hs") == hs and "HS" in tp["note"] else ""))
        out_rows.append({"desc": desc, "cargo_type": rt_key, "type_label": tp["label"], "hs": hs, "hs_suggested": hs_sug, "gw": gw, "gw_from": gw_from,
                         "usd_kg": price, "price_src": price_src, "freight_ton": fton if mode == "per_ton" else None,
                         "fob": fob, "duty_rate": duty or 0.0, "duty_src": "typed" if duty_typed is not None else rt["src"],
                         "spec": rt["spec"] if duty_typed is None else 0.0, "exc_rate": rt["exc_rate"], "exc_amt": rt["exc_amt"],
                         "basis": rt["basis"], "vat_rate": vat if rt["vat"] is None else rt["vat"], "hs_desc": rt["desc"],
                         "flag": "; ".join(flag), "src": s})
        for f in flag:
            flags.append(f"Duty by weight item {i + 1} ({desc or 'no description'}): {f}")
    res = {"rows": out_rows, "flags": flags, "cargo_type": jt, "type_label": jp["label"], "freight_mode": mode,
           "usd_kg": job_price, "usd_kg_src": job_price_src, "freight_ton": job_fton, "freight": lump if mode == "lump" else None,
           "insurance": ins, "fx": fx, "vat": vat, "idf": idf, "mss": mss, "types": types, "blocked": None, "totals": None}
    if not out_rows:
        return res
    if missing_price:
        res["blocked"] = f"Enter the UNIT PRICE (USD per kg or per ton) – no preset for item(s) {', '.join(map(str, missing_price))} (TO CONFIRM)."
        return res
    if mode == "lump" and lump is None:
        res["blocked"] = "Enter the FREIGHT (USD) first – duty is not calculated until freight is specified (type 0 if there is truly no freight)."
        return res
    if mode == "per_ton" and missing_fr:
        res["blocked"] = (f"Enter the FREIGHT (USD per ton) first – missing for item(s) {', '.join(map(str, missing_fr))}. "
                          "Duty is not calculated until freight is specified (type 0 if there is truly no freight).")
        return res
    if not fx:
        res["blocked"] = "Enter the exchange rate (KES per USD) in Job details."
        return res
    tot_gw = sum(r["gw"] for r in out_rows if r["gw"] > 0)
    T = {k: 0.0 for k in ("gw", "fob", "freight", "insurance", "cif_usd", "cif_kes", "duty", "excise", "vat", "idf", "mss", "total")}
    for r in out_rows:
        share = r["gw"] / tot_gw if tot_gw and r["gw"] > 0 else 0.0
        fr = r["gw"] / 1000 * r["freight_ton"] if mode == "per_ton" else lump * share
        insr = ins * share
        line = {"qty": 1, "gw": r["gw"], "fob_mode": "manual", "fob": r["fob"] + insr, "duty": r["duty_rate"], "spec": r["spec"],
                "exc_rate": r["exc_rate"], "exc_amt": r["exc_amt"], "basis": r["basis"]}
        e = engine_calc({"fx": fx, "freight": fr, "vat": r["vat_rate"], "idf": idf, "mss": mss, "global_spec": 0}, [line])["lines"][0]
        r.update(freight=fr, insurance=insr, cif_usd=e["cv_usd"], cif_kes=e["cv_kes"], duty=e["duty"], duty_spec=e["spec_kes"] >= e["adval"] and e["spec_kes"] > 0,
                 spec_kes=e["spec_kes"], adval_kes=e["adval"],
                 excise=e["excise"], vat=e["vat"], idf=e["idf"], mss=e["mss"], total=e["total"], total_usd=e["total"] / fx)
        T["gw"] += r["gw"]
        for k in ("fob", "freight", "insurance", "cif_usd", "cif_kes", "duty", "excise", "vat", "idf", "mss", "total"):
            T[k] += r[k]
    T["total_usd"] = T["total"] / fx
    res["totals"] = T
    return res
