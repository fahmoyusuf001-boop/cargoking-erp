"""Builds dutycalc/data_seed/current_rates_seed.json (bundled 'current rates' list) from
  - tools/data/eac_gazette16_2026_kenya.json: Kenya lines of EAC Gazette Vol. AT 1 No. 16 of 30 June 2026,
    Legal Notice EAC/160/2026 (Table I Kenya stays, Table III Kenya textiles, Table X CET amendments), extracted from
    the official gazette PDF by research/build_g26.py, and
  - the excise list below (Excise Duty Act First Schedule as amended by Finance Acts 2023, 2025, 2026 and the
    Tax Laws (Amendment) Act 2024).
The bundled EAC CET 2022 book already includes every CET amendment up to June 2025 ("as updated June 2025").
Entries with confirm=True are AYG instructions or need AYG to confirm."""
import json, os, re, sys

HERE = os.path.dirname(os.path.abspath(__file__))
G = json.load(open(os.path.join(HERE, "data", "eac_gazette16_2026_kenya.json"), encoding="utf-8"))
GZ = "EAC Gazette Vol. AT 1 No. 16 of 30 June 2026, Legal Notice EAC/160/2026"
FA23 = "Finance Act 2023 (Excise Duty Act, First Schedule), from 1 Jul 2023 – KRA 'Key highlights of the Finance Act 2023'"
FA25 = "Finance Act 2025 (Excise Duty Act, First Schedule), from 1 Jul 2025 – KRA Public Notices 2236 and 2237 (12 Jul 2025)"
FA26 = "Finance Act 2026 (Act No. 19 of 2026, s.36, Excise Duty Act First Schedule), from 1 Jul 2026 – Kenya Gazette Supplement No. 157"
TLA24 = "Tax Laws (Amendment) Act 2024, from 27 Dec 2024 – KRA Public Notice 2158"
HOUR = "When both the excise % and the specific amount are entered, the calculator charges whichever is higher."

sys.path.insert(0, os.path.join(HERE, ".."))
from dutycalc.memory import cet


def short_desc(codes, gdesc):
    """Readable name for the check text: the CET heading of the first code, first clause, max ~50 chars."""
    g = re.sub(r"\s+", " ", gdesc or "").strip()
    if 3 <= len(g) <= 30 and not g.startswith("-"):
        return g[:1].upper() + g[1:]
    c = next((x for x in codes if len(x) == 8 and x in cet()), None) or next((k for k in sorted(cet()) if k.startswith(codes[0])), None)
    h = (cet().get(c, {}).get("h") or "") if c else ""
    h = h or re.sub(r"\s+", " ", gdesc)
    h = re.split(r"[;:(]| - ", h)[0].strip()
    if len(h) > 50:
        h = h[:50].rsplit(" ", 1)[0]
    h = h.rstrip(" ,.;")
    if (len(h) < 12 or h.lower().startswith("other")) and len(g) > len(h):
        h = (g[:50].rsplit(" ", 1)[0] if len(g) > 50 else g).rstrip(" ,.;-")
    return h[:1].upper() + h[1:]


E = []
stay = [g for g in G if "Table X" not in g["src"]]
stay_codes = {c for g in stay for c in g["hs"]}
for g in G:
    t3 = "Table III" in g["src"]
    if t3:
        continue
    codes = g["hs"] if "Table X" not in g["src"] else [c for c in g["hs"] if c not in stay_codes]
    if not codes:
        continue
    kind = "Kenya stay of the CET, 1 Jul 2026 – 30 Jun 2027" if "Table I" in g["src"] else "CET amendment (all EAC), from 1 Jul 2026"
    tbl = g["src"].split()[-1] if "Table I" in g["src"] else "X"
    e = {"id": f"eac26-{tbl}-{g['sn']}", "hs": codes, "desc": short_desc(codes, g["desc"]),
         "duty": g["duty"], "spec": g["spec"], "source": f"{GZ}, Table {tbl} item {g['sn']} (gazette page {g['page']}): {kind}. "
         f"Decision: {g['decision'][:220]}", "effective": "2026-07-01", "expires": "2027-06-30" if tbl != "X" else "",
         "note": g.get("note", ""), "confirm": False}
    if "January and February, 2027" in g["decision"]:
        e["effective"], e["expires"] = "2027-01-01", "2027-02-28"
        e["note"] = "Seasonal: 0% only in January and February 2027."
    if g.get("exclude"):
        e["exclude"] = g["exclude"]
    if g.get("only_if_cet") is not None:
        e["only_if_cet"] = g["only_if_cet"]
        e["note"] = (e["note"] + " " if e["note"] else "") + f"Applies only to lines whose EAC CET rate is {g['only_if_cet'] * 100:g}%."
    E.append(e)
t3 = [c for g in G if "Table III" in g["src"] for c in g["hs"]]
E.append({"id": "eac26-III-textiles", "hs": t3, "desc": "Textiles (Kenya Table III list)", "duty": 0.25, "spec": 750,
          "source": f"{GZ}, Table I item 16 and Table III: Kenya stay, 25% or US$ 0.75/kg whichever is higher, 1 Jul 2026 – 30 Jun 2027",
          "effective": "2026-07-01", "expires": "2027-06-30", "note": "USD 0.75/kg = USD 750 per tonne.", "confirm": False})

# ---- furniture excise (AYG 29 Nov 2026)
E.append({"id": "furniture-9403-excise", "hs": ["9403"], "desc": "Furniture 9403 – excise", "exc_rate": 0.30, "exc_amt": 0, "basis": "kg",
          "vat": 0.16, "source": FA23 + ". Confirmed by AYG 29 Nov 2026.", "effective": "2023-07-01", "expires": "", "confirm": False,
          "note": "Imported furniture of heading 9403 (EAC-origin furniture excluded): 30% excise, confirmed by AYG 29 Nov 2026."})


def exc(id_, hs, desc, rate, amt=0, basis="kg", src=FA26, note="", eff="2026-07-01", confirm=False):
    return {"id": id_, "hs": hs, "desc": desc, "exc_rate": rate, "exc_amt": amt, "basis": basis, "source": src,
            "effective": eff, "expires": "", "note": note, "confirm": confirm}


E += [
    exc("fa26-wood", ["44111200", "44111300", "44111400", "44119200", "44119300", "44119400", "44101100", "44101900", "44109000",
                      "44125100", "44125200", "44125900", "44129100", "44129200", "44129900", "44121000", "44123100", "44123300",
                      "44123400", "44123900", "44071900"], "Imported MDF, particle board, block board, plywood, timber 4407.19", 0.30),
    exc("fa26-6910", ["6910"], "Imported ceramic sinks, basins, WCs (sanitary ware)", 0.05,
        note="Rate is 5% or KES 50 per kg, whichever is higher. " + HOUR),
    exc("fa26-banner", ["39211210", "39219010"], "Imported unprinted banner / flex / PVC sheeting", 0.35,
        note="Rate is KES 200 per kg or 35%, whichever is higher. " + HOUR),
    exc("fa26-shower", ["851610"], "Imported shower heads / instant water heaters 8516.10", 0.35),
    dict(exc("fa25-glass", ["7005", "7006", "70071900", "70072900", "7008"], "Imported float/worked/safety/insulating glass", 0.35,
        src=FA25, eff="2025-07-01", note="Rate is 35% or KES 500 per m², whichever is higher. The calculator has no m² basis, so compare the per-m² amount by hand. " + HOUR),
         sqm={"label": "Glass", "duty": "", "excise": "KES 500"}),
    exc("fa25-bottles", ["7010"], "Imported glass bottles and jars", 0.35, src=FA25, eff="2025-07-01",
        note="Rate is 35% or KES 40 per kg, whichever is higher (pharmaceutical packaging bottles excluded). " + HOUR),
    exc("fa25-alu", ["7604", "760820", "761010"], "Imported aluminium profiles, tubes, doors and windows", 0.25, src=FA25,
        eff="2025-07-01", note="Rate is 25% or KES 400 per kg, whichever is higher. " + HOUR),
    exc("fa25-paper", ["48191000", "48192010", "48192090", "4821", "48114190", "48114900"], "Imported cartons/boxes, paper labels, self-adhesive and gummed paper",
        0.25, 200, "kg", src=FA25, eff="2025-07-01",
        note="Rate is 25% or KES 200 per kg, whichever is higher; the template uses KES 200/kg when the amount is entered. " + HOUR),
    exc("fa25-kraft", ["48041100", "48043100", "48044100", "48045100"], "Imported unbleached kraft paper / kraftliner", 0.25,
        src=FA25, eff="2025-07-01", note="Rate is 25% or KES 50 per kg, whichever is higher. " + HOUR),
    exc("fa25-plastic-tape", ["39199090"], "Imported self-adhesive plastic plates, sheets, film, tape", 0.25, 200, "kg", src=FA25,
        eff="2025-07-01", note="Rate is 25% or KES 200 per kg, whichever is higher. " + HOUR),
    exc("fa25-lighters", ["96131000"], "Non-refillable lighters", 0.25, src=FA25, eff="2025-07-01",
        note="Rate is 25% or KES 500 per kg, whichever is higher. " + HOUR),
    exc("fa25-tea", ["0902"], "Imported tea", 0.25, src=FA25, eff="2025-07-01"),
    exc("tla24-sugar-conf", ["1704"], "Imported sugar confectionery", 0, 85.82, "kg", src=TLA24, eff="2024-12-27"),
    exc("tla24-sugar", ["1701"], "Imported sugar", 0, 7.50, "kg", src=TLA24, eff="2024-12-27",
        note="Not for sugar imported by registered pharmaceutical manufacturers or raw sugar for licensed refineries."),
    exc("cosmetics", ["3303", "3304", "3305", "3307"], "Cosmetics and beauty products", 0.15,
        src="Excise Duty Act First Schedule – KRA FAQ 'rate of excise duty on cosmetics and beauty products' (15%)", eff=""),
]
# ---- tiles (iCMS, AYG 29 Nov 2026) and the "confirm SQM" checks (tiles, glass, stone tiles) – shown, never applied
E.append({"id": "tiles-6907-icms", "hs": ["6907", "6908"], "desc": "Ceramic tiles", "duty": 0.35, "spec": 0, "exc_rate": 0.05,
          "exc_amt": 0, "basis": "kg", "vat": 0.16, "source": "iCMS HS 69072100, confirmed by AYG 29 Nov 2026",
          "effective": "2026-07-01", "expires": "", "confirm": False,
          "sqm": {"label": "Tiles", "duty": "USD 3", "excise": "USD 400"},
          "note": "iCMS: import duty 35% or USD 3/sqm, excise 5% of CV or USD 400/sqm, whichever is higher; VAT 16%. "
                  "The calculator keeps the % (the template has no SQM); the per-sqm rates are shown as a 'confirm SQM' check only. "
                  "6908 is the pre-2017 code for glazed tiles (now 6907)."})
E.append({"id": "glass-7003-7004-sqm", "hs": ["7003", "7004"], "desc": "Cast/rolled and drawn/blown glass sheets",
          "source": "AYG 29 Nov 2026: confirm SQM for glass, same as tiles (no current rate change held for 7003/7004)",
          "effective": "", "expires": "", "confirm": False, "sqm": {"label": "Glass", "duty": "", "excise": ""},
          "note": "Check only: confirm the SQM on glass lines."})
for e in E:
    if e["id"] == "eac26-I-8":
        e["sqm"] = {"label": "Stone tiles", "duty": "USD 2", "excise": ""}
out = {"version": "2026-11-29.3", "note": "Current Kenya rates that win over the EAC CET 2022 book (as updated June 2025) and over "
       "rates learned from past sheets. Edit on the host: Current rates button.", "entries": E}
p = os.path.join(HERE, "..", "dutycalc", "data_seed", "current_rates_seed.json")
json.dump(out, open(p, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
print(len(E), "entries,", sum(len(e["hs"]) for e in E), "codes ->", os.path.normpath(p))
