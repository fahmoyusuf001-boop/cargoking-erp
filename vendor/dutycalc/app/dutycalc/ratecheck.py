"""v1.3.7 rate review for Cross Check ACD (read-only).

The arithmetic check only re-does the sheet's own maths with the sheet's own rates, so a sheet with a wrong duty %,
a missing specific duty or a wrong excise still 'adds up'. This module compares every line's rates with what the
Duty Calculator expects for that HS code and recalculates the sheet with the expected rates (same FX, freight,
weights and values) to give a corrected total. Nothing on the uploaded sheet is changed.

Where the expected rate comes from (first that has it):
  duty / specific : current-rates list (EAC Gazette stays, Finance Act) -> EAC CET 2022 book -> past ACD sheets (memory)
  excise          : current-rates list -> past ACD sheets (memory) -> not known (sheet value kept, nothing flagged)
A line is WRONG RATE (red) when the sheet differs from an official source (current list or CET book) and also from
past sheets; it is TO CONFIRM (amber) when the only evidence is past sheets, or when the sheet agrees with past
sheets but not with the CET book (e.g. a remission), or when the current-rates entry itself is marked 'confirm'."""
import re
from .engine import calc, num
from .memory import cet_line

EPS = 1e-6


def _same(a, b):
    return abs(num(a) - num(b)) < EPS


def _pct(x):
    return f"{num(x) * 100:g}%"


def duty_text(duty, spec):
    return _pct(duty) + (f" or USD {num(spec):g}/t (whichever is higher)" if num(spec) else "")


def exc_text(er, ea, basis):
    if num(ea):
        return f"KES {num(ea):g}/{basis or 'kg'}"
    return _pct(er)


def _short(src):
    first = (src or "").split(" | ")[0]
    return re.split(r" \(| – ", first)[0][:110]


def expected_for(hs, store):
    """Expected rates for one HS code: dict with duty/spec/exc_rate/exc_amt/basis + where each came from."""
    hs = re.sub(r"\D", "", str(hs or ""))[:8]
    out = {"hs": hs, "duty": None, "spec": 0.0, "duty_src": "", "duty_official": False, "duty_confirm": False,
           "exc_rate": None, "exc_amt": 0.0, "basis": "kg", "exc_src": "", "exc_official": False, "mem": None, "cet": None,
           "invalid": False}
    if len(hs) != 8:
        return out
    from .hscheck import INVALID_HS
    if hs in INVALID_HS:
        info = INVALID_HS[hs]
        out.update(invalid=True, duty_official=True, duty_src=info["message"])
        return out
    cur = store.current(hs) if store is not None and hasattr(store, "current") else None
    mem = store.summary(hs) if store is not None and hasattr(store, "summary") else None
    ce = cet_line(hs)
    out["mem"], out["cet"] = mem, ce
    if cur and cur.get("has_duty"):
        out.update(duty=num(cur["duty"]), spec=num(cur.get("spec")), duty_official=True, duty_confirm=bool(cur.get("confirm")),
                   duty_src=f"current rates: {_short(cur.get('source'))}" if cur.get("source") else "current rates list")
    elif ce and ce["pct"] is not None:
        out.update(duty=ce["pct"], spec=num(ce["spec"]), duty_official=True, duty_src=f"EAC CET 2022: {ce['rate_text']}")
        if mem and not (_same(mem["duty"], ce["pct"]) and _same(mem["spec"], ce["spec"])):
            out["duty_confirm"] = True       # past sheets disagree with the book (remission / stay not on the list?)
            out["duty_src"] += (f" (past sheets used {duty_text(mem['duty'], mem['spec'])} on {mem['duty_n']} line(s) – "
                                "remission or stay not on the current-rates list?)")
    elif mem:
        out.update(duty=mem["duty"], spec=mem["spec"], duty_confirm=True,
                   duty_src=f"past ACD sheets ({mem['duty_n']} line(s)); not in the CET book or current-rates list")
    if mem and out["duty"] is not None and "past" not in out["duty_src"]:
        if _same(mem["duty"], out["duty"]) and _same(mem["spec"], out["spec"]):
            out["duty_src"] += f"; past ACD sheets agree ({mem['duty_n']} line(s))"
    if cur and cur.get("has_exc"):
        out.update(exc_rate=num(cur.get("exc_rate")), exc_amt=num(cur.get("exc_amt")), basis=cur.get("basis") or "kg",
                   exc_official=True, exc_src=f"current rates: {_short(cur.get('source'))}" if cur.get("source") else "current rates list")
    elif mem:
        out.update(exc_rate=num(mem["exc_rate"]), exc_amt=num(mem["exc_amt"]), basis=mem["basis"] or "kg",
                   exc_src=f"past ACD sheets ({mem['n']} line(s)) – excise rule not on the current-rates list, TO CONFIRM if it differs")
    return out


def review(params, lines, store, printed_total=None, app_fx=None):
    """Per-line sheet-vs-expected rates and the sheet recalculated with the expected rates."""
    rows, fixed = [], []
    for i, l in enumerate(lines):
        hs = re.sub(r"\D", "", str(l.get("hs") or ""))
        d, s = num(l.get("duty")), num(l.get("spec"))
        er, ea, basis = num(l.get("exc_rate")), num(l.get("exc_amt")), (l.get("basis") or "kg")
        e = expected_for(hs, store)
        nl = dict(l)
        issues, level = [], "ok"
        if e.get("invalid"):
            duty_ok, duty_exp = False, ""
            issues.append(e["duty_src"])
            level = "wrong"
        elif e["duty"] is None:
            duty_ok, duty_exp = None, ""
            if l.get("desc") or hs:
                issues.append(f"no expected duty known for HS {hs or '(blank)'} – TO CONFIRM")
                level = "check"
        else:
            # the template only counts a specific rate when % > 0; a 0% line with spec is still 0
            duty_ok = _same(d, e["duty"]) and (_same(s, e["spec"]) or (not s and not e["spec"]))
            duty_exp = duty_text(e["duty"], e["spec"])
            nl["duty"], nl["spec"] = e["duty"], e["spec"]
            if not duty_ok:
                mem = e["mem"]
                sheet_like_mem = mem and _same(d, mem["duty"]) and _same(s, mem["spec"])
                red = e["duty_official"] and not e["duty_confirm"] and not sheet_like_mem
                issues.append(f"import duty: sheet {duty_text(d, s)}, expected {duty_exp}")
                level = "wrong" if red else ("check" if level == "ok" else level)
        if e["exc_rate"] is None:
            exc_ok, exc_exp = None, ""
        else:
            exc_ok = (_same(ea, e["exc_amt"]) and (_same(er, e["exc_rate"]) or bool(ea))
                      and (not ea or basis.lower() == (e["basis"] or "kg").lower()))
            exc_exp = exc_text(e["exc_rate"], e["exc_amt"], e["basis"])
            nl["exc_rate"], nl["exc_amt"], nl["basis"] = e["exc_rate"], e["exc_amt"], e["basis"]
            sq = store.sqm(hs) if (not exc_ok and ea and store is not None and hasattr(store, "sqm")) else None
            alt = sq and re.search(r"(?<![\d.])" + re.escape(f"{ea:g}") + r"(?![\d.])", (sq.get("excise") or "").replace(",", ""))
            if not exc_ok and alt:
                # e.g. glass/tiles '35% or KES 500 per m², whichever is higher': the sheet used the per-m² alternative
                exc_ok = None
                nl["exc_rate"], nl["exc_amt"], nl["basis"] = er, ea, basis      # cannot be decided from the sheet: kept
                issues.append(f"excise: sheet {exc_text(er, ea, basis)} = the per-m² alternative of '{exc_exp} or "
                              f"{sq.get('excise')}/m², whichever is higher' – TO CONFIRM by hand (m² not on the sheet)")
                level = "check" if level == "ok" else level
            elif not exc_ok:
                issues.append(f"excise: sheet {exc_text(er, ea, basis)}, expected {exc_exp}")
                level = "wrong" if e["exc_official"] else ("check" if level == "ok" else level)
        spec_item = bool(e["spec"]) or bool(s)
        if e["duty_confirm"] and duty_ok is False and level != "wrong":
            issues.append("TO CONFIRM (" + e["duty_src"] + ")")
        rows.append({"line": i + 1, "no": l.get("no"), "desc": l.get("desc") or "", "hs": hs,
                     "sheet_duty": d, "sheet_spec": s, "sheet_exc_rate": er, "sheet_exc_amt": ea, "sheet_basis": basis,
                     "sheet_duty_text": duty_text(d, s), "sheet_exc_text": exc_text(er, ea, basis),
                     "exp_duty": e["duty"], "exp_spec": e["spec"], "exp_exc_rate": e["exc_rate"], "exp_exc_amt": e["exc_amt"],
                     "exp_basis": e["basis"], "exp_duty_text": duty_exp, "exp_exc_text": exc_exp,
                     "duty_src": e["duty_src"], "exc_src": e["exc_src"], "duty_ok": duty_ok, "exc_ok": exc_ok,
                     "spec_item": spec_item, "level": level, "issues": issues})
        fixed.append(nl)
    sheet_res = calc(params, lines)
    fix_res = calc(params, fixed)
    for r, a, b in zip(rows, sheet_res["lines"], fix_res["lines"]):
        r.update(sheet_total=a["total"], exp_total=b["total"], sheet_duty_kes=a["duty"], exp_duty_kes=b["duty"],
                 sheet_excise_kes=a["excise"], exp_excise_kes=b["excise"], diff=b["total"] - a["total"])
    n_wrong = sum(r["level"] == "wrong" for r in rows)
    n_check = sum(r["level"] == "check" for r in rows)
    base = printed_total if printed_total is not None else sheet_res["totals"]["total"]
    out = {"rows": rows, "n_wrong": n_wrong, "n_check": n_check,
           "sheet_total": base, "recalc_total": sheet_res["totals"]["total"], "corrected_total": fix_res["totals"]["total"],
           "difference": fix_res["totals"]["total"] - base, "corrected_totals": fix_res["totals"],
           "sheet_totals": sheet_res["totals"], "spec_items": [r["line"] for r in rows if r["spec_item"]]}
    fx = num(params.get("fx"))
    if app_fx and fx and abs(num(app_fx) - fx) > 1e-9:
        alt = calc(dict(params, fx=num(app_fx)), fixed)["totals"]["total"]
        out["fx_note"] = {"sheet_fx": fx, "app_fx": num(app_fx), "corrected_total_at_app_fx": alt,
                          "text": f"Exchange rate: the sheet uses {fx:g}; the Duty Calculator's rate is {num(app_fx):g}. The corrected "
                                  f"total above keeps the sheet's {fx:g} (use the KRA rate of the entry date). At {num(app_fx):g} it would be "
                                  f"KES {alt:,.2f}. TO CONFIRM which rate applies."}
    return out


class OfficialRates:
    """Store-like, read-only view for tools (no DATA folder): the bundled current-rates list + EAC CET book and,
    optionally, a past-sheets memory file. Used by tools/learn_rates.py so a sheet with wrong rates is never learned."""

    def __init__(self, memory_path=None):
        import json
        from .current import _seed, clean_entry, CurrentRates
        self._cr = CurrentRates.__new__(CurrentRates)
        self._cr.entries = [clean_entry(e) for e in _seed().get("entries", [])]
        try:
            self.mem = json.load(open(memory_path, encoding="utf-8")) if memory_path else {}
        except Exception:
            self.mem = {}
        self.settings = {}

    def current(self, hs):
        ce = cet_line(re.sub(r"\D", "", str(hs or ""))[:8])
        return self._cr.lookup(hs, (ce or {}).get("pct"))

    def sqm(self, hs):
        return self._cr.sqm(hs)

    def summary(self, hs):
        from .memory import Store
        return Store.summary(self, hs)
