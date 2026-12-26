"""Read a PDF packing list or commercial / proforma invoice into duty-calculator lines.

IDF PDFs and finished AYG duty sheets are recognised separately and are not parsed here.
Item rows are taken only from the goods table: header row, then item rows, then the totals
footer. Header blocks, addresses, bank details, and payment terms stay outside that table.
Weights stay blank when the document has none. Nothing is guessed for a line that has no description.
"""
import re
import shutil
import subprocess

# Dotted tariff codes (3206.19.00) and plain 8- or 10-digit codes. A money amount such as 9800.00 is not an HS code.
HS_TOKEN = re.compile(r"\b(\d{4}\.\d{2}\.\d{2}|\d{4}\.\d{2}(?!\d)|\d{8}|\d{10})\b")
NUMBER = re.compile(r"(?<![\w.])(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)(?![\w.])")
TABLE_DESC = re.compile(r"description(?:\s+of\s+goods)?|particulars|commodity|product\s*name|\bgoods\b", re.I)
TABLE_COL = re.compile(r"quantity|\bqty\b|amount|\brate\b|weight|kgs?|gross|net\.?\s*wt|fob|value", re.I)
FOOTER = re.compile(
    r"\b(total\s*fob|total\s*cfr|total\s*cif|total\s*amount|grand\s*total|add\s*:?\s*freight|"
    r"bank\s+details|authori[sz]ed\s+signatory|amount\s+in\s+words)\b",
    re.I,
)
FREIGHT = re.compile(
    r"(?:add\s*:?\s*)?freight(?:\s*\([^)]*\))?\s*[:\-]?\s*(?:usd\s*)?([\d,]+(?:\.\d+)?)",
    re.I,
)
TOTAL_FOB = re.compile(r"total\s*fob\s*[:\-]?\s*(?:usd\s*)?([\d,]+(?:\.\d+)?)", re.I)
TOTAL_CFR = re.compile(r"total\s*cfr\s*[:\-]?\s*(?:usd\s*)?([\d,]+(?:\.\d+)?)", re.I)
META_DESC = re.compile(
    r"\b(exporter|consignee|buyer|seller|address|survey\s*no|pin\s*:|tel\.?|email|bank|swift|"
    r"account|invoice\s*no|proforma|packing\s*list|payment|vessel|port\s+of|terms\s+of|"
    r"signature|beneficiary|country\s+of|marks\s*&|net\s*weight|gross\s*weight|container)\b",
    re.I,
)
COLUMNS = (
    ("marks", re.compile(r"marks?\s*(?:&|and)?\s*nos?|\bmarks\b", re.I)),
    ("desc", re.compile(r"description(?:\s+of\s+goods)?|particulars|commodity|product\s*name|\bgoods\b|\bitem\b", re.I)),
    ("hs", re.compile(r"h\.?\s*s\.?\s*(?:code)?|\bhs\b|tariff", re.I)),
    ("qty", re.compile(r"\bquantity\b|\bqty\b|\bpcs\b|pieces", re.I)),
    ("nw", re.compile(r"net\.?\s*(?:wt|weight)|n\.?\s*w\.?", re.I)),
    ("gw", re.compile(r"gross(?:\s*(?:wt|weight))?|g\.?\s*w\.?|\bgw\b", re.I)),
    ("cbm", re.compile(r"\bcbm\b|volume", re.I)),
    ("sqm", re.compile(r"\bsqm\b|m2|m²", re.I)),
    ("rate", re.compile(r"\brate\b|unit\s*price|\bprice\b", re.I)),
    ("amount", re.compile(r"\bamount\b|\bfob\b|\bvalue\b", re.I)),
)
WEIGHT_UNIT = re.compile(r"net\.?\s*(?:wt|weight)|kgs?|gross|weight", re.I)
NUMERIC = {"hs", "qty", "nw", "gw", "cbm", "sqm", "rate", "amount"}


def _pypdf_text(path):
    try:
        from pypdf import PdfReader
        return "\n".join(
            (page.extract_text(extraction_mode="layout") or page.extract_text() or "")
            for page in PdfReader(path).pages
        )
    except Exception:
        return ""


def _poppler_text(path):
    if not shutil.which("pdftotext"):
        return ""
    try:
        return subprocess.run(["pdftotext", "-layout", path, "-"], capture_output=True, text=True, timeout=60).stdout
    except Exception:
        return ""


def pdf_text(path):
    text = _pypdf_text(path)
    if len(text.strip()) < 20:
        text = _poppler_text(path) or text
    return text or ""


def is_duty_sheet(text):
    upper = (text or "").upper()
    return "KENYA IMPORT DUTY" in upper or "GRAND TOTAL PAYABLE" in upper


def _num(value):
    try:
        return float(str(value).replace(",", ""))
    except (TypeError, ValueError):
        return None


def _hs(value):
    digits = re.sub(r"\D", "", value or "")
    return digits if 6 <= len(digits) <= 10 else ""


def _is_header(line):
    return bool(TABLE_DESC.search(line) and TABLE_COL.search(line))


def _columns(header, unit_lines):
    found = []
    for key, pattern in COLUMNS:
        match = pattern.search(header)
        if match:
            found.append({"key": key, "start": match.start()})
    found.sort(key=lambda col: col["start"])
    # A Quantity column whose unit row says Net. Wt/Kgs is a weight, not a piece count.
    qty = next((col for col in found if col["key"] == "qty"), None)
    if qty and not any(col["key"] in ("nw", "gw") for col in found):
        for unit in unit_lines:
            weight = WEIGHT_UNIT.search(unit)
            if weight and abs(weight.start() - qty["start"]) <= 18:
                qty["key"] = "nw" if re.search(r"net", weight.group(0), re.I) else "gw"
                qty["start"] = min(qty["start"], weight.start())
                break
    return found


def _numbers(line):
    return [(match.start(), _num(match.group(1))) for match in NUMBER.finditer(line)]


def _bounds(columns, key):
    numeric = [col for col in columns if col["key"] in NUMERIC]
    index = next((i for i, col in enumerate(numeric) if col["key"] == key), None)
    if index is None:
        return None
    # Stay near this column. A row number or a figure inside the description sits further left.
    prev_mid = 0 if index == 0 else (numeric[index - 1]["start"] + numeric[index]["start"]) / 2
    start = max(prev_mid, numeric[index]["start"] - 6)
    end = 10**6 if index == len(numeric) - 1 else (numeric[index]["start"] + numeric[index + 1]["start"]) / 2
    return start, end


def _column_value(line, columns, key):
    bounds = _bounds(columns, key)
    if not bounds:
        return "" if key == "hs" else None
    start, end = bounds
    if key == "hs":
        match = HS_TOKEN.search(line)
        if match and start <= match.start() < end:
            return _hs(match.group(1))
        return ""
    hits = [value for pos, value in _numbers(line) if value is not None and start <= pos < end]
    return hits[0] if hits else None


def _description(line, columns):
    cuts = []
    for key in NUMERIC:
        bounds = _bounds(columns, key)
        if not bounds:
            continue
        start, end = bounds
        if key == "hs":
            match = HS_TOKEN.search(line)
            if match and start <= match.start() < end:
                cuts.append(match.start())
            continue
        cuts.extend(pos for pos, value in _numbers(line) if value is not None and start <= pos < end)
    end = min(cuts) if cuts else len(line)
    text = line[:end]
    text = HS_TOKEN.sub(" ", text)
    text = re.sub(r"^\s*\d{1,4}\s+", "", text)
    text = re.sub(r"\s+", " ", text).strip(" -:\t")
    return text


def _section_hs(line, columns):
    match = HS_TOKEN.search(line or "")
    if not match:
        return ""
    # A dotted number sitting in the rate or amount column is a price, not a tariff code.
    for key in ("rate", "amount", "qty", "nw", "gw"):
        bounds = _bounds(columns, key)
        if bounds and bounds[0] <= match.start() < bounds[1]:
            return ""
    if _column_value(line, columns, "amount") not in (None, 0):
        return ""
    return _hs(match.group(1))


def _valid_item(item):
    desc = item.get("desc") or ""
    if len(desc) < 3 or not re.search(r"[A-Za-z]", desc):
        return False
    if META_DESC.search(desc) or TABLE_DESC.search(desc) or FOOTER.search(desc):
        return False
    if item.get("amount") is None or item["amount"] <= 0:
        return False
    hs = item.get("hs") or ""
    if hs and not (6 <= len(hs) <= 10):
        return False
    return True


def _footer_amounts(lines):
    freight = fob = cfr = None
    for line in lines:
        if freight is None:
            match = FREIGHT.search(line)
            if match:
                freight = _num(match.group(1))
        if fob is None:
            match = TOTAL_FOB.search(line)
            if match:
                fob = _num(match.group(1))
        if cfr is None:
            match = TOTAL_CFR.search(line)
            if match:
                cfr = _num(match.group(1))
    return freight, fob, cfr


def parse_goods_table(text):
    lines = (text or "").splitlines()
    header_at = next((i for i, line in enumerate(lines) if _is_header(line)), None)
    if header_at is None:
        return {"items": [], "freight": None, "total_fob": None, "total_cfr": None, "skipped": [], "missing_columns": []}
    unit_lines = []
    body_at = header_at + 1
    while body_at < len(lines) and len(unit_lines) < 2:
        line = lines[body_at]
        if not line.strip():
            body_at += 1
            continue
        # Unit row under the header, e.g. "(1040 BAGS)  Net. Wt/Kgs  USD  USD". Marks may contain a count.
        if WEIGHT_UNIT.search(line) or re.search(r"\bUSD\b|\bEUR\b|\bKES\b", line):
            if not _section_hs(line, _columns(lines[header_at], [])) and _column_value(line, _columns(lines[header_at], []), "amount") is None:
                unit_lines.append(line)
                body_at += 1
                continue
        break
    columns = _columns(lines[header_at], unit_lines)
    if not any(col["key"] == "desc" for col in columns) or not any(col["key"] in NUMERIC for col in columns):
        return {"items": [], "freight": None, "total_fob": None, "total_cfr": None, "skipped": [],
                "missing_columns": ["Description", "FOB / Amount"]}

    items = []
    skipped = []
    section_hs = ""
    end_at = len(lines)
    for index in range(body_at, len(lines)):
        line = lines[index]
        if not line.strip():
            continue
        if FOOTER.search(line) or re.search(r"\b(net weight|gross weight)\b", line, re.I):
            end_at = index
            break
        hs_here = _section_hs(line, columns)
        amount = _column_value(line, columns, "amount")
        desc = _description(line, columns)
        if hs_here and (amount is None or amount <= 0):
            # Section banner such as MASTERBATCH / H.S.CODE / 3206.19.00 applies to the rows below.
            section_hs = hs_here
            continue
        commercial = any(_column_value(line, columns, key) not in (None, "") for key in ("qty", "nw", "gw", "rate", "amount"))
        if amount is None:
            if commercial and desc:
                skipped.append(re.sub(r"\s+", " ", line).strip()[:70])
            continue
        item = {
            "desc": desc,
            "hs": _column_value(line, columns, "hs") or hs_here or section_hs,
            "qty": _column_value(line, columns, "qty"),
            "gw": _column_value(line, columns, "gw") or _column_value(line, columns, "nw"),
            "cbm": _column_value(line, columns, "cbm"),
            "sqm": _column_value(line, columns, "sqm"),
            "rate": _column_value(line, columns, "rate"),
            "amount": amount,
        }
        if _valid_item(item):
            items.append(item)
        elif commercial:
            skipped.append((desc or re.sub(r"\s+", " ", line).strip())[:70])
    freight, total_fob, total_cfr = _footer_amounts(lines[header_at:end_at + 8])
    missing = []
    if not any(col["key"] == "desc" for col in columns):
        missing.append("Description")
    if not any(col["key"] == "amount" for col in columns):
        missing.append("FOB / Amount")
    return {"items": items, "freight": freight, "total_fob": total_fob, "total_cfr": total_cfr,
            "skipped": skipped, "missing_columns": missing}


def parse_pdf_document(path):
    texts = []
    for text in (_pypdf_text(path), _poppler_text(path)):
        if text and text not in texts:
            texts.append(text)
    text = texts[0] if texts else ""
    if any(is_duty_sheet(candidate) for candidate in texts) or is_duty_sheet(text):
        return {"kind": "duty_sheet", "text": text, "items": [], "freight": None, "skipped": [], "missing_columns": []}
    parsed = {"items": [], "freight": None, "total_fob": None, "total_cfr": None, "skipped": [], "missing_columns": []}
    for candidate in texts:
        attempt = parse_goods_table(candidate)
        if len(attempt["items"]) > len(parsed["items"]):
            parsed = attempt
            text = candidate
    kind = "packing" if any(item.get("gw") for item in parsed["items"]) else "invoice"
    return {"kind": kind, "text": text, **parsed}
