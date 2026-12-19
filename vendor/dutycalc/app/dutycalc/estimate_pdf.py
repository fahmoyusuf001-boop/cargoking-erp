"""DUTY ESTIMATE (v1.3.5, AYG 30 Nov 2026): a clean printable PDF on the official Cargoking letterhead with duty and taxes only –
no transport or clearing charges (those stay on the quotation). Made from the duty-by-weight section (Loose Cargo tab) or from
the duty calculator. Order: client / ref / date, items (item, cargo type, weight, unit price), COST OF GOODS (FOB), FREIGHT, CFR,
CFR in KES at the rate, HS code and duty %, import duty (specific-duty working when it applies), VAT, IDF + RDL, MSS levy,
TOTAL DUTY & TAXES, and an 'estimate only, subject to KRA assessment' note."""
import datetime
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.platypus import SimpleDocTemplate, Paragraph, Table, TableStyle, Spacer, KeepTogether
from . import letterhead as LH

NAVY = colors.HexColor("#1F3864"); BLUE = colors.HexColor("#2F5597"); LIGHT = colors.HexColor("#EEF3FB"); EDGE = colors.HexColor("#8EA9DB")
RED = colors.HexColor("#C00000"); GREY = colors.HexColor("#555555")


def _f2(v):
    return f"{(v or 0):,.2f}"


def _hs(h):
    h = "".join(c for c in str(h or "") if c.isdigit())
    return f"{h[:4]}.{h[4:6]}.{h[6:]}" if len(h) == 8 else (h or "TO CONFIRM")


def _pct(v):
    return f"{(v or 0) * 100:g}%"


def from_mach(job, m):
    """Estimate data from the duty-by-weight result (machduty.calc)."""
    h = job.get("header") or {}
    items = []
    for r in m["rows"]:
        items.append({"desc": r["desc"], "ctype": r.get("type_label") or "", "gw": r["gw"], "usd_kg": r["usd_kg"], "fob": r["fob"],
                      "freight": r["freight"], "cfr_usd": r["cif_usd"], "cfr_kes": r["cif_kes"], "hs": r["hs"], "duty_rate": r["duty_rate"],
                      "spec": r.get("spec") or 0.0, "spec_kes": r.get("spec_kes", 0.0), "adval_kes": r.get("adval_kes", 0.0),
                      "duty_spec": bool(r.get("duty_spec")), "duty_kes": r["duty"], "freight_ton": r.get("freight_ton")})
    T = m["totals"]
    tot = {"fob": T["fob"], "freight": T["freight"], "cfr_usd": T["cif_usd"], "cfr_kes": T["cif_kes"], "duty": T["duty"], "excise": T["excise"],
           "vat": T["vat"], "idf": T["idf"], "mss": T["mss"], "eip": 0.0, "total": T["total"], "total_usd": T["total_usd"], "gw": T["gw"]}
    fr_note = (f"{T['gw'] / 1000:,.3f} t × USD {m['rows'][0]['freight_ton']:g}/ton"
               if m.get("freight_mode") == "per_ton" and len({r.get("freight_ton") for r in m["rows"]}) == 1 else
               ("lump sum" + (", shared by weight" if len(m["rows"]) > 1 else "") if m.get("freight_mode") != "per_ton" else "weight × freight per ton of each item"))
    return {"client": h.get("client"), "ref": h.get("bl") or h.get("quote_no"), "date": h.get("date"), "description": h.get("description"),
            "fx": m["fx"], "vat": m["vat"], "idf": m["idf"], "mss": m["mss"], "items": items, "totals": tot, "freight_note": fr_note}


def from_dutycalc(job, res):
    """Estimate data from a duty calculator job (engine.calc result)."""
    h, p = job.get("header") or {}, res["params"]
    items = []
    for l, r in zip(job.get("lines") or [], res["lines"]):
        if not (r["cv_usd"] or r["fob"]):
            continue
        mode = l.get("fob_mode") or "manual"
        try:
            rate = float(l.get("fob_rate") or 0)
        except (TypeError, ValueError):
            rate = 0.0
        try:
            gw = float(l.get("gw") or 0)
        except (TypeError, ValueError):
            gw = 0.0
        spec = float(l.get("spec") or 0) or (p.get("global_spec") or 0)
        items.append({"desc": l.get("desc") or "", "ctype": "", "gw": gw, "usd_kg": rate if mode == "perkg" and rate else None,
                      "unit_txt": f"USD {rate:g}/unit" if mode == "perunit" and rate else None, "fob": r["fob"], "freight": r["freight"],
                      "cfr_usd": r["cv_usd"], "cfr_kes": r["cv_kes"], "hs": l.get("hs"), "duty_rate": float(l.get("duty") or 0),
                      "spec": spec if float(l.get("duty") or 0) else 0.0, "spec_kes": r["spec_kes"], "adval_kes": r["adval"],
                      "duty_spec": r["spec_kes"] >= r["adval"] and r["spec_kes"] > 0, "duty_kes": r["duty"]})
    T = res["totals"]
    tot = {"fob": T["fob"], "freight": T["freight"], "cfr_usd": T["cv_usd"], "cfr_kes": T["cv_kes"], "duty": T["duty"], "excise": T["excise"],
           "vat": T["vat"], "idf": T["idf"], "mss": T["mss"], "eip": T["eip"], "total": T["total"], "total_usd": T["total"] / p["fx"] if p["fx"] else 0.0,
           "gw": T["gw"]}
    return {"client": h.get("consignee"), "ref": h.get("bl") or h.get("invoice") or h.get("idf_no"), "date": h.get("date"),
            "description": None, "fx": p["fx"], "vat": p["vat"], "idf": p["idf"], "mss": p["mss"], "items": items, "totals": tot,
            "freight_note": "B7 total freight, shared by gross weight" if len(items) > 1 else "B7 total freight"}


def make_estimate_pdf(d, path, ref_no=None):
    st = lambda name, **kw: ParagraphStyle(name, fontName=kw.pop("font", "Helvetica"), fontSize=kw.pop("size", 9), leading=kw.pop("lead", 11.5), **kw)
    W = LH.BODY["right"] - LH.BODY["left"]
    today = datetime.date.today()
    fx = d["fx"] or 0
    items, T = d["items"], d["totals"]
    many = len(items) > 6                      # long duty sheets: smaller rows so it stays on one page where possible
    fs = 7.2 if many else 8.5
    el = []
    head = Table([[Paragraph("DUTY ESTIMATE", st("t", font="Helvetica-Bold", size=20, lead=23, textColor=NAVY)),
                   Paragraph(f"<b>{ref_no or ''}</b><br/>Date: {d.get('date') or today.strftime('%d %b %Y')}", st("td", size=9.5, lead=12, textColor=NAVY, alignment=2))],
                  [Paragraph("Import duty and taxes payable to KRA · Kenya", st("ts", size=8.5, textColor=GREY)), ""]], colWidths=[W * 0.6, W * 0.4])
    head.setStyle(TableStyle([("VALIGN", (0, 0), (-1, -1), "BOTTOM"), ("SPAN", (1, 0), (1, 1)), ("VALIGN", (1, 0), (1, 1), "MIDDLE"),
                              ("LINEBELOW", (0, -1), (-1, -1), 1.6, NAVY), ("LEFTPADDING", (0, 0), (-1, -1), 0), ("RIGHTPADDING", (0, 0), (-1, -1), 0),
                              ("TOPPADDING", (0, 0), (-1, -1), 0), ("BOTTOMPADDING", (0, -1), (-1, -1), 5)]))
    el += [head, Spacer(1, 6)]
    lbl, val = st("l", size=7.5, textColor=GREY), st("v", font="Helvetica-Bold", size=9.5)
    cell = lambda l, v: [Paragraph(l, lbl), Paragraph(str(v or "—"), val)]
    info = Table([[cell("Client", d.get("client")), cell("Reference (BL / invoice)", d.get("ref")), cell("Exchange rate (KES per USD)", f"{fx:g}")]],
                 colWidths=[W * 0.42, W * 0.32, W * 0.26])
    info.setStyle(TableStyle([("BOX", (0, 0), (-1, -1), 0.8, EDGE), ("INNERGRID", (0, 0), (-1, -1), 0.4, EDGE), ("BACKGROUND", (0, 0), (-1, -1), LIGHT),
                              ("VALIGN", (0, 0), (-1, -1), "TOP"), ("TOPPADDING", (0, 0), (-1, -1), 4), ("BOTTOMPADDING", (0, 0), (-1, -1), 5)]))
    el += [info, Spacer(1, 8)]
    # items
    th = st("th", font="Helvetica-Bold", size=7.5, lead=9, textColor=colors.white)
    tc, tr = st("tc", size=fs, lead=fs + 2), st("tr", size=fs, lead=fs + 2, alignment=2)
    def price(it):
        if it.get("usd_kg") is not None:
            return f"USD {it['usd_kg']:g}/kg<br/><font size=6.5 color='#555555'>= {it['usd_kg'] * 1000:,.2f}/ton</font>"
        return it.get("unit_txt") or "invoice"
    rows = [[Paragraph(x, th) for x in ("#", "Item", "Cargo type", "Weight (kg)", "Unit price", "FOB USD", "HS code", "Duty")]]
    for i, it in enumerate(items, 1):
        rows.append([Paragraph(str(i), tc), Paragraph(it["desc"] or "—", tc), Paragraph(it.get("ctype") or "—", tc), Paragraph(f"{it['gw']:,.0f}", tr),
                     Paragraph(price(it), tr), Paragraph(_f2(it["fob"]), tr), Paragraph(_hs(it["hs"]), tc),
                     Paragraph(_pct(it["duty_rate"]) + (f"<br/><font size=6.5>or USD {it['spec']:g}/t</font>" if it.get("spec") else ""), tr)])
    it_t = Table(rows, colWidths=[W * x for x in (0.04, 0.23, 0.15, 0.1, 0.13, 0.11, 0.11, 0.13)], repeatRows=1)
    it_t.setStyle(TableStyle([("BACKGROUND", (0, 0), (-1, 0), NAVY), ("BOX", (0, 0), (-1, -1), 0.8, EDGE), ("LINEBELOW", (0, 1), (-1, -1), 0.3, EDGE),
                              ("VALIGN", (0, 0), (-1, -1), "MIDDLE"), ("TOPPADDING", (0, 0), (-1, -1), 2 if many else 3), ("BOTTOMPADDING", (0, 0), (-1, -1), 2 if many else 3)]))
    el += [it_t, Spacer(1, 8)]
    # value block: FOB, FREIGHT, CFR, CFR KES
    L = st("L", font="Helvetica-Bold", size=11, lead=13.5, textColor=NAVY); V = st("V", font="Helvetica-Bold", size=11, lead=13.5, alignment=2)
    sub = st("s", size=7.5, lead=9, textColor=GREY)
    one = items[0] if len(items) == 1 else None
    fob_sub = (f"{one['gw']:,.0f} kg × USD {one['usd_kg']:g}/kg" if one and one.get("usd_kg") is not None else
               "weight × unit price" if all(x.get("usd_kg") is not None for x in items) else "invoice / sheet values")
    vrows = [[[Paragraph("COST OF GOODS (FOB)", L), Paragraph(fob_sub, sub)], Paragraph("USD " + _f2(T["fob"]), V)],
             [[Paragraph("FREIGHT", L), Paragraph(d.get("freight_note") or "", sub)], Paragraph("USD " + _f2(T["freight"]), V)],
             [[Paragraph("CFR", st("c", font="Helvetica-Bold", size=13, lead=16, textColor=colors.white)),
               Paragraph("FOB + freight = customs value (no insurance added)", st("cs", size=7.5, lead=9, textColor=colors.HexColor("#E8EEF7")))],
              Paragraph("USD " + _f2(T["cfr_usd"]), st("cv", font="Helvetica-Bold", size=13, lead=16, textColor=colors.white, alignment=2))],
             [[Paragraph("CFR IN KES", L), Paragraph(f"USD {_f2(T['cfr_usd'])} × {fx:g}", sub)], Paragraph("KES " + _f2(T["cfr_kes"]), V)]]
    vt = Table(vrows, colWidths=[W * 0.62, W * 0.38])
    vt.setStyle(TableStyle([("BOX", (0, 0), (-1, -1), 1.2, NAVY), ("LINEBELOW", (0, 0), (-1, -2), 0.4, EDGE), ("BACKGROUND", (0, 2), (-1, 2), BLUE),
                            ("VALIGN", (0, 0), (-1, -1), "MIDDLE"), ("TOPPADDING", (0, 0), (-1, -1), 2.5 if many else 4), ("BOTTOMPADDING", (0, 0), (-1, -1), 2.5 if many else 4),
                            ("LEFTPADDING", (0, 0), (-1, -1), 8), ("RIGHTPADDING", (0, 0), (-1, -1), 8)]))
    el += [KeepTogether(vt), Spacer(1, 8)]
    # duty and taxes
    tl, tv = st("tl", size=9.5, lead=12), st("tv", font="Helvetica-Bold", size=9.5, lead=12, alignment=2)
    ws = st("ws", size=7.5, lead=9.2, textColor=GREY)
    drows, sty = [], []
    hsl = "; ".join(f"HS {_hs(x['hs'])} – duty {_pct(x['duty_rate'])}" + (f" or USD {x['spec']:g}/t, whichever is higher" if x.get("spec") else "")
                    for x in (items if len(items) <= 4 else []))
    drows.append([[Paragraph("HS CODE &amp; DUTY", st("hl", font="Helvetica-Bold", size=10, lead=12.5, textColor=NAVY)),
                   Paragraph(hsl or f"{len(items)} lines – HS and duty % per line in the table above", ws)], ""])
    sty += [("SPAN", (0, 0), (-1, 0)), ("BACKGROUND", (0, 0), (-1, 0), LIGHT)]
    work = []
    for i, x in enumerate(items, 1):
        if not x["duty_rate"] and not x.get("spec"):
            continue
        tag = f"Item {i}: " if len(items) > 1 else ""
        if x.get("duty_spec"):
            t_ = x["gw"] / 1000
            work.append(f"{tag}specific USD {x['spec']:g} × {fx:g} × {t_:,.3f} t = KES {_f2(x['spec_kes'])} – higher than "
                        f"{_pct(x['duty_rate'])} × CFR KES {_f2(x['cfr_kes'])} = KES {_f2(x['adval_kes'])}")
        elif x.get("spec"):
            t_ = x["gw"] / 1000
            work.append(f"{tag}{_pct(x['duty_rate'])} × CFR KES {_f2(x['cfr_kes'])} = KES {_f2(x['adval_kes'])} – higher than specific "
                        f"USD {x['spec']:g} × {fx:g} × {t_:,.3f} t = KES {_f2(x['spec_kes'])}")
        else:
            work.append(f"{tag}{_pct(x['duty_rate'])} × CFR KES {_f2(x['cfr_kes'])} = KES {_f2(x['adval_kes'])}")
    if len(items) > 3:                         # long sheets: show only the specific-duty workings, keep it to one page
        sp = [w for w, x in zip(work, [x for x in items if x["duty_rate"] or x.get("spec")]) if x.get("spec")]
        work = sp[:3] + ([f"… {len(sp) - 3} more line(s) with specific duty"] if len(sp) > 3 else []) + \
            ["Other lines: duty % × CFR (KES) of each line – see the duty sheet"]
    dl = [Paragraph("Import duty" + (f" ({_pct(one['duty_rate'])})" if one and not one.get("duty_spec") else " (specific duty applies)" if one else ""), tl)]
    dl += [Paragraph(w, ws) for w in work] or [Paragraph("0% – no import duty", ws)]
    drows.append([dl, Paragraph("KES " + _f2(T["duty"]), tv)])
    if T["excise"]:
        drows.append([Paragraph("Excise duty", tl), Paragraph("KES " + _f2(T["excise"]), tv)])
    drows.append([[Paragraph(f"VAT {_pct(d['vat'])}", tl), Paragraph(f"{_pct(d['vat'])} × (CFR + import duty" + (" + excise" if T["excise"] else "") + ")", ws)],
                  Paragraph("KES " + _f2(T["vat"]), tv)])
    drows.append([[Paragraph(f"IDF + RDL {_pct(d['idf'])}", tl), Paragraph(f"{_pct(d['idf'])} × CFR KES {_f2(T['cfr_kes'])}", ws)], Paragraph("KES " + _f2(T["idf"]), tv)])
    drows.append([[Paragraph("MSS levy", tl), Paragraph(f"USD {d['mss']:g} per tonne × {fx:g} × {T['gw'] / 1000:,.3f} t", ws)], Paragraph("KES " + _f2(T["mss"]), tv)])
    if T.get("eip"):
        drows.append([Paragraph("EIP levy", tl), Paragraph("KES " + _f2(T["eip"]), tv)])
    drows.append([Paragraph("TOTAL DUTY &amp; TAXES", st("gl", font="Helvetica-Bold", size=13, lead=16, textColor=colors.white)),
                  Paragraph(f"KES {_f2(T['total'])}<br/><font size=8.5>USD {_f2(T['total_usd'])}</font>",
                            st("gv", font="Helvetica-Bold", size=13.5, lead=16, textColor=colors.white, alignment=2))])
    sty += [("BACKGROUND", (0, len(drows) - 1), (-1, len(drows) - 1), RED)]
    dt = Table(drows, colWidths=[W * 0.7, W * 0.3])
    dt.setStyle(TableStyle([("BOX", (0, 0), (-1, -1), 1.2, NAVY), ("LINEBELOW", (0, 0), (-1, -2), 0.4, EDGE), ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                            ("TOPPADDING", (0, 0), (-1, -1), 2.5 if many else 4), ("BOTTOMPADDING", (0, 0), (-1, -1), 2.5 if many else 4), ("LEFTPADDING", (0, 0), (-1, -1), 8),
                            ("RIGHTPADDING", (0, 0), (-1, -1), 8)] + sty))
    el += [KeepTogether(dt), Spacer(1, 8)]
    if d.get("notes"):                          # optional assumptions block (e.g. freight assumed because the IDF is FOB)
        nt = Table([[Paragraph("<b>ASSUMPTIONS</b><br/>" + "<br/>".join("• " + n for n in d["notes"]), st("an", size=7.8, lead=10))]], colWidths=[W])
        nt.setStyle(TableStyle([("BOX", (0, 0), (-1, -1), 0.8, colors.HexColor("#E6A100")), ("BACKGROUND", (0, 0), (-1, -1), colors.HexColor("#FFF8E1")),
                                ("LEFTPADDING", (0, 0), (-1, -1), 8), ("TOPPADDING", (0, 0), (-1, -1), 4), ("BOTTOMPADDING", (0, 0), (-1, -1), 5)]))
        el += [KeepTogether(nt), Spacer(1, 6)]
    el += [Paragraph("<b>Estimate only, subject to KRA assessment.</b> Duty and taxes are worked out from the values above (customs value = CFR, "
                     "no insurance added) and today's rates known to the system; KRA may assess a different value, HS code or rate. "
                     "Transport, port and clearing charges are not included – see the quotation.", st("n", size=7.5, lead=9.5, textColor=GREY))]

    def footer(c, doc):
        c.saveState(); c.setFont("Helvetica", 7); c.setFillColor(colors.HexColor("#8C8C8C"))
        c.drawString(LH.BODY["left"], LH.FOOTER_PT + 6, f"Duty estimate {ref_no or ''}")
        c.drawRightString(LH.BODY["right"], LH.FOOTER_PT + 6, f"Page {doc.page}")
        c.restoreState()
    SimpleDocTemplate(path, pagesize=A4, title=f"Duty estimate {ref_no or ''}", author="Cargoking Express Ltd", **LH.MARGINS).build(el, onFirstPage=footer, onLaterPages=footer)
    LH.under(path)
    return path
