"""Read a PDF packing list or commercial / proforma invoice into duty-calculator lines.

IDF PDFs and finished AYG duty sheets are recognised separately and are not parsed here.
Weights stay blank when the document has none. Nothing is guessed for a line that has no description.
"""
import re
import shutil
import subprocess

NUM = r"-?[\d,]+(?:\.\d+)?"
HS = re.compile(r"\b(\d{4}(?:[.\s]?\d{2}){1,2}|\d{8,10})\b")
SKIP = re.compile(
    r"\b(total|sub-?total|grand|invoice no|proforma|packing list|page \d|bank|swift|account|"
    r"terms|signature|beneficiary|consignee|buyer|seller|address|tel|email|date)\b",
    re.I,
)
HEADER = re.compile(r"desc|goods|item|commodity|product|particular", re.I)


def pdf_text(path):
    text = ""
    try:
        from pypdf import PdfReader
        text = "\n".join((page.extract_text(extraction_mode="layout") or page.extract_text() or "") for page in PdfReader(path).pages)
    except Exception:
        text = ""
    if len(text.strip()) < 20 and shutil.which("pdftotext"):
        try:
            text = subprocess.run(["pdftotext", "-layout", path, "-"], capture_output=True, text=True, timeout=60).stdout
        except Exception:
            pass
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
    return digits if len(digits) >= 8 else ""


def _header_map(line):
    lower = line.lower()
    if not HEADER.search(lower):
        return None
    fields = {}
    for key, pattern in (
        ("desc", r"desc|goods|item|commodity|product|particular"),
        ("hs", r"h\.?\s*s|tariff"),
        ("qty", r"qty|quantity|pcs|pieces"),
        ("gw", r"gross|g\.?\s*w|weight|kgs?"),
        ("cbm", r"cbm|volume|vol"),
        ("sqm", r"sqm|m2|m²"),
        ("fob", r"amount|total|fob|value|usd|price"),
    ):
        match = re.search(pattern, lower)
        if match:
            fields[key] = match.start()
    if "desc" not in fields or len(fields) < 2:
        return None
    return fields


def _slice(line, fields, key):
    if key not in fields:
        return ""
    start = fields[key]
    later = [pos for name, pos in fields.items() if pos > start]
    end = min(later) if later else len(line)
    return line[start:end].strip()


def _from_header_row(line, fields):
    desc = _slice(line, fields, "desc")
    if not desc or SKIP.search(desc) or HEADER.search(desc) and len(desc) < 18:
        return None
    hs = _hs(_slice(line, fields, "hs") or line)
    qty = _num(_slice(line, fields, "qty"))
    gw = _num(_slice(line, fields, "gw"))
    cbm = _num(_slice(line, fields, "cbm"))
    sqm = _num(_slice(line, fields, "sqm"))
    fob = _num(_slice(line, fields, "fob"))
    if fob is None:
        amounts = [_num(token) for token in re.findall(NUM, line)]
        amounts = [value for value in amounts if value is not None]
        fob = amounts[-1] if amounts else None
    if not desc or (qty is None and gw is None and fob is None and not hs):
        return None
    return {"desc": re.sub(r"\s+", " ", desc), "hs": hs, "qty": qty, "gw": gw, "cbm": cbm, "sqm": sqm, "amount": fob}


def _from_free_line(line):
    raw = re.sub(r"\s+", " ", line).strip()
    if len(raw) < 4 or SKIP.search(raw) or HEADER.search(raw):
        return None
    hs_match = HS.search(raw)
    hs = _hs(hs_match.group(1)) if hs_match else ""
    numbers = [_num(token) for token in re.findall(NUM, raw)]
    numbers = [value for value in numbers if value is not None]
    if hs_match:
        numbers = [value for value in numbers if re.sub(r"\D", "", str(int(value)) if value == int(value) else str(value)) != hs]
    if len(numbers) < 1:
        return None
    desc = raw
    if hs_match:
        desc = (raw[: hs_match.start()] + " " + raw[hs_match.end() :]).strip()
    desc = re.sub(NUM, " ", desc)
    desc = re.sub(r"\s+", " ", desc).strip(" -:\t")
    if len(desc) < 3 or not re.search(r"[A-Za-z]", desc):
        return None
    qty = numbers[0] if len(numbers) >= 2 else None
    fob = numbers[-1]
    gw = None
    # A packing-list line often ends: qty, weight, amount. An invoice line often ends: qty, unit price, amount.
    if len(numbers) >= 3 and numbers[-2] > numbers[0] and numbers[-2] >= 20:
        gw = numbers[-2]
        qty = numbers[0]
    return {"desc": desc, "hs": hs, "qty": qty, "gw": gw, "cbm": None, "sqm": None, "amount": fob}


def parse_pdf_document(path):
    text = pdf_text(path)
    if is_duty_sheet(text):
        return {"kind": "duty_sheet", "text": text, "items": []}
    items = []
    fields = None
    for line in text.splitlines():
        header = _header_map(line)
        if header:
            fields = header
            continue
        item = _from_header_row(line, fields) if fields else None
        if not item:
            item = _from_free_line(line)
        if item:
            items.append(item)
    kind = "packing" if any(item.get("gw") for item in items) else "invoice"
    return {"kind": kind, "text": text, "items": items}
