"""PDF of the filled sheet. Order: (1) Microsoft Excel via a tiny VBScript (Windows, Excel installed),
(2) LibreOffice headless, (3) built-in ReportLab page (always works; plain layout)."""
import os, shutil, subprocess, sys, tempfile

VBS = r'''
Dim xl, wb
Set xl = CreateObject("Excel.Application")
xl.DisplayAlerts = False
xl.Visible = False
Set wb = xl.Workbooks.Open(WScript.Arguments(0), 0, True)
xl.CalculateFull
wb.Worksheets("Duty Calculator").ExportAsFixedFormat 0, WScript.Arguments(1), 0, True, False
wb.Close False
xl.Quit
'''


def _excel(xlsx, pdf):
    if os.name != "nt":
        return False
    vbs = os.path.join(tempfile.gettempdir(), "dutycalc_export.vbs")
    with open(vbs, "w") as f:
        f.write(VBS)
    try:
        subprocess.run(["cscript", "//nologo", vbs, os.path.abspath(xlsx), os.path.abspath(pdf)],
                       timeout=120, capture_output=True, creationflags=0x08000000)
    except Exception:
        return False
    return os.path.exists(pdf) and os.path.getsize(pdf) > 1000


def _soffice_path():
    for c in [shutil.which("soffice"), shutil.which("libreoffice"),
              r"C:\Program Files\LibreOffice\program\soffice.exe",
              r"C:\Program Files (x86)\LibreOffice\program\soffice.exe"]:
        if c and os.path.exists(c):
            return c
    return None


def _libreoffice(xlsx, pdf):
    exe = _soffice_path()
    if not exe:
        return False
    out = tempfile.mkdtemp()
    try:
        prof = "file:///" + os.path.join(out, "profile").replace("\\", "/").lstrip("/")
        subprocess.run([exe, f"-env:UserInstallation={prof}", "--headless", "--convert-to",
                        'pdf:calc_pdf_Export:{"PageRange":{"type":"string","value":"1"}}',
                        "--outdir", out, xlsx], timeout=180, capture_output=True)
        produced = os.path.join(out, os.path.splitext(os.path.basename(xlsx))[0] + ".pdf")
        if os.path.exists(produced):
            shutil.move(produced, pdf)
            return True
    except Exception:
        pass
    finally:
        shutil.rmtree(out, ignore_errors=True)
    return False


def _fmt(v, d=2):
    try:
        return f"{float(v):,.{d}f}"
    except Exception:
        return str(v or "")


def _reportlab(job, res, comments, pdf):
    from reportlab.lib.pagesizes import A4, landscape
    from reportlab.lib import colors
    from reportlab.lib.styles import getSampleStyleSheet
    from reportlab.platypus import SimpleDocTemplate, Table, TableStyle, Paragraph, Spacer
    st = getSampleStyleSheet()
    small = st["BodyText"].clone("s", fontSize=7, leading=8.5)
    doc = SimpleDocTemplate(pdf, pagesize=landscape(A4), leftMargin=18, rightMargin=18, topMargin=18, bottomMargin=18)
    p, h = res["params"], job.get("header", {})
    el = [Paragraph("<b>DUTY CALCULATOR — Kenya / EAC Import Duty &amp; Taxes</b>", st["Title"])]
    info = [["FX (KES/USD)", _fmt(p["fx"], 4), "Freight USD", _fmt(p["freight"]), "VAT", f"{p['vat']*100:g}%",
             "IDF+RDL", f"{p['idf']*100:g}%", "Spec USD/t", _fmt(p["global_spec"]), "MSS KES/t", _fmt(p["mss"])],
            ["Consignee", h.get("consignee", ""), "BL", h.get("bl", ""), "Containers",
             f"{h.get('containers','')} {h.get('container_nos','')}", "Invoice", h.get("invoice", ""), "Date", h.get("date", ""),
             "Ref", h.get("supplier", "")]]
    t = Table(info)
    t.setStyle(TableStyle([("FONTSIZE", (0, 0), (-1, -1), 7), ("GRID", (0, 0), (-1, -1), 0.3, colors.grey)]))
    el += [t, Spacer(1, 6)]
    head = ["#", "Description", "HS", "Qty", "GW kg", "CBM", "FOB $", "Frt $", "CV $", "CV KES", "Tonnes", "Duty%",
            "Spec $/t", "Spec KES", "Ad Val", "Duty", "Exc%", "Exc amt", "Basis", "Excise", "VAT", "IDF/RDL", "MSS",
            "EIP%", "EIP", "TOTAL"]
    data = [head]
    for i, (l, r) in enumerate(zip(job["lines"], res["lines"]), 1):
        data.append([i, Paragraph(str(l.get("desc", "")), small), l.get("hs", ""), _fmt(l.get("qty"), 0), _fmt(l.get("gw")),
                     _fmt(l.get("cbm"), 3), _fmt(r["fob"]), _fmt(r["freight"]), _fmt(r["cv_usd"]), _fmt(r["cv_kes"]),
                     _fmt(r["tonnes"], 3), f"{float(l.get('duty') or 0)*100:g}%", _fmt(l.get("spec")), _fmt(r["spec_kes"]),
                     _fmt(r["adval"]), _fmt(r["duty"]), f"{float(l.get('exc_rate') or 0)*100:g}%", _fmt(l.get("exc_amt")),
                     l.get("basis", "kg"), _fmt(r["excise"]), _fmt(r["vat"]), _fmt(r["idf"]), _fmt(r["mss"]),
                     f"{float(l.get('eip') or 0)*100:g}%", _fmt(r["eip"]), _fmt(r["total"])])
    T = res["totals"]
    data.append(["", "TOTALS", "", _fmt(T["qty"], 0), _fmt(T["gw"]), _fmt(T["cbm"], 3), _fmt(T["fob"]), _fmt(T["freight"]),
                 _fmt(T["cv_usd"]), _fmt(T["cv_kes"]), _fmt(T["tonnes"], 3), "", "", _fmt(T["spec_kes"]), _fmt(T["adval"]),
                 _fmt(T["duty"]), "", "", "", _fmt(T["excise"]), _fmt(T["vat"]), _fmt(T["idf"]), _fmt(T["mss"]), "",
                 _fmt(T["eip"]), _fmt(T["total"])])
    t = Table(data, repeatRows=1, colWidths=[12, 110] + [None] * 24)
    t.setStyle(TableStyle([("FONTSIZE", (0, 0), (-1, -1), 5.5), ("GRID", (0, 0), (-1, -1), 0.25, colors.grey),
                           ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#1F4E78")), ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                           ("BACKGROUND", (0, -1), (-1, -1), colors.HexColor("#D9E1F2")), ("FONTNAME", (0, -1), (-1, -1), "Helvetica-Bold"),
                           ("ALIGN", (3, 1), (-1, -1), "RIGHT")]))
    el += [t, Spacer(1, 6)]
    cnt = float(h.get("container_count") or 0)
    summ = [["PAYMENT SUMMARY (KES)", ""], ["Total CV (USD)", _fmt(T["cv_usd"])], ["Total CV (KES)", _fmt(T["cv_kes"])],
            ["Import Duty", _fmt(T["duty"])], ["Excise Duty", _fmt(T["excise"])], ["VAT", _fmt(T["vat"])],
            ["IDF + RDL", _fmt(T["idf"])], ["Merchant Shipping Superv. (MSS)", _fmt(T["mss"])],
            ["GRAND TOTAL PAYABLE", _fmt(T["total"])], ["No. of Containers", _fmt(cnt, 0) if cnt else ""],
            ["Payable per Container", _fmt(T["total"] / cnt) if cnt else ""]]
    t = Table(summ, colWidths=[160, 90])
    t.setStyle(TableStyle([("FONTSIZE", (0, 0), (-1, -1), 8), ("GRID", (0, 0), (-1, -1), 0.3, colors.grey),
                           ("FONTNAME", (0, 8), (-1, 8), "Helvetica-Bold"), ("ALIGN", (1, 0), (1, -1), "RIGHT")]))
    el += [t, Spacer(1, 6), Paragraph("<b>COMMENTS / CHECKS</b>", st["Heading4"])]
    for c in comments or [{"msg": "No open checks.", "level": "info"}]:
        status = f"CONFIRMED OK by {c['confirmed'].get('by','?')}" if c.get("confirmed") else ("OPEN" if c.get("level") in ("error", "warn") else "NOTE")
        el.append(Paragraph(f"[{status}] {c['msg']}".replace("&", "&amp;").replace("<", "&lt;"), small))
    if job.get("note"):
        el.append(Paragraph("Staff note: " + job["note"].replace("&", "&amp;").replace("<", "&lt;"), small))
    doc.build(el)
    return True


def make_pdf(xlsx, pdf, job, res, comments, prefer=None):
    """Returns the method used: 'excel', 'libreoffice' or 'builtin'."""
    order = [("excel", lambda: _excel(xlsx, pdf)), ("libreoffice", lambda: _libreoffice(xlsx, pdf)),
             ("builtin", lambda: _reportlab(job, res, comments, pdf))]
    if prefer:
        order = [o for o in order if o[0] == prefer] + [o for o in order if o[0] != prefer]
    for name, fn in order:
        try:
            if fn():
                add_letterhead(pdf)
                return name
        except Exception:
            continue
    return None


def add_letterhead(pdf):
    """v1.3.2: every page on the official Cargoking letterhead (sheet scaled into the letterhead body). Never fails the export:
    if anything goes wrong the plain PDF is kept."""
    try:
        from . import letterhead
        return letterhead.fit(pdf)
    except Exception:  # noqa
        return False
