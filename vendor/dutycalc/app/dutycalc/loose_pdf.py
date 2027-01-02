"""Loose Cargo quotation PDF (v1.3.0; v1.3.2: printed on the official Cargoking letterhead – see letterhead.py): A4, job + cargo summary, every charge in its own highlighted box,
subtotal / VAT / grand total KES and USD, validity note. reportlab only – works offline on the host PC."""
import datetime
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.units import mm
from reportlab.lib.styles import ParagraphStyle
from reportlab.platypus import SimpleDocTemplate, Paragraph, Table, TableStyle, Spacer, KeepTogether
from . import letterhead as LH

NAVY = colors.HexColor("#1F3864"); LIGHT = colors.HexColor("#EEF3FB"); EDGE = colors.HexColor("#8EA9DB")
RED = colors.HexColor("#C00000"); REDBG = colors.HexColor("#FDECEC"); AMBER = colors.HexColor("#FFF4D6"); AMBEREDGE = colors.HexColor("#E0A800")
GREY = colors.HexColor("#8C8C8C"); GREYBG = colors.HexColor("#F7F7F7")


def _f2(v):
    return f"{(v or 0):,.2f}"


def _f3(v):
    return f"{(v or 0):,.3f}"


def _hs(h):
    h = "".join(c for c in str(h or "") if c.isdigit())
    return f"{h[:4]}.{h[4:6]}.{h[6:]}" if len(h) == 8 else (h or "TO CONFIRM")


def _mach_box(m, W, st):
    """v1.3.3 used machinery duty – boxed, in AYG's order: FOB, FREIGHT, CFR, HS + duty %, then duty and taxes."""
    L = st("ml", font="Helvetica-Bold", size=10.5, lead=13, textColor=NAVY)
    V = st("mv", font="Helvetica-Bold", size=10.5, lead=13, alignment=2)
    sub = st("ms", size=7.5, lead=9, textColor=colors.HexColor("#555555"))
    subr = st("msr", size=7.5, lead=9, textColor=colors.HexColor("#555555"), alignment=2)
    wl = lambda c: st("w" + str(id(c)), font="Helvetica-Bold", size=12, lead=15, textColor=c)
    rows, sty = [], []
    lbls = sorted({r.get("type_label") or "" for r in m["rows"]} - {""}) or [m.get("type_label") or "Used machinery"]
    title = Paragraph(f"{' / '.join(lbls).upper()} – DUTY &amp; TAXES (KRA estimate)", st("mt", font="Helvetica-Bold", size=11.5, lead=14, textColor=colors.white))
    rows.append([title, Paragraph("payable to KRA – not in the grand total above", st("mtn", size=7.5, lead=9, textColor=colors.white, alignment=2))])
    sty += [("BACKGROUND", (0, 0), (-1, 0), NAVY)]
    R = m["rows"]
    fob = sum(r["fob"] for r in R)
    pk = lambda kg: "TO CONFIRM" if kg is None else f"USD {kg:g}/kg (= {kg * 1000:,.2f}/ton)"
    fsub = (f"{R[0]['gw']:,.0f} kg × {pk(R[0]['usd_kg'])}" if len(R) == 1 else f"{len(R)} items, each weight × unit price")
    no_price = any(r["usd_kg"] is None for r in R)
    rows.append([[Paragraph("COST OF GOODS (FOB)", L), Paragraph(fsub, sub)], Paragraph("—" if no_price else "USD " + _f2(fob), V)])
    if m.get("blocked"):
        rows.append([Paragraph("FREIGHT", L), Paragraph("—", V)])
        rows.append([Paragraph("DUTY NOT CALCULATED: " + m["blocked"], st("mb", font="Helvetica-Bold", size=9.5, lead=12, textColor=RED)), ""])
        n = len(rows) - 1
        sty += [("SPAN", (0, n), (-1, n)), ("BACKGROUND", (0, n), (-1, n), REDBG), ("BOX", (0, n), (-1, n), 1.4, RED)]
    else:
        T = m["totals"]
        if m.get("freight_mode") == "per_ton":
            same = len({r["freight_ton"] for r in R}) == 1
            frs = f"{T['gw'] / 1000:,.3f} t × USD {R[0]['freight_ton']:g}/ton" if same else "weight (t) × freight per ton of each item"
        else:
            frs = "lump sum, shared by weight" if len(R) > 1 else "lump sum"
        rows.append([[Paragraph("FREIGHT", L), Paragraph(frs, sub)], Paragraph("USD " + _f2(T["freight"]), V)])
        rows.append([[Paragraph("CFR", wl(colors.white)), Paragraph(f"FOB + freight = customs value (no insurance added) · KES {_f2(T['cif_kes'])} at {m['fx']:g}", st("mcs", size=7.5, lead=9, textColor=colors.HexColor("#E8EEF7")))],
                     Paragraph("USD " + _f2(T["cif_usd"]), st("mcv", font="Helvetica-Bold", size=12.5, lead=15, textColor=colors.white, alignment=2))])
        n = len(rows) - 1
        sty += [("BACKGROUND", (0, n), (-1, n), colors.HexColor("#2F5597"))]
        for i, r in enumerate(R, 1):
            src = "suggested – confirm" if r.get("hs_suggested") else ("tariff: " + r["duty_src"] if r["duty_src"] else "TO CONFIRM")
            rows.append([[Paragraph(f"HS {_hs(r['hs'])}" + (f"  <font size=8 color='#555555'>item {i}</font>" if len(R) > 1 else ""), L),
                          Paragraph((r["desc"] or "") + (" – " + r["hs_desc"] if r.get("hs_desc") else ""), sub)],
                         [Paragraph(f"Duty {r['duty_rate'] * 100:g}%" + (f" or USD {r['spec']:g}/t (higher)" if r.get("spec") else ""), V), Paragraph(src, subr)]])
            sty += [("BACKGROUND", (0, len(rows) - 1), (-1, len(rows) - 1), LIGHT)]
        pr = lambda l, v: rows.append([Paragraph(l, st("tl", size=9.5, lead=12)), Paragraph("KES " + _f2(v), st("tv", font="Helvetica-Bold", size=9.5, lead=12, alignment=2))])
        r0 = R[0]
        pr("Import duty" + ((f" (USD {r0['spec']:g}/t × {r0['gw'] / 1000:,.3f} t – higher than {r0['duty_rate'] * 100:g}%)" if r0.get("duty_spec")
                             else f" ({r0['duty_rate'] * 100:g}%)") if len(R) == 1 else ""), T["duty"])
        if T["excise"]:
            pr("Excise duty", T["excise"])
        pr(f"VAT {m['vat'] * 100:g}%", T["vat"]); pr(f"IDF + RDL {m['idf'] * 100:g}%", T["idf"]); pr(f"MSS levy (USD {m['mss']:g} per tonne)", T["mss"])
        rows.append([Paragraph("TOTAL DUTY &amp; TAXES", st("gl", font="Helvetica-Bold", size=12, lead=15, textColor=colors.white)),
                     Paragraph(f"KES {_f2(T['total'])}<br/><font size=8>USD {_f2(T['total_usd'])}</font>", st("gv", font="Helvetica-Bold", size=12.5, lead=15, textColor=colors.white, alignment=2))])
        sty += [("BACKGROUND", (0, len(rows) - 1), (-1, len(rows) - 1), RED)]
    t = Table(rows, colWidths=[W * 0.64, W * 0.36])
    t.setStyle(TableStyle([("BOX", (0, 0), (-1, -1), 1.2, NAVY), ("LINEBELOW", (0, 0), (-1, -2), 0.4, EDGE), ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                           ("TOPPADDING", (0, 0), (-1, -1), 4), ("BOTTOMPADDING", (0, 0), (-1, -1), 4), ("LEFTPADDING", (0, 0), (-1, -1), 8),
                           ("RIGHTPADDING", (0, 0), (-1, -1), 8)] + sty))
    return [t]


def make_quote_pdf(job, res, rates, path, quote_no=None, validity_days=14):
    h = job.get("header") or {}
    st = lambda name, **kw: ParagraphStyle(name, fontName=kw.pop("font", "Helvetica"), fontSize=kw.pop("size", 9), leading=kw.pop("lead", 11.5), **kw)
    S = {"t": st("t", font="Helvetica-Bold", size=17, lead=20, textColor=colors.white),
         "ts": st("ts", size=8.5, textColor=colors.white),
         "q": st("q", font="Helvetica-Bold", size=13, lead=16, textColor=NAVY, alignment=2),
         "lbl": st("lbl", size=7.5, textColor=GREY), "val": st("val", font="Helvetica-Bold", size=9.5),
         "h": st("h", font="Helvetica-Bold", size=10.5, lead=13, textColor=NAVY, spaceBefore=4, spaceAfter=3),
         "cn": st("cn", font="Helvetica-Bold", size=10, lead=12), "cb": st("cb", size=7.8, lead=9.5, textColor=colors.HexColor("#555555")),
         "amt": st("amt", size=8.5, alignment=2), "amtb": st("amtb", font="Helvetica-Bold", size=10.5, lead=13, alignment=2),
         "flag": st("flag", font="Helvetica-Bold", size=7.8, lead=9.5, textColor=RED), "small": st("small", size=7.5, lead=9.5, textColor=colors.HexColor("#555555")),
         "gt": st("gt", font="Helvetica-Bold", size=14, lead=17, textColor=colors.white, alignment=2),
         "gtl": st("gtl", font="Helvetica-Bold", size=12, lead=15, textColor=colors.white)}
    W = LH.BODY["right"] - LH.BODY["left"]
    today = datetime.date.today()
    qno = quote_no or h.get("quote_no") or "CKE-LQ-" + datetime.datetime.now().strftime("%Y%m%d-%H%M")
    el = []
    # company name, logo, addresses and contacts come from the official letterhead; only the document title here
    head = Table([[Paragraph("QUOTATION", st("qq", font="Helvetica-Bold", size=20, lead=23, textColor=NAVY)),
                   Paragraph(f"<b>No. {qno}</b><br/>Date: {h.get('date') or today.strftime('%d %b %Y')}", st("qd", size=9.5, lead=12, textColor=NAVY, alignment=2))],
                  [Paragraph("Loose / break-bulk cargo · Mombasa port → Nairobi", st("qs", size=8.5, textColor=colors.HexColor("#555555"))), ""]],
                 colWidths=[W * 0.62, W * 0.38])
    head.setStyle(TableStyle([("VALIGN", (0, 0), (-1, -1), "BOTTOM"), ("SPAN", (1, 0), (1, 1)), ("VALIGN", (1, 0), (1, 1), "MIDDLE"),
                              ("LINEBELOW", (0, -1), (-1, -1), 1.6, NAVY), ("LEFTPADDING", (0, 0), (-1, -1), 0), ("RIGHTPADDING", (0, 0), (-1, -1), 0),
                              ("TOPPADDING", (0, 0), (-1, -1), 0), ("BOTTOMPADDING", (0, -1), (-1, -1), 5)]))
    el += [head, Spacer(1, 6)]
    cell = lambda l, v: [Paragraph(l, S["lbl"]), Paragraph(str(v or "—"), S["val"])]
    info = Table([[cell("Client", h.get("client")), cell("BL number", h.get("bl")), cell("Destination", h.get("destination") or "Nairobi")],
                  [cell("Cargo description", h.get("description")), cell("Exchange rate (KES per USD)", _f2(h.get("fx"))), cell("Default cargo type", h.get("default_type") or "Loose Package")]],
                 colWidths=[W * 0.42, W * 0.29, W * 0.29])
    info.setStyle(TableStyle([("BOX", (0, 0), (-1, -1), 0.8, EDGE), ("INNERGRID", (0, 0), (-1, -1), 0.4, EDGE), ("BACKGROUND", (0, 0), (-1, -1), LIGHT),
                              ("VALIGN", (0, 0), (-1, -1), "TOP"), ("TOPPADDING", (0, 0), (-1, -1), 4), ("BOTTOMPADDING", (0, 0), (-1, -1), 5)]))
    el += [info, Spacer(1, 6)]
    s = res["sums"]
    nl = sum(1 for x in res["lines"] if x["type"])
    big = lambda l, v, u: [Paragraph(l, S["lbl"]), Paragraph(v, st("bv", font="Helvetica-Bold", size=13, lead=15, textColor=NAVY)), Paragraph(u, S["small"])]
    summ = Table([[big("Cargo lines", f"{nl}", f"{s['mach_units']:g} machinery unit(s)"), big("Pieces / units", f"{s['units']:,.0f}", ""),
                   big("Total gross weight", f"{s['gw']:,.0f} kg", f"{_f3(s['tonnes'])} t"), big("Total CBM", _f3(s["cbm"]), "m³"),
                   big("Chargeable", _f3(s["chargeable"]), "freight tonnes (higher of t / CBM per line)")]], colWidths=[W / 5] * 5)
    summ.setStyle(TableStyle([("BOX", (0, 0), (-1, -1), 0.8, EDGE), ("INNERGRID", (0, 0), (-1, -1), 0.4, EDGE), ("VALIGN", (0, 0), (-1, -1), "TOP")]))
    el += [Paragraph("Cargo summary", S["h"]), summ, Spacer(1, 4), Paragraph("Charges", S["h"])]
    # every charge in its own box
    for k, r in enumerate(res["summary"], 1):
        flagged, zero = bool(r["flag"]), not r["total"]
        edge, bg = (RED, REDBG) if flagged else (AMBEREDGE, AMBER) if r["custom"] else (GREY, GREYBG) if zero else (EDGE, LIGHT)
        basis = r["basis"]
        if r.get("qty") not in (None, 0) and r.get("rate") not in (None, ""):
            basis += f" — {_f3(r['qty'])} × {r['cur']} {_f2(r['rate'])}"
        elif r["custom"]:
            basis += f" — {r['cur']} {_f2(r['rate'])}"
        left = [Paragraph(f"{k}. {r['name']}", S["cn"]), Paragraph(basis, S["cb"])]
        if flagged:
            left.append(Paragraph("TO CONFIRM: " + r["flag"], S["flag"]))
        elif r["custom"]:
            left.append(Paragraph("Additional charge", S["small"]))
        amts = Table([[Paragraph("Amount excl VAT", S["lbl"]), Paragraph("VAT" + (f" {rates.get('vat', 0.16) * 100:g}%" if r["vat"] else ""), S["lbl"]), Paragraph("Total KES", S["lbl"])],
                      [Paragraph(f"KES {_f2(r['kes'])}" + (f"<br/><font size=7 color='#666666'>USD {_f2(r['usd'])}</font>" if r["cur"] == "USD" else ""), S["amt"]),
                       Paragraph(_f2(r["vat_kes"]) if r["vat"] else "No VAT", S["amt"]), Paragraph(_f2(r["total"]), S["amtb"])]],
                     colWidths=[W * 0.165, W * 0.125, W * 0.165])
        amts.setStyle(TableStyle([("ALIGN", (0, 0), (-1, -1), "RIGHT"), ("LEFTPADDING", (0, 0), (-1, -1), 2), ("RIGHTPADDING", (0, 0), (-1, -1), 2),
                                  ("TOPPADDING", (0, 0), (-1, -1), 0), ("BOTTOMPADDING", (0, 0), (-1, -1), 1)]))
        box = Table([[left, amts]], colWidths=[W * 0.52, W * 0.48])
        box.setStyle(TableStyle([("BOX", (0, 0), (-1, -1), 1.4 if flagged else 1.0, edge), ("BACKGROUND", (0, 0), (-1, -1), bg),
                                 ("LINEBEFORE", (0, 0), (0, -1), 5, edge), ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                                 ("TOPPADDING", (0, 0), (-1, -1), 4.5), ("BOTTOMPADDING", (0, 0), (-1, -1), 4.5), ("LEFTPADDING", (0, 0), (0, -1), 9),
                                 ("RIGHTPADDING", (-1, 0), (-1, -1), 9)]))
        el += [KeepTogether(box), Spacer(1, 3.5)]
    t = res["totals"]
    tot = Table([[Paragraph("Subtotal (excl VAT)", S["val"]), Paragraph("KES " + _f2(t["kes"]), st("r1", font="Helvetica-Bold", size=10, alignment=2))],
                 [Paragraph(f"VAT", S["val"]), Paragraph("KES " + _f2(t["vat_kes"]), st("r2", font="Helvetica-Bold", size=10, alignment=2))]],
                colWidths=[W * 0.7, W * 0.3])
    tot.setStyle(TableStyle([("BOX", (0, 0), (-1, -1), 0.8, EDGE), ("LINEBELOW", (0, 0), (-1, 0), 0.4, EDGE), ("BACKGROUND", (0, 0), (-1, -1), LIGHT)]))
    gt = Table([[Paragraph("GRAND TOTAL (incl VAT)", S["gtl"]), Paragraph("KES " + _f2(res["grand_kes"]), S["gt"])],
                [Paragraph("USD equivalent at the exchange rate above", st("ue", size=8.5, textColor=colors.white)),
                 Paragraph("USD " + _f2(res["grand_usd"]), st("uv", font="Helvetica-Bold", size=10.5, textColor=colors.white, alignment=2))]],
               colWidths=[W * 0.6, W * 0.4])
    gt.setStyle(TableStyle([("BACKGROUND", (0, 0), (-1, -1), NAVY), ("TOPPADDING", (0, 0), (-1, -1), 5), ("BOTTOMPADDING", (0, 0), (-1, -1), 5), ("LEFTPADDING", (0, 0), (-1, -1), 8), ("RIGHTPADDING", (0, 0), (-1, -1), 8)]))
    el += [Spacer(1, 3), KeepTogether([tot, Spacer(1, 4), gt])]
    m = res.get("mach") or {}
    if m.get("rows"):
        el += [Spacer(1, 8), KeepTogether(_mach_box(m, W, st))]
    flags = list(res["flags"]) + list(m.get("flags") or [])
    if flags:
        el += [Spacer(1, 5), Paragraph("<b>Items to confirm before this quotation is final:</b> " + "; ".join(flags), st("fl", size=8, lead=10, textColor=RED))]
    el += [Spacer(1, 6), Paragraph(
        f"Valid for {validity_days} days from the date above. Port charges (wharfage, shore handling) are per freight tonne = the higher of gross tonnes and CBM per line. "
        "Rates are subject to change by KPA/KRA and the shipping line; duty and taxes are not included unless listed. Items marked TO CONFIRM are not final.", S["small"]),
        Spacer(1, 10), Paragraph("For Cargoking Express Ltd: ______________________________ &nbsp;&nbsp;&nbsp; Accepted by client: ______________________________", S["small"])]

    def footer(c, d):                          # small line in the gap just above the letterhead footer
        c.saveState(); c.setFont("Helvetica", 7); c.setFillColor(GREY)
        c.drawString(LH.BODY["left"], LH.FOOTER_PT + 6, f"Quotation {qno}")
        c.drawRightString(LH.BODY["right"], LH.FOOTER_PT + 6, f"Page {d.page}")
        c.restoreState()
    SimpleDocTemplate(path, pagesize=A4, title=f"Quotation {qno}", author="Cargoking Express Ltd", **LH.MARGINS).build(el, onFirstPage=footer, onLaterPages=footer)
    LH.under(path)
    return qno
