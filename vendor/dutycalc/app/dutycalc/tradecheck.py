"""Integrity flags for ACD duty sheets: HS/description mismatches, packing-list / invoice
value checks, and a stale exchange-rate check.

Cross Check ACD only re-does the sheet's own arithmetic, so a sheet can be ALL MATCH
and still be wrong (BOPP film filed as PET, FOB forced to a flat USD/kg, stale FX).
The HS-rate learner uses these flags to refuse those sheets.
"""
import os, re
from .engine import num
from . import hscheck

# House (KRA / office) rate. 129.39 is the stale Muhaj rate used on many older sheets.
HOUSE_FX = 129.89
FX_OFF_TOL = 0.20

# Invoice amount vs sheet FOB: block when the invoice is clearly higher.
FLAT_FOB_RATIO = 1.25
VALUE_GAP_RATIO = 1.5

_TRADE_EXT = {".xls", ".xlsx", ".xlsm"}
_DUTY_NAME = re.compile(r"acd\s*duty|duty\s*acd|\bduty\s+\d", re.I)
_STOP = {
    "PACKING", "LIST", "PACKINGLIST", "QUOTED", "INVOICE", "INV", "COMMERCIAL",
    "BELLA", "GIRL", "BRUCE", "TEAM", "NBO", "MUHAJ", "MANSOOR", "DECLARATION",
    "KAZUNGU", "ANZAL", "ACCOUNTANT", "ACCOUTANT", "MOHAMED", "ABDI", "BAAR",
    "DUTY", "ACD", "EAT", "TODAY", "YESTERDAY", "THE", "AND", "FOR", "FROM",
    "PDF", "XLS", "XLSX", "XLSM", "CLEAR", "FILM", "HIGH", "TECH", "MATERIALS",
}
# container-size tokens like 1X40 / 2X20 are too common to identify a job
_SIZE = re.compile(r"^\d{1,2}X\d{2}$")
_DATE = re.compile(r"^20\d{6}$")


def invalid_hs_message(hs):
    hs = re.sub(r"\D", "", str(hs or ""))[:8]
    info = hscheck.INVALID_HS.get(hs)
    return info["message"] if info else None


def is_flat_per_kg(fob, gw):
    """True when FOB is a 2-decimal USD/kg rate times gross weight (e.g. 0.75 × 28,360 = 21,270)."""
    fob, gw = num(fob), num(gw)
    if fob <= 0 or gw <= 0:
        return False, None
    rate = fob / gw
    rounded = round(rate, 2)
    if abs(fob - rounded * gw) <= 0.51:
        return True, rounded
    return False, rate


def file_keys(name):
    """Distinctive tokens from a file name: invoice numbers (JT8261102) and long words (GETTEL)."""
    s = os.path.splitext(os.path.basename(name))[0].upper()
    s = re.sub(r"[^A-Z0-9]+", " ", s)
    out = set()
    for t in re.findall(r"[A-Z]*\d[A-Z0-9]{4,}|\d+[A-Z]{2,}[A-Z0-9]*|[A-Z]{5,}", s):
        if t in _STOP or _SIZE.match(t) or _DATE.match(t):
            continue
        out.add(t)
    return out


def _score(duty_path, other_path):
    a, b = file_keys(duty_path), file_keys(other_path)
    inter = a & b
    if not inter:
        return 0
    strong = {t for t in inter if re.search(r"\d", t) and re.search(r"[A-Z]", t) and len(t) >= 6}
    if strong:
        return 100 + 10 * len(strong) + len(inter)
    if len(inter) >= 2:
        return 10 * len(inter)
    return 0


def find_companion(duty_path):
    """Best packing-list / invoice workbook in the same folder that shares the job / invoice number."""
    folder = os.path.dirname(os.path.abspath(duty_path))
    if not folder or not os.path.isdir(folder):
        return None
    best, best_score = None, 0
    for fn in os.listdir(folder):
        p = os.path.join(folder, fn)
        if p == os.path.abspath(duty_path) or not os.path.isfile(p):
            continue
        if os.path.splitext(fn)[1].lower() not in _TRADE_EXT:
            continue
        if _DUTY_NAME.search(fn):
            continue
        sc = _score(duty_path, p)
        if sc > best_score:
            best, best_score = p, sc
    return best if best_score >= 10 else None


def _item_weight(it):
    return num(it.get("nw")) or num(it.get("gw")) or num(it.get("qty"))


def _sheet_lines(report):
    out = []
    for l in report.get("lines") or []:
        hs = l.get("hs")
        desc = l.get("desc") or ""
        inp = l.get("inputs") or l
        out.append({
            "desc": desc, "hs": hs,
            "gw": num(inp.get("gw")), "fob": num(inp.get("fob")),
            "qty": num(inp.get("qty")),
        })
    return out


def _compare_trade_doc(report, pl_path):
    flags = []
    try:
        from .plimport import import_packing_list
        doc = import_packing_list(pl_path)
    except Exception as e:
        flags.append({"code": "trade_doc_unreadable", "block": False, "level": "info",
                      "msg": f"Could not read companion file {os.path.basename(pl_path)} ({str(e)[:80]})"})
        return flags
    items = ((doc.get("chosen") or {}).get("items") or [])
    invoice_amt = num((doc.get("totals") or {}).get("amount"))
    src = os.path.basename(pl_path)
    lines = _sheet_lines(report)
    if not lines:
        return flags

    # --- description / HS: packing-list goods vs the HS the duty sheet used for them
    # One catch-all duty line (or a line whose GW covers the packing list) is checked
    # against every packing-list description.
    sheet_gw = sum(l["gw"] for l in lines)
    pl_gw = num((doc.get("totals") or {}).get("gw")) or sum(_item_weight(it) for it in items)
    catchall = None
    if len(lines) == 1:
        catchall = lines[0]
    elif pl_gw:
        for l in lines:
            if l["gw"] and abs(l["gw"] - pl_gw) / pl_gw < 0.05:
                catchall = l
                break
    mismatch_w, examples = 0.0, []
    for it in items:
        desc = (it.get("desc") or it.get("desc_en") or it.get("desc_cn") or "").strip()
        if not desc:
            continue
        w = _item_weight(it)
        if catchall:
            target = catchall
        else:
            # pick the duty line whose description shares the most words
            words = set(re.findall(r"[a-z]{3,}", desc.lower()))
            target = max(lines, key=lambda l: len(words & set(re.findall(r"[a-z]{3,}", (l["desc"] or "").lower()))))
        hit = hscheck.check_description(desc, target.get("hs"))
        if hit and hit[0] in ("warn", "error"):
            mismatch_w += w
            key = desc.strip().upper()[:40]
            hs = re.sub(r"\D", "", str(target.get("hs") or ""))
            label = f"{key} (HS {hs or 'blank'})"
            if label not in examples and len(examples) < 3:
                examples.append(label)
    threshold = max(50.0, 0.02 * (pl_gw or sheet_gw or 0))
    if mismatch_w >= threshold or (examples and mismatch_w == 0 and items):
        flags.append({
            "code": "pl_hs_mismatch", "block": True, "level": "warn",
            "msg": (f"Description mismatch vs packing list / invoice {src}: "
                    f"{mismatch_w:,.1f} kg of goods do not belong under the sheet HS "
                    f"({'; '.join(examples)}). This is a description mismatch, not a clean HS match.")
        })

    # --- FOB forced to a flat per-kg (or otherwise far below the invoice)
    sheet_fob = sum(l["fob"] for l in lines)
    if invoice_amt > 0 and sheet_fob > 0 and invoice_amt >= sheet_fob * FLAT_FOB_RATIO:
        flat, rate = is_flat_per_kg(sheet_fob, sheet_gw)
        if flat:
            flags.append({
                "code": "fob_flat_vs_invoice", "block": True, "level": "warn",
                "msg": (f"Sheet FOB USD {sheet_fob:,.2f} is a flat USD {rate:g}/kg × {sheet_gw:,.2f} kg, "
                        f"but invoice CIF/amount on {src} is USD {invoice_amt:,.2f}.")
            })
        elif invoice_amt >= sheet_fob * VALUE_GAP_RATIO:
            flags.append({
                "code": "fob_vs_invoice", "block": True, "level": "warn",
                "msg": (f"Sheet FOB USD {sheet_fob:,.2f} is far below invoice CIF/amount "
                        f"USD {invoice_amt:,.2f} on {src}.")
            })
    return flags


def sheet_integrity_flags(path, report):
    """Return a list of flag dicts {code, block, level, msg} for this duty sheet."""
    flags = []
    for i, l in enumerate(report.get("lines") or []):
        desc = l.get("desc") or ""
        hs = l.get("hs")
        inv = invalid_hs_message(hs)
        if inv:
            flags.append({"code": "hs_invalid", "block": True, "level": "error",
                          "msg": f"line {i + 1}: {inv}", "line": i + 1})
        hit = hscheck.check_description(desc, hs)
        if hit and hit[0] in ("warn", "error"):
            # On-sheet wording mismatches are reported but do not, by themselves,
            # stop rate learning (the packing-list comparison below is the blocker).
            flags.append({"code": "hs_desc", "block": False, "level": hit[0],
                          "msg": f"line {i + 1} {hit[1]}", "line": i + 1})
    fx = num((report.get("params") or {}).get("fx"))
    if fx and abs(fx - HOUSE_FX) >= FX_OFF_TOL:
        flags.append({
            "code": "fx_off", "block": False, "level": "warn",
            "msg": (f"FX rate {fx:.2f} is off (house rate is {HOUSE_FX:g}; "
                    f"129.39 is a stale Muhaj rate)")
        })
    companion = find_companion(path)
    if companion:
        flags.extend(_compare_trade_doc(report, companion))
    return flags
