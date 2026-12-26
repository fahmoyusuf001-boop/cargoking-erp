"""Export a cross-check report (Excel + PDF). Verdict line first."""
import datetime

LV = {"error": "ERROR", "warn": "CHECK", "info": "NOTE", "ok": "OK"}


def _rows(rep):
    """Common table content: list of sections (title, header, rows)."""
    p = rep["params"]
    secs = []
    secs.append(("Sheet settings read (not changed)", ["Setting", "Value"],
                 [["File", rep["file"]], ["Type", rep["source"].upper()], ["B6 Exchange rate", f"{p['fx']:.6f}".rstrip("0").rstrip(".")],
                  ["B7 Total freight (USD)", f"{p['freight']:,.2f}"], ["B8 VAT", f"{p['vat'] * 100:g}%"], ["B9 IDF/RDL", f"{p['idf'] * 100:g}%"],
                  ["B10 Global spec (USD/t)", f"{p['global_spec']:,.2f}"], ["B11 MSS (USD/t)", f"{p['mss']:,.2f}"]]
                 + [[k.replace("_", " ").title(), str(v)] for k, v in rep["header"].items() if v not in (None, "")]))
    R = rep.get("rates")
    if R:
        tag = {"wrong": "WRONG RATE", "check": "TO CONFIRM", "ok": "OK"}
        rr = [[str(x["line"]), x["desc"][:40] + (" (specific-duty item)" if x["spec_item"] else ""), x["hs"], tag[x["level"]] + (" · CHECK HS" if x.get("hs_warning") else ""),
               x["sheet_duty_text"] + (f" → {x['exp_duty_text']}" if x["duty_ok"] is False else " ✔" if x["exp_duty_text"] else " (no expected rate)"),
               x["sheet_exc_text"] + (f" → {x['exp_exc_text']}" if x["exc_ok"] is False else " ✔" if x["exp_exc_text"] else ""),
               f"{x['sheet_total']:,.2f}", f"{x['exp_total']:,.2f}", f"{x['diff']:+,.2f}",
               x["duty_src"] + (f" · Excise: {x['exc_src']}" if x["exc_src"] else "") + (f" · {x['hs_warning']}" if x.get("hs_warning") else "")] for x in R["rows"]]
        rr.append(["", "TOTAL", "", "", "", "", f"{R['sheet_total']:,.2f}", f"{R['corrected_total']:,.2f}", f"{R['difference']:+,.2f}",
                   "Corrected = the sheet recalculated with the expected rates (same FX, freight, weights, values)"])
        if R.get("fx_note"):
            rr.append(["", "FX", "", "TO CONFIRM", "", "", "", f"{R['fx_note']['corrected_total_at_app_fx']:,.2f}", "", R["fx_note"]["text"]])
        secs.append(("Rates check – sheet rates vs expected rate for each HS code",
                     ["Line", "Description", "HS", "Result", "Import duty (sheet → expected)", "Excise (sheet → expected)",
                      "Line taxes on sheet (KES)", "Corrected (KES)", "Difference", "Expected rate from"], rr))
    secs.append(("Totals and payment summary (arithmetic check with the sheet's own rates)", ["Cell", "Item", "On the sheet", "Duty Calculator", "Difference", "Result"],
                 [[t["where"], t["label"], f"{t['sheet']:,.2f}", f"{t['app']:,.2f}", f"{t['diff']:+,.2f}", "Match" if t["ok"] else "DIFFERENT"]
                  for t in rep["totals"]]))
    lr = []
    for l in rep["lines"]:
        st = {"match": "Match", "different": "DIFFERENT", "unreadable": "NOT READ", "inputs_only": "inputs only"}[l["status"]]
        lr.append([str(l["no"]), (l["desc"] or "")[:40], l["hs"] or "", st, "", "", "", "", l["reason"] or l["typed_note"]])
        for c in l["cells"]:
            if not c["ok"] or c["typed"]:
                lr.append(["", "", "", "", f"{c['col']} {c['label']}", f"{c['sheet']:,.2f}", f"{c['app']:,.2f}", f"{c['diff']:+,.2f}",
                           "typed number, not a formula" if c["typed"] else ""])
    secs.append(("Line by line (columns H–Z compared; only differing cells listed under a line)",
                 ["Line", "Description", "HS", "Result", "Column", "On the sheet", "Duty Calculator", "Difference", "Likely reason"], lr))
    other = []
    for u in rep["unreadable"]:
        other.append(["Could not read", f"row {u['no']}" if u.get("no") else "", u["why"] + (f" — {u['text'][:120]}" if u.get("text") else "")])
    for n in rep["notes_rows"]:
        other.append(["Note row", f"row {n['no']}" if n.get("no") else "", n["text"]])
    for t in rep["typed_other"]:
        other.append(["Typed over", "", t + " is a typed number, not the template formula"])
    for n in rep["notes"] + ([rep["sheet_reason"]] if rep["sheet_reason"] else []):
        other.append(["Note", "", n])
    if other:
        secs.append(("Rows and notes", ["Type", "Where", "Detail"], other))
    secs.append(("HS / rate / freight checks (suggestions only — nothing was changed)", ["Level", "Line", "Finding", "Suggestion"],
                 [[LV.get(f["level"], f["level"]), str(f.get("line") or ""), f["msg"], f.get("suggestion", "")] for f in rep["flags"]]
                 or [["", "", "No HS, rate or freight issues found.", ""]]))
    return secs


def _head(rep):
    when = rep.get("checked_at") or datetime.datetime.now().strftime("%d/%m/%Y %H:%M")
    head = rep.get("headline") or rep["verdict"]
    return (f"VERDICT: {head}",
            f"Arithmetic check: {rep['verdict']} · CROSS CHECK ACD of {rep['file']} · checked {when} (EAT) by {rep.get('by') or '?'} · Duty Calculator {rep.get('version', '')} · "
            f"Sheet total KES {rep['sheet_total'] or 0:,.2f} · recalculated KES {rep['app_total']:,.2f} · tolerance KES 0.50 · "
            f"read-only: nothing on the uploaded sheet was changed")


COL = {"ok": ("006100", "C6EFCE"), "warn": ("7A4B00", "FFEB9C"), "bad": ("9C0006", "FFC7CE"), "info": ("223344", "E8EEF7")}


def _lv(rep):
    return COL[rep.get("headline_level") or ("ok" if rep["all_match"] else "bad")]


def to_xlsx(rep, path):
    from openpyxl import Workbook
    from openpyxl.styles import Font, PatternFill, Alignment
    wb = Workbook()
    ws = wb.active
    ws.title = "Cross Check ACD"
    v, sub = _head(rep)
    ws["A1"] = v
    ws["A1"].font = Font(bold=True, size=14, color=_lv(rep)[0])
    ws["A1"].fill = PatternFill("solid", fgColor=_lv(rep)[1])
    ws["A2"] = sub
    ws["A2"].font = Font(italic=True, size=9)
    r = 4
    for title, head, rows in _rows(rep):
        ws.cell(r, 1, title).font = Font(bold=True, size=11)
        r += 1
        for c, h in enumerate(head, 1):
            ws.cell(r, c, h).font = Font(bold=True)
            ws.cell(r, c).fill = PatternFill("solid", fgColor="D9E1F2")
        r += 1
        for row in rows:
            for c, x in enumerate(row, 1):
                cell = ws.cell(r, c, x)
                cell.alignment = Alignment(wrap_text=c == len(row), vertical="top")
                if x in ("DIFFERENT", "NOT READ", "ERROR", "CHECK", "Could not read", "Typed over", "WRONG RATE", "TO CONFIRM"):
                    cell.font = Font(bold=True, color="9C0006")
            r += 1
        r += 1
    for col, w in zip("ABCDEFGHI", (10, 30, 16, 16, 22, 16, 16, 14, 90)):
        ws.column_dimensions[col].width = w
    wb.save(path)


def _pdf_txt(t):
    """The PDF uses the built-in Helvetica font: arrows and ticks it cannot draw are written as text."""
    return t.replace("→", "->").replace("✔", "OK").replace("✖", "X").replace("⚠", "!")


def to_pdf(rep, path):
    from reportlab.lib.pagesizes import A4, landscape
    from reportlab.lib import colors
    from reportlab.lib.styles import getSampleStyleSheet
    from reportlab.platypus import SimpleDocTemplate, Table, TableStyle, Paragraph, Spacer
    from xml.sax.saxutils import escape
    st = getSampleStyleSheet()
    small = st["BodyText"].clone("s", fontSize=7, leading=8.5)
    doc = SimpleDocTemplate(path, pagesize=landscape(A4), leftMargin=18, rightMargin=18, topMargin=18, bottomMargin=18,
                            title=f"Cross Check ACD {rep['file']}")
    v, sub = _head(rep)
    v = _pdf_txt(v)
    vs = st["Title"].clone("v", fontSize=16 if len(v) < 90 else 12, textColor=colors.HexColor("#" + _lv(rep)[0]),
                           backColor=colors.HexColor("#" + _lv(rep)[1]), borderPadding=6, leading=19)
    el = [Paragraph(escape(v), vs), Spacer(1, 6), Paragraph(escape(sub), small), Spacer(1, 8)]
    for title, head, rows in _rows(rep):
        el.append(Paragraph(f"<b>{escape(title)}</b>", st["Heading4"]))
        data = [[_pdf_txt(h) for h in head]] + [[Paragraph(escape(_pdf_txt(str(x))), small) for x in row] for row in rows]
        t = Table(data, repeatRows=1)
        sty = [("FONTSIZE", (0, 0), (-1, -1), 7), ("GRID", (0, 0), (-1, -1), 0.25, colors.grey),
               ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#D9E1F2")), ("VALIGN", (0, 0), (-1, -1), "TOP")]
        for i, row in enumerate(rows, 1):
            if any(x in ("DIFFERENT", "NOT READ", "ERROR", "CHECK", "Could not read", "Typed over", "WRONG RATE", "TO CONFIRM") for x in row):
                sty.append(("BACKGROUND", (0, i), (-1, i), colors.HexColor("#FFE5E5")))
        t.setStyle(TableStyle(sty))
        el += [t, Spacer(1, 8)]
    doc.build(el)
    from .pdfout import add_letterhead
    add_letterhead(path)                        # v1.3.2 official letterhead


def _idf_rows(rep):
    rows = []
    for item in rep.get("items") or []:
        rows.append([str(item.get("no") or ""), item.get("desc") or "", item.get("hs") or "",
                     "CHECK HS" if item.get("hs_warning") else "OK", item.get("hs_warning") or ""])
    return rows


def idf_xlsx(rep, path):
    from openpyxl import Workbook
    from openpyxl.styles import Font, PatternFill
    wb = Workbook()
    ws = wb.active
    ws.title = "Confirm IDF Duty"
    warn = bool(rep.get("hs_warnings"))
    ws["A1"] = "VERDICT: " + (rep.get("headline") or "")
    ws["A1"].font = Font(bold=True, size=14, color="7A4B00" if warn else "006100")
    ws["A1"].fill = PatternFill("solid", fgColor="FFEB9C" if warn else "C6EFCE")
    ws["A2"] = f"CONFIRM IDF DUTY of {rep.get('file') or ''} · read-only: HS codes, rates and totals were not changed"
    for col, head in enumerate(["Item", "Description", "HS", "Result", "HS description warning"], 1):
        ws.cell(4, col, head).font = Font(bold=True)
    for r, row in enumerate(_idf_rows(rep), 5):
        for c, value in enumerate(row, 1):
            ws.cell(r, c, value)
    wb.save(path)


def idf_pdf(rep, path):
    from reportlab.lib.pagesizes import A4, landscape
    from reportlab.lib import colors
    from reportlab.lib.styles import getSampleStyleSheet
    from reportlab.platypus import SimpleDocTemplate, Table, TableStyle, Paragraph, Spacer
    from xml.sax.saxutils import escape
    st = getSampleStyleSheet()
    small = st["BodyText"].clone("idf", fontSize=8, leading=10)
    warn = bool(rep.get("hs_warnings"))
    doc = SimpleDocTemplate(path, pagesize=landscape(A4), leftMargin=18, rightMargin=18, topMargin=18, bottomMargin=18,
                            title="Confirm IDF Duty")
    title = st["Title"].clone("idfv", fontSize=14, textColor=colors.HexColor("#7A4B00" if warn else "#006100"),
                              backColor=colors.HexColor("#FFEB9C" if warn else "#C6EFCE"), borderPadding=6)
    data = [["Item", "Description", "HS", "Result", "HS description warning"]]
    data += [[Paragraph(escape(str(x)), small) for x in row] for row in _idf_rows(rep)]
    table = Table(data, repeatRows=1)
    table.setStyle(TableStyle([("GRID", (0, 0), (-1, -1), 0.25, colors.grey), ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#D9E1F2")),
                               ("VALIGN", (0, 0), (-1, -1), "TOP")]))
    doc.build([Paragraph(escape("VERDICT: " + (rep.get("headline") or "")), title), Spacer(1, 8),
               Paragraph(escape(f"CONFIRM IDF DUTY of {rep.get('file') or ''}. HS codes, rates and totals were not changed."), small),
               Spacer(1, 8), table])
    from .pdfout import add_letterhead
    add_letterhead(path)
