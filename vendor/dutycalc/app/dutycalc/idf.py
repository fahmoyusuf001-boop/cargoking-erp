"""Read a KRA Import Declaration Form (Form C.61 A) PDF: header values and every item.
Never guesses: an item whose figures cannot be read is returned in `unreadable` (shown as NOT READ)."""
import re

NUM = r"-?[\d,]+(?:\.\d+)?"
# origin, HS, net mass, quantity, unit, FOB at the end of an item's main line
ITEM_RE = re.compile(r"(?:^|\s)([A-Z]{2})\s+(\d{4,10})\s+(" + NUM + r")\s+(" + NUM + r")\s+([A-Z][A-Z0-9]{0,5})\s+(" + NUM + r")\s*$")


def _f(x):
    try:
        return float(str(x).replace(",", ""))
    except (TypeError, ValueError):
        return None


def is_idf_text(t):
    t = t or ""
    return "IMPORT DECLARATION FORM" in t.upper() and ("C.61" in t or "Net mass" in t or "Exchange Rate" in t)


def pdf_pages(path):
    pages = []
    try:
        from pypdf import PdfReader
        pages = [p.extract_text(extraction_mode="layout") or "" for p in PdfReader(path).pages]
    except Exception:
        pages = []
    if not any(is_idf_text(p) for p in pages):
        import shutil, subprocess
        if shutil.which("pdftotext"):
            try:
                out = subprocess.run(["pdftotext", "-layout", path, "-"], capture_output=True, text=True, timeout=60).stdout
                pages = out.split("\f")
            except Exception:
                pass
    return pages


def clean_desc(s):
    """'1; 1; JAW CRUSHER; 1; 1; 1;' -> 'JAW CRUSHER' (drops the numeric filler, keeps real words)."""
    parts = [re.sub(r"\s+", " ", p).strip(" ,.") for p in re.split(r";", s or "")]
    out = []
    for p in parts:
        if not p or re.fullmatch(r"[\d.\s]+", p):
            continue
        if out and out[-1] == p:
            continue
        out.append(p)
    return " ".join(out).strip()


def _cols(line, labels):
    """Start positions of labels in a header line."""
    pos = {}
    for lab in labels:
        i = line.find(lab)
        if i >= 0:
            pos[lab] = i
    return pos


def _value_under(lines, i, label, nxt=None, look=4):
    """Text written below `label` (same column) in the next few non-empty lines."""
    hdr = lines[i]
    x0 = hdr.find(label)
    if x0 < 0:
        return ""
    x1 = hdr.find(nxt, x0 + len(label)) if nxt else -1
    for j in range(i + 1, min(len(lines), i + 1 + look)):
        ln = lines[j]
        if not ln.strip():
            continue
        vals = []
        for m in re.finditer(r"\S+(?: \S+)*", ln):
            s, e = m.start(), m.end()
            mid = (s + e) / 2
            if mid >= x0 - 6 and (x1 < 0 or mid < x1 - 2):
                vals.append(m.group(0))
        if vals:
            return " ".join(vals).strip()
        return ""
    return ""


def _after_label_same_line(t, label):
    m = re.search(re.escape(label) + r"[ \t]+([^\n]+?)(?:\s{3,}|$)", t, re.M)
    return m.group(1).strip() if m else ""


def _first_line_after(lines, label):
    for i, ln in enumerate(lines):
        if ln.strip().startswith(label):
            for j in range(i + 1, min(len(lines), i + 6)):
                if lines[j].strip():
                    return re.split(r"\s{3,}", lines[j].strip())[0]
    return ""


def parse_pages(pages):
    full = "\n".join(pages)
    if not is_idf_text(full):
        return None
    lines = full.split("\n")
    hdr = {}
    m = re.search(r"\bNo\s+(\d{2}[A-Z]{3,8}\d{6,})", full)
    hdr["idf_no"] = m.group(1) if m else ""
    hdr["importer"] = _first_line_after(lines, "Importer Name")
    hdr["seller"] = _first_line_after(lines, "Seller Name")
    m = re.search(r"Importer Name[^\n]*\n(?:[^\n]*\n){0,1}?[^\n]*?PIN\s+([A-Z]\d{9}[A-Z])", full) or re.search(r"PIN\s+([A-Z]\d{9}[A-Z])", full)
    hdr["importer_pin"] = m.group(1) if m else ""
    m = re.search(r"UCR No\.?\s+(\S+)", full)
    hdr["ucr"] = m.group(1) if m else ""
    notes = []
    for i, ln in enumerate(lines):
        if "Country of Supply" in ln:
            hdr["country_supply"] = _value_under(lines, i, "Country of Supply", "Port of Discharge")
            hdr["port_discharge"] = _value_under(lines, i, "Port of Discharge", "Port of Customs")
            mm = re.search(r"Mode of Transport\s+(\S+(?: \S+)?)\s{2,}", ln)
            hdr["transport"] = mm.group(1) if mm else ""
        if "Inv No & Date" in ln:
            d = re.search(r"Inv No & Date[^\d\n]*?(\d{1,2}/\d{1,2}/\d{2,4})", ln)
            inv = _value_under(lines, i, "Inv No & Date", "Incoterm")
            dd = re.search(r"\d{1,2}/\d{1,2}/\d{2,4}", inv)
            hdr["invoice_date"] = d.group(1) if d else (dd.group(0) if dd else "")
            hdr["invoice_no"] = re.sub(r"\d{1,2}/\d{1,2}/\d{2,4}", "", inv).strip()
            hdr["incoterm"] = _value_under(lines, i, "Incoterm")
            hdr["transaction_terms"] = _value_under(lines, i, "Transaction Terms", "Inv No")
        if "Exchange Rate" in ln and "Currency" in ln:
            for j in range(i + 1, min(len(lines), i + 5)):
                v = lines[j].strip()
                if v:
                    mm = re.match(r"([A-Z]{3})\s+(" + NUM + r")", v)
                    if mm:
                        hdr["currency"], hdr["fx"] = mm.group(1), _f(mm.group(2))
                    break
            for lab, nxt, key in (("FOB Value", "Freight", "fob_total"), ("Freight", "Insurance", "freight"),
                                  ("Insurance", "Other Charges", "insurance"), ("Other Charges", None, "other")):
                v = _value_under(lines, i, lab, nxt)
                v = re.sub(r"^[A-Z]{3}\s+", "", v)
                hdr[key] = _f(v.split()[0]) if v and _f(v.split()[0]) is not None else None
    if hdr.get("fx") is None:
        notes.append("The exchange rate could not be read from the IDF.")
    # ---------------- items: every table (one per page, items may continue on the next page)
    items, unreadable, carry = [], [], []
    printed_total = None
    for pi, page in enumerate(pages):
        pl = page.split("\n")
        h = next((k for k, ln in enumerate(pl) if re.search(r"\bItem\b", ln) and "HS Code" in ln), None)
        if h is None:
            continue
        cols = _cols(pl[h], ["Full description", "Origi", "HS Code"])
        desc_x0 = max(0, cols.get("Full description", 10) - 25)
        origin_x = cols.get("Origi", None)
        end = len(pl)
        for k in range(h + 1, len(pl)):
            if re.match(r"\s*Observations", pl[k]) or re.search(r"^\s{20,}TOTAL\s+" + NUM + r"\s*$", pl[k]):
                end = k
                mt = re.search(r"TOTAL\s+(" + NUM + r")\s*$", pl[k])
                if mt:
                    printed_total = _f(mt.group(1))
                break
        # blocks separated by blank lines; each block = one item (description lines + one figures line)
        blocks, cur = [], []
        for ln in pl[h + 1:end]:
            if ln.strip():
                cur.append(ln)
            elif cur:
                blocks.append(cur); cur = []
        if cur:
            blocks.append(cur)
        if carry and blocks:                      # description that started at the bottom of the previous page
            blocks[0] = carry + blocks[0]; carry = []
        for bi, blk in enumerate(blocks):
            anchors = [(n, ITEM_RE.search(ln)) for n, ln in enumerate(blk) if ITEM_RE.search(ln)]
            if not anchors:
                if bi == len(blocks) - 1 and pi < len(pages) - 1 and end == len(pl):
                    carry = blk                    # continues on next page
                    continue
                txt = " ".join(x.strip() for x in blk)
                if re.search(r"[A-Za-z]{3,}", clean_desc(txt)) or re.search(r"\d", txt):
                    nm = next((re.match(r"\s*(\d{1,4})\s{2,}", x) for x in blk if re.match(r"\s*(\d{1,4})\s{2,}\S", x)), None)
                    unreadable.append({"no": int(nm.group(1)) if nm else None, "text": re.sub(r"\s+", " ", txt)[:200],
                                       "why": "a row in the item table has no readable HS / net mass / quantity / FOB figures"})
                continue
            if len(anchors) > 1:
                # split the block at each figures line (rare: no blank line between items)
                parts, start = [], 0
                for n, (ai, _) in enumerate(anchors):
                    stop = anchors[n + 1][0] if n + 1 < len(anchors) else len(blk)
                    parts.append(blk[start:ai + 1] if n + 1 < len(anchors) else blk[start:])
                    start = ai + 1
                sub = parts
            else:
                sub = [blk]
            for b in sub:
                a = next(ITEM_RE.search(ln) for ln in b if ITEM_RE.search(ln))
                aline = next(ln for ln in b if ITEM_RE.search(ln))
                no_m = re.match(r"\s*(\d{1,4})\s{2,}", aline)
                desc_parts = []
                for ln in b:
                    seg = ln
                    if ITEM_RE.search(ln):
                        seg = ln[:ITEM_RE.search(ln).start() + 1]
                        if no_m:
                            seg = seg[no_m.end():] if len(seg) > no_m.end() else ""
                    seg = seg[desc_x0:] if len(seg) > desc_x0 and not ITEM_RE.search(ln) else seg
                    desc_parts.append(seg.strip())
                desc = clean_desc(" ".join(p for p in desc_parts if p))
                origin, hs, net, qty, unit, fob = a.groups()
                it = {"no": int(no_m.group(1)) if no_m else None, "desc": desc, "origin": origin, "hs": hs,
                      "net": _f(net), "qty": _f(qty), "unit": unit, "fob": _f(fob)}
                if not desc:
                    it["note"] = "no description on the IDF"
                items.append(it)
    if carry:
        unreadable.append({"no": None, "text": re.sub(r"\s+", " ", " ".join(carry))[:200],
                           "why": "description at the end of the last page without figures"})
    # number the items and spot gaps (an item that could not be read)
    seen = [it["no"] for it in items if it["no"]]
    for k, it in enumerate(items):
        if it["no"] is None:
            it["no"] = (items[k - 1]["no"] + 1) if k and items[k - 1]["no"] else k + 1
    if seen:
        bad = {u["no"] for u in unreadable if u.get("no")}
        missing = [n for n in range(1, max(seen + list(bad)) + 1) if n not in seen and n not in bad]
        for n in missing:
            unreadable.append({"no": n, "text": "", "why": f"item {n} is missing from what could be read"})
    tot_fob = round(sum(it["fob"] or 0 for it in items), 4)
    tot_net = round(sum(it["net"] or 0 for it in items), 4)
    checks = []
    if hdr.get("fob_total") is not None and abs(tot_fob - hdr["fob_total"]) > 0.005:
        checks.append(f"Items FOB add up to {tot_fob:,.2f} but the IDF header FOB Value is {hdr['fob_total']:,.2f} "
                      f"(difference {tot_fob - hdr['fob_total']:+,.2f}).")
    if printed_total is not None and abs(tot_fob - printed_total) > 0.005:
        checks.append(f"Items FOB add up to {tot_fob:,.2f} but the IDF TOTAL line says {printed_total:,.2f}.")
    return {"header": hdr, "items": items, "unreadable": unreadable, "notes": notes, "sum_checks": checks,
            "totals": {"fob": tot_fob, "net": tot_net, "printed_total": printed_total, "n": len(items)}}


def parse_idf(path):
    return parse_pages(pdf_pages(path))
