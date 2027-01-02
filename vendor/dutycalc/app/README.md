# AYG Duty Calculator (Cargoking Express)

A small office web app that fills in **AYG-Duty-Calculator-Template.xlsx** the way the Customs Desk does it today, plus a PDF.
One PC (the **host**) runs it. Every other PC or phone on the same network opens it in a browser. It runs on the office LAN, home Wi-Fi or a phone hotspot, and fully offline on one PC.

## 1. Install on the host PC (Windows 10/11)
1. Unzip `DutyCalculator-Windows-portable.zip` to a permanent folder, e.g. `C:\DutyCalculator`. Nothing else is needed: Python is inside the folder.
2. Double-click **Start Duty Calculator.bat**. A black window opens. Keep it open while people work (minimise it).
3. **Windows Firewall:** the first time, Windows asks *"Allow Python to communicate on these networks?"*
   - Tick **Private networks**. Also tick **Public** if you will use a phone hotspot or a network that Windows calls "Public".
   - Click **Allow access**. If the prompt was missed or denied, right-click **Allow other PCs (run as administrator).bat** → *Run as administrator*.
4. The browser opens `http://localhost:8765`. **Set the office PIN** the first time. The PIN can only be set on the host PC.
5. To start automatically: press Win+R, type `shell:startup`, and put a shortcut to *Start Duty Calculator.bat* in that folder.

**Updating an existing install:** put the new `DutyCalculator-Windows-portable.zip`, `update.bat` and `update.ps1` in one folder (e.g. Downloads) on the host PC and double-click **update.bat**. It finds the install (`C:\DutyCalculator`, else searches for *Start Duty Calculator.bat*), stops the running calculator, renames the old folder to `DutyCalculator-backup-<date>-<time>`, unzips the new version, copies `data\` (jobs, PIN, rates, output) across, starts it and prints the address for other PCs (`http://<ip>:8765`). Add `-DryRun` to see what it would do without changing anything. To go back, stop the calculator, rename the backup folder back to `DutyCalculator`.

## 2. Open from other PCs / phones
- The top bar shows **"Open from other devices: http://192.168.x.x:8765"**. It refreshes every 20 s, so it changes when the network changes (office ↔ home Wi-Fi ↔ hotspot).
- Type that address in Chrome/Edge on any device on the **same network**, then enter the PIN and your initials.
- Offline on a single PC: `http://localhost:8765` always works. Internet is optional.
- All saved jobs, finished files, remembered rates and column layouts live on the host in `data\`. That is the shared folder.

## 3. What happens online vs offline
| | Online | Offline |
|---|---|---|
| Calculation, Excel, PDF | yes | yes |
| HS ↔ description checks (keyword + chapter rules, ~40 goods groups) | yes | yes |
| EAC CET 2022 rate check (5,966 tariff lines, official EAC PDF, bundled) | yes | yes |
| Past-sheet rate memory (212 HS codes from 139 ACD sheets, grows with every export) | yes | yes |
| Official heading text fetched live (public UK Trade Tariff API, HS-based, no key) | yes | – (uses cache) |

There is no public EAC/KRA tariff API, so the official CET is bundled. A failed lookup never blocks the calculation. Checks run as staff type (debounced about 0.5 s). The top bar shows **Online / Offline**.

## 4. Template coverage checklist (every template cell → app field)
| Template cell / column | Meaning | App field | Written to Excel as |
|---|---|---|---|
| A1, A2 | Title, input note | kept | unchanged |
| A5 | GLOBAL PARAMETERS | "Global parameters" box | unchanged |
| B6 (C6 note) | Exchange rate KES/USD | B6 Exchange rate | value |
| B7 (C7) | Total freight USD (shared by weight) | B7 Total freight | value |
| B8 (C8) | VAT rate | B8 VAT % (default 16) | fraction |
| B9 (C9) | IDF/RDL combined | B9 IDF + RDL % (default 4.5, editable) | fraction |
| B10 (C10) | Global specific duty USD/t | B10 Default specific duty | value |
| B11 (C11) | MSS levy USD/t × FX | B11 MSS levy (default 1.5) | value |
| *new* I5:O11 (free cells) | SHIPMENT DETAILS | Consignee, BL No., Container(s) + numbers, Invoice No., Invoice date, Supplier/ref | text |
| A12:Z12 | Column headers | Grid headers (letter + name) | unchanged |
| A13:A37 | No. | # | number |
| B | Description | Description (from packing list, editable) | text, upper case |
| C | HS Code | HS code (with live search of CET + past sheets) | text (8 digits) |
| D | Qty | Qty | value |
| E | GW (kg) | GW (kg) | value |
| F | Vol (CBM) | Vol (CBM) | value |
| G | FOB (USD) | FOB mode per line: *Invoice* / *Typed* / *USD/kg × GW* / *USD/unit × Qty* (last USD/kg per HS suggested) | value, or `=rate*E13` / `=rate*D13` |
| H | Freight share | calculated | template formula |
| I | CV (USD) = FOB + freight (no insurance) | calculated | template formula |
| J | CV (KES) | calculated | template formula |
| K | Tonnes | calculated | template formula |
| L | Duty rate % | Duty % (list 0/10/25/35/45 or type) | fraction |
| M | Spec duty USD/t (blank = global) | Spec duty USD/t | value (0 = global) |
| N | Spec duty KES | calculated | template formula |
| O | Ad valorem KES | calculated | template formula |
| P | Import duty = MAX(N, O) | calculated | template formula |
| Q | Excise rate % | Excise % | fraction |
| R | Excise specific amount (replaces %) | Excise spec. amt | value |
| S | Basis kg/unit | Basis (dropdown) | text (dropdown extended to all item rows) |
| T | Excise KES | calculated | template formula |
| U | VAT KES | calculated | template formula |
| V | IDF/RDL KES | calculated | template formula |
| W | MSS levy KES | calculated | template formula |
| X | EIP levy % | EIP levy % | fraction |
| Y | EIP amount | calculated | template formula |
| Z | Total taxes KES | calculated | template formula |
| Row 38 | TOTALS (SUM D–K, N–P, T–W, Y, Z) | Totals row | template formulas |
| > 25 lines | – | automatic | rows inserted above TOTALS; every formula, the SUM ranges, the summary and D48 are extended |
| A40 | PAYMENT SUMMARY | Payment summary box | unchanged |
| B41–B48 | CV USD, CV KES, duty, excise, VAT, IDF/RDL, MSS, GRAND TOTAL | Payment summary | template formulas |
| D47 (label C47) | No. of containers | Shipment details → No. of containers (auto from container numbers) | value |
| D48 (label C48) | Payable per container | Payment summary | template formula |
| A50:A54 | How flexible rates work | Instructions button + hints | unchanged |
| *new* A56+ | COMMENTS / CHECKS | Comments box: each check, OPEN / CONFIRMED OK by initials + time, staff note | text below the notes; no formula touched |
| Sheet "Instructions" | Quick guide | **Instructions** button shows it | unchanged |
| File name | `CONSIGNEE-NXSIZE-REF ACD DUTY 2.6M` | from Shipment details + total | `.xlsx` + `.pdf` |

The Excel is the real template with live formulas. Cached results are also stored, so WhatsApp/phone previews show numbers, and Excel recalculates on open.

**Formulas (optional, 1.2.5):** in any number box you may type a formula starting with `=`, like Excel: `=3.6*QTY`, `=0.7*Gross Weight`, `=QTY*1.44` (SQM), `=2*1500`, `=30+5` or `=35%` (duty %). Allowed: numbers, + − * / ( ), % and this line's QTY, GW (Gross Weight, KG), TONNES, CBM (VOL), SQM, FOB, FREIGHT, CV, CV_KES, FX (params: FX only). Like Excel you can also point: type `=3.6*` and **click the Qty cell** – `QTY` is inserted (another line: `D13`, `E14` … the template cell) and the cell gets a blue border; **Enter** commits and moves down. Names are not case-sensitive (`quantity`, `Qty`, `PCS`), the headings as shown work too (`GW (kg)`, `Vol (CBM)`, `FOB (USD)`), and column letters D–K (`D` = this line's Qty). The box shows the result, and the formula while you edit it (green corner). A formula that cannot be calculated turns red and gets an ERROR check (counted as 0 until fixed). Formulas are saved with the job; the Excel gets the value plus a note "Typed as formula: …". Plain numbers, auto freight share, auto rates and imports work exactly as before.

## 5. Checks (comments box, live)
- **HS vs description:** e.g. *"Line 4: HS 9403 does not apply to 'GLASS CUPS' — 9403 is furniture … Confirm (suggest 70132800)."*
- **Codes:** HS missing (with a suggestion), too short, not digits, not in HS 2022 / EAC CET, 10-digit Chinese codes.
- **Confirm SQM (1.2.4):** every tiles (6907/6908, stone 6802) and glass (7003–7008) line gets *"Tiles 6907: ID 35% or USD 3/sqm, excise 5% or USD 400/sqm (whichever higher), VAT 16% — confirm SQM quantity."* The calculator charges the %; compare with the per-sqm amount from the packing-list SQM by hand.
- **Current rates (1.2.2):** a line whose duty %, specific duty or excise differs from the *current rate* for its HS code gets *"Furniture 9403: current rate 45% ID + 30% excise (you entered 35%, no excise) — confirm."* (read-only: no button changes your values; fix the line or **Keep mine (confirm)**). Past-sheet rates that differ are noted as *old rate*; they never override the current list. If the current list sets VAT for an HS code and B8 differs, you get a VAT check.
- **Rates:** for HS codes not on the current list: duty differs from EAC CET 2022 (a note only, if it matches your past sheets) or from your usual rate. HS used with conflicting rates before. Sensitive items.
- **Specific-rate oddities:** a spec rate below 50 USD/t (e.g. stone 2.00), spec ignored because duty % is 0, excise % and specific both entered, unit basis with Qty 0.
- **Missing data:** missing GW/FOB, USD/kg far from the last one used, solar lines with VAT > 0.
- **Weights:** total GW differs from the packing list after merge/split/edit.

Every check has **Apply suggestion** (one click) and/or **Keep mine (confirm)** (asks for initials). Info notes are folded. Everything is printed under the totals on the Excel/PDF.

- **Freight vs containers (1.1.0):** write the containers in *Container size/count* (e.g. `2x40`, `5x40`, `1x20`, `1x20+2x40`). *No. of containers* (D47) fills itself from it unless you type your own number. Expected freight = count × default rate (40ft USD 3,000, 20ft USD 2,000; change them under Global parameters → *Save freight rates*, stored in `data\settings.json` on the host). B7 is **never** changed automatically; if it differs you get *"Freight USD 3,000 entered but 2x40 expects USD 6,000 — confirm."* with *Keep mine (confirm)* + initials, printed on the Excel/PDF like the other checks.

## 5a. Cross Check ACD – check a finished duty sheet (1.1.0)
Section **Cross Check ACD** (or the *Cross Check ACD* button at the top). Upload a completed sheet in our normal template (.xlsx/.xls) or its PDF printout.
- **Read-only.** Nothing on the uploaded sheet is changed, and there are no Apply buttons; suggestions are shown as text only.
- The app reads B6–B11, every line (description, HS, Qty, GW, CBM, FOB, duty %, spec, excise %/amount/basis, EIP), the shipment details block and D47 if present, then recalculates every line independently.
- Each line and column H–Z, the TOTALS row, B41–B48 and payable per container (D48) shows **Match** (within KES 0.50) or **DIFFERENT** with the sheet value, the recalculated value, the difference and a likely reason: a formula cell typed over (Excel), a template formula edited (Excel), excise not following the rate shown (e.g. MIF-010 / APO-004 glass), VAT 0 on solar with B8 = 16%, a row with weight but blank formulas, inputs rounded in the PDF.
- PDF: rows that cannot be read with certainty are listed as **NOT READ** — never guessed. Hidden rows and note rows are listed.
- HS / rate / freight checks are listed separately as text.
- *Report PDF* / *Report Excel* start with the verdict line (**ALL MATCH** or **N differences**). Copies stay in `data\output`; the upload and report data in `data\crosscheck`.
- *Copy into workings exactly as uploaded…* is a separate, optional button: it copies the inputs exactly as uploaded (no corrections). Typed-over cells are not copied because the workings use the template formulas.
- Excel files must have been saved in Excel (so they hold results). Old .xls files show values only, so typed-over formulas cannot be detected there — upload the .xlsx or PDF for that.

## 5b. Confirm IDF DUTY – work out duty from a KRA IDF (1.2.0)
Button **Confirm IDF DUTY** at the top, or its own section. Upload the IDF (Form C.61 A) PDF; an IDF chosen by mistake in *Packing list* is recognised and loaded here too.
- Read: IDF No., importer (and PIN), seller, invoice no. and date, incoterm, currency and exchange rate, FOB / freight / insurance / other charges, UCR, and every item: description (the `1; 1;` filler is removed), origin, HS, net mass, quantity, unit, FOB. Multi-page IDFs and items that run over a page are joined.
- Filled: consignee = importer, supplier = seller, invoice, date, IDF No. (printed with Supplier / Ref), **B6 = IDF exchange rate** (a note shows the rate it replaced; a CHECK appears if B6 is later changed away from the IDF rate), lines with HS / qty / FOB, rates from past sheets or the EAC CET as for packing lists.
- **GW = IDF net mass** (the IDF has no gross weight): an open CHECK asks staff to type packing-list gross weights or confirm.
- **Freight:** the IDF has no container size, so B7 is left blank. The orange box says *Enter freight (USD) or container size*. With a container size the 3,000 / 2,000 expected-freight check applies; while B7 is blank there is an open CHECK. IDF freight/insurance values, if any, are only shown as notes.
- Checks: item FOB total vs the IDF FOB Value and TOTAL line, non-USD currency, and any item that could not be read (**NOT READ** – nothing is guessed). The normal HS / rate checks run as usual. No value you type is changed.

## 5c. Learning HS rates from the ACD groups (1.2.1)
`python tools/learn_rates.py` (in `app/`) scans every duty sheet saved from the WhatsApp ACD groups (`/workspace/customs/acd-*/`, any new `acd-<group>` folder is picked up automatically) plus the sample corpus. It is offline, takes well under a second when nothing is new (a hash ledger skips files already seen) and only learns from sheets that **Cross Check ACD** reproduces (ALL MATCH, or matching with VAT 0% for VAT-exempt solar) with no unreadable rows and no typed-over or edited formulas. Each line adds an observation (HS, description, duty %, specific USD/t, excise %/amount/basis, VAT, USD/kg, source file, date) to the bundled past-sheets memory `dutycalc/data_seed/hs_memory_seed.json`; nothing is overwritten. An HS seen with a different rate combination is listed as a conflict (`learn/conflicts.json`). Output: `learn/last-run.md` (overwritten each run), `learn/runs/<time>.md` (runs with new files), `learn/history.md` (one line per run), `learn/ledger.json`. Exit code 10 = rates changed, 0 = nothing new. `--dry-run` reports without saving.
The app shows **rates updated <date>** next to the version. When an updated zip is installed, the host merges the new bundled rates into `data\hs_memory.json` once, keeping the rates this office recorded on its own exports. `tools/build_portable.sh` runs the learner first (set `LEARN=0` to skip).

## 5d. Current rates – today's Kenya rates (1.2.2)
Rate priority for every HS code: **current rates → past ACD sheets → EAC CET 2022 book**. Suggested rates on import (packing list / IDF) follow the same order, and the HS search list shows the current rate.

- **What is on the list (bundled, 197 entries / 667 codes):**
  - every Kenya line of **EAC Gazette Vol. AT 1 No. 16 of 30 June 2026, Legal Notice EAC/160/2026**, effective 1 July 2026: Table I Kenya stays of the CET for one year (to 30 June 2027; e.g. furniture 9403.10–9403.70 35% → 45%, motor vehicles 87.02/87.03/87.04 25% → 35%, mobile phones 0% → 25%, iron and steel, plastics, paper, textiles, rice 35% or USD 200/t, lithium-ion batteries 0%), Table III textiles (25% or USD 0.75/kg) and Table X CET amendments (yeast, paper 4802.56/57, ceramic tiles 6907, nails 7317). Extracted from the official gazette PDF (`research/build_g26.py` → `tools/data/eac_gazette16_2026_kenya.json`);
  - excise from the Excise Duty Act First Schedule as amended by the Finance Acts 2023/2025/2026 and the Tax Laws (Amendment) Act 2024 (furniture 9403 30%, wood panels 30%, ceramic tiles and sanitary ware 5% or KES 50/kg, glass, aluminium profiles, paper/cartons, kraft paper, plastic tape, lighters, tea, sugar, sugar confectionery, cosmetics, shower heads, banner sheeting);
  - furniture 9403 excise **30%** (Finance Act 2023; confirmed by AYG 29 Nov 2026).
  - The EAC CET 2022 book in the app is the official "as updated June 2025" version, so all CET amendments up to June 2025 are already in it.
- **Dates:** each entry has *in force from → to*. A one-year stay stops applying by itself after its end date (the CET book applies again); seasonal entries (dates 0804.10 at 0% in Jan–Feb 2027) only apply in their months.
- **Rates the template cannot express:** "X% or USD Y per m² / litre / m³" and excise "X% or KES Y per kg/m², whichever is higher" – the template uses the specific amount if entered, otherwise the %. Those entries carry a note and the check text tells staff to compare by hand.
- **Editing:** the list is `data\current_rates.json` on the host (plain JSON). Press **Current rates** (top bar): a table of HS codes/prefixes, description, ID %, specific USD/t, excise % / KES amount / per, VAT %, source and note, "Confirm?" (yellow = per AYG / to confirm), a find box, **+ Add rate**, ✕ delete and **Save current rates**. Only the host PC can save (other PCs see it read-only). A broken hand edit is moved aside (`current_rates.json.bad-<time>`) and the bundled list is used. On update, new bundled entries are added; entries the office edited or deleted are kept as the office left them.

## 5e. Loose Cargo tab (1.3.0) – break-bulk costing from a packing list
Separate screen (tab **Loose Cargo** at the top, or `http://<host>:8765/loose`); it does not change the duty screens, their data or saved jobs.
- **Upload the loose-cargo packing list** – Excel (.xlsx, .xls), CSV, **PDF** or a **picture** (JPG/PNG/WebP/BMP/TIFF: phone photo or screenshot; 1.3.1). Items are listed with description, pieces/units, gross weight (kg), CBM and L/W/H (per unit). CBM is worked out from L×W×H × units when missing (cm/mm converted to m); weights in tonnes are converted to kg; un-numbered rows without weight/CBM under a numbered item are kept with that item as parts. Type is guessed (excavator, loader, crane, grader, truck, roller, machine, crusher, screen, conveyor, feeder → Machinery; coil, billet, plate, bar, pipe, beam, steel … → Loose Package) and can be changed per line.
- **Totals** of CBM, gross weight, tonnes, chargeable (freight tonnes) and pieces are shown above the lines; each line shows its chargeable = **higher of gross tonnes and CBM**. Lines missing weight or CBM are flagged red.
- **Charges** (same logic as *Loose-Cargo-Cost-Calculator.xlsx*): wharfage USD 8.3 and shore handling USD 9 per chargeable + VAT; shipping USD 150 per job; agency loose KES 350 × chargeable, machinery KES 30,000 per unit; **facilitation = manual amount** (KES); fuel manual (machinery only); machinery transport tiers T1 250,000 / T2 500,000 / T3 600,000 / T4 950,000 + VAT (W < 4 m, H < 4 m, L and weight-per-unit bands as in the Excel; anything else **NOT COVERED – CONFIRM RATE**, with an override per line); loose transport rate (blank = flagged; per tonne or per truck) or manual override; extra distance beyond Nairobi = km × KES/km × vehicles or a manual amount; VAT 16 %; exchange rate per job.
- **Other charges:** add as many lines as needed (name, amount, KES/USD, +VAT). They are in the totals, Save, the Excel and the quotation. **New** clears them.
- Every number box takes a plain number or an **=formula** (e.g. `=L*W*H*QTY`, `=17*1000`, `=2*12500`; names QTY, GW, TONNES, CBM, L, W, H, FX). While typing a formula, click a cell on the same line to insert it; Enter commits.
- **Pictures and PDFs (1.3.1, offline):** text PDFs are read exactly (pypdfium2). Pictures and scanned PDFs are read by the bundled text reader (RapidOCR / PP-OCR models on onnxruntime – Chinese + English, no internet). Phone photos are flattened (sheet edges) and straightened first. The table is rebuilt from the column titles and read like a spreadsheet: a column without a title holding text = description; no pieces column → 1 per line; `tons`/`t`/`MT` → kg; no CBM → L×W×H. An orange banner **“Imported from a picture – please check”** shows the picture next to the lines; cells that were hard to read (low confidence, not a number, or implausible: L > 40 m, W/H > 8 m …) are **highlighted orange** and the highlight goes once the cell is edited. Measured on the test pictures: real client screenshot 100 %, screenshots / text PDF 100 %, phone-photo versions 92–100 % of number cells, wrong values almost always highlighted. Not supported: handwriting, HEIC photos (use JPG/“Most compatible”), very blurred/dark photos, a table split over several photos. Always compare totals with the original. The picture reader is kept apart from the program (`python\Lib\ocr-packages`, run in a separate worker process for each upload): if it cannot run on a PC, only picture uploads show a message – Excel, CSV, text PDFs and everything else work as before. The Microsoft C++ runtime it needs (msvcp140*.dll, redistributable) is included next to `python.exe`.
- **Rates** button: edit every rate, currency, VAT yes/no and the tier table; saved on the host in `data\loose_cargo_rates.json` (kept by updates). *Back to the standard rates* restores the Excel values.
- **Save / Open saved / New / Export Excel / Print quotation (PDF).** Saved jobs are in `data\loose_jobs\`; Excel and PDF go to `data\output\`. The quotation is an A4 PDF on the official Cargoking letterhead (1.3.2): quotation no. and date, client, BL, cargo, cargo summary, **every charge in its own box** (red = to confirm, amber = other charges), subtotal, VAT, grand total KES and USD, validity note and signature lines. It is made on the host PC (works offline) and opens in a new tab for printing.

## 6. PDF
The order is: Microsoft Excel (if installed on the host, via a small VBScript) → LibreOffice (if installed) → the built-in PDF writer.
The built-in PDF writer always works: it uses a clean table layout, not the Excel look. Installing Excel or LibreOffice on the host gives an exact Excel-look PDF.

## 7. Packing lists
- Reads .xlsx, .xlsm, .xls and .et (WPS).
- Finds the header row (rows 1–30, including two-row and merged headers, Chinese and English) and lets you pick the sheet.
- Skips subtotal/"ABOVE" rows, converts tonnes to kg, and takes amount/HS from an invoice sheet in the same file.
- When the container GW/CBM is given once, it is shared across the lines.
- **Fix columns…** remaps the columns and remembers the layout per supplier.

## 8. Developer notes
- Source: `app/`.
  - `dutycalc/engine.py` mirrors the formulas.
  - `template.py` writes the Excel.
  - `plimport.py` reads packing lists.
  - `checks.py`, `hscheck.py` and `memory.py` do the checks.
  - `server.py` runs Flask + waitress on 0.0.0.0:8765.
  - `static/` is the UI.
- Run from source: `pip install -r requirements.txt && python run.py`. Use `--port`, `--data` and `--no-browser` as needed.
- Tests:
  - `python tests/test_checks.py`
  - `python tests/test_crosscheck.py`, `python tests/crosscheck_corpus.py`, `python tests/ui_crosscheck.py`
  - `python tests/test_idf.py`, `python tests/ui_idf.py`, `python tests/test_learn_rates.py`
  - `python tests/test_current_rates.py`, `python tests/ui_current_rates.py`
  - `python tests/validate_sheets.py` (needs LibreOffice)
  - `python tests/import_table.py`
  - `python tests/ui_screens.py` (needs Playwright)
- Windows build without GitHub Actions: `tools/build_portable.sh` (on Linux: embeddable CPython 3.13 + win_amd64 wheels). Alternative: `DutyCalculator.spec` with PyInstaller on a Windows PC.
- Data seeds:
  - `data_seed/eac_cet2022.json` is parsed from the official EAC CET 2022 PDF ("updated June 2025") by `tools/build_cet.py`.
  - `hs_nomenclature.csv` is HS 2022.
  - `hs_memory_seed.json` comes from the ACD sheets (`tools/build_hs_seed.py`).
  - `current_rates_seed.json` is built by `tools/make_current_seed.py` (gazette extract in `tools/data/` + excise list in the script; every entry has a source). `dutycalc/current.py` loads/merges `data\current_rates.json` and does the longest-prefix lookup (separately for duty, excise and VAT; honours `exclude`, `only_if_cet`, `effective`/`expires`).

## 9. Changes
- **1.0.1 (29 Nov 2026):**
  - Fixed: on a real Windows PC, edits did not recalculate. Typing in Duty % (a number box with a drop-down list) never reached the calculation, and a slow internet connection held up every recalculation. Now:
    - every visible box is read on each recalculation;
    - it recalculates on typing, picking, paste, Tab, Enter and leaving a cell;
    - "3,000"-style numbers are accepted;
    - online look-ups run in the background;
    - the static files are cache-busted.
  - Regression tests: `tests/test_engine_regression.py` and `tests/ui_regression.py`.
- **1.0.2 (29 Nov 2026):**
  - Fixed: a packing list whose first item sits right under a one-row title line (e.g. HONGHUI QHHQ031 commercial invoice) was taken as a two-row title, giving "No item lines found". A row with numbers in it is now never treated as a title row.
  - Fix columns is clearer and opens by itself when nothing is found; a wrong "titles use 2 rows" tick is ignored when the next row holds numbers.
  - Also corrects two other files: VANGA invoice total 38,952 (was doubled) and ELONG first invoice line now included.
  - Test: `tests/test_import_regression.py`, fixture `tests/fixtures/HONGHUI-QHHQ031-ayg.xlsx`.
- **1.1.0 (29 Nov 2026):**
  - New: **Cross Check ACD** (named *Cross-check* in 1.1.0): a finished duty sheet (.xlsx/.xls/.pdf), read-only, with per-line/per-column/summary comparison, likely reasons, verdict, PDF/Excel report (`dutycalc/crosscheck.py`, `pdfsheet.py`, `ccreport.py`). PDF reading uses pypdf (pure Python, works on Windows).
  - New: **container size/count** field (2x40, 1x20+2x40 …) keeps D47 consistent; **expected freight** check (40ft USD 3,000 / 20ft USD 2,000, editable on the host); same check in Cross Check ACD (reads the container cells, D47, the title rows or the file name; says so when the size is unknown).
  - Tests: `tests/test_crosscheck.py` (17), `tests/crosscheck_corpus.py` (136 ACD PDFs), `tests/ui_crosscheck.py` (browser).
- **1.2.0 (29 Nov 2026):**
  - New: **Confirm IDF DUTY** – import a KRA Import Declaration Form PDF (`dutycalc/idf.py`), B6 from the IDF rate, B7 left for staff with an *Enter freight (USD) or container size* prompt and an open check while blank, IDF total/net-mass/currency/NOT READ checks.
  - Renamed: Cross-check → **Cross Check ACD** (button, section, report titles and file names).
  - New general check: freight (B7) blank while lines have FOB.
  - Tests: `tests/test_idf.py` (10, fixture `tests/fixtures/IDF-26MBAIM007097824.pdf` + a generated 2-page IDF), `tests/ui_idf.py` (browser).
- **1.3.7 (30 Nov 2026):** Cross Check ACD now checks the **rates**, not only the arithmetic. Before 1.3.7 it re-did the sheet's own maths with the sheet's own rates, so a sheet with a wrong duty % (e.g. machinery typed at 35%), a missing specific duty or a wrong excise still showed a green ALL MATCH. Now every line's duty / specific / excise is compared with the expected rate for its HS code (current-rates list → EAC CET 2022 book → past ACD sheets; excise from the current-rates list, else past ACD sheets). The sheet is recalculated with the expected rates (same FX, freight, weights, values) and the result shows **WRONG RATE** (red) or **TO CONFIRM** (amber) per line, sheet → expected, the corrected total and the difference; machinery charged import duty is named first. The arithmetic result stays as the second line. Glass/tiles typed with the per-m² excise alternative are TO CONFIRM, not wrong. A different exchange rate from the app's (e.g. 130.38 vs 130) is noted with the total at the app rate. The report PDF/Excel carry the same rates table.
- **1.3.6 (30 Nov 2026):** Loose Cargo packing list: files **without column titles** are read too – e.g. a steel-coil weight list from the mill (brand / size / spec, lot, number of coils, each coil weight over several rows, group total, grand total; old .xls with merged cells). One line per group with pieces and gross weight; it is only accepted when every group total matches its piece weights (or the pieces match the count). The import notes say which columns were used; CBM must be typed if known. Before 1.3.6 such files gave “No header row with weight / CBM / dimensions was found”.
- **1.3.5 (30 Nov 2026):** printable **DUTY ESTIMATE** – separate from the quotation. Buttons: “Print duty estimate” in “4. Duty by weight” (Loose Cargo tab) and “Duty estimate (PDF)” on the duty calculator. One A4 page on the official Cargoking letterhead (a normal sheet of up to about 10 lines; longer sheets run to a second page), opened in a new tab for printing / saving: client, reference, date, exchange rate; item, cargo type, weight, unit price, FOB, HS, duty; COST OF GOODS (FOB), FREIGHT, CFR, CFR in KES; HS code and duty %; import duty with the specific-duty working when it applies (USD/t × rate × tonnes vs duty % × CFR KES); VAT 16 %; IDF + RDL 4.5 %; MSS levy; TOTAL DUTY & TAXES; “Estimate only, subject to KRA assessment”. No transport, port or clearing charges (those stay on the quotation). Not made while freight is missing. Files go to `data\output\` (… DUTY ESTIMATE CKE-DE-….pdf).
- **1.3.4 (30 Nov 2026):** section 4 becomes **Duty by weight (loose cargo)** – a CARGO TYPE per job (and per item) with presets that fill in the unit price and freight, always editable: Used machinery 0.829 USD/kg, freight typed (lump sum); Hot rolled steel coils 0.502 USD/kg + freight 50 USD/ton; Galvanized coils 760 USD/ton (0.760/kg) + 50 USD/ton; Billets – no preset, unit price and freight must be typed (TO CONFIRM); Other – manual. Unit price per kg or per ton (both shown). Freight = weight (t) × USD/ton, or a lump sum shared by weight. HS suggested from the item name / cargo type (7208.39 hot rolled coils – depends on thickness, 7210.49 galvanized, 7207.11 billets), duty from the rates the app knows (e.g. 7210.49: 35% or USD 300/t, whichever is higher – Kenya stay 2026/27). **Cargo type rates** button: edit the presets, saved on the host in `data\cargo_type_rates.json` (kept by updates).
- **1.3.3 (30 Nov 2026):**
  - **Used machinery duty** – new section 4 on the Loose Cargo tab (its own calculation, the loose costing is unchanged). Per item: gross weight (from the packing list, can be typed over), unit price USD/kg (KRA accepted value for used machinery, default 0.829), **FOB = weight × unit price**. Shown in this order: COST OF GOODS (FOB), FREIGHT, CFR, HS code (suggested from the item name, e.g. Used Excavator → 8429.52.00, editable) with its duty % (editable), then import duty, excise, VAT, IDF + RDL, MSS levy and TOTAL DUTY & TAXES in KES and USD – worked out with the duty calculator's own formulas. Printed as a box on the quotation PDF.
  - **Freight is mandatory** before any duty is calculated (AYG): the used machinery section and the duty calculator (B7) show a red prompt and no duty until freight is typed; 0 counts when typed. Excel/PDF export of a duty sheet is refused while B7 is blank. New duty sheets start with B7 blank.
  - Default exchange rate 130 KES/USD (duty calculator and Loose Cargo). The last rate used on export (`data\settings.json` → `last_params.fx`) and a rate saved in Loose Cargo → Rates (`data\loose_cargo_rates.json` → `fx`) still take precedence.
- **1.3.2 (30 Nov 2026):**
  - **Official Cargoking letterhead on every PDF** the program makes (`dutycalc/assets/cargoking-letterhead.pdf`, the Illustrator artwork, vector – sharp at any zoom; works offline). Loose Cargo quotation: the old generated "CARGOKING EXPRESS LTD / QUOTATION" banner is removed; title QUOTATION, number, date and all boxed charges are laid out between the letterhead header (logo, contacts) and footer (Nairobi / Mombasa / China / Istanbul offices) on every page. Duty-calculation PDF (Excel, LibreOffice or built-in) and cross-check report: each page is placed, scaled to fit, in the body of a letterhead page (A4 portrait; the landscape sheet is printed smaller – about 2/3 size). If the letterhead cannot be added, the plain PDF is kept.
  - Tests: `tests/test_letterhead.py` (header/footer zones pixel-identical to the artwork on every page of every PDF type, CK/4590 total reproduced, multi-page, fallback).
- **1.3.1 (29 Nov 2026):**
  - Loose Cargo packing list: **pictures (JPG/PNG/… phone photos, screenshots) and PDFs (text and scanned)** are read offline; *Imported from a picture – please check* banner with the picture, hard-to-read cells highlighted. Machinery keywords crusher / screen / conveyor / feeder added. Real client picture (crushers: tons, no CBM, no pieces column, untitled item column) imported exactly – jaw crusher T3 600,000; cone crusher and vibrating screen NOT COVERED.
  - The zip is bigger: about 121 MB (offline text reader: onnxruntime, OpenCV, numpy, PP-OCR models, Microsoft C++ runtime), kept in `python\Lib\ocr-packages` and only loaded by the picture-reading worker.
  - Tests: `tests/test_loose.py` +5 (client picture, phone photos, accuracy against the spreadsheets, text/scanned PDF, server upload), `tests/ui_loose.py` +13; fixtures in `tests/fixtures/loose/ocr/` (made by `tools/make_ocr_fixtures.py`); accuracy table: `tools/ocr_accuracy.py`.
- **1.3.0 (29 Nov 2026):**
  - New **Loose Cargo** tab (separate screen): packing-list upload (.xlsx/.xls/.csv) with automatic item list, CBM and weight totals, chargeable per line, missing weight/CBM flags; costing as in Loose-Cargo-Cost-Calculator.xlsx (machinery tiers, port, agency, shipping, transport, extra distance, VAT); manual facilitation; unlimited other charges; =formulas; editable rates in `data\loose_cargo_rates.json`; Save / Open / New / Excel export; **Print quotation (PDF)** with every charge boxed.
  - Duty calculator: only a *Loose Cargo* tab link was added to the header.
  - Tests: `tests/test_loose.py` (14 – the Excel test cases, Example sheet total, tier boundaries, packing lists incl. a real loose-cargo list, server, quotation PDF), `tests/ui_loose.py` (browser).
- **1.2.6 (29 Nov 2026):**
  - Excel-style **point-and-click**: while a formula ends in an operator, `(` or `=`, clicking a cell inserts its reference (same line `QTY`/`GW`/`FOB`…, another line `D13`-style) and keeps typing in the formula cell; the referenced cell is outlined. Clicking another cell replaces the reference just inserted.
  - **Enter** commits a number or formula at once and moves down (Shift+Enter up; last line: next box to the right). Tab and leaving the box also commit. Handled on the key itself, so a dropdown next to the box (FOB *Typed*) cannot swallow it.
  - More names: `quantity`, `Quantity`, `PIECES`, `PC`, `NOS` …; headings as shown in the table (`GW (kg)`, `Vol (CBM)`, `FOB (USD)`, `CV (KES)`); Excel column letters D–K, alone (same line) or with a row (`D13` = line 1).
  - Fixed: clicking a blank cell showing `0` and typing gave `01200` or `0=3.6*QTY` (not recognised as a formula). The 0 is now selected so typing replaces it; a leftover `0` before `=` is dropped.
  - Tests: `tests/test_formulas.py` (9), `tests/ui_formulas.py` (45).
- **1.2.5 (29 Nov 2026):**
  - Optional Excel-style formulas in every typable number box (Qty, GW, CBM, SQM, FOB, USD/kg, USD/unit, duty %, spec, excise %, excise amount, EIP, B6 FX, B7 freight, B8 VAT, B9 IDF, B10, B11 MSS, No. of containers). Safe calculator (no code is run), live recalculation of dependent formulas, circular references and errors shown as red cells + ERROR checks (also on the Excel/PDF). Only used when the box starts with `=`.
  - New optional **SQM** column per line (feeds the tiles/glass "confirm SQM" check: per-sqm amount vs the % charged). Not part of the template maths.
  - **New** after Save gives a completely fresh calculator: one empty line, header cleared, no formulas, freight 0, IDF/Cross Check panels cleared (only the last exchange rate B6 is offered again).
  - Tests: `tests/test_formulas.py` (8), `tests/ui_formulas.py` (31, incl. Save → New clean page).
- **1.2.4 (29 Nov 2026):**
  - Tiles 6907/6908: import duty 35% or USD 3/sqm, excise 5% of CV or USD 400/sqm, VAT 16% (iCMS HS 69072100, confirmed by AYG 29 Nov 2026). The calculation stays at the % (no SQM in the template); the per-sqm rates are never applied.
  - New read-only **"confirm SQM quantity"** check on every tiles line (6907, 6908, stone tiles 6802) and glass line (7003–7006, 7007.19/.29, 7008), quoting the current rates. It shows in the calculator, Cross Check ACD, Confirm IDF DUTY and the Excel/PDF. Current rates screen: new *Confirm SQM* column (on/off, label, ID and excise per sqm).
  - Fixed: saving the Current rates screen dropped the hidden "excluding …" and "only lines at CET x%" conditions of some gazette entries. An update now also removes bundled entries that a newer source replaced (unless the office edited them).
  - Tests: `tests/test_sqm_checks.py` (7), `tests/ui_current_rates.py`.
- **1.2.3 (29 Nov 2026):**
  - Furniture 9403 excise **30%** (Finance Act 2023, confirmed by AYG 29 Nov 2026) in the bundled current rates (replaces the 35% test value).
  - Fixed: Cross Check ACD crashed on a sheet priced in Chinese yuan ("Exchange Rate (KES/CYN)", "Total Freight (CYN)"). Such sheets are now read and recalculated, and get a check: the template's MSS levy (USD 1.50 × B6 × tonnes) and any USD/t specific duty come out too low with a KES/CNY rate; the freight-vs-containers check is skipped for them; the learner does not learn from them.
  - Fewer false "HS does not apply" checks when the item's main word is named by the entered heading (PIPE WRENCH under 8204 "wrenches", ANGLE VALVES under 8481, COATING MACHINE under 8479, PET BOTTLE WITH PUMP HEAD under 3923, ANGLE GRINDER).
  - Learner run over all ACD groups including the WhatsApp backfill (Summer, Smart, Orient): HS codes in memory 220 → 273.
  - New: `update.ps1` / `update.bat` (in the deliverables) update an existing install in place, keep `data\`, and keep a dated backup of the old folder.
  - Tests: `tests/test_crosscheck.py` (18, new CNY fixture), `tests/test_learn_rates.py`.
- **1.2.2 (29 Nov 2026):**
  - New: *current rates* layer (EAC Gazette No. 16/2026 Kenya stays + CET amendments, Finance Act excise, furniture 45% ID + 30% excise (Finance Act 2023, confirmed by AYG 29 Nov 2026)) that wins over the CET 2022 book and past-sheet rates; read-only "current rate — confirm" check (also in Cross Check ACD and on the Excel/PDF); past-sheet rates marked "old rate"; editable `data\current_rates.json` + **Current rates** screen on the host; import suggestions use current rates first.
  - Tests: `tests/test_current_rates.py` (11), `tests/ui_current_rates.py`.
- **1.2.1 (29 Nov 2026):**
  - New: `tools/learn_rates.py` learns HS rates from the ACD group sheets (verified by Cross Check ACD only); first run rebuilt the bundled memory from 135 verified sheets (211 HS codes); "rates updated" label in the app; the host merges newer bundled rates on update.
  - Tests: `tests/test_learn_rates.py` (4).
