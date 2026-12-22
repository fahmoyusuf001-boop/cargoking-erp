"""HS code checks: offline (bundled HS 2022 nomenclature + keyword/chapter rules) with an optional
online refinement (public UK Trade Tariff API, no key; heading text is HS-based to 6 digits).
A lookup failure NEVER blocks the calculation: online results are only extra text in a comment."""
import csv, json, os, re, threading, time, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
NOMEN = {}
CHAPTER_OF_SECTION = {}


def _load():
    if NOMEN:
        return
    path = os.path.join(HERE, "data_seed", "hs_nomenclature.csv")
    with open(path, encoding="utf-8") as f:
        for row in csv.DictReader(f):
            NOMEN[row["hscode"]] = row["description"]


def heading_text(code):
    _load()
    code = re.sub(r"\D", "", code or "")
    for n in (6, 4, 2):
        if len(code) >= n and code[:n] in NOMEN:
            return code[:n], NOMEN[code[:n]]
    return None, None


# --- keyword rules: (regex on description, allowed HS prefixes, suggestion, label) ---------------
# "Strong" product words. A line is flagged when its description matches a rule and the HS code
# starts with none of that rule's allowed prefixes (and fits no other matching rule).
RULES = [
    # Plastic film: BOPP / OPP / polypropylene is 3920.20, never PET 3920.62.
    (r"\bprinted\b.*\b(bopp|opp)\b|\b(bopp|opp)\b.*\bprinted\b|\bprinted\s+polypropylene\s*(film|sheet|foil)\b",
     ["39202090"], "39202090", "printed BOPP / polypropylene film"),
    (r"^(?!.*\bprinted\b).*(?:\b(bopp|opp)\b|\b(biaxially\s*)?oriented\s*polypropylene\b|\bpolypropylene\s*(film|sheet|foil)\b|\bpp\s*(film|sheet|foil)\b)",
     ["392020"], "39202010", "BOPP / polypropylene film"),
    (r"\bprinted\b.*\b(pet|polyester)\s*(film|sheet|foil)\b|\b(pet|polyester)\s*(film|sheet|foil)\b.*\bprinted\b",
     ["39206290"], "39206290", "printed PET / polyester film"),
    (r"^(?!.*\bprinted\b).*(?:\bpet\s*(film|sheet|foil)\b|\bpolyester\s*(film|sheet|foil)\b|\bpolyethylene\s*terephthalate\s*(film|sheet|foil)?\b)",
     ["392062"], "39206210", "PET / polyester film"),
    # Food supplements: 2106.90.91 at 0%. 2106.90.90 is not a valid Kenya line.
    (r"\b(food\s*)?supplements?\b|\b(spirulina|glucosamine|chondroitin|lecithin|chitosan|isomalto(?:-?oligosaccharide)?|saw\s*palmetto|multivitamins?|liquid\s*calcium|oyster\s*tablet)\b",
     ["21069091", "21069030"], "21069091", "food supplements"),
    (r"\b(cups?|mugs?|tumblers?|drinking glass(es)?|glassware|wine glass(es)?|glass (bottles?|jars?|bowls?|vases?))\b|玻璃杯|玻璃瓶",
     ["7013", "7010", "6911", "6912", "3924", "7323", "7615", "4823"], "7013", "glassware / cups"),
    (r"\b(float|tempered|toughened|laminated|safety|sheet|partition|window|mirror)\s*glass\b|^glass$|\bglass (sheets?|panels?)\b|玻璃",
     ["70"], "7005 / 7007", "glass"),
    (r"\b(chairs?|sofas?|stools?|benches?|seats?|seating)\b|椅|沙发",
     ["9401", "9402", "8708", "8714", "9403"], "9401", "seats/chairs"),
    (r"\b(furniture|tables?|desks?|wardrobes?|cabinets?|cupboards?|beds?|headboards?|shelv(es|ing))\b|家具|桌|柜",
     ["94", "8418", "8516", "8537", "7321", "8471", "7324", "6910", "4421", "8302", "9019", "8414", "9603", "9032"], "9403 / 9401", "furniture"),
    (r"\b(steel|iron|galvani[sz]ed|gi|ppgi|ppgl)\s*(coils?|rolls?|sheets?|plates?|strips?)\b|钢卷|钢板|铁皮板",
     ["72", "73"], "7208–7212 / 7225", "flat-rolled steel"),
    (r"\b(steel\s*(structures?|columns?|beams?|frames?|trusses?)|scaffold(ing)?|formwork|props?|steel\s*jacks?)\b|钢结构|钢柱",
     ["73", "72", "44", "76"], "7308", "steel structures"),
    (r"\b(angle(?!\s*(grinders?|valves?|cocks?|drills?|brackets?))|channel|h-?beam|i-?beam)\s*(steel|bars?|iron)?\b|角钢|槽钢",
     ["72", "73"], "7216", "steel sections"),
    (r"\b(pipes?|tubes?|hoses?)\b|管",
     ["73", "39", "40", "76", "74", "68", "69", "70", "84", "87", "59", "83"], "7304–7306 / 3917", "pipes/tubes"),
    (r"\b(screws?|bolts?|nuts?|washers?|rivets?|fasteners?)\b|螺丝|螺栓",
     ["7318", "7616", "3926", "7415", "8308", "7302"], "7318", "screws/bolts"),
    (r"\b(tiles?|ceramic|porcelain|sanitary|toilets?|wash\s*basins?|washbasins?|sinks?)\b|瓷砖|陶瓷|马桶",
     ["69", "73", "39", "68", "70", "94", "84"], "6907 / 6910", "ceramics / sanitary"),
    (r"\b(marble|granite|quartz|stone|slabs?|terrazzo)\b|石",
     ["68", "25", "69", "94"], "6802 / 6810", "stone"),
    (r"\b(paper|cartons?|boxes?|packaging|tissue|labels?)\b|纸",
     ["48", "39", "44", "49", "73", "76", "63", "42", "94"], "4819 / 4802", "paper/packaging"),
    (r"\b(tyres?|tires?)\b|轮胎",
     ["4011", "4012", "4013", "8708", "8714", "8716"], "4011", "tyres"),
    (r"\bfilters?\b|滤", ["8421", "8708", "5911", "8414", "3926", "8473", "9004"], "8421", "filters"),
    (r"\bpumps?\b|泵", ["8413", "8414"], "8413", "pumps"),
    (r"\bcompressors?\b", ["8414", "8418"], "8414", "compressors"),
    (r"\bsolar\s*(panels?|modules?|cells?)\b|\bpv\s*modules?\b|光伏", ["8541"], "8541", "solar panels"),
    (r"\binverters?\b|逆变器", ["8504"], "8504", "inverters"),
    (r"\bbatter(y|ies)\b|电池", ["8506", "8507"], "8507", "batteries"),
    (r"\b(led|lamps?|lights?|lighting|bulbs?|floodlights?)\b|灯", ["9405", "8539", "8512", "8513", "9403", "8541"], "9405 / 8539", "lighting"),
    (r"\b(cables?|electric\s*wires?)\b|电缆|电线", ["8544", "7312", "7413", "7614", "8536"], "8544", "cables"),
    (r"\b(garments?|clothing|clothes|shirts?|t-?shirts?|trousers?|dresses?|jackets?)\b|服装",
     ["61", "62", "63", "65"], "61 / 62", "garments"),
    (r"\b(shoes?|footwear|slippers?|sandals?|boots)\b|鞋|拖鞋", ["64"], "64", "footwear"),
    (r"\b(non-?woven|fabrics?|textiles?)\b|无纺布|布", ["50", "51", "52", "53", "54", "55", "56", "58", "59", "60", "63"], "5603 / 5407", "textiles"),
    (r"\b(electric\s*motors?|motors?)\b|电机", ["8501", "8407", "8408", "8412", "8483", "8503"], "8501", "motors"),
    (r"\bgenerators?\b|发电机", ["8502", "8501", "8511"], "8502", "generators"),
    (r"\b(lubricating|engine|lube)\s*oil\b|润滑油", ["2710", "3403"], "2710", "lubricating oil"),
    (r"\b(paints?|varnish|coatings?)\b|油漆|涂料", ["3208", "3209", "3210", "3214"], "3208 / 3209", "paints"),
    (r"\bfishing\s*nets?\b|渔网", ["5608"], "5608", "fishing nets"),
    (r"\b(ropes?|twine)\b|绳", ["5607", "7312", "5609"], "5607 / 7312", "rope"),
    (r"\b(medals?|trophies)\b|奖牌", ["7117", "8306", "3926", "7113", "9503", "4911"], "8306 / 3926", "medals"),
    (r"\b(spare parts?|auto parts?|car parts?)\b", ["87", "84", "85", "40", "73", "39", "68"], "8708", "vehicle parts"),
    (r"\b(trucks?|lorr(y|ies)|vehicles?|cars?|tractors?|trailers?)\b", ["87", "84"], "8701–8716", "vehicles"),
    (r"\bdoors?\b|门", ["44", "73", "76", "39", "70", "94", "83"], "4418 / 7308 / 7610", "doors"),
    (r"\bwindows?\b|窗", ["44", "73", "76", "39", "70"], "7610 / 3925", "windows"),
    (r"\b(aluminium|aluminum)\b|铝", ["76", "73", "83", "84", "85", "94", "87"], "76", "aluminium articles"),
    (r"\bprinters?\b", ["8443"], "8443", "printers"),
    (r"\b(elevators?|lifts?)\b|电梯", ["8428", "8431"], "8428", "lifts"),
]
DEFAULT_CODE = {"BOPP / polypropylene film": "39202010", "printed BOPP / polypropylene film": "39202090",
                "PET / polyester film": "39206210", "printed PET / polyester film": "39206290",
                "food supplements": "21069091",
                "glassware / cups": "70132800", "solar panels": "85414300", "seats/chairs": "94017900",
                "furniture": "94036000", "glass": "70052900", "flat-rolled steel": "72085400", "steel structures": "73089099",
                "inverters": "85044000", "batteries": "85076000", "tyres": "40112000", "garments": "62034200",
                "footwear": "64029900", "screws/bolts": "73181500", "lighting": "94054200"}
# Kenya 8-digit lines that replace a withdrawn / invalid CET code (Customs Desk).
# 21069090 is not a valid Kenya line: food supplements are 21069091 @ 0%, other 21069099 @ 25%.
INVALID_HS = {
    "21069090": {
        "message": "HS 21069090 is invalid. Use 21069091 at 0% for food supplements, or 21069099 at 25% for other.",
        "alternatives": {"21069091": 0.0, "21069099": 0.25},
    },
}
# 8-digit Kenya lines not in the bundled EAC CET 2022 extract.
NATIONAL_HS = {
    "21069091": {"d": "Food supplements", "h": "Food preparations not elsewhere specified or included.", "u": "kg", "r": "0%"},
    "21069099": {"d": "Other", "h": "Food preparations not elsewhere specified or included.", "u": "kg", "r": "25%"},
}

GENERIC = re.compile(
r"^(equipment\s*)?(accessories|accessory|spare\s*parts?|parts|goods|items?|general\s*cargo|mixed\s*goods|sundr(y|ies)|samples?)$", re.I)


def check_hs_format(hs):
    hs = (hs or "").strip()
    if not hs:
        return ("warn", "No HS code entered.")
    if not re.fullmatch(r"\d+", hs):
        return ("error", f"HS code '{hs}' must be digits only (no dots or spaces).")
    bare = hs
    if bare in INVALID_HS:
        return ("error", INVALID_HS[bare]["message"])
    if len(hs) < 8:
        return ("error", f"HS code {hs} is too short: KRA entries use 8 digits (EAC CET).")
    if len(hs) > 8:
        return ("warn", f"HS code {hs} has {len(hs)} digits (looks like a Chinese export code). The template uses 8 digits: check the EAC CET code, e.g. {hs[:8]}.")
    _load()
    if hs[:2] not in NOMEN or hs[:2] in ("77",):
        return ("error", f"HS code {hs}: chapter {hs[:2]} does not exist.")
    if hs[:4] not in NOMEN:
        return ("error", f"HS code {hs}: heading {hs[:4]} does not exist in HS 2022.")
    if hs[:6] not in NOMEN and not hs[4:6] == "00":
        return ("warn", f"HS code {hs}: subheading {hs[:6]} is not in the HS 2022 list (it may be national or outdated). Confirm.")
    return None


_STOP = {"other", "others", "part", "parts", "accessories", "accessory", "articles", "article", "goods", "items", "item",
         "used", "spare", "spares", "sets", "set", "kits", "kit", "type", "assorted", "pcs", "pieces", "new"}


def _head(desc):
    """Head noun of an English item description: last word before 'with/for/and/of/,/('."""
    part = re.split(r"\s+(?:with|for|and|of|in|to)\s+|[,(/&+]", desc.lower())[0]
    words = [w for w in re.findall(r"[a-z]+", part) if w not in _STOP]
    return words[-1] if words else ""


_GENERIC_HEADS = {"machine", "machin", "equipment", "apparatu", "device", "tool", "unit", "system", "appliance"}


def _head_fits(desc, hs, suggestions=()):
    """True when the description's head noun is named by the entered heading (e.g. 'PIPE WRENCH' under 8204 '... wrenches',
    'ANGLE VALVES' under 8481 'valves'), so a keyword hit on a qualifier ('pipe', 'angle', 'coating') is not a mismatch."""
    h = _head(desc)
    if len(h) < 4:
        return False
    stem = re.sub(r"(es|s)$", "", h) if len(h) > 4 else h
    if stem in _GENERIC_HEADS and any(re.sub(r"\D", "", sg or "")[:2] in ("84", "85") for sg in suggestions):
        return False      # 'SEWING MACHINE' under 8479: a generic head noun does not overrule a machine-type keyword
    _load()
    text = (NOMEN.get(hs[:4]) or "").lower()
    try:
        from .memory import cet
        text += " " + " ".join((e.get("d", "") + " " + e.get("h", "")).lower() for c, e in cet().items() if c.startswith(hs[:4]))
    except Exception:
        pass
    return bool(re.search(r"\b" + re.escape(stem), text))


def _fibre_form(desc):
    """Raw staple fibre, woven fabric, or neither. Fabric words win over a fibre mention."""
    d = desc or ""
    if re.search(r"\b(woven|fabrics?|cloth|textiles?)\b", d, re.I):
        return "fabric"
    if re.search(r"\b(yarns?|threads?)\b", d, re.I):
        return "yarn"
    if re.search(r"\b(fibres?|fibers?)\b", d, re.I) and re.search(r"\b(staple|fibres?|fibers?)\b", d, re.I):
        return "staple"
    return None


def _tariff_form(hs):
    code = re.sub(r"\D", "", hs or "")
    if len(code) < 4:
        return None
    heading = code[:4]
    if heading in {"5512", "5513", "5514", "5515", "5516"}:
        return "fabric"
    if heading in {"5503", "5504", "5506", "5507"}:
        return "staple"
    text = heading_text(heading)[1] or ""
    if re.search(r"woven fabrics", text, re.I):
        return "fabric"
    if re.search(r"staple fibres", text, re.I) and not re.search(r"woven", text, re.I):
        return "staple"
    return None


def _fibre_mismatch(desc, hs):
    form = _fibre_form(desc)
    tariff = _tariff_form(hs)
    if form == "staple" and tariff == "fabric":
        sugg = "55032000" if re.search(r"polyester", desc or "", re.I) else "5503 / 5504"
        return ("warn", "raw staple fibre, not woven fabric", sugg)
    if form == "fabric" and tariff == "staple":
        return ("warn", "woven fabric, not raw staple fibre", "5512")
    return None


def description_warning(desc, hs):
    """Non-blocking HS-vs-description warning text, or None. Never changes the HS code."""
    hit = check_description(desc, hs)
    if not hit or hit[0] not in ("warn", "error"):
        return None
    code = re.sub(r"\D", "", hs or "")
    heading = heading_text(code[:4])[1] or "an unknown heading"
    guess = guess_from_desc(desc)
    looks = guess[0] if guess else (hit[1] if "looks like" not in (hit[1] or "") else "a different tariff heading")
    fibre = _fibre_mismatch(desc, hs)
    if fibre:
        looks = fibre[1]
    sugg = hit[2] or ""
    alt = f" Suggested HS {sugg} (TO CONFIRM)." if sugg else " TO CONFIRM."
    return (f"HS {code or hs} may not be the right code for '{(desc or '').strip()}'. "
            f"HS {code[:4]} covers \"{heading[:110]}\". "
            f"The description looks like {looks}.{alt}")


def check_description(desc, hs):
    """Return (level, message, suggestion) or None."""
    d = (desc or "").strip()
    hs = re.sub(r"\D", "", hs or "")
    if not d or len(hs) < 4:
        return None
    if GENERIC.match(d):
        return ("info", f"Description '{d}' is very general; KRA may ask what the goods are.", None)
    fibre = _fibre_mismatch(d, hs)
    if fibre:
        h4 = heading_text(hs[:4])[1] or "an unknown heading"
        h4 = h4 if len(h4) <= 90 else h4[:87] + "..."
        return ("warn", f"HS {hs[:4]} does not apply to '{d}' — {hs[:4]} is \"{h4}\". "
                        f"'{d}' looks like {fibre[1]}. Confirm.", fibre[2])
    matched = []
    for pat, allowed, sugg, label in RULES:
        if re.search(pat, d, re.I):
            matched.append((allowed, sugg, label))
    if not matched:
        return None
    if any(any(hs.startswith(a) for a in allowed) for allowed, _, _ in matched):
        return None
    # A generic head noun in the 4-digit heading (e.g. 'film' under 3920) must not
    # overrule a more specific keyword (BOPP is 3920.20, not PET 3920.62).
    specific = any(len(re.sub(r"\D", "", a)) >= 6 for allowed, _, _ in matched for a in allowed)
    if not specific and _head_fits(d, hs, [sg for _, sg, _ in matched]):
        return None
    allowed, sugg, label = matched[0]
    _load()
    h4 = NOMEN.get(hs[:4], "an unknown heading")
    h4 = h4 if len(h4) <= 90 else h4[:87] + "..."
    return ("warn", f"HS {hs[:4]} does not apply to '{d}' — {hs[:4]} is \"{h4}\". "
                    f"'{d}' looks like {label}. Confirm.", DEFAULT_CODE.get(label) or sugg)


def guess_from_desc(desc):
    """(label, suggestion) from the keyword rules, or None."""
    fibre = _fibre_form(desc)
    if fibre == "staple":
        sugg = "55032000" if re.search(r"polyester", desc or "", re.I) else "5503 / 5504"
        return "raw staple fibre", sugg
    if fibre == "fabric":
        return "woven fabric", "5512"
    for pat, allowed, sugg, label in RULES:
        if re.search(pat, desc or "", re.I):
            return label, DEFAULT_CODE.get(label) or sugg
    return None


# --- online refinement (optional) --------------------------------------------------------------
_online_cache = {}
_online_state = {"online": None, "checked": 0}
_lock = threading.Lock()


def online_available(timeout=2.5):
    now = time.time()
    if _online_state["online"] is not None and now - _online_state["checked"] < 60:
        return _online_state["online"]
    ok = False
    try:
        urllib.request.urlopen("https://www.trade-tariff.service.gov.uk/api/v2/sections/1", timeout=timeout).read(64)
        ok = True
    except Exception:
        ok = False
    _online_state.update(online=ok, checked=now)
    return ok


_pending = set()


def online_heading(code4, cache_path=None, timeout=3.0, block=False):
    """Official heading text from the public UK Trade Tariff API (HS-based). Returns str or None. Never raises.
    Non-blocking by default: an uncached heading is fetched in the background and shows on the next recalculation,
    so a slow or blocked internet connection can never delay the live calculation."""
    code4 = (code4 or "")[:4]
    if not block:
        with _lock:
            if not _online_cache and cache_path and os.path.exists(cache_path):
                try:
                    _online_cache.update(json.load(open(cache_path, encoding="utf-8")))
                except Exception:
                    pass
            if code4 in _online_cache:
                return _online_cache[code4]
            if len(code4) != 4 or code4 in _pending:
                return None
            _pending.add(code4)

        def bg():
            try:
                online_heading(code4, cache_path, timeout, block=True)
            finally:
                with _lock:
                    _pending.discard(code4)
        threading.Thread(target=bg, daemon=True).start()
        return None
    code4 = (code4 or "")[:4]
    if len(code4) != 4:
        return None
    with _lock:
        if not _online_cache and cache_path and os.path.exists(cache_path):
            try:
                _online_cache.update(json.load(open(cache_path, encoding="utf-8")))
            except Exception:
                pass
        if code4 in _online_cache:
            return _online_cache[code4]
    try:
        raw = urllib.request.urlopen(f"https://www.trade-tariff.service.gov.uk/api/v2/headings/{code4}", timeout=timeout).read()
        txt = json.loads(raw)["data"]["attributes"].get("description")
    except Exception:
        return None
    with _lock:
        _online_cache[code4] = txt
        if cache_path:
            try:
                json.dump(_online_cache, open(cache_path, "w", encoding="utf-8"), ensure_ascii=False)
            except Exception:
                pass
    return txt
