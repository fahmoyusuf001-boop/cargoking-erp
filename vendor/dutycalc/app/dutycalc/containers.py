"""Container size/count text ('2x40', '1x20+2x40', '2X40FT HC') -> counts and the expected freight (USD)."""
import re

DEFAULT_RATES = {"40": 3000.0, "20": 2000.0}
_PART = re.compile(r"(\d+)\s*[x×*]\s*(\d{2})\s*(?:'|ft|feet|hc|hq|gp|dv|st|ot|fr|rf|')*", re.I)
_SINGLE = re.compile(r"(?<![\dx×*])(20|40|45)\s*(?:'|ft|feet|hc|hq|gp|dv)+", re.I)


def parse(text):
    """Return list of (count, size) or [] when nothing recognisable. Size is a string ('20', '40', '45' ...)."""
    s = str(text or "")
    parts = [(int(c), z) for c, z in _PART.findall(s) if int(c) > 0]
    if not parts:
        parts = [(1, z) for z in _SINGLE.findall(s)]
    return parts


def rates_of(settings=None):
    st = settings or {}
    out = dict(DEFAULT_RATES)
    for z in ("20", "40"):
        v = st.get(f"freight_rate_{z}")
        try:
            if v not in (None, ""):
                out[z] = float(v)
        except (TypeError, ValueError):
            pass
    return out


def describe(parts):
    return " + ".join(f"{c}x{z}" for c, z in parts)


def expected(parts, rates):
    """(expected_usd or None, unknown_sizes, count)"""
    unknown = sorted({z for _, z in parts if z not in rates})
    cnt = sum(c for c, _ in parts)
    if not parts or unknown:
        return None, unknown, cnt
    return float(sum(c * rates[z] for c, z in parts)), [], cnt


def freight_check(header, freight, rates, file_hint=None, report_ok=False, hint_label="the file name"):
    """Return a check dict (without id) or None. Never changes B7 – only reports."""
    from .engine import num
    spec = str(header.get("containers") or "")
    parts = parse(spec)
    src = "Container(s)"
    if not parts and file_hint:
        parts = parse(file_hint)
        src = hint_label
    cnt_field = num(header.get("container_count"))
    freight = num(freight)
    r40, r20 = rates.get("40", 3000), rates.get("20", 2000)
    if not parts:
        if cnt_field:
            return [{"level": "info", "code": "freight_size_unknown", "key": ("unk", cnt_field, round(freight, 2)),
                    "msg": f"{cnt_field:g} container(s) but the container size is not shown, so the expected freight cannot be worked out "
                           f"(40ft = USD {r40:,.0f}, 20ft = USD {r20:,.0f} each). B7 freight is USD {freight:,.2f}."}]
        return []
    exp, unknown, cnt = expected(parts, rates)
    out = []
    if cnt_field and abs(cnt_field - cnt) > 0.001:
        out.append({"level": "warn", "code": "container_count", "key": ("cnt", describe(parts), cnt_field),
                    "msg": f"No. of containers (D47) is {cnt_field:g} but {src} says {describe(parts)} = {cnt} container(s) — "
                           f"Payable per container uses D47. Confirm."})
    if exp is None:
        out.append({"level": "info", "code": "freight_size_unknown", "key": ("unk", describe(parts), round(freight, 2)),
                    "msg": f"Container size {', '.join(unknown)}ft has no default freight rate (only 20ft and 40ft), so expected freight "
                           f"cannot be worked out. B7 freight is USD {freight:,.2f}."})
    elif abs(freight - exp) > 0.5:
        out.append({"level": "warn", "code": "freight_expected", "key": ("frt", describe(parts), round(freight, 2), exp),
                    "msg": f"Freight USD {freight:,.0f} entered but {describe(parts)} expects USD {exp:,.0f} "
                           f"({' + '.join(f'{c} × {rates[z]:,.0f}' for c, z in parts)}) — confirm."
                           + (f" (Container size taken from {src}.)" if src != "Container(s)" else "")})
    elif report_ok:
        out.append({"level": "ok", "code": "freight_ok", "key": ("ok",),
                    "msg": f"Freight USD {freight:,.0f} agrees with {describe(parts)} (expected USD {exp:,.0f})"
                           + (f"; container size taken from {src}." if src != "Container(s)" else ".")})
    return out
