"""Fill a copy of AYG-Duty-Calculator-Template.xlsx. Existing cells, formulas, styles and layout are kept.

Added (free cells only):  I5 'SHIPMENT DETAILS', I6:I11 labels with values in J6:O11 (consignee, BL, containers,
invoice no., date, supplier/ref); D47 = number of containers (label already in C47, formula in D48);
a 'COMMENTS / CHECKS' area below the 'HOW FLEXIBLE RATES WORK' notes.
More than 25 lines: rows are inserted above TOTALS and every formula/total/summary reference is extended.
Cached values are written into formula cells so phones/WhatsApp previews show numbers; Excel recalculates on open."""
import copy, os, re, shutil, tempfile, zipfile
from openpyxl import load_workbook
from openpyxl.styles import Alignment, Font, PatternFill, Border, Side
from openpyxl.worksheet.datavalidation import DataValidation
from .engine import calc, num, fob_of

HERE = os.path.dirname(os.path.abspath(__file__))
TEMPLATE = os.path.join(os.path.dirname(HERE), "template", "AYG-Duty-Calculator-Template.xlsx")
FIRST = 13
BASE_LAST = 37
INPUT_COLS = "BCDEFGLMQRSX"


def item_formulas(r, last):
    E = f"$E${FIRST}:$E${last}"
    return {
        "H": f'=IF(OR(E{r}=0,E{r}=""),0,E{r}/SUMIF({E},">0")*$B$7)',
        "I": f'=IF(OR(G{r}="",G{r}=0),0,G{r}+H{r})',
        "J": f'=IF(I{r}=0,0,I{r}*$B$6)',
        "K": f'=IF(OR(E{r}="",E{r}=0),0,E{r}/1000)',
        "N": f'=IF(OR(L{r}="",L{r}=0),0,IF(OR(M{r}="",M{r}=0),$B$10,M{r})*K{r}*$B$6)',
        "O": f'=IF(OR(L{r}="",J{r}=0),0,L{r}*J{r})',
        "P": f'=IF(OR(L{r}="",L{r}=0),0,MAX(N{r},O{r}))',
        "T": f'=IF(J{r}=0,0,IF(AND(R{r}<>"",R{r}>0),IF(LOWER(S{r})="unit",R{r}*D{r},R{r}*E{r}),Q{r}*(J{r}+P{r})))',
        "U": f'=IF(J{r}=0,0,$B$8*(J{r}+P{r}+T{r}))',
        "V": f'=IF(J{r}=0,0,$B$9*J{r})',
        "W": f'=IF(OR(E{r}="",E{r}=0),0,$B$11*$B$6*K{r})',
        "Y": f'=X{r}*J{r}',
        "Z": f'=P{r}+T{r}+U{r}+V{r}+W{r}+Y{r}',
    }


_REF = re.compile(r"(\$?)([A-Z]{1,3})(\$?)(\d+)")


def _shift_formula(f, extra):
    """Shift references to rows >= 38 down by `extra`; range ends at row 37 become 37+extra."""
    def rep(m):
        row = int(m.group(4))
        if row >= BASE_LAST + 1:
            row += extra
        elif row == BASE_LAST:
            row += extra
        return f"{m.group(1)}{m.group(2)}{m.group(3)}{row}"
    return _REF.sub(rep, f)


def _insert_rows(ws, extra):
    merged = [str(m) for m in ws.merged_cells.ranges]
    below = [m for m in merged if int(re.findall(r"\d+", m)[0]) > BASE_LAST]
    for m in below:
        ws.unmerge_cells(m)
    heights = {r: ws.row_dimensions[r].height for r in range(BASE_LAST + 1, ws.max_row + 1)}
    ws.insert_rows(BASE_LAST + 1, extra)
    for r, h in heights.items():
        ws.row_dimensions[r + extra].height = h
    for m in below:
        a, b = m.split(":")
        def sh(c):
            col, row = re.match(r"([A-Z]+)(\d+)", c).groups()
            return f"{col}{int(row) + extra}"
        ws.merge_cells(f"{sh(a)}:{sh(b)}")
    # style new rows like row 37
    for r in range(BASE_LAST + 1, BASE_LAST + 1 + extra):
        ws.row_dimensions[r].height = ws.row_dimensions[BASE_LAST].height
        for c in range(1, 27):
            src = ws.cell(BASE_LAST, c)
            dst = ws.cell(r, c)
            dst._style = copy.copy(src._style)
    # shift formulas below
    for row in ws.iter_rows(min_row=BASE_LAST + 1 + extra):
        for cell in row:
            if isinstance(cell.value, str) and cell.value.startswith("="):
                cell.value = _shift_formula(cell.value, extra)


def _style_label(cell, bold=True):
    cell.font = Font(bold=bold)


FORMULA_COL = {"qty": "D", "gw": "E", "cbm": "F", "fob": "G", "fob_rate": "G", "duty": "L", "spec": "M",
               "exc_rate": "Q", "exc_amt": "R", "eip": "X"}
PARAM_CELL = {"fx": "B6", "freight": "B7", "vat": "B8", "idf": "B9", "global_spec": "B10", "mss": "B11"}


def _formula_notes(ws, job, lines):
    """Cells typed as formulas in the Duty Calculator keep the computed value; the formula text goes in a cell note.
    SQM (no template column) is noted on the Description cell."""
    from openpyxl.comments import Comment
    def note(cell, text):
        c = Comment(text, "Duty Calculator"); c.width = 260; c.height = 70
        ws[cell].comment = c
    for idx, l in enumerate(lines):
        r = FIRST + idx
        parts = []
        for k, f in (l.get("_f") or {}).items():
            col = FORMULA_COL.get(k)
            if col and isinstance(f, str) and f.strip().startswith("="):
                note(f"{col}{r}", f"Typed as formula: {f.strip()}  (value used: {num(l.get(k)):g})")
            elif k == "sqm":
                parts.append(f"SQM formula {f.strip()}")
        if num(l.get("sqm")):
            note(f"B{r}", f"SQM: {num(l.get('sqm')):,.2f}" + (f" ({parts[0]})" if parts else ""))
    for k, f in (job.get("params_f") or {}).items():
        if k in PARAM_CELL and isinstance(f, str) and f.strip().startswith("="):
            note(PARAM_CELL[k], f"Typed as formula: {f.strip()}")


def fill_template(job, out_path, comments=None, inject_values=True, template=TEMPLATE):
    lines = [l for l in job.get("lines", []) if any(str(l.get(k) or "").strip() for k in ("desc", "hs", "gw", "fob", "fob_rate"))]
    params = job.get("params", {})
    res = calc(params, lines)
    n = max(len(lines), 25)
    extra = n - 25
    last = BASE_LAST + extra
    wb = load_workbook(template)
    ws = wb["Duty Calculator"]
    if extra:
        _insert_rows(ws, extra)
    tot_row = 38 + extra
    # global parameters
    p = res["params"]
    ws["B6"] = p["fx"]; ws["B7"] = p["freight"]; ws["B8"] = p["vat"]; ws["B9"] = p["idf"]
    ws["B10"] = p["global_spec"]; ws["B11"] = p["mss"]
    # shipment details in free cells E5:J11
    hdr = job.get("header", {})
    ws["I5"] = "SHIPMENT DETAILS"
    ws["I5"].font = copy.copy(ws["A5"].font); ws["I5"].fill = copy.copy(ws["A5"].fill)
    ws.merge_cells("I5:O5")
    ws.column_dimensions["D"].width = max(ws.column_dimensions["D"].width or 10, 14)
    rows = [("Consignee", hdr.get("consignee")), ("BL No.", hdr.get("bl")),
            ("Container(s)", " ".join(x for x in [hdr.get("containers"), hdr.get("container_nos")] if x)),
            ("Invoice No.", hdr.get("invoice")), ("Date", hdr.get("date")), ("Supplier / Ref", " · ".join(x for x in [hdr.get("supplier"), ("IDF " + hdr["idf_no"]) if hdr.get("idf_no") else ""] if x))]
    for i, (lab, val) in enumerate(rows):
        r = 6 + i
        ws.cell(r, 9, lab).font = Font(bold=True)
        c = ws.cell(r, 10, val or "")
        c.fill = PatternFill("solid", fgColor="FFF2CC")
        c.alignment = Alignment(horizontal="left")
        ws.merge_cells(start_row=r, start_column=10, end_row=r, end_column=15)
    # item rows
    for idx in range(n):
        r = FIRST + idx
        ws.cell(r, 1, idx + 1)
        for col in INPUT_COLS:
            ws[f"{col}{r}"] = None
        ws[f"L{r}"] = 0; ws[f"M{r}"] = 0; ws[f"Q{r}"] = 0; ws[f"R{r}"] = 0; ws[f"S{r}"] = "kg"; ws[f"X{r}"] = 0
        for col, f in item_formulas(r, last).items():
            ws[f"{col}{r}"] = f
        ws[f"C{r}"].number_format = "@"
    for idx, l in enumerate(lines):
        r = FIRST + idx
        ws[f"B{r}"] = (l.get("desc") or "").upper()
        ws[f"C{r}"] = str(l.get("hs") or "")
        for col, key in (("D", "qty"), ("E", "gw"), ("F", "cbm")):
            v = num(l.get(key))
            ws[f"{col}{r}"] = v if v else None
        mode, rate = l.get("fob_mode") or "manual", num(l.get("fob_rate"))
        if mode == "perkg" and rate:
            ws[f"G{r}"] = f"={rate:g}*E{r}"
        elif mode == "perunit" and rate:
            ws[f"G{r}"] = f"={rate:g}*D{r}"
        else:
            ws[f"G{r}"] = num(l.get("fob")) or None
        ws[f"L{r}"] = num(l.get("duty")); ws[f"M{r}"] = num(l.get("spec"))
        ws[f"Q{r}"] = num(l.get("exc_rate")); ws[f"R{r}"] = num(l.get("exc_amt"))
        ws[f"S{r}"] = (l.get("basis") or "kg"); ws[f"X{r}"] = num(l.get("eip"))
    _formula_notes(ws, job, lines)
    # dropdown for Basis on every item row (template only covered S13:S24)
    ws.data_validations.dataValidation = []
    dv = DataValidation(type="list", formula1='"kg,unit"', allow_blank=True)
    dv.add(f"S{FIRST}:S{last}")
    ws.add_data_validation(dv)
    # containers count for 'Payable per Container'
    cnt = num(hdr.get("container_count"))
    if not cnt:   # fall back to the size/count text (e.g. 1x20+2x40 -> 3) so D47 stays consistent
        from .containers import parse
        cnt = sum(c for c, _ in parse(hdr.get("containers")))
    ws[f"D{47 + extra}"] = cnt if cnt else None
    # comments / checks area below the notes
    start = 56 + extra
    ws.cell(start, 1, "COMMENTS / CHECKS").font = copy.copy(ws["A5"].font)
    ws.cell(start, 1).fill = copy.copy(ws["A5"].fill)
    ws.merge_cells(start_row=start, start_column=1, end_row=start, end_column=26)
    r = start + 1
    order = {"error": 0, "warn": 1, "info": 2}
    comments = sorted(comments or [], key=lambda c: (bool(c.get("confirmed")), order.get(c.get("level"), 3), c.get("line") or 999))
    for c in comments:
        status = (f"CONFIRMED OK by {c['confirmed'].get('by', '?')} {c['confirmed'].get('at', '')}" if c.get("confirmed")
                  else ("OPEN" if c.get("level") in ("error", "warn") else ""))
        lvl = {"error": "ERROR", "warn": "CHECK", "info": "NOTE"}.get(c.get("level"), "NOTE")
        cell = ws.cell(r, 1, f"[{lvl}]" + (f" [{status}]" if status else "") + f" {c['msg']}")
        cell.alignment = Alignment(wrap_text=True, vertical="top")
        cell.font = Font(color="9C0006" if c.get("level") == "error" and not c.get("confirmed") else "000000", size=9)
        ws.merge_cells(start_row=r, start_column=1, end_row=r, end_column=26)
        ws.row_dimensions[r].height = 15 * max(1, len(c["msg"]) // 260 + 1)
        r += 1
    if not comments:
        ws.cell(r, 1, "No open checks.").font = Font(italic=True, size=9); r += 1
    note = (job.get("note") or "").strip()
    ws.cell(r, 1, "Staff note: " + (note or "—")).font = Font(size=9, bold=bool(note))
    ws.merge_cells(start_row=r, start_column=1, end_row=r, end_column=26)
    ws.cell(r, 1).alignment = Alignment(wrap_text=True, vertical="top")
    if note:
        ws.row_dimensions[r].height = 15 * max(1, len(note) // 200 + 1)
    ws.page_setup.orientation = "landscape"
    ws.page_setup.fitToWidth = 1
    ws.page_setup.fitToHeight = 1
    ws.sheet_properties.pageSetUpPr.fitToPage = True
    ws.print_area = f"A1:Z{r}"
    try:
        wb.calculation.fullCalcOnLoad = True
    except Exception:
        pass
    tmp = out_path + ".tmp.xlsx"
    wb.save(tmp)
    if inject_values:
        values = _cell_values(res, lines, n, extra, cnt)
        _inject_cached_values(tmp, out_path, values)
        os.remove(tmp)
    else:
        os.replace(tmp, out_path)
    return res


def _cell_values(res, lines, n, extra, cnt):
    v = {}
    keys = {"H": "freight", "I": "cv_usd", "J": "cv_kes", "K": "tonnes", "N": "spec_kes", "O": "adval", "P": "duty",
            "T": "excise", "U": "vat", "V": "idf", "W": "mss", "Y": "eip", "Z": "total"}
    for idx in range(n):
        r = FIRST + idx
        rr = res["lines"][idx] if idx < len(lines) else None
        for col, k in keys.items():
            v[f"{col}{r}"] = rr[k] if rr else 0.0
        if idx < len(lines) and lines[idx].get("fob_mode") in ("perkg", "perunit") and num(lines[idx].get("fob_rate")):
            v[f"G{r}"] = rr["fob"]
    t = res["totals"]; tr = 38 + extra
    for col, k in {"D": "qty", "E": "gw", "F": "cbm", "G": "fob", "H": "freight", "I": "cv_usd", "J": "cv_kes",
                   "K": "tonnes", "N": "spec_kes", "O": "adval", "P": "duty", "T": "excise", "U": "vat", "V": "idf",
                   "W": "mss", "Y": "eip", "Z": "total"}.items():
        v[f"{col}{tr}"] = t[k]
    for i, k in enumerate(["cv_usd", "cv_kes", "duty", "excise", "vat", "idf", "mss", "total"]):
        v[f"B{41 + extra + i}"] = t[k]
    v[f"D{48 + extra}"] = (t["total"] / cnt) if cnt else 0.0
    return v


def _inject_cached_values(src, dst, values):
    """Write cached results into <c><f>..</f><v>..</v></c> so viewers without a calc engine show numbers."""
    with zipfile.ZipFile(src) as zin:
        names = zin.namelist()
        wbx = zin.read("xl/workbook.xml").decode("utf-8")
        rels = zin.read("xl/_rels/workbook.xml.rels").decode("utf-8")
        m = re.search(r'<sheet [^>]*name="Duty Calculator"[^>]*r:id="(rId\d+)"', wbx)
        target = re.search(r'Id="%s"[^>]*Target="/?(?:xl/)?([^"]+)"' % m.group(1), rels) or \
            re.search(r'Target="/?(?:xl/)?([^"]+)"[^>]*Id="%s"' % m.group(1), rels)
        sheet = "xl/" + target.group(1)
        xml = zin.read(sheet).decode("utf-8")

        def rep(mm):
            ref = mm.group(2)
            if ref not in values:
                return mm.group(0)
            body = re.sub(r"<v>.*?</v>|<v\s*/>", "", mm.group(4))
            return f'<c r="{ref}"{mm.group(3)}>{body}<v>{values[ref]!r}</v></c>'
        xml = re.sub(r'(<c r="([A-Z]+\d+)"((?:\s+[a-z]+="[^"]*")*)>)(<f>.*?</f>(?:<v>.*?</v>|<v\s*/>)?)</c>', rep, xml)
        with zipfile.ZipFile(dst, "w", zipfile.ZIP_DEFLATED) as zout:
            for nme in names:
                data = xml.encode("utf-8") if nme == sheet else zin.read(nme)
                zout.writestr(nme, data)
