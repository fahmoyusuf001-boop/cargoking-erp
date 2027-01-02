"""Loose / break-bulk cargo costing (v1.3.0). Same logic as Loose-Cargo-Cost-Calculator.xlsx (AYG 29 Nov 2026):
chargeable = max(gross tonnes, CBM) per line; port charges per chargeable + VAT; shipping fixed per job; agency loose per
chargeable, machinery per unit; facilitation and fuel are manual amounts; machinery transport by tier; loose transport and
extra distance rates must be confirmed; other charges added by the user. Nothing here touches the duty calculator."""
import copy, csv, json, os, re, threading
from .formula import evaluate, is_formula, norm_name, FormulaError, Cycle
from .summary_row import is_summary_footer_row

_lock = threading.RLock()
RATES_FILE = "loose_cargo_rates.json"
TYPES = ("Machinery", "Loose Package")

DEFAULT_RATES = {
    "vat": 0.16,
    "fx": 130.0,
    "charges": {
        "wharfage": {"label": "Port – Wharfage (KPA)", "rate": 8.3, "cur": "USD", "vat": True, "basis": "per freight tonne (chargeable qty)"},
        "shore": {"label": "Port – Shore handling (KPA)", "rate": 9.0, "cur": "USD", "vat": True, "basis": "per freight tonne (chargeable qty)"},
        "shipping": {"label": "Shipping charges", "rate": 150.0, "cur": "USD", "vat": False, "basis": "fixed per job"},
        "agency_loose": {"label": "Agency / urgency – loose packages", "rate": 350.0, "cur": "KES", "vat": False, "basis": "per freight tonne (chargeable qty)"},
        "agency_mach": {"label": "Agency – movable machinery", "rate": 30000.0, "cur": "KES", "vat": False, "basis": "per unit"},
        "facilitation": {"label": "Facilitation", "vat": False, "basis": "manual amount (KES)"},
        "fuel": {"label": "Extra – Fuel (machinery only)", "vat": False, "basis": "manual amount (KES)"},
        "transport_mach": {"label": "Transport – movable machinery", "vat": True, "basis": "tier rate × units"},
        "transport_loose": {"label": "Transport – loose packages", "rate": None, "cur": "KES", "vat": False, "basis": "Per tonne"},
        "extra_km": {"label": "Transport – extra distance beyond Nairobi", "rate": None, "cur": "KES", "vat": False, "basis": "per km per vehicle"},
    },
    # W < max, H < max, L from <= L < to, weight per unit from <= t < to (same as the Excel Rates sheet)
    "tiers": [
        {"tier": "T1", "w": 4, "h": 4, "l_from": 0, "l_to": 13, "t_from": 0, "t_to": 33, "rate": 250000, "note": "Rule 7"},
        {"tier": "T2", "w": 4, "h": 4, "l_from": 0, "l_to": 13, "t_from": 33, "t_to": 45, "rate": 500000, "note": "Rule 8"},
        {"tier": "T3", "w": 4, "h": 4, "l_from": 13, "l_to": 19, "t_from": 33, "t_to": 45, "rate": 600000, "note": "Rule 9"},
        {"tier": "T4", "w": 4, "h": 4, "l_from": 13, "l_to": 19, "t_from": 50, "t_to": 9999, "rate": 950000, "note": "Rule 10 (>50t; 50t exactly treated as T4)"},
        {"tier": "T5", "w": None, "h": None, "l_from": None, "l_to": None, "t_from": None, "t_to": None, "rate": None, "note": "spare – add confirmed tier"},
        {"tier": "T6", "w": None, "h": None, "l_from": None, "l_to": None, "t_from": None, "t_to": None, "rate": None, "note": "spare – add confirmed tier"},
    ],
}

LINE_NUM = ("units", "gw", "cbm", "l", "w", "h", "override")
HEAD_NUM = ("fx", "extra_km", "vehicles", "extra_manual", "loose_trucks", "loose_override", "facilitation", "fuel")
LABEL = {"units": "Units", "gw": "Gross weight (kg)", "cbm": "CBM", "l": "Length (m)", "w": "Width (m)", "h": "Height (m)",
         "override": "Override rate/unit (KES)", "fx": "Exchange rate", "extra_km": "Extra km", "vehicles": "Vehicles",
         "extra_manual": "Extra distance KES", "loose_trucks": "No. of trucks", "loose_override": "Loose transport KES",
         "facilitation": "Facilitation KES", "fuel": "Fuel KES", "amount": "Amount"}
ALIASES = {
    "_help": "QTY (UNITS, PCS), GW (KG), TONNES, CBM, L (LENGTH), W (WIDTH), H (HEIGHT), FX",
    "QTY": "units", "QUANTITY": "units", "UNITS": "units", "UNIT": "units", "PCS": "units", "PC": "units", "PIECES": "units",
    "PIECE": "units", "NOS": "units", "PKGS": "units", "PACKAGES": "units",
    "GW": "gw", "KG": "gw", "KGS": "gw", "GROSSWEIGHT": "gw", "WEIGHT": "gw", "GROSSWEIGHTKG": "gw",
    "TONNES": "tonnes", "TONS": "tonnes", "T": "tonnes", "GROSSTONNES": "tonnes",
    "CBM": "cbm", "VOL": "cbm", "VOLUME": "cbm", "M3": "cbm",
    "L": "l", "LENGTH": "l", "LENGTHM": "l", "W": "w", "WIDTH": "w", "WIDTHM": "w", "H": "h", "HEIGHT": "h", "HEIGHTM": "h",
    "FX": "fx", "RATE": "fx", "EXCHANGERATE": "fx",
}


# ------------------------------------------------------------------ rates (data\loose_cargo_rates.json, kept by updates)
def _merge(base, over):
    out = copy.deepcopy(base)
    for k, v in (over or {}).items():
        if isinstance(v, dict) and isinstance(out.get(k), dict):
            out[k] = _merge(out[k], v)
        else:
            out[k] = v
    return out


def load_rates(data_dir):
    p = os.path.join(data_dir, RATES_FILE)
    try:
        with open(p, encoding="utf-8") as f:
            return _merge(DEFAULT_RATES, json.load(f))
    except (OSError, ValueError):
        return copy.deepcopy(DEFAULT_RATES)


def _n(v):
    if v is None or v == "":
        return None
    if isinstance(v, bool):
        return None
    try:
        return float(str(v).replace(",", "").strip())
    except ValueError:
        return None


def save_rates(data_dir, rates):
    r = _merge(DEFAULT_RATES, {})
    r["vat"] = _n(rates.get("vat")) if _n(rates.get("vat")) is not None else r["vat"]
    if r["vat"] > 1:
        r["vat"] /= 100
    if _n(rates.get("fx")):
        r["fx"] = _n(rates.get("fx"))
    for k, c in (rates.get("charges") or {}).items():
        if k not in r["charges"]:
            continue
        d = r["charges"][k]
        if "rate" in d and "rate" in c:
            d["rate"] = _n(c.get("rate"))
        if c.get("cur") in ("USD", "KES") and "cur" in d:
            d["cur"] = c["cur"]
        if "vat" in c:
            d["vat"] = bool(c["vat"])
        if k == "transport_loose" and c.get("basis") in ("Per tonne", "Per truck"):
            d["basis"] = c["basis"]
    tiers = rates.get("tiers")
    if isinstance(tiers, list) and tiers:
        out = []
        for i, t in enumerate(tiers[:10]):
            out.append({"tier": str(t.get("tier") or f"T{i + 1}")[:6], **{k: _n(t.get(k)) for k in ("w", "h", "l_from", "l_to", "t_from", "t_to", "rate")},
                        "note": str(t.get("note") or "")[:80]})
        r["tiers"] = out
    p = os.path.join(data_dir, RATES_FILE)
    with _lock:
        tmp = p + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(r, f, indent=1, ensure_ascii=False)
        os.replace(tmp, p)
    return r


# ------------------------------------------------------------------ formulas (=...), same safe evaluator as the duty screens
def resolve(job):
    """Return (job copy with numbers, errors). Formulas are kept in line['_f'][k], job['header_f'][k], other['_f']['amount']."""
    j = copy.deepcopy(job or {})
    h = j.setdefault("header", {})
    lines = j.setdefault("lines", [])
    others = j.setdefault("others", [])
    hf = {k: v for k, v in (j.get("header_f") or {}).items() if k in HEAD_NUM and is_formula(v)}
    errors, memo, stack = [], {}, []

    def guard(key, fn):
        if key in memo:
            if isinstance(memo[key], Exception):
                raise FormulaError(f"it uses {key[-1].upper()}, which has an error")
            return memo[key]
        if key in stack:
            raise Cycle("circular reference (" + " → ".join(LABEL.get(k[-1], k[-1]) for k in stack[stack.index(key):] + [key]) + ")")
        stack.append(key)
        try:
            v = fn()
        except Cycle:
            raise
        except FormulaError as e:
            memo[key] = e
            raise
        finally:
            stack.pop()
        memo[key] = v
        return v

    def head(k):
        def fn():
            if k in hf:
                return evaluate(hf[k], lambda n: head("fx") if n == "fx" else _no(n), ALIASES)
            return _n(h.get(k)) or 0.0
        return guard(("H", k), fn)

    def field(i, k):
        lf = {a: b for a, b in ((lines[i].get("_f") or {}).items()) if is_formula(b)}

        def fn():
            if k in lf:
                return evaluate(lf[k], lambda n: ref(i, n), ALIASES)
            return _n(lines[i].get(k)) or 0.0
        return guard(("L", i, k), fn)

    def ref(i, n):
        if n == "fx":
            return head("fx")
        if n == "tonnes":
            return field(i, "gw") / 1000
        return field(i, n)

    def _no(n):
        raise FormulaError(f"{n.upper()} can only be used on a cargo line")

    def run(where, i, k, src, fn):
        try:
            v = fn()
            return round(v, 9) if isinstance(v, float) else v
        except FormulaError as e:
            errors.append({"where": where, "i": i, "k": k, "formula": src, "msg": str(e)})
            return None

    for k, src in hf.items():
        v = run("header", None, k, src, lambda k=k: head(k))
        h[k] = v if v is not None else 0.0
    for i, l in enumerate(lines):
        for k, src in (l.get("_f") or {}).items():
            if k in LINE_NUM and is_formula(src):
                v = run("line", i, k, src, lambda i=i, k=k: field(i, k))
                l[k] = v if v is not None else 0.0
    for i, o in enumerate(others):
        src = (o.get("_f") or {}).get("amount")
        if is_formula(src):
            v = run("other", i, "amount", src, lambda src=src: evaluate(src, lambda n: head("fx") if n == "fx" else _no(n), ALIASES))
            o["amount"] = v if v is not None else 0.0
    return j, errors


# ------------------------------------------------------------------ calculation
MACH_RE = re.compile(r"\b(excavators?|loaders?|cranes?|graders?|trucks?|rollers?|machines?|machinery|bulldozers?|dozers?|forklifts?|"
                     r"tractors?|backhoes?|compactors?|generators?|vehicles?|trailers?|tippers?|pavers?|drills?|drilling\s+rigs?|"
                     r"crushers?|screens?|vibrating|feeders?|conveyors?|hoppers?|mixers?|pumps?\s+trucks?)\b|"
                     r"crusher|excavator|bulldozer|forklift|loader|grader|vibrating|conveyor", re.I)   # last part: also inside run-together OCR text
LOOSE_RE = re.compile(r"\b(coils?|billets?|plates?|bars?|pipes?|beams?|h-beams?|sheets?|rods?|wires?|tubes?|steel|bundles?|pallets?|bags?|"
                      r"cases?|crates?|cartons?|drums?|angles?|channels?)\b", re.I)


def guess_type(desc):
    d = desc or ""
    if MACH_RE.search(d):
        return "Machinery"
    if LOOSE_RE.search(d):
        return "Loose Package"
    return ""


def _tier(rates, w, h, l, wpu):
    for t in rates["tiers"]:
        if t.get("rate") in (None, ""):
            continue
        need = [t.get(k) for k in ("w", "h", "l_from", "l_to", "t_from", "t_to")]
        if any(x is None for x in need):
            continue
        if w < t["w"] and h < t["h"] and t["l_from"] <= l < t["l_to"] and t["t_from"] <= wpu < t["t_to"]:
            return t
    return None


def calc(job, rates):
    """job: {header, lines, others} with numbers (after resolve). Returns lines, summary rows, totals and flags."""
    h = job.get("header") or {}
    fx = _n(h.get("fx")) or 0.0
    vat_rate = rates.get("vat", 0.16)
    default_type = h.get("default_type") or "Loose Package"
    out, flags = [], []
    for i, l in enumerate(job.get("lines") or []):
        units, gw, cbm = _n(l.get("units")), _n(l.get("gw")), _n(l.get("cbm"))
        L, W, H, ov = _n(l.get("l")), _n(l.get("w")), _n(l.get("h")), _n(l.get("override"))
        empty = not (l.get("desc") or "").strip() and units in (None, 0) and gw in (None, 0) and cbm in (None, 0)
        r = {"i": i, "type": "", "tonnes": None, "chargeable": None, "wpu": None, "tier": "", "tier_rate": None, "transport": 0.0, "flag": "", "level": ""}
        if empty:
            out.append(r); continue
        typ = l.get("type") if l.get("type") in TYPES else default_type
        r["type"] = typ
        r["tonnes"] = None if gw in (None,) else gw / 1000
        r["chargeable"] = max(r["tonnes"] or 0.0, cbm or 0.0)
        if typ == "Machinery":
            if r["tonnes"] is not None:
                r["wpu"] = r["tonnes"] / max(1.0, units or 0.0)
            if not units or not gw or not L or not W or not H:
                r["tier"], r["flag"], r["level"] = "MISSING DATA", "MISSING units/weight/L/W/H", "error"
            else:
                t = _tier(rates, W, H, L, r["wpu"])
                if t:
                    r["tier"], r["tier_rate"] = t["tier"], t["rate"]
                    r["flag"] = "OK – override used" if ov else "OK – " + t["tier"]
                    r["level"] = "warn" if ov else "ok"
                else:
                    r["tier"] = "NOT COVERED"
                    r["flag"], r["level"] = ("Not covered – override used", "warn") if ov else ("NOT COVERED – CONFIRM RATE", "error")
            if ov:
                r["transport"] = ov * (units or 0)
            elif r["tier_rate"]:
                r["transport"] = r["tier_rate"] * (units or 0)
        else:
            if gw in (None, 0) and cbm in (None, 0):
                r["flag"], r["level"] = "MISSING weight/CBM", "error"
            elif gw in (None, 0):
                r["flag"], r["level"] = "MISSING weight – chargeable uses CBM only", "error"
            elif cbm in (None, 0):
                r["flag"], r["level"] = "MISSING CBM – chargeable uses weight only", "error"
            else:
                r["flag"], r["level"] = "Loose – transport in summary", "ok"
        out.append(r)

    used = [r for r in out if r["type"]]
    lines = job.get("lines") or []
    TOTFT = sum(r["chargeable"] or 0 for r in used)
    LFT = sum(r["chargeable"] or 0 for r in used if r["type"] == "Loose Package")
    MU = sum(_n(lines[r["i"]].get("units")) or 0 for r in used if r["type"] == "Machinery")
    LT = sum(r["tonnes"] or 0 for r in used if r["type"] == "Loose Package")
    C = rates["charges"]
    rows = []

    def row(key, name, basis, qty, rate, cur, kes, vat, flag="", custom=False):
        usd = (kes / fx if fx else 0.0)
        vk = kes * vat_rate if vat else 0.0
        rows.append({"key": key, "name": name, "basis": basis, "qty": qty, "rate": rate, "cur": cur, "usd": usd, "kes": kes,
                     "vat": bool(vat), "vat_kes": vk, "total": kes + vk, "flag": flag, "custom": custom})

    def std(key, qty, basis):
        c = C[key]; rate = c.get("rate") or 0.0
        kes = qty * rate * fx if c.get("cur") == "USD" else qty * rate
        row(key, c["label"], basis, qty, c.get("rate"), c.get("cur"), kes, c.get("vat"))

    std("wharfage", TOTFT, "Rate × chargeable qty (all lines)")
    std("shore", TOTFT, "Rate × chargeable qty (all lines)")
    std("shipping", 1 if TOTFT > 0 else 0, "Fixed per job")
    std("agency_loose", LFT, "Rate × chargeable qty (loose lines)")
    std("agency_mach", MU, "Rate × units (machinery lines)")
    fac = _n(h.get("facilitation")) or 0.0
    row("facilitation", C["facilitation"]["label"], "Manual amount", None, None, "KES", fac, C["facilitation"].get("vat"))
    fuel = _n(h.get("fuel"))
    row("fuel", C["fuel"]["label"], "Manual input – applies only if machinery", None, None, "KES", (fuel or 0.0) if MU > 0 else 0.0,
        C["fuel"].get("vat"), "Enter fuel amount if any" if MU > 0 and fuel is None else "")
    bad = [r for r in used if r["type"] == "Machinery" and r["level"] == "error"]
    row("transport_mach", C["transport_mach"]["label"], "Tier rate × units (see cargo lines)", MU, None, "KES",
        sum(r["transport"] for r in used if r["type"] == "Machinery"), C["transport_mach"].get("vat"),
        "NOT COVERED / MISSING – see line flags" if bad else "")
    tl = C["transport_loose"]; per_truck = tl.get("basis") == "Per truck"
    trucks, lov = _n(h.get("loose_trucks")), _n(h.get("loose_override"))
    q = (trucks or 0.0) if per_truck else LT
    if lov is not None:
        kes, basis = lov, "Manual override"
    else:
        kes, basis = (q * tl["rate"] if tl.get("rate") else 0.0), "Rate " + (tl.get("basis") or "Per tonne").lower()
        if tl.get("cur") == "USD":
            kes *= fx
    fl = ""
    if LT > 0 and lov is None and not tl.get("rate"):
        fl = "CONFIRM RATE – loose transport rate (Rates)"
    elif LT > 0 and lov is None and per_truck and trucks is None:
        fl = "Enter no. of trucks"
    row("transport_loose", tl["label"], basis, q, tl.get("rate"), tl.get("cur"), kes, tl.get("vat"), fl)
    ek = C["extra_km"]; km, veh, man = _n(h.get("extra_km")), _n(h.get("vehicles")), _n(h.get("extra_manual"))
    VEH = veh if veh is not None else max(1.0, MU + ((trucks or 0.0) if per_truck else 0.0))
    if man is not None:
        kes, basis = man, "Manual amount"
    else:
        kes = km * ek["rate"] * VEH if (km and ek.get("rate")) else 0.0
        if ek.get("cur") == "USD":
            kes *= fx
        basis = f"Extra km × KES/km × {VEH:g} vehicle(s)"
    dest = (h.get("destination") or "").strip().lower()
    fl = ""
    if dest and dest != "nairobi" and km is None and man is None:
        fl = "ENTER EXTRA DISTANCE"
    elif km is not None and man is None and not ek.get("rate"):
        fl = "CONFIRM KES/km – Rates"
    row("extra_km", ek["label"], basis, km, ek.get("rate"), ek.get("cur"), kes, ek.get("vat"), fl)
    # other charges added by the user
    for k, o in enumerate(job.get("others") or []):
        amt = _n(o.get("amount")) or 0.0
        name = (o.get("name") or "").strip()
        if not name and not amt:
            continue
        cur = o.get("cur") if o.get("cur") in ("USD", "KES") else "KES"
        kes = amt * fx if cur == "USD" else amt
        row(f"other{k}", name or f"Other charge {k + 1}", "Added by user", None, amt, cur, kes, bool(o.get("vat")),
            "" if name else "Give this charge a name", True)

    for r in out:
        if r["level"] == "error":
            flags.append(f"Line {r['i'] + 1}: {r['flag']}")
    for r in rows:
        if r["flag"]:
            flags.append(f"{r['name']}: {r['flag']}")
    if not fx:
        flags.append("Enter the exchange rate (KES per USD)")
    tot = {k: sum(r[k] for r in rows) for k in ("usd", "kes", "vat_kes", "total")}
    sums = {"units": sum(_n(l.get("units")) or 0 for l in lines), "gw": sum(_n(l.get("gw")) or 0 for l in lines),
            "cbm": sum(_n(l.get("cbm")) or 0 for l in lines), "tonnes": sum(r["tonnes"] or 0 for r in used),
            "chargeable": TOTFT, "loose_ft": LFT, "mach_units": MU, "loose_tonnes": LT,
            "transport": sum(r["transport"] for r in used)}
    return {"lines": out, "summary": rows, "totals": tot, "sums": sums, "flags": flags,
            "grand_kes": tot["total"], "grand_usd": tot["total"] / fx if fx else 0.0,
            "status": "⚠ CHECK RED FLAGS – total excludes unconfirmed / missing rates" if flags else "✓ No open flags"}


def run(job, rates):
    j, errs = resolve(job)
    res = calc(j, rates)
    for e in errs:
        where = f"Line {e['i'] + 1} " if e["where"] == "line" else ("Other charge %d " % (e["i"] + 1) if e["where"] == "other" else "")
        res["flags"].insert(0, f"{where}{LABEL.get(e['k'], e['k'])}: formula {e['formula']} cannot be calculated – {e['msg']}. Counted as 0 until fixed.")
    if errs:
        res["status"] = "⚠ CHECK RED FLAGS – total excludes unconfirmed / missing rates"
    res["errors"] = errs
    res["resolved"] = {"header": {k: j["header"].get(k) for k in (j.get("header_f") or {})},
                       "lines": [{k: l.get(k) for k in (l.get("_f") or {})} for l in j["lines"]],
                       "others": [{"amount": o.get("amount")} if (o.get("_f") or {}).get("amount") else {} for o in j["others"]]}
    return j, res


# ------------------------------------------------------------------ packing list -> cargo lines
F_SYN = {
    "no": [(r"^序号$|^no\.?$|^s/?n$|^item\s*no|^item$|^sr\.?\s*no|^#$|^编号$", 8)],
    "desc": [(r"english\s*(description|name)|英文品名|英文名称", 9),
             (r"descrip|commodity|goods", 7), (r"item|product|name|cargo|particular", 6), (r"品名|名称|货物", 5)],
    "units": [(r"q'?\.?ty|quantity|units?\b|pcs|pieces|nos\b|no\.?\s*of\s*(pkgs|packages|pcs|units)|pkgs?|packages?|coils?|bundles?|ctns?|cartons?|件数|数量|台数", 6)],
    "gw": [(r"g\.?\s?w|gross|毛重", 9), (r"weight|wt\b|kgs?\b|\bmt\b|tonn|tons?|重量", 5)],
    "nw": [(r"n\.?\s?w\b|net\s*w|净重", 7)],
    "cbm": [(r"cbm|volume|vol\b|m3|m³|meas|体积|立方", 8)],
    "l": [(r"^l\b|length|^len|\blong\b|^长", 7)],
    "w": [(r"^w\b|width|wide|breadth|^宽", 7)],
    "h": [(r"^h\b|height|high|^高", 7)],
    "dims": [(r"dimension|dims?\b|size|l\s*[x×*]\s*w\s*[x×*]\s*h|measurement|尺寸", 6)],
}
SKIP = re.compile(r"\btotal\b|sub-?total|grand|合\s*计|总\s*计|^say\b", re.I)
PER = re.compile(r"per\s*(unit|pc|piece|pkg|package)|/\s*(unit|pc|pcs|pkg)|each|unit\s*(weight|wt|cbm)", re.I)


def _cell(v):
    if v is None:
        return ""
    if isinstance(v, float) and v.is_integer():
        v = int(v)
    return str(v).replace("\n", " ").strip()


def _num(v):
    if isinstance(v, bool) or v in (None, ""):
        return None
    if isinstance(v, (int, float)):
        return float(v)
    s = str(v).strip().replace(",", "")
    m = re.match(r"^(-?\d+(?:\.\d+)?)\s*(kgs?|mts?|tons?|t|cbm|m3|m³|pcs|units?|nos|m|cm|mm)?\.?$", s, re.I)
    return float(m.group(1)) if m else None


def read_grids(path):
    if path.lower().endswith(".csv"):
        raw = open(path, "rb").read()
        for enc in ("utf-8-sig", "cp1252", "latin-1"):
            try:
                txt = raw.decode(enc); break
            except UnicodeDecodeError:
                continue
        try:
            dialect = csv.Sniffer().sniff(txt[:4000], delimiters=",;\t")
        except csv.Error:
            dialect = csv.excel
        return [("CSV", [row for row in csv.reader(txt.splitlines(), dialect)])]
    from .plimport import read_workbook
    return read_workbook(path)


def _score(text):
    t = text.lower().strip()
    best = {}
    for f, pats in F_SYN.items():
        for p, s in pats:
            if t and re.search(p, t, re.I):
                best[f] = max(best.get(f, 0), s)
    return best


def _unit_of(text):
    t = text.lower()
    if "毫米" in t: return "mm"
    if "厘米" in t: return "cm"
    if "米" in t: return "m"
    if re.search(r"\(\s*mm\s*\)|\bmm\b", t): return "mm"
    if re.search(r"\(\s*cm\s*\)|\bcm\b", t): return "cm"
    if re.search(r"\(\s*m\s*\)|\bmeters?\b|\bmetres?\b|\bm\b", t): return "m"
    return None


def _find_header(grid):
    best = (0, None, None)
    for r, row in enumerate(grid[:40]):
        cols, total = {}, 0
        for c, v in enumerate(row):
            sc = _score(_cell(v))
            for f, s in sc.items():
                if s > cols.get(f, (0, None))[0] or (f not in cols):
                    if f in cols and cols[f][0] >= s:
                        continue
                    cols[f] = (s, c)
        # one column per field; a column can only serve its best field
        taken, final = {}, {}
        for f, (s, c) in sorted(cols.items(), key=lambda x: -x[1][0]):
            if c in taken:
                continue
            taken[c] = f; final[f] = c; total += s
        if ("gw" in final or "cbm" in final or "dims" in final or "l" in final) and total > best[0]:
            best = (total, r, final)
    return best[1], best[2]


LOW_CONF = 0.5          # OCR confidence below this -> the cell is highlighted for checking


def _num_ocr(v):
    """Numbers read from a picture: '3,8' is a decimal comma, 'O'/'o' read for 0, 'l'/'I' for 1, stray spaces."""
    if isinstance(v, (int, float)) and not isinstance(v, bool):
        return float(v)
    s = str(v or "").strip()
    if re.fullmatch(r"\d+,\d{1,2}", s):
        s = s.replace(",", ".")
    s = re.sub(r"(?<=\d)[Oo]|[Oo](?=\d)", "0", s)
    s = re.sub(r"(?<=\d)[lI|]|[lI|](?=\d)", "1", s)
    s = re.sub(r"(?<=\d)\s+(?=\d{3}\b)", "", s)
    return _num(s)


def _units(v):
    n = _num(v)
    if n is not None:
        return n
    m = re.match(r"^\s*(\d+(?:\.\d+)?)\s*[^\d\s.]{0,8}\s*$", str(v or ""))
    return float(m.group(1)) if m else None


def _dims(s):
    m = re.search(r"(\d+(?:\.\d+)?)\s*[x×*]\s*(\d+(?:\.\d+)?)\s*[x×*]\s*(\d+(?:\.\d+)?)\s*(mm|cm|m)?", str(s or ""), re.I)
    return (float(m.group(1)), float(m.group(2)), float(m.group(3)), (m.group(4) or "").lower() or None) if m else None


def _to_m(v, unit):
    if v is None:
        return None
    if unit == "mm" or (unit is None and v > 1000):
        return v / 1000
    if unit == "cm" or (unit is None and v > 25):
        return v / 100
    return v


IMAGE_EXT = (".jpg", ".jpeg", ".png", ".webp", ".bmp", ".tif", ".tiff", ".gif")


def parse_packing_list(path):
    """Return {"lines": [...], "notes": [...], "sheet": name, "header_row": n, "source": ...} for the loose cargo screen.
    Spreadsheets (.xlsx/.xls/.csv), images (OCR) and PDFs (text, or OCR when scanned)."""
    ext = os.path.splitext(path)[1].lower()
    if ext in IMAGE_EXT or ext == ".pdf":
        return _parse_visual(path, ext)
    best = None
    for name, grid in read_grids(path):
        hr, cols = _find_header(grid)
        if hr is None:
            continue
        n = sum(1 for row in grid[hr + 1:] if any(_num(x) is not None for x in row))
        if best is None or n > best[3]:
            best = (name, grid, (hr, cols), n)
    if not best:
        for name, grid in read_grids(path):    # v1.3.6: no column titles at all – e.g. a steel-coil weight list from the mill
            wl = _parse_weight_list(name, grid)
            if wl:
                return wl
        raise ValueError("No header row with weight / CBM / dimensions was found. Check that the file is a packing list.")
    name, grid, (hr, cols), _ = best
    return _parse_grid(name, grid, hr, cols)


def _parse_visual(path, ext):
    """Text PDFs are read here. Pictures and scanned PDFs are read by a separate worker process, so the picture reader
    (numpy / OpenCV / onnxruntime) is never loaded into the program itself – if it cannot run on a PC, only this upload fails."""
    from . import loose_ocr as O
    if ext == ".pdf" and O.pdf_has_text(path):
        return parse_visual_local(path, ext)
    return _ocr_worker(path)


def _ocr_worker(path, timeout=240):
    import json as _json, subprocess, sys
    from .loose_ocr import OcrUnavailable
    cmd = [sys.executable, "-m", "dutycalc.ocr_worker", path]
    flags = 0x08000000 if os.name == "nt" else 0          # CREATE_NO_WINDOW
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    try:
        p = subprocess.run(cmd, capture_output=True, timeout=timeout, cwd=root, creationflags=flags)
    except subprocess.TimeoutExpired:
        raise ValueError("reading the picture took too long – try a smaller or sharper picture, or the Excel file.")
    out = (p.stdout or b"").decode("utf-8", "replace").strip().splitlines()
    try:
        r = _json.loads(out[-1]) if out else None
    except ValueError:
        r = None
    if not isinstance(r, dict):
        err = (p.stderr or b"").decode("utf-8", "replace").strip().splitlines()[-1:] or [f"exit code {p.returncode}"]
        raise OcrUnavailable(f"the picture reader could not run on this PC ({err[0][:200]}). Excel, CSV and text PDFs still work.")
    if r.get("error"):
        raise (OcrUnavailable if r.get("kind") == "unavailable" else ValueError)(r["error"])
    return r


def parse_visual_local(path, ext):
    from . import loose_ocr as O
    from PIL import Image
    pages, info = [], {}
    if ext == ".pdf":
        for kind, toks, img in O.pdf_pages(path):
            pages.append((kind, toks, img))
    else:
        toks, info = O.ocr_image(Image.open(path))
        pages.append(("ocr", toks, info.pop("img")))
    lines, notes, cols_out, srcs = [], [], {}, set()

    def parse_page(kind, toks, img, n):
        grid, conf, _ = O.tokens_to_grid(toks, _score, img if kind == "ocr" else None)
        if not grid:
            return None
        hr, cols = _find_header(grid)
        if hr is None:
            return None
        try:
            return _parse_grid(f"page {n}" if ext == ".pdf" else "image", grid, hr, cols, conf if kind == "ocr" else None, source=kind)
        except ValueError:
            return None

    def quality(r):
        if not r or not r["lines"]:
            return -1e9
        filled = sum(1 for l in r["lines"] for f in ("units", "gw", "cbm", "l", "w", "h") if l.get(f) is not None)
        return filled - 2 * sum(len(l.get("check") or []) for l in r["lines"])

    for n, (kind, toks, img) in enumerate(pages, 1):
        r = parse_page(kind, toks, img, n)
        if kind == "ocr" and (not r or any(l.get("check") for l in r["lines"])):
            # not a clean read: try again with the sheet flattened (phone photo taken at an angle) and keep the better one
            src_img = Image.open(path) if ext != ".pdf" else img
            toks2, info2 = O.ocr_image(src_img, flatten=True)
            if toks2:
                r2 = parse_page(kind, toks2, info2.pop("img"), n)
                if quality(r2) > quality(r):
                    r = r2; info = dict(info, flattened=True, rotated=info2.get("rotated", 0.0))
        if not r:
            continue
        lines += r["lines"]; cols_out = cols_out or r["columns"]; srcs.add(kind)
        notes += [x for x in r["notes"] if x not in notes]
    if not lines:
        raise ValueError("No packing-list table (titles such as weight / CBM / length) could be read from this "
                         + ("PDF." if ext == ".pdf" else "picture. Take a sharper, straight photo in good light, or upload the Excel file."))
    source = "ocr" if "ocr" in srcs else "pdf-text"
    if source == "ocr":
        nchk = sum(len(l.get("check") or []) for l in lines)
        notes.insert(0, f"Read from the {'scanned PDF' if ext == '.pdf' else 'picture'} with the offline text reader – check every value. "
                        + (f"{nchk} cell(s) were hard to read and are highlighted." if nchk else "No cell was flagged as hard to read."))
        if info.get("flattened"):
            notes.append("The photo was flattened (sheet edges found) before reading.")
        if info.get("rotated"):
            notes.append(f"The photo was straightened by {info['rotated']}°.")
    return {"lines": lines, "notes": notes, "sheet": "PDF" if ext == ".pdf" else "image", "header_row": 1, "columns": cols_out,
            "source": source, "pages": len(pages)}


def _parse_grid(name, grid, hr, cols, conf=None, source="sheet"):
    notes = []
    head = [_cell(v) for v in grid[hr]]
    num = _num if source in ("sheet", "pdf-text", "text") else _num_ocr
    # no title over the description column (e.g. "items1 cone crusher"): the text column on the left
    if "desc" not in cols:
        used = set(cols.values())
        best_c, best_n = None, 0
        for c in range(max(len(r) for r in grid[hr + 1:hr + 60] or [[]]) if grid[hr + 1:] else 0):
            if c in used:
                continue
            vals = [_cell(r[c]) for r in grid[hr + 1:hr + 60] if c < len(r) and _cell(r[c])]
            n = sum(1 for v in vals if re.search(r"[A-Za-z\u4e00-\u9fff]{3,}", v))
            if n > best_n:
                best_c, best_n = c, n
        if best_c is not None:
            cols = dict(cols, desc=best_c)
            head = head + [""] * (best_c + 1 - len(head)) if best_c >= len(head) else head
            head[best_c] = head[best_c] or "(untitled text column)"
    # 2-row headers: units such as (kg)/(cm) in the row below
    sub = [_cell(v) for v in grid[hr + 1]] if hr + 1 < len(grid) else []
    sub_is_head = sub and not any(_num(x) is not None for x in grid[hr + 1]) and any(_unit_of(x) or re.search(r"kg|cbm|m3", x, re.I) for x in sub)
    def htext(f):
        c = cols.get(f)
        if c is None:
            return ""
        return head[c] + (" " + sub[c] if sub_is_head and c < len(sub) else "")
    start = hr + (2 if sub_is_head else 1)
    gw_col = "gw" if "gw" in cols else ("nw" if "nw" in cols else None)
    if gw_col == "nw":
        notes.append("No gross-weight column – net weight used. Check the weights.")
    gw_text = htext(gw_col) if gw_col else ""
    gw_tonnes = bool(re.search(r"\bmts?\b|tonn|\btons?\b|\(t\)", gw_text, re.I))
    gw_per = bool(PER.search(gw_text)); cbm_per = bool(PER.search(htext("cbm")))
    lunit = {f: _unit_of(htext(f)) for f in ("l", "w", "h")}
    dims_unit = _unit_of(htext("dims"))
    lines, parts_merged = [], []
    for r in range(start, len(grid)):
        row = grid[r]
        g = lambda f: row[cols[f]] if f in cols and cols[f] < len(row) else None
        desc = _cell(g("desc"))
        if conf is not None and desc and "no" in cols and not _cell(g("no")):
            m = re.match(r"^(\d{1,3})\s*(?=[A-Za-z\u4e00-\u9fff])", desc)   # item number glued to the text: "1Hydraulic…"
            if m and not re.match(r"^\d{1,3}\s*(?:pcs|pc|sets?|units?|x)\b", desc, re.I):
                desc = desc[m.end():]
                if cols["no"] < len(row): row = list(row); row[cols["no"]] = m.group(1)
        if conf is not None and desc:            # OCR often drops spaces: "WheelLoaderLW500FN", "items1cone"
            desc = re.sub(r"(?<=[a-z])(?=[A-Z])|(?<=[a-z]\d)(?=[a-z]{3,})|(?<=[a-z]{3}\d)(?=[a-z])", " ", desc)
        txt = " ".join(_cell(x) for x in row)
        if is_summary_footer_row(desc) or (not desc and is_summary_footer_row(txt)):
            continue
        if SKIP.search(txt) and not re.search(r"[a-z]{4,}", re.sub(SKIP, "", txt), re.I) or (SKIP.search(desc) if desc else SKIP.search(txt)):
            continue
        units, gw, cbm = _units(g("units")), num(g(gw_col)) if gw_col else None, num(g("cbm"))
        L, W, H = num(g("l")), num(g("w")), num(g("h"))
        units_guess = False
        if "units" not in cols and (gw is not None or cbm is not None or L is not None):
            units = 1.0                              # no pieces column: one per line
        elif conf is not None and units is None and not _cell(g("units")) and (gw is not None or cbm is not None or L is not None):
            units, units_guess = 1.0, True           # picture: the pieces cell could not be read -> 1, highlighted
        if (L is None or W is None or H is None) and "dims" in cols:
            d = _dims(g("dims"))
            if d:
                L, W, H = d[0], d[1], d[2]
                lunit = {f: d[3] or dims_unit for f in ("l", "w", "h")}
        if not desc and all(x is None for x in (units, gw, cbm, L, W, H)):
            continue
        if all(x is None for x in (units, gw, cbm, L, W, H)):
            continue                                 # a heading / remark row
        # an un-numbered row without weight, CBM or size under a numbered item = a part packed with that item
        if "no" in cols and lines and _cell(g("no")) == "" and lines[-1].get("_numbered") and all(x is None for x in (gw, cbm, L, W, H)):
            part = desc + (f" ({_cell(g('units'))})" if _cell(g("units")) else "")
            lines[-1]["includes"] = (lines[-1].get("includes") + "; " if lines[-1].get("includes") else "") + part
            parts_merged.append(len(lines))
            continue
        u = units if units else 1.0
        if gw is not None:
            if gw_tonnes:
                gw *= 1000
            if gw_per:
                gw *= u
        L, W, H = _to_m(L, lunit["l"]), _to_m(W, lunit["w"]), _to_m(H, lunit["h"])
        cbm_note = ""
        if cbm is not None and cbm_per:
            cbm *= u
        if cbm is None and L and W and H:
            cbm = round(L * W * H * u, 3); cbm_note = "CBM from L×W×H"
        check = set()
        for f, key in (("units", "units"), (gw_col, "gw"), ("cbm", "cbm"), ("l", "l"), ("w", "w"), ("h", "h"), ("desc", "desc"), ("dims", "l")):
            if not f or f not in cols:
                continue
            c = cols[f]
            raw = _cell(row[c]) if c < len(row) else ""
            if conf is not None and c < len(conf[r]) and raw and conf[r][c] < LOW_CONF:
                check.add(key)
            if f != "desc" and raw and (num(raw) is None and not (f in ("units", "dims") and re.match(r"\s*\d", raw))):
                check.add(key)                        # text where a number should be
        if L and L > 40: check.add("l")
        if W and W > 8: check.add("w")
        if H and H > 8: check.add("h")
        if gw and u and gw / u > 200000: check.add("gw")
        if cbm and cbm > 3000: check.add("cbm")
        if units and units != int(units): check.add("units")
        if units_guess: check.add("units")
        lines.append({"desc": desc or f"Item {len(lines) + 1}", "type": guess_type(desc), "units": units, "gw": None if gw is None else round(gw, 3),
                      "cbm": cbm, "l": L, "w": W, "h": H, "override": None, "src_row": r + 1, "note": cbm_note,
                      "check": sorted(check) if (conf is not None or check) else [],
                      "_numbered": "no" in cols and _cell(g("no")) != ""})
    if parts_merged:
        notes.append(f"{len(parts_merged)} un-numbered row(s) without weight/CBM were kept with the item above as parts (line(s) "
                     + ", ".join(str(n) for n in sorted(set(parts_merged))) + ").")
    for l in lines:
        l.pop("_numbered", None)
        if l.get("includes"):
            l["desc"] = f"{l['desc']} – incl. {l.pop('includes')}"
    if any(l["note"] for l in lines):
        notes.append("CBM worked out from L×W×H × units where the packing list had no CBM (" + ", ".join(
            str(i + 1) for i, l in enumerate(lines) if l["note"]) + ").")
    if any(v for v in lunit.values()) or dims_unit:
        notes.append("Dimensions converted to metres (" + ", ".join(sorted({v for v in list(lunit.values()) + [dims_unit] if v})) + " in the file).")
    if gw_tonnes:
        notes.append("Weights were in tonnes – converted to kg.")
    if "units" not in cols and lines:
        notes.append("No pieces column – 1 piece per line assumed (change Units if needed).")
    return {"lines": lines, "notes": notes, "sheet": name, "header_row": hr + 1,
            "columns": {f: head[c] for f, c in cols.items()}}


def _col_letter(c):
    out = ""
    c += 1
    while c:
        c, r = divmod(c - 1, 26)
        out = chr(65 + r) + out
    return out


def _weight_list(grid):
    """Find a header-less weight list: groups of rows where a PIECES cell (count) starts a group, the piece weights follow
    in the columns to its right (possibly over several rows) and a TOTAL cell = the sum of the piece weights. Every group must
    add up (pieces = number of weights and/or total = sum) – otherwise this is not such a list. Returns (count_col, total_col,
    blocks) or None."""
    rows = [list(r) for r in grid]
    if not rows:
        return None
    ncol = max(len(r) for r in rows)
    cell = lambda r, c: rows[r][c] if c < len(rows[r]) else None
    best = None
    for t in range(2, ncol + 1):                               # total column (ncol = none: pieces + weights only)
        for c in list(range(t - 2, -1, -1)) + [None]:          # count column (None = no pieces column)
            first_w = (c + 1) if c is not None else None
            blocks, cur, bad = [], None, False
            for r in range(len(rows)):
                txt = " ".join(_cell(x) for x in rows[r])
                if SKIP.search(txt):
                    cur = None
                    continue
                cnt = _num(cell(r, c)) if c is not None else None
                tot = _num(cell(r, t))
                start = (cnt is not None and cnt.is_integer() and 1 <= cnt <= 2000) if c is not None else (tot is not None)
                lo = first_w if first_w is not None else 0
                if first_w is None:                            # weights = the numeric run just left of the total column
                    lo = t
                    while lo - 1 >= 0 and (_num(cell(r, lo - 1)) is not None or cell(r, lo - 1) in (None, "")) and lo - 1 > 0:
                        lo -= 1
                ws = [w for w in (_num(cell(r, k)) for k in range(lo, t)) if w is not None]
                if start:
                    cur = {"r": r, "count": int(cnt) if cnt is not None else None, "total": tot, "w": ws, "lo": lo}
                    blocks.append(cur)
                elif ws:
                    if cur is None or tot is not None:
                        bad = True; break
                    cur["w"] += ws
            if bad or not blocks:
                continue
            ok = True
            for b in blocks:
                w = b["w"]
                if not w or any(x <= 0 or x > 100000 for x in w):
                    ok = False; break
                sum_ok = b["total"] is not None and abs(b["total"] - sum(w)) <= max(0.6, 0.0005 * b["total"])
                cnt_ok = b["count"] is not None and b["count"] == len(w)
                if not (sum_ok and (cnt_ok or b["count"] is None)) and not (cnt_ok and b["total"] is None):
                    ok = False; break
            nw = sum(len(b["w"]) for b in blocks)
            if ok and nw >= 2 and (best is None or nw > best[0] or (nw == best[0] and c is not None and best[1] is None)):
                best = (nw, c, t, blocks)
    return best[1:] if best else None


def _parse_weight_list(name, grid):
    found = _weight_list(grid)
    if not found:
        return None
    c, t, blocks = found
    lines, notes = [], []
    for b in blocks:
        row = list(grid[b["r"]])
        left = range(0, c if c is not None else b["lo"])
        texts = [_cell(row[k]) for k in left if k < len(row) and _cell(row[k]) and _num(row[k]) is None]
        nums = [_cell(row[k]) for k in left if k < len(row) and _num(row[k]) is not None]
        size = next((x for x in texts if re.fullmatch(r"\d+(?:\.\d+)?\s*[*x×]\s*\d+(?:\.\d+)?", x)), None)
        desc = " ".join(texts) + (f" (lot {', '.join(nums)})" if nums else "")
        if size and min(b["w"]) >= 500 and not re.search(r"coil", desc, re.I):
            desc = "Coils " + desc                         # e.g. 630*0.7 = width × thickness (mm), pieces of tonnes
        total = b["total"] if b["total"] is not None else sum(b["w"])
        lines.append({"desc": desc.strip() or f"Item {len(lines) + 1}", "type": guess_type(desc), "units": float(b["count"] or len(b["w"])),
                      "gw": round(total, 3), "cbm": None, "l": None, "w": None, "h": None, "override": None, "src_row": b["r"] + 1,
                      "note": f"{len(b['w'])} piece(s): " + ", ".join(f"{x:,.0f}" for x in b["w"]) + " kg", "check": []})
    gw = sum(l["gw"] for l in lines)
    wcols = f"{_col_letter(blocks[0]['lo'])}–{_col_letter(t - 1)}"
    notes.append(f"This file has no column titles. It was read as a weight list: one line per group – "
                 + (f"pieces from column {_col_letter(c)}, " if c is not None else "")
                 + f"piece weights (kg) from columns {wcols}, group total from column {_col_letter(t)}. "
                 f"{len(lines)} group(s), {sum(len(b['w']) for b in blocks)} pieces, {gw:,.0f} kg – every group total matches its piece weights.")
    grand = [v for row in grid for v in row if _num(v) is not None and abs(_num(v) - gw) < 0.6]
    if grand and len(lines) > 1:
        notes.append(f"Grand total in the file: {_num(grand[0]):,.0f} kg ✔ (same as the lines).")
    notes.append("There is no CBM in this file – type the CBM if known (chargeable = higher of tonnes and CBM). Check the descriptions.")
    return {"lines": lines, "notes": notes, "sheet": name, "header_row": None, "layout": "weight-list",
            "columns": dict(({"units": _col_letter(c)} if c is not None else {}), gw=f"{wcols} (total {_col_letter(t)})")}


# ------------------------------------------------------------------ Excel costing
def export_xlsx(job, res, rates, path):
    from openpyxl import Workbook
    from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
    NAVY = PatternFill("solid", fgColor="1F3864"); LBL = PatternFill("solid", fgColor="D9E1F2"); TOT = PatternFill("solid", fgColor="BDD7EE")
    RED = PatternFill("solid", fgColor="FFC7CE"); AMB = PatternFill("solid", fgColor="FFE699")
    thin = Side(style="thin", color="A6A6A6"); BOX = Border(left=thin, right=thin, top=thin, bottom=thin)
    WH = Font(bold=True, color="FFFFFF"); B = Font(bold=True); WRAP = Alignment(wrap_text=True, vertical="center")
    KES = '#,##0.00'; N3 = '#,##0.000'
    h = job.get("header") or {}
    wb = Workbook(); ws = wb.active; ws.title = "Loose cargo costing"
    ws.merge_cells("A1:P1"); ws["A1"] = "CARGOKING EXPRESS LTD – LOOSE / BREAK-BULK CARGO COSTING"
    ws["A1"].font = Font(bold=True, size=15, color="FFFFFF"); ws["A1"].fill = NAVY; ws["A1"].alignment = Alignment(horizontal="center")
    ws.merge_cells("A2:P2"); ws["A2"] = "Mombasa port → Nairobi. Chargeable qty = HIGHER of gross tonnes and CBM per line."
    ws["A2"].font = Font(italic=True, color="404040")
    info = [("Client", h.get("client")), ("BL number", h.get("bl")), ("Date", h.get("date")), ("Cargo description", h.get("description")),
            ("Default cargo type", h.get("default_type") or "Loose Package"), ("Exchange rate (KES per USD)", _n(h.get("fx"))), ("Destination", h.get("destination"))]
    for i, (k, v) in enumerate(info):
        ws.cell(4 + i, 1, k).font = B; ws.cell(4 + i, 1).fill = LBL; ws.cell(4 + i, 3, v)
    r0 = 12
    hd = ["#", "Description", "Type", "Units", "Gross weight (kg)", "Gross tonnes", "CBM", "Chargeable (FT)", "Length (m)", "Width (m)",
          "Height (m)", "Weight/unit (t)", "Tier", "Tier rate/unit (KES)", "Override/unit (KES)", "Transport KES", "Status / flag"]
    for c, t in enumerate(hd, 1):
        x = ws.cell(r0, c, t); x.fill = NAVY; x.font = WH; x.alignment = Alignment(horizontal="center", wrap_text=True, vertical="center"); x.border = BOX
    ws.row_dimensions[r0].height = 32
    r = r0
    for l, x in zip(job.get("lines") or [], res["lines"]):
        if not x["type"]:
            continue
        r += 1
        vals = [x["i"] + 1, l.get("desc"), x["type"], _n(l.get("units")), _n(l.get("gw")), x["tonnes"], _n(l.get("cbm")), x["chargeable"],
                _n(l.get("l")), _n(l.get("w")), _n(l.get("h")), x["wpu"], x["tier"], x["tier_rate"], _n(l.get("override")), x["transport"] or None, x["flag"]]
        for c, v in enumerate(vals, 1):
            cc = ws.cell(r, c, v); cc.border = BOX
            cc.number_format = {4: '#,##0', 5: '#,##0.00', 6: N3, 7: N3, 8: N3, 12: N3, 14: KES, 15: KES, 16: KES}.get(c, '#,##0.00' if isinstance(v, float) else "General")
        if x["level"] == "error":
            ws.cell(r, 17).fill = RED; ws.cell(r, 17).font = Font(bold=True, color="9C0006")
        elif x["level"] == "warn":
            ws.cell(r, 17).fill = AMB
        for k, f in (l.get("_f") or {}).items():
            col = {"units": 4, "gw": 5, "cbm": 7, "l": 9, "w": 10, "h": 11, "override": 15}.get(k)
            if col and is_formula(f):
                from openpyxl.comments import Comment
                ws.cell(r, col).comment = Comment(f"Typed as formula: {f}", "Duty Calculator")
    r += 1
    s = res["sums"]
    ws.cell(r, 1, "TOTALS").font = B
    for c, v, fm in ((4, s["units"], '#,##0'), (5, s["gw"], '#,##0.00'), (6, s["tonnes"], N3), (7, s["cbm"], N3), (8, s["chargeable"], N3), (16, s["transport"], KES)):
        ws.cell(r, c, v).number_format = fm
    for c in range(1, 18):
        ws.cell(r, c).fill = TOT; ws.cell(r, c).font = B; ws.cell(r, c).border = BOX
    r += 2
    ws.merge_cells(start_row=r, start_column=1, end_row=r, end_column=17); ws.cell(r, 1, "COST SUMMARY").fill = NAVY; ws.cell(r, 1).font = WH
    r += 1
    sh = ["#", "Charge", "Basis", "Qty", "Rate", "Cur.", "USD", "KES (excl VAT)", "VAT?", "VAT KES", "Total KES incl VAT", "Flag / note"]
    for c, t in enumerate(sh, 1):
        x = ws.cell(r, c, t); x.fill = NAVY; x.font = WH; x.border = BOX
    first = r + 1
    for k, row in enumerate(res["summary"], 1):
        r += 1
        vals = [k, row["name"], row["basis"], row["qty"], row["rate"], row["cur"], row["usd"], row["kes"], "Yes" if row["vat"] else "No", row["vat_kes"], row["total"], row["flag"]]
        for c, v in enumerate(vals, 1):
            cc = ws.cell(r, c, v); cc.border = BOX
            if c in (4,):
                cc.number_format = N3
            elif c in (5, 7, 8, 10, 11):
                cc.number_format = KES
        if row["flag"]:
            ws.cell(r, 12).fill = RED; ws.cell(r, 12).font = Font(bold=True, color="9C0006")
        if row["custom"]:
            ws.cell(r, 2).fill = AMB
    r += 1
    ws.cell(r, 2, "TOTAL").font = B
    for c, key in ((7, "usd"), (8, "kes"), (10, "vat_kes"), (11, "total")):
        ws.cell(r, c, res["totals"][key]).number_format = KES
    for c in range(1, 13):
        ws.cell(r, c).fill = TOT; ws.cell(r, c).font = B; ws.cell(r, c).border = BOX
    r += 2
    ws.cell(r, 8, "GRAND TOTAL KES (incl VAT)").font = Font(bold=True, size=13)
    ws.cell(r, 11, res["grand_kes"]).number_format = '"KES "#,##0.00'; ws.cell(r, 11).font = Font(bold=True, size=13)
    ws.cell(r + 1, 8, "USD equivalent").font = B
    ws.cell(r + 1, 11, res["grand_usd"]).number_format = '"USD "#,##0.00'
    ws.cell(r, 1, res["status"]).font = Font(bold=True, size=12, color="9C0006" if res["flags"] else "006100")
    r += 3
    if res["flags"]:
        ws.cell(r, 1, "Flags to confirm:").font = B
        for f in res["flags"]:
            r += 1; ws.cell(r, 1, "• " + f).font = Font(color="9C0006")
        r += 1
    r += 1
    ws.cell(r, 1, f"Rates used: VAT {rates.get('vat', 0.16) * 100:g}%; wharfage {rates['charges']['wharfage']['rate']} {rates['charges']['wharfage']['cur']}/FT, "
                  f"shore handling {rates['charges']['shore']['rate']} {rates['charges']['shore']['cur']}/FT, shipping {rates['charges']['shipping']['rate']} "
                  f"{rates['charges']['shipping']['cur']}/job, agency loose {rates['charges']['agency_loose']['rate']:,.0f} KES/FT, machinery {rates['charges']['agency_mach']['rate']:,.0f} KES/unit.").font = Font(italic=True, size=9)
    ws.cell(r + 1, 1, "Prepared by Cargoking Express Ltd, Mombasa – quotation subject to confirmation of flagged items.").font = Font(italic=True, size=9, color="595959")
    widths = [5, 30, 13, 11, 14, 11, 10, 12, 11, 10, 11, 12, 13, 14, 14, 15, 32]
    from openpyxl.utils import get_column_letter
    for i, w in enumerate(widths, 1):
        ws.column_dimensions[get_column_letter(i)].width = w
    for c in range(2, 4):
        for rr in range(first, first + len(res["summary"])):
            ws.cell(rr, c).alignment = WRAP
    ps = ws.page_setup; ps.orientation = "landscape"; ps.paperSize = 9; ps.fitToWidth = 1; ps.fitToHeight = 0
    ws.sheet_properties.pageSetUpPr.fitToPage = True
    wb.save(path)
    return path
