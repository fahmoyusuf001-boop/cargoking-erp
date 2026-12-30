"""Packing-list reader: .xlsx/.xlsm (openpyxl), .xls/.et (xlrd), anything else via python-calamine if installed.

Finds the header row (rows 1-30, one- or two-row merged headers, Chinese + English synonyms),
maps columns to fields, skips subtotal/TOTAL/'ABOVE' rows and container/seal lines, joins weight-only
continuation rows to the item above, and merges invoice-sheet amounts/HS codes into packing-list items.
"""
import hashlib, os, re
from .summary_row import is_summary_footer_row, normalize_summary_label

CJK = re.compile(r"[\u4e00-\u9fff]")
CONTAINER_RE = re.compile(r"\b([A-Z]{4}\s?\d{7})\b")

# field -> list of (regex, score). Higher score wins.
SYN = {
    "desc_en": [(r"english\s*(description|name)|en\s*name|英文名称|英文品名", 9),
                (r"descrip|decription|product\s*name|name\s*of\s*goods|description\s*of\s*goods|commodity|com\s*modity|goods|item\s*name|specification", 6),
                (r"^name$|\bname\b", 4)],
    "desc_cn": [(r"中文名称|品名|名称|货物名称|商品名称|材料名称|产品名称|物品名|报关品名|货\s*名|产品归类总货名|明细商品名称", 7)],
    "hs": [(r"h\.?\s?s\.?\s*code|hs编码|商品编码|海关编码|\bhs\b|^hs$", 9), (r"^编码$|^code$|tariff", 5)],
    "qty": [(r"q'?\.?ty|quantity|数量|单品件数|ge\.?quantity|订单数量", 8), (r"来货|^pcs$|\bpcs\b|求和项:数量", 5)],
    "unit": [(r"^unit$|单位|^unit\s+unit$|measurement\s*unit", 6)],
    "pkgs": [(r"ctns?|carton|箱数|总件数|件数|包数|packages?|pkgs?|包装后|roll|coils?\)?$", 6)],
    "nw": [(r"t\s*n\s*w|n\.?\s?w|net\s*weight|净重|总净重", 7)],
    "gw": [(r"g\.?\s?w|gross|毛重|总毛重|总重量", 9), (r"^kgs?$|\bkgs\b|重量|件重量|单重|weight|^wt$|t'?w|求和项:重量", 6)],
    "cbm": [(r"cbm|volume|volumn|meas|总体积|体积|方数|立方|m3|m³", 8)],
    "unit_price": [(r"unit\s*price|u'?\.?\s*price|单价|price", 7)],
    "amount": [(r"amount|total\s*price|总价|金额|total\s*value|货值|total\s*\(usd\)|总计|总值", 8),
               (r"^usd$|美金|^rmb$|人民币|fob.*usd", 6)],
}
PER_UNIT = re.compile(r"单箱|单件|单重|单台|/ctn|/coil|per\s|kg/|\(kg/|pcs/ctn|单品", re.I)
PRICEWORD = re.compile(r"u/price|unit\s*price|单价|usd\s*/\s*(kg|pc|pcs|set|ton|mt)|/\s*(kg|pc|pcs|set)\b", re.I)
TOTALWORD = re.compile(r"total|合计|总|t\s*n\s*w|t'w", re.I)
SKIP_ROW = re.compile(r"\btotal\b|合\s*计|总\s*计|小\s*计|sub-?total|\babove\b|^say\b|grand", re.I)
META_ROW = re.compile(r"柜\s*号|封柜号|订单号|seal|container\s*no|箱号|marks?\s*&|唛头|入仓号:|^po\s*no", re.I)
MT_RE = re.compile(r"\bmts?\b|\(mts?\)|吨|\btons?\b|tonne", re.I)
RMB_RE = re.compile(r"rmb|cny|人民币|元|￥", re.I)
CURRENCY_PATTERNS = [
    ("CNY", re.compile(r"rmb|cny|人民币|￥|¥|(?<![A-Za-z])元", re.I)),
    ("EUR", re.compile(r"\beur\b|€|欧元", re.I)),
    ("GBP", re.compile(r"\bgbp\b|£", re.I)),
    ("AED", re.compile(r"\baed\b", re.I)),
    ("INR", re.compile(r"\binr\b|₹", re.I)),
    ("KES", re.compile(r"\bkes\b|\bksh\b", re.I)),
    ("USD", re.compile(r"\busd\b|us\$|美元|美金", re.I)),
]
NW_GW_RE = re.compile(r"^\s*(\d+(?:\.\d+)?)\s*/\s*(\d+(?:\.\d+)?)\s*(?:kgs?|公斤)?\s*$", re.I)
NUM_FIELDS = ("qty", "pkgs", "nw", "gw", "cbm", "unit_price", "amount")


def _s(v):
    if v is None:
        return ""
    if isinstance(v, float) and v.is_integer():
        v = int(v)
    return str(v).replace("\n", " ").replace("\u3000", " ").strip()


def parse_nw_gw(v):
    if v is None or v == "":
        return None
    s = str(v).strip().replace(",", "")
    m = NW_GW_RE.match(s)
    if not m:
        return None
    a, b = float(m.group(1)), float(m.group(2))
    return {"nw": min(a, b), "gw": max(a, b), "per_carton": True}


def detect_currency_text(text):
    blob = text or ""
    found = []
    for code, pat in CURRENCY_PATTERNS:
        if pat.search(blob):
            found.append(code)
    for code in found:
        if code not in ("USD", "KES"):
            return code
    if "KES" in found:
        return "KES"
    return "USD" if "USD" in found or not found else found[0]


def _num(v):
    if v is None or v == "":
        return None
    if isinstance(v, bool):
        return None
    if isinstance(v, (int, float)):
        return float(v)
    pair = parse_nw_gw(v)
    if pair:
        return pair["gw"]
    s = str(v).strip().replace(",", "").replace("，", "")
    m = re.match(r"^(?:usd|us\$|\$|rmb|cny|¥|￥)?\s*(-?\d+(?:\.\d+)?)\s*(kgs?|pcs|sets?|ctns?|m3|cbm|mts?|件|箱|卷|托|个|台|套|包|木箱|纸箱|条|张|米|吨|公斤)?\.?$", s, re.I)
    if m:
        try:
            return float(m.group(1))
        except ValueError:
            return None
    return None


# ---------------------------------------------------------------- reading workbooks
def read_workbook(path):
    """Return list of (sheet_name, grid) where grid is list of rows (lists of raw values) with merged cells filled."""
    ext = os.path.splitext(path)[1].lower()
    errors = []
    if ext in (".xlsx", ".xlsm"):
        try:
            return _read_openpyxl(path)
        except Exception as e:  # noqa
            errors.append(f"openpyxl: {e}")
    if ext in (".xls", ".et", ".xlt"):
        try:
            return _read_xlrd(path)
        except Exception as e:  # noqa
            errors.append(f"xlrd: {e}")
    try:
        return _read_calamine(path)
    except Exception as e:  # noqa
        errors.append(f"calamine: {e}")
    for fn in (_read_openpyxl, _read_xlrd):
        try:
            return fn(path)
        except Exception as e:  # noqa
            errors.append(str(e))
    raise ValueError("Could not read this file as a spreadsheet. " + " | ".join(errors[:3]))


def _eval_simple_formula(formula, fws, cached_ws):
    """Evaluate +, -, *, / and SUM for packing-list amount/CBM formulas when Excel has no cached value."""
    expr = formula[1:].strip()
    m = re.fullmatch(r"SUM\(([A-Z]+)(\d+):([A-Z]+)(\d+)\)", expr, re.I)
    def colnum(letters):
        n = 0
        for ch in letters.upper():
            n = n * 26 + (ord(ch) - 64)
        return n
    def cell_value(ref):
        mm = re.fullmatch(r"\$?([A-Z]+)\$?(\d+)", ref, re.I)
        if not mm:
            return None
        r, c = int(mm.group(2)), colnum(mm.group(1))
        cached = cached_ws.cell(r, c).value
        if isinstance(cached, (int, float)):
            return float(cached)
        raw = fws.cell(r, c).value
        if isinstance(raw, (int, float)):
            return float(raw)
        if isinstance(raw, str) and raw.startswith("="):
            return _eval_simple_formula(raw, fws, cached_ws)
        try:
            return float(str(raw).replace(",", ""))
        except Exception:
            return None
    if m:
        total = 0.0
        c1, r1, c2, r2 = colnum(m.group(1)), int(m.group(2)), colnum(m.group(3)), int(m.group(4))
        for r in range(min(r1, r2), max(r1, r2) + 1):
            for c in range(min(c1, c2), max(c1, c2) + 1):
                cached = cached_ws.cell(r, c).value
                raw = fws.cell(r, c).value
                if isinstance(cached, (int, float)):
                    total += float(cached)
                elif isinstance(raw, (int, float)):
                    total += float(raw)
                elif isinstance(raw, str) and raw.startswith("="):
                    v = _eval_simple_formula(raw, fws, cached_ws)
                    if v is not None:
                        total += v
        return total
    replaced = re.sub(r"\$?[A-Z]+\$?\d+", lambda mm: str(cell_value(mm.group(0)) if cell_value(mm.group(0)) is not None else "None"), expr)
    if "None" in replaced or not re.fullmatch(r"[\d\.\+\-\*/\(\) ]+", replaced):
        return None
    try:
        return float(eval(replaced, {"__builtins__": {}}, {}))
    except Exception:
        return None


def _fill_merge(grid, r0, r1, c0, c1, v, maxr, maxc):
    """Copy a merged cell's value into the whole merge (r1/c1 exclusive). Numbers are NOT copied
    (a merged amount covering two items must not be counted twice); long text only fills small merges."""
    if v is None or isinstance(v, (int, float)) and not isinstance(v, bool):
        return
    if (r1 - r0) > 3 and (c1 - c0) > 3:
        return
    for r in range(r0, min(r1, maxr)):
        for c in range(c0, min(c1, maxc)):
            grid[r][c] = v


def _read_openpyxl(path):
    import openpyxl
    wb = openpyxl.load_workbook(path, data_only=True, read_only=False)
    formulas = openpyxl.load_workbook(path, data_only=False, read_only=False)
    out = []
    for ws in wb.worksheets:
        if ws.sheet_state != "visible":
            continue
        maxr, maxc = min(ws.max_row, 3000), min(ws.max_column, 60)
        fws = formulas[ws.title] if ws.title in formulas.sheetnames else None
        grid = []
        for r in range(1, maxr + 1):
            row = []
            for c in range(1, maxc + 1):
                value = ws.cell(r, c).value
                if value is None and fws is not None:
                    raw = fws.cell(r, c).value
                    if isinstance(raw, str) and raw.startswith("="):
                        value = _eval_simple_formula(raw, fws, ws)
                    elif value is None:
                        value = raw if not (isinstance(raw, str) and raw.startswith("=")) else None
                row.append(value)
            grid.append(row)
        for mr in ws.merged_cells.ranges:
            v = ws.cell(mr.min_row, mr.min_col).value
            _fill_merge(grid, mr.min_row - 1, mr.max_row, mr.min_col - 1, mr.max_col, v, maxr, maxc)
        out.append((ws.title, grid))
    return out


def _read_xlrd(path):
    import xlrd
    try:
        bk = xlrd.open_workbook(path, formatting_info=True)
    except Exception:
        bk = xlrd.open_workbook(path)
    out = []
    for sh in bk.sheets():
        if getattr(sh, "visibility", 0):
            continue
        maxr, maxc = min(sh.nrows, 3000), min(sh.ncols, 60)
        grid = []
        for r in range(maxr):
            row = []
            for c in range(maxc):
                cell = sh.cell(r, c)
                v = cell.value
                if cell.ctype in (0, 6):
                    v = None
                row.append(v)
            grid.append(row)
        for (r0, r1, c0, c1) in getattr(sh, "merged_cells", []) or []:
            if r0 >= maxr or c0 >= maxc:
                continue
            _fill_merge(grid, r0, r1, c0, c1, grid[r0][c0], maxr, maxc)
        out.append((sh.name, grid))
    return out


def _read_calamine(path):
    from python_calamine import CalamineWorkbook
    wb = CalamineWorkbook.from_path(path)
    out = []
    for name in wb.sheet_names:
        rows = wb.get_sheet_by_name(name).to_python()
        out.append((name, [[(None if v == "" else v) for v in r[:60]] for r in rows[:3000]]))
    return out


# ---------------------------------------------------------------- header detection
def _field_scores(text):
    t = text.lower()
    res = {}
    for f, pats in SYN.items():
        best = 0
        for pat, sc in pats:
            if re.search(pat, t, re.I):
                best = max(best, sc)
        if best:
            if f in ("gw", "nw", "qty", "cbm", "amount") and PER_UNIT.search(t) and not TOTALWORD.search(t):
                best -= 4
            if f in ("gw", "nw", "cbm", "amount") and TOTALWORD.search(t):
                best += 2
            if f == "amount" and PRICEWORD.search(t):
                best -= 3
            res[f] = best
    return res


def _header_texts(grid, r, two):
    n = max(len(grid[r]), len(grid[r + 1]) if two and r + 1 < len(grid) else 0)
    texts = []
    for c in range(n):
        a = _s(grid[r][c]) if c < len(grid[r]) else ""
        b = _s(grid[r + 1][c]) if two and r + 1 < len(grid) and c < len(grid[r + 1]) else ""
        if b and b != a and _num(b) is None:
            texts.append((a + " " + b).strip())
        else:
            texts.append(a)
    return texts


def _row_score(texts):
    found = {}
    for t in texts:
        if not t or len(t) > 80:
            continue
        for f, sc in _field_scores(t).items():
            found[f] = max(found.get(f, 0), sc)
    groups = {"desc": max(found.get("desc_en", 0), found.get("desc_cn", 0)),
              "qty": max(found.get("qty", 0), found.get("pkgs", 0)), "w": max(found.get("gw", 0), found.get("nw", 0)),
              "cbm": found.get("cbm", 0), "hs": found.get("hs", 0), "amt": max(found.get("amount", 0), found.get("unit_price", 0))}
    return sum(1 for v in groups.values() if v) * 10 + sum(groups.values()) / 10.0


def _looks_like_data(row):
    """A row with 2+ real numbers (weights, amounts...) is an item row, never a header row."""
    n = 0
    for v in row:
        if isinstance(v, (int, float)) and not isinstance(v, bool):
            n += 1
        elif isinstance(v, str) and re.fullmatch(r"\s*\d+(\.\d+)?\s*", v) and len(v.strip()) < 7:
            n += 1  # numbers stored as text (HS codes of 8+ digits are not counted)
    return n >= 2


def detect_header(grid, max_rows=30):
    best = None
    for r in range(min(max_rows, len(grid))):
        for two in (False, True):
            if two and r + 1 >= len(grid):
                continue
            if two and _looks_like_data(grid[r + 1]):
                continue  # the next row is the first item (numbers in it), not a second header row
            texts = _header_texts(grid, r, two)
            sc = _row_score(texts)
            if two:
                sc -= 0.5
            if best is None or sc > best[0]:
                best = (sc, r, two, texts)
    if not best or best[0] < 20:
        return None
    sc, r, two, texts = best
    if not two and r + 1 < len(grid):
        # merged group header (e.g. 'AMOUNT (USD)' spanning U/PRICE + AMOUNT): use the sub-header row too
        dup = {c for c in range(1, len(texts)) if texts[c] and texts[c] == texts[c - 1]}
        dup |= {c - 1 for c in dup}
        t2 = _header_texts(grid, r, True)
        if dup and any(t2[c] != texts[c] for c in dup if c < len(t2)):
            two, texts = True, t2
    return {"row": r, "two_row": two, "texts": texts, "score": sc}


def _sample_values(grid, start, c, n=12):
    vals = []
    for r in range(start, min(len(grid), start + 60)):
        if c < len(grid[r]) and grid[r][c] not in (None, ""):
            vals.append(grid[r][c])
        if len(vals) >= n:
            break
    return vals


def map_columns(grid, hdr):
    texts = hdr["texts"]
    start = hdr["row"] + (2 if hdr["two_row"] else 1)
    cand = {}
    for c, t in enumerate(texts):
        if not t or len(t) > 80:
            continue
        for f, sc in _field_scores(t).items():
            samples = _sample_values(grid, start, c)
            nums = [v for v in samples if _num(v) is not None]
            strs = [v for v in samples if isinstance(v, str) and _num(v) is None]
            if f in NUM_FIELDS and samples and len(nums) < len(samples) / 3:
                sc -= 5  # e.g. 'STEEL ROLL' descriptions must never become a packages column
            if f in ("desc_en", "desc_cn") and samples and len(strs) < len(samples) / 3:
                sc -= 5
            if f == "desc_en" and strs:
                ascii_share = sum(1 for v in strs if not CJK.search(v)) / len(strs)
                sc += 3 if ascii_share > 0.6 else -3
            if f == "desc_cn" and strs and not any(CJK.search(v) for v in strs):
                sc -= 4
            if f == "hs" and nums:
                if not all(re.fullmatch(r"\d{4,10}", _s(v).split(".")[0]) for v in samples if _s(v)):
                    sc -= 6
            cand.setdefault(f, []).append((sc, -c, c))
    cols, used = {}, set()
    order = ["hs", "gw", "nw", "cbm", "amount", "unit_price", "qty", "pkgs", "unit", "desc_en", "desc_cn"]
    for f in order:
        for sc, _, c in sorted(cand.get(f, []), reverse=True):
            if sc <= 0 or c in used:
                continue
            cols[f] = c
            used.add(c)
            break
    # a single description column may be mixed CN/EN
    if "desc_en" not in cols and "desc_cn" in cols:
        pass
    return cols


# ---------------------------------------------------------------- item extraction
def _norm(s):
    return re.sub(r"[^0-9a-z\u4e00-\u9fff]", "", (s or "").lower())


def extract_items(grid, hdr, cols):
    start = hdr["row"] + (2 if hdr["two_row"] else 1)
    texts = hdr["texts"]
    gw_t = texts[cols["gw"]] if "gw" in cols and cols["gw"] < len(texts) else ""
    nw_t = texts[cols["nw"]] if "nw" in cols and cols["nw"] < len(texts) else ""
    amt_t = (texts[cols["amount"]] if "amount" in cols else "") + " " + (texts[cols["unit_price"]] if "unit_price" in cols else "")
    wmult = 1000.0 if MT_RE.search(gw_t or nw_t) else 1.0
    header_blob = " ".join(texts) + " " + amt_t
    currency = detect_currency_text(header_blob)
    if currency == "CNY":
        currency = "RMB"
    items, warnings, skipped, unparsed = [], [], 0, []
    block_w = 0.0; block_n = 0
    containers = set()

    def g(row, f):
        c = cols.get(f)
        return row[c] if c is not None and c < len(row) else None

    for r in range(start, len(grid)):
        row = grid[r]
        rowtxt = " ".join(_s(v) for v in row if v not in (None, ""))
        if not rowtxt:
            continue
        for m in CONTAINER_RE.finditer(rowtxt.upper()):
            containers.add(m.group(1).replace(" ", ""))
        if _row_score([_s(v) for v in row]) >= 30:   # repeated header row in a new container block
            block_w = 0.0; block_n = 0
            continue
        desc_en, desc_cn = _s(g(row, "desc_en")), _s(g(row, "desc_cn"))
        desc = desc_en or desc_cn
        hs = re.sub(r"\D", "", _s(g(row, "hs")).split(".")[0]) if g(row, "hs") is not None else ""
        vals = {f: _num(g(row, f)) for f in NUM_FIELDS}
        pair = parse_nw_gw(g(row, "gw")) or parse_nw_gw(g(row, "nw"))
        pkgs = vals.get("pkgs") or 0
        if pair and pkgs:
            vals["gw"] = pair["gw"] * pkgs
            vals["nw"] = pair["nw"] * pkgs
        w = vals["gw"] if vals["gw"] is not None else vals["nw"]
        if is_summary_footer_row(desc, hs) or is_summary_footer_row(desc_cn, hs) or (not desc and is_summary_footer_row(rowtxt, hs)):
            skipped += 1
            block_w = 0.0; block_n = 0
            continue
        if SKIP_ROW.search(rowtxt) and not (desc and SKIP_ROW.search(desc) is None and w is not None and not re.search(r"total|合计|above", rowtxt, re.I)):
            skipped += 1
            block_w = 0.0; block_n = 0
            continue
        if META_ROW.search(rowtxt) and not any(v for v in vals.values()):
            skipped += 1
            block_w = 0.0; block_n = 0
            continue
        if not desc or _num(desc) is not None and not CJK.search(desc):
            if w is None:
                continue
            # weight-only row: subtotal of the block, or continuation of the previous item
            ww = w * wmult
            if items and block_w > 0 and (abs(ww - block_w) <= max(1.0, 0.01 * block_w)
                                          or (block_n >= 2 and ww >= 0.9 * block_w and ww <= 1.1 * block_w)):
                if abs(ww - block_w) > 1:
                    warnings.append(f"Row {r + 1}: the sheet's own total {ww:,.2f} kg differs from the sum of the rows above "
                                    f"({block_w:,.2f} kg). Check the packing list.")
                skipped += 1
                block_w = 0.0; block_n = 0
                continue
            if items:
                it = items[-1]
                if vals["gw"] is not None:
                    it["gw"] = (it["gw"] or 0) + vals["gw"] * wmult
                if vals["nw"] is not None:
                    it["nw"] = (it["nw"] or 0) + vals["nw"] * wmult
                if vals["cbm"] is not None and vals["cbm"] != (it.get("_last_cbm")):
                    it["cbm"] = (it["cbm"] or 0) + vals["cbm"]
                block_w += w * wmult
                it["_cont"] = it.get("_cont", 0) + 1
            continue
        packed = any((vals[field] or 0) > 0 for field in ("pkgs", "gw", "nw", "cbm"))
        prev_packed = bool(items) and any((items[-1].get(field) or 0) > 0 for field in ("pkgs", "gw", "nw", "cbm"))
        if desc and prev_packed and not packed:
            prev = items[-1]
            extra = desc_en or desc_cn
            if extra and extra not in (prev.get("desc") or ""):
                prev["desc"] = ((prev.get("desc") or "") + ", " + extra).strip(", ")
            if desc_cn:
                prev["desc_cn"] = ((prev.get("desc_cn") or "") + "，" + desc_cn).strip("，")
            continue
        if not any(v is not None for v in vals.values()):
            if desc and re.search(r"[A-Za-z\u4e00-\u9fff]", desc):
                unparsed.append(desc[:70])
            continue
        it = {"desc": desc_en or desc_cn, "desc_cn": desc_cn if desc_en else "", "hs": hs,
              "unit": _s(g(row, "unit")), "currency": currency, "row": r + 1}
        for f in NUM_FIELDS:
            it[f] = vals[f] * (wmult if f in ("gw", "nw") and vals[f] is not None else 1) if vals[f] is not None else None
        it["_last_cbm"] = vals["cbm"]
        if it["amount"] is None and it["unit_price"] is not None and it["qty"] and it["unit_price"] > 0:
            it["amount"] = it["unit_price"] * it["qty"]
        if (it["amount"] is None or it["amount"] <= 0) and not (it.get("gw") or it.get("nw") or it.get("cbm") or it.get("pkgs")):
            unparsed.append((desc or rowtxt)[:70])
            continue
        items.append(it)
        block_w += (w or 0) * wmult
        block_n += 1
    for it in items:
        it.pop("_last_cbm", None)
        if it.get("_cont"):
            warnings.append(f"Row {it['row']} '{it['desc'][:30]}': {it.pop('_cont')} weight-only row(s) below were added to it.")
    if wmult == 1000:
        warnings.append("Weights in this sheet are in tonnes; converted to kg.")
    return items, warnings, skipped, sorted(containers), unparsed


def _sheet_rank(name, summary):
    n = name.lower()
    s = 0
    if re.search(r"箱单|packing|pkg|pl\b|装箱|^pl", n):
        s += 6
    if re.search(r"发票|invoice|inv\b|^ci$", n):
        s -= 2
    s += 8 if summary["has"].get("gw") or summary["has"].get("nw") else 0
    s += 4 if summary["has"].get("desc") else 0
    s += 2 if summary["n_items"] else -20
    s += 1 if summary["has"].get("cbm") else 0
    s += 1 if summary["has"].get("amount") else 0
    s += 1 if summary["has"].get("hs") else 0
    return s


def header_signature(texts):
    norm = "|".join(_norm(t) for t in texts if t)
    return hashlib.sha1(norm.encode("utf-8")).hexdigest()[:16]


def _printed_fob(grid, hdr, cols):
    """Printed goods total from a TOTAL FOB row, or TOTAL CFR minus freight. None when the sheet prints no total."""
    amount_col = cols.get("amount")
    start = hdr["row"] + (2 if hdr["two_row"] else 1)
    printed = cfr = freight = None
    for row in grid[start:]:
        text = " ".join(_s(v) for v in row if v not in (None, ""))
        if not text:
            continue
        amount = _num(row[amount_col]) if amount_col is not None and amount_col < len(row) else None
        if amount is None:
            nums = [_num(v) for v in row]
            nums = [n for n in nums if n is not None]
            amount = nums[-1] if nums else None
        upper = text.upper()
        labels = [_s(v) for v in row if _s(v) and _num(v) is None]
        footer_label = any(
            is_summary_footer_row(label) and not re.search(r"freight|insurance|\bcif\b|\bcfr\b|\bcnf\b|c\s*&\s*f", normalize_summary_label(label))
            for label in labels
        )
        if (re.search(r"TOTAL\s*FOB|FOB\s*TOTAL|FOB\s*(?:AMOUNT|VALUE)|合计|总价", upper) or footer_label) and amount is not None:
            printed = amount
        elif re.search(r"TOTAL\s*CFR|CFR\s*TOTAL", upper) and amount is not None:
            cfr = amount
        elif re.search(r"\bFREIGHT\b", upper) and amount is not None:
            freight = amount
        elif amount is not None and not re.search(r"[A-Za-z\u4e00-\u9fff]", text) and printed is None:
            printed = amount
    if printed is None and cfr is not None and freight is not None:
        printed = cfr - freight
    return printed


def analyse_sheet(name, grid, override=None):
    hdr = None
    forced_note = None
    if override and override.get("row") is not None:
        r = int(override["row"])
        two = bool(override.get("two_row"))
        if two and r + 1 < len(grid) and _looks_like_data(grid[r + 1]):
            two = False
            forced_note = (f"Row {r + 2} holds item numbers, so it was read as the first item, not as a second title row "
                           f"('titles use 2 rows' was ignored).")
        if r < len(grid):
            hdr = {"row": r, "two_row": two, "texts": _header_texts(grid, r, two), "score": 0}
    if hdr is None:
        hdr = detect_header(grid)
    if hdr is None:
        return {"name": name, "ok": False, "n_items": 0, "has": {}, "rank": -99, "items": [], "columns": {},
                "headers": [], "warnings": ["No header row found in the first 30 rows."], "signature": ""}
    cols = map_columns(grid, hdr)
    if override and override.get("columns"):
        cols = {k: int(v) for k, v in override["columns"].items() if v is not None and str(v) != ""}
    items, warns, skipped, containers, unparsed = extract_items(grid, hdr, cols)
    has = {"desc": "desc_en" in cols or "desc_cn" in cols, "gw": "gw" in cols, "nw": "nw" in cols,
           "cbm": "cbm" in cols, "amount": "amount" in cols or "unit_price" in cols, "hs": "hs" in cols}
    start = hdr["row"] + (2 if hdr["two_row"] else 1)
    headers = []
    for c, t in enumerate(hdr["texts"]):
        smp = [_s(v)[:20] for v in _sample_values(grid, start, c, 3)]
        if t or smp:
            headers.append({"col": c, "letter": _col_letter(c), "text": t, "samples": smp})
    summ = {"name": name, "ok": True, "header_row": hdr["row"], "two_row": hdr["two_row"], "columns": cols,
            "headers": headers, "items": items, "n_items": len(items), "has": has, "skipped_rows": skipped,
            "warnings": warns, "containers": containers, "signature": header_signature(hdr["texts"]),
            "unparsed": unparsed, "printed_fob": _printed_fob(grid, hdr, cols)}
    if not has["gw"] and has["nw"]:
        summ["warnings"].append("No gross-weight column found: net weight is used as GW. Check against the BL.")
        for it in items:
            if it.get("gw") is None:
                it["gw"] = it.get("nw")
    _spread_merged_totals(items, summ["warnings"])
    if forced_note:
        summ["warnings"].insert(0, forced_note)
    summ["rank"] = _sheet_rank(name, summ)
    return summ


def _spread_merged_totals(items, warns):
    """Whole-container GW/CBM typed once in a merged cell (first row only): share it by net weight."""
    if len(items) < 3:
        return
    for f in ("gw", "cbm"):
        have = [it for it in items if it.get(f)]
        if len(have) != 1 or have[0] is not items[0]:
            continue
        total = items[0][f]
        base = "nw" if sum(1 for it in items if it.get("nw")) >= len(items) - 1 else ("qty" if all(it.get("qty") for it in items) else None)
        if not base:
            continue
        s = sum(it.get(base) or 0 for it in items)
        if not s or (f == "gw" and base == "nw" and total < s * 0.98):
            continue
        for it in items:
            it[f] = round(total * (it.get(base) or 0) / s, 3)
        warns.append(f"{'Gross weight' if f == 'gw' else 'CBM'} {total:,.2f} was given once for the whole container; "
                     f"it was shared across the lines by {'net weight' if base == 'nw' else 'quantity'}. Check before paying.")


def _col_letter(c):
    s = ""
    c += 1
    while c:
        c, rem = divmod(c - 1, 26)
        s = chr(65 + rem) + s
    return s


def merge_invoice(primary, others):
    """Fill amount / unit price / HS on packing-list items from an invoice sheet in the same file."""
    msgs = []
    need_amt = not any(it.get("amount") for it in primary["items"])
    need_hs = not any(it.get("hs") for it in primary["items"])
    if not (need_amt or need_hs):
        return msgs
    for o in others:
        if not o["ok"] or not o["items"] or o is primary:
            continue
        if not ((need_amt and o["has"].get("amount")) or (need_hs and o["has"].get("hs"))):
            continue
        idx = {}
        for it in o["items"]:
            idx.setdefault(_norm(it["desc"]), []).append(it)
        matched = 0
        same_count = len(o["items"]) == len(primary["items"])
        for i, it in enumerate(primary["items"]):
            src = None
            cand = idx.get(_norm(it["desc"])) or idx.get(_norm(it.get("desc_cn")))
            if cand:
                src = cand.pop(0)
            elif same_count:
                src = o["items"][i]
            if not src:
                continue
            matched += 1
            if need_amt and src.get("amount") is not None:
                it["amount"] = src["amount"]; it["unit_price"] = src.get("unit_price"); it["currency"] = src.get("currency", "USD")
            if need_hs and src.get("hs"):
                it["hs"] = src["hs"]
        if matched:
            msgs.append(f"Took {'amounts' if need_amt else ''}{' and ' if need_amt and need_hs else ''}{'HS codes' if need_hs else ''} "
                        f"for {matched} of {len(primary['items'])} items from sheet '{o['name']}'.")
            break
    return msgs


def import_packing_list(path, mappings=None, sheet=None, override=None):
    mappings = mappings or {}
    sheets = read_workbook(path)
    analysed = []
    for name, grid in sheets:
        a = analyse_sheet(name, grid)
        if a.get("signature") and a["signature"] in mappings and not override:
            a = analyse_sheet(name, grid, mappings[a["signature"]])
            a["warnings"].insert(0, "Used the saved column mapping for this supplier layout.")
            a["remembered"] = True
        analysed.append(a)
    if override and sheet is not None:
        for i, (name, grid) in enumerate(sheets):
            if name == sheet:
                analysed[i] = analyse_sheet(name, grid, override)
    if sheet is not None and any(a["name"] == sheet for a in analysed):
        chosen = next(a for a in analysed if a["name"] == sheet)
    else:
        chosen = max(analysed, key=lambda a: a["rank"]) if analysed else None
    notes = []
    if chosen and chosen["ok"]:
        notes = merge_invoice(chosen, analysed)
    totals = {"gw": sum(it.get("gw") or 0 for it in chosen["items"]) if chosen else 0,
              "cbm": sum(it.get("cbm") or 0 for it in chosen["items"]) if chosen else 0,
              "amount": sum(it.get("amount") or 0 for it in chosen["items"]) if chosen else 0}
    containers = sorted({c for a in analysed for c in a.get("containers", [])})
    return {"file": os.path.basename(path), "sheets": [{k: a[k] for k in ("name", "ok", "n_items", "rank", "has")} for a in analysed],
            "chosen": chosen, "notes": notes, "totals": totals, "containers": containers}
