"""Excel-style formulas in typable number cells (v1.2.5). OPTIONAL: only a value that starts with '=' is a formula;
plain numbers, imports and automatic rates work exactly as before.

Safe evaluator: a hand-written tokenizer + recursive-descent parser for numbers, + - * / ( ), unary +/-, postfix %
and names of the same line's fields. No eval/exec, no attribute access, no function calls.

Data model: a line keeps formulas in line["_f"] = {"fob": "=3.6*QTY"}; parameters in job["params_f"]; header
numbers in job["header_f"]. The resolved number is written to the normal field so the engine/template are unchanged.
"""
import math
import re

# friendly names (case-insensitive, spaces/underscores ignored) -> canonical reference
ALIASES = {
    "QTY": "QTY", "QUANTITY": "QTY", "QUANTITIES": "QTY", "QTYS": "QTY", "PCS": "QTY", "PC": "QTY", "PIECES": "QTY",
    "PIECE": "QTY", "UNITS": "QTY", "NOS": "QTY",
    "GW": "GW", "GROSSWEIGHT": "GW", "GROSSWT": "GW", "KG": "GW", "KGS": "GW", "WEIGHT": "GW",
    "TONNES": "TONNES", "TONNE": "TONNES", "TONS": "TONNES", "TON": "TONNES", "T": "TONNES",
    "CBM": "CBM", "VOL": "CBM", "VOLUME": "CBM",
    "FOB": "FOB",
    "SQM": "SQM", "M2": "SQM", "MTK": "SQM", "SQUAREMETRES": "SQM", "SQUAREMETERS": "SQM",
    "FREIGHT": "FREIGHT", "FREIGHTSHARE": "FREIGHT",
    "CV": "CV", "CVUSD": "CV", "CIF": "CV",
    "CVKES": "CV_KES", "TONNESKG": "TONNES",
    "FX": "FX", "EXCHANGERATE": "FX", "RATE": "FX",
}
NAMES_HELP = ("QTY (Quantity, PCS), GW (Gross Weight, KG), TONNES, CBM (VOL), SQM, FOB, FREIGHT, CV, CV_KES, FX, "
              "the column headings (Qty, GW (kg), Vol (CBM), FOB (USD) …) or the Excel column letters D–K (D = Qty, D13 = Qty of row 13)")
# Excel columns of the duty template (row 13 = line 1)
COL_REF = {"D": "QTY", "E": "GW", "F": "CBM", "G": "FOB", "H": "FREIGHT", "I": "CV", "J": "CV_KES", "K": "TONNES"}
FIRST_ROW = 13
# '(unit)' after a heading, as written in the calculator table: 'GW (kg)', 'Vol (CBM)', 'FOB (USD)', 'CV (KES)', 'SQM (m²)'
_UNIT = re.compile(r"([A-Za-z][A-Za-z ]*?)\s*\(\s*(kg|kgs|usd|kes|cbm|m²|m2|sqm|t)\s*\)", re.I)


def _labels(s, aliases=None):
    aliases = aliases or ALIASES

    def rep(m):
        base, unit = norm_name(m.group(1)), m.group(2).upper()
        if base == "CV":
            return " CV_KES " if unit == "KES" else " CV "
        if base in aliases:
            return " " + base + " "
        return m.group(0)
    return _UNIT.sub(rep, s)
LINE_FIELDS = ("qty", "gw", "cbm", "sqm", "fob", "fob_rate", "duty", "spec", "exc_rate", "exc_amt", "eip")
PARAM_FIELDS = ("fx", "freight", "vat", "idf", "global_spec", "mss")
HEADER_FIELDS = ("container_count",)
PCT_LINE = {"duty", "exc_rate", "eip"}
PCT_PARAM = {"vat", "idf"}
LABEL = {"qty": "Qty", "gw": "GW (kg)", "cbm": "Vol (CBM)", "sqm": "SQM", "fob": "FOB (USD)", "fob_rate": "FOB rate",
         "duty": "Duty %", "spec": "Spec duty USD/t", "exc_rate": "Excise %", "exc_amt": "Excise spec. amt", "eip": "EIP levy %",
         "fx": "B6 Exchange rate", "freight": "B7 Total freight", "vat": "B8 VAT %", "idf": "B9 IDF + RDL %",
         "global_spec": "B10 Default specific duty", "mss": "B11 MSS levy", "container_count": "No. of containers"}


class FormulaError(Exception):
    pass


class Cycle(FormulaError):
    pass


def is_formula(v):
    return isinstance(v, str) and v.strip().startswith("=")


def norm_name(s):
    return re.sub(r"[\s_]+", "", s).upper()


_TOK = re.compile(r"\s*(?:(\d+(?:\.\d*)?|\.\d+)|([A-Za-z][A-Za-z0-9_ ]*)|(.))")


def tokens(src, aliases=None):
    """'=0.7*Gross Weight' -> [('num',0.7),('op','*'),('name','GW')]."""
    s = src.strip()
    if s.startswith("="):
        s = s[1:]
    s = _labels(s.replace("\u00a0", " "), aliases)
    if not s.strip():
        raise FormulaError("the formula is empty after '='")
    if len(s) > 200:
        raise FormulaError("the formula is too long")
    out, pos = [], 0
    while pos < len(s):
        if s[pos:].strip() == "":
            break
        m = _TOK.match(s, pos)
        num, name, other = m.groups()
        if num is not None:
            out.append(("num", float(num)))
        elif name is not None:
            n = norm_name(name)
            ref, row = (aliases or ALIASES).get(n), None
            cm = re.fullmatch(r"([A-Z])(\d+)?", n) if aliases is None else None
            if not ref and aliases is not None:
                raise FormulaError(f"unknown name '{name.strip()}' (use {aliases.get('_help', '')})")
            if cm and cm.group(1) in COL_REF and (cm.group(2) or n not in ALIASES):
                ref = COL_REF[cm.group(1)]
                row = int(cm.group(2)) if cm.group(2) else None
            elif not ref and re.fullmatch(r"[A-Z]{1,2}\d+", n):
                raise FormulaError(f"cell '{name.strip()}' cannot be used – only columns D–K (D Qty, E GW, F Vol, G FOB, H Freight, I CV, J CV KES, K Tonnes)")
            if not ref:
                raise FormulaError(f"unknown name '{name.strip()}' (use {NAMES_HELP})")
            out.append(("name", (ref, row) if row is not None else ref))
        elif other in "+-*/()%":
            out.append(("op", other))
        elif other == ",":
            raise FormulaError("remove the comma (write 3000, not 3,000; decimals with a point)")
        else:
            raise FormulaError(f"'{other}' is not allowed (only numbers, + - * / ( ) % and field names)")
        pos = m.end()
    return out


def evaluate(src, ref=lambda name: (_ for _ in ()).throw(FormulaError(f"{name} cannot be used here")), aliases=None):
    """Evaluate a formula. ref(name) returns the value of a canonical name (QTY, GW, ...)."""
    toks = tokens(src, aliases)
    i = 0

    def peek():
        return toks[i] if i < len(toks) else ("end", None)

    def take():
        nonlocal i
        t = peek(); i += 1
        return t

    def expr():
        v = term()
        while peek() in (("op", "+"), ("op", "-")):
            op = take()[1]
            r = term()
            v = v + r if op == "+" else v - r
        return v

    def term():
        v = unary()
        while peek() in (("op", "*"), ("op", "/")):
            op = take()[1]
            r = unary()
            if op == "/":
                if r == 0:
                    raise FormulaError("division by zero")
                v = v / r
            else:
                v = v * r
        return v

    def unary():
        if peek() in (("op", "-"), ("op", "+")):
            op = take()[1]
            v = unary()
            return -v if op == "-" else v
        return postfix()

    def postfix():
        v = primary()
        while peek() == ("op", "%"):
            take(); v = v / 100
        return v

    def primary():
        t = take()
        if t[0] == "num":
            return t[1]
        if t[0] == "name":
            return float(ref(t[1]))
        if t == ("op", "("):
            v = expr()
            if take() != ("op", ")"):
                raise FormulaError("a ')' is missing")
            return v
        if t[0] == "end":
            raise FormulaError("the formula is incomplete (it ends after an operator)")
        raise FormulaError(f"'{t[1]}' is in the wrong place")

    v = expr()
    if i < len(toks):
        t = toks[i]
        raise FormulaError("')' without '('" if t == ("op", ")") else
                           f"something is missing before '{t[1] if t[0] != 'name' else t[1]}' (an operator such as *)")
    if not math.isfinite(v):
        raise FormulaError("the result is not a number")
    return v


def _num(v):
    from .engine import num
    return num(v)


def resolve_job(job):
    """Return (job_copy_with_numbers, resolved, errors). resolved = {"lines": [{k: v}], "params": {k: v}, "header": {k: v}}
    holds the computed value of every formula cell; errors = [{"where": "line"/"param"/"header", "i", "k", "formula", "msg"}].
    A formula that cannot be evaluated is counted as 0 and reported (never silently)."""
    import copy
    j = copy.deepcopy(job or {})
    lines = j.get("lines") or []
    params = j.setdefault("params", {})
    header = j.setdefault("header", {})
    pf = {k: v for k, v in (j.get("params_f") or {}).items() if k in PARAM_FIELDS and is_formula(v)}
    hf = {k: v for k, v in (j.get("header_f") or {}).items() if k in HEADER_FIELDS and is_formula(v)}
    lf = [{k: v for k, v in ((l.get("_f") or {}) if isinstance(l, dict) else {}).items() if k in LINE_FIELDS and is_formula(v)}
          for l in lines]
    if not pf and not hf and not any(lf):
        return j, {"lines": [{} for _ in lines], "params": {}, "header": {}}, []
    memo, errors, stack = {}, [], []

    def where(k):
        lab = LABEL.get(k[-1], k[-1])
        return f"line {k[1] + 1} {lab}" if k[0] == "L" else lab

    def guard(key, label, fn):
        if key in memo:
            v = memo[key]
            if isinstance(v, Exception):
                raise FormulaError(f"it uses {where(key)}, which has an error")
            return v
        if key in stack:
            path = " → ".join(where(k) for k in stack[stack.index(key):] + [key])
            raise Cycle(f"circular reference ({path})")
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

    def param(k):
        def fn():
            if k in pf:
                v = evaluate(pf[k], lambda n: param("fx") if n == "FX" else _bad_ref(n, "a parameter"))
                return v if (k not in PCT_PARAM or "%" in pf[k]) else v / 100
            return _num(params.get(k))
        return guard(("P", k), k, fn)

    def field(i, k):
        def fn():
            if k in lf[i]:
                v = evaluate(lf[i][k], lambda n: ref_at(i, n))
                return v if (k not in PCT_LINE or "%" in lf[i][k]) else v / 100
            return _num(lines[i].get(k))
        return guard(("L", i, k), k, fn)

    def fob(i):
        mode = lines[i].get("fob_mode") or "manual"
        if mode == "perkg":
            return field(i, "fob_rate") * field(i, "gw")
        if mode == "perunit":
            return field(i, "fob_rate") * field(i, "qty")
        return field(i, "fob")

    def ref_at(i, n):
        if isinstance(n, tuple):                     # Excel cell like D13 -> that row's line
            n, row = n
            j = row - FIRST_ROW
            if not 0 <= j < len(lines):
                raise FormulaError(f"row {row} is not an item line (lines are rows {FIRST_ROW}–{FIRST_ROW + len(lines) - 1})")
            return name(j, n)
        return name(i, n)

    def name(i, n):
        if n in ("FOB", "FREIGHT", "CV", "CV_KES"):
            return guard(("L", i, n), n, lambda: _derived(i, n))
        return _base(i, n)

    def _base(i, n):
        if n == "QTY": return field(i, "qty")
        if n == "GW": return field(i, "gw")
        if n == "TONNES": return field(i, "gw") / 1000
        if n == "CBM": return field(i, "cbm")
        if n == "SQM": return field(i, "sqm")
        if n == "FX": return param("fx")
        raise FormulaError(f"unknown name {n}")

    def _derived(i, n):
        if n == "FOB": return fob(i)
        if n == "FREIGHT":
            gws = [field(x, "gw") for x in range(len(lines))]
            tot = sum(g for g in gws if g > 0)
            g = gws[i]
            return 0.0 if g == 0 or tot == 0 else g / tot * param("freight")
        if n == "CV":
            f = fob(i)
            return 0.0 if f == 0 else f + name(i, "FREIGHT")
        if n == "CV_KES":
            return name(i, "CV") * param("fx")
        raise FormulaError(f"unknown name {n}")

    def run(where, i, k, src, fn):
        try:
            v = fn()
            return round(v, 9) if isinstance(v, float) else v
        except FormulaError as e:
            errors.append({"where": where, "i": i, "k": k, "formula": src, "msg": str(e)})
            return None

    resolved = {"lines": [{} for _ in lines], "params": {}, "header": {}}
    for k in pf:
        v = run("param", None, k, pf[k], lambda k=k: param(k))
        params[k] = v if v is not None else 0.0
        resolved["params"][k] = v
    for k in hf:
        v = run("header", None, k, hf[k], lambda k=k: evaluate(hf[k], lambda n: _bad_ref(n, "a header field")))
        header[k] = (int(v) if v is not None and float(v).is_integer() else v) if v is not None else ""
        resolved["header"][k] = v
    for i, fs in enumerate(lf):
        for k in fs:
            v = run("line", i, k, fs[k], lambda i=i, k=k: field(i, k))
            lines[i][k] = v if v is not None else 0.0
            resolved["lines"][i][k] = v
    return j, resolved, errors


def _bad_ref(n, what):
    if isinstance(n, tuple):
        n = f"{[c for c, r in COL_REF.items() if r == n[0]][0]}{n[1]}"
    raise FormulaError(f"{n} can only be used on an item line, not in {what}")


def formula_checks(job, errors):
    """Error checks for formulas that could not be calculated."""
    out = []
    lines = job.get("lines") or []
    for e in errors:
        lab = LABEL.get(e["k"], e["k"])
        if e["where"] == "line":
            d = str((lines[e["i"]] or {}).get("desc") or "")[:30] if e["i"] < len(lines) else ""
            where = f"Line {e['i'] + 1}" + (f" ({d})" if d else "") + f" {lab}"
        else:
            where = lab
        out.append({"id": f"formula-{e['where']}-{e['i']}-{e['k']}-{abs(hash(e['formula'])) % 10**8}",
                    "line": (e["i"] + 1) if e["where"] == "line" else None, "level": "error", "code": "formula_error",
                    "msg": f"{where}: formula {e['formula']} cannot be calculated – {e['msg']}. Not used: counted as 0 until fixed.",
                    "raw": e["msg"], "hs": None, "apply": None, "apply_label": None, "field": e["k"], "where": e["where"]})
    return out
