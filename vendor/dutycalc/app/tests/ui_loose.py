"""Browser test v1.3.0: Loose Cargo tab – upload a packing list, totals, flags, formulas (Enter, point-and-click), manual facilitation,
other charges, rates, Save / New / Open, Excel export, tab links. v1.3.1: pictures / PDF upload. Screenshots 26–32."""
import os, re, sys, tempfile
from playwright.sync_api import sync_playwright
BASE = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:8766"
PIN = os.environ.get("PIN", "1234")
SHOTS = os.environ.get("SHOTS", "/workspace/duty-calculator/ui-screenshots")
FIX = os.path.join(os.path.dirname(os.path.abspath(__file__)), "fixtures", "loose")
fails = []
num = lambda s: float(re.sub(r"[^\d.\-]", "", s) or 0)
def check(c, m):
    print(("PASS " if c else "FAIL ") + m)
    if not c: fails.append(m)

with sync_playwright() as p:
    try: b = p.chromium.launch(channel="chrome")
    except Exception: b = p.chromium.launch()
    ctx = b.new_context(viewport={"width": 1700, "height": 1300}, accept_downloads=True)
    pg = ctx.new_page(); errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.on("dialog", lambda d: d.accept())
    pg.goto(BASE + "/loose"); pg.wait_for_selector("#pin"); pg.fill("#pin", PIN); pg.fill("#initials", "QA"); pg.click("#loginBtn")
    pg.wait_for_selector("#lgrid tbody tr[data-row]", timeout=15000)
    pg.evaluate("localStorage.removeItem('dutycalc.loose')"); pg.click("#lNew"); pg.wait_for_timeout(1200)
    cell = lambda k, i=0: f'#lgrid input[data-i="{i}"][data-k="{k}"]'
    def settle(ms=1300): pg.wait_for_timeout(ms)
    check(pg.locator("#lgrid tbody tr[data-row]").count() == 1 and pg.input_value('[data-h="fx"]') != "", "empty page: one blank line, exchange rate filled")
    check("Loose Cargo" in pg.inner_text("header") and pg.locator("#tabDuty").count() == 1, "own tab with a link back to the duty calculator")
    pg.screenshot(path=f"{SHOTS}/26-loose-cargo-empty.png", full_page=True)
    # upload the sample packing list
    pg.set_input_files("#lFile", os.path.join(FIX, "sample-loose-packing-list.xlsx")); settle(2500)
    check(pg.locator("#lgrid tbody tr[data-row]").count() == 6, "6 items listed from the packing list")
    check("6 item(s) listed" in pg.inner_text("#lImpStatus") and "cm in the file" in pg.inner_text("#lImpNotes"), "import status and notes (cm → m)")
    tot = pg.inner_text("#lTotals")
    check("372.712" in tot and "326,100.00" in tot and "573.112" in tot, "totals: CBM 372.712, weight 326,100 kg, chargeable 573.112")
    check(pg.input_value(cell("cbm", 0)) == "129.444", "CBM worked out from L×W×H (cm) for the excavator")
    check(pg.inner_text("#tier0") == "T2" and pg.inner_text("#tier1") == "T1", "machinery tiers T2 / T1")
    check("error" in pg.get_attribute("#flag5", "class") and "MISSING" in pg.inner_text("#flag5"), "line without weight flagged red")
    check("miss" in pg.get_attribute("#c_gw5", "class"), "missing weight cell outlined")
    pg.evaluate("window.scrollTo(0,0)"); pg.screenshot(path=f"{SHOTS}/27-loose-cargo-after-upload.png", full_page=True)
    # formula + Enter in the missing weight
    pg.click(cell("gw", 5)); pg.keyboard.type("=17*1000"); pg.keyboard.press("Enter"); settle()
    check(pg.input_value(cell("gw", 5)) == "17000" and pg.inner_text("#tier5") == "T1", "GW =17*1000 + Enter -> 17000, tier T1, flag cleared")
    # point-and-click on a new line: CBM = L*W*H*QTY
    pg.click("#lAdd"); settle(400)
    for k, v in (("desc", "Steel plates"), ("units", "4"), ("gw", "8000"), ("l", "6"), ("w", "2"), ("h", "0.25")):
        pg.click(cell(k, 6)); pg.keyboard.type(v); pg.keyboard.press("Tab")
    pg.click(cell("cbm", 6)); pg.keyboard.type("=")
    pg.click(cell("l", 6)); pg.keyboard.type("*"); pg.click(cell("w", 6)); pg.keyboard.type("*"); pg.click(cell("h", 6)); pg.keyboard.type("*"); pg.click(cell("units", 6))
    check(pg.input_value(cell("cbm", 6)) == "=L*W*H*QTY" and pg.evaluate("document.activeElement.dataset.k") == "cbm", "point-and-click builds =L*W*H*QTY")
    pg.keyboard.press("Enter"); settle()
    check(pg.input_value(cell("cbm", 6)) == "12" and pg.inner_text("#charg6") == "12.000", "CBM formula -> 12, chargeable 12 (higher of 8 t / 12 CBM)")
    pg.select_option('#lgrid select[data-i="6"][data-k="type"]', "Loose Package"); settle()
    # manual facilitation (formula) and fuel
    pg.click('[data-h="facilitation"]'); pg.keyboard.type("=2*12500"); pg.keyboard.press("Enter")
    pg.click('[data-h="fuel"]'); pg.keyboard.type("40000"); pg.keyboard.press("Enter"); settle()
    summ = pg.inner_text("#lSummary")
    check(re.search(r"Facilitation\s+Manual amount.*25,000\.00", summ.replace("\n", " ")) is not None, "facilitation manual amount 25,000 in the summary")
    check(pg.input_value('[data-h="facilitation"]') == "25000", "facilitation formula shows its value")
    g0 = num(pg.inner_text("#lTotal"))
    # other charges
    pg.click("#lAddOther"); pg.keyboard.type("Escort")
    pg.fill('#lOthers input.num[data-o="0"]', "=150*2"); pg.select_option('#lOthers select[data-oi="0"]', "USD"); pg.check('#lOthers input[data-oi="0"][data-ok="vat"]'); settle()
    pg.click("#lAddOther"); pg.keyboard.type("KPA storage"); pg.fill('#lOthers input.num[data-o="1"]', "12000"); pg.keyboard.press("Enter"); settle()
    fx = num(pg.input_value('[data-h="fx"]'))
    g1 = num(pg.inner_text("#lTotal"))
    check(abs(g1 - g0 - (300 * fx * 1.16 + 12000)) < 0.02, f"other charges added to the total (+{g1 - g0:,.2f})")
    check("Escort" in pg.inner_text("#lSummary") and "KPA storage" in pg.inner_text("#lSummary"), "other charges listed in the summary")
    # rates: set loose transport per tonne -> flag disappears; saved on the host
    pg.click("#lRatesBtn"); pg.wait_for_selector("#rCharges tr[data-ch=transport_loose]")
    pg.fill('#rCharges tr[data-ch=transport_loose] input[data-f=rate]', "1500"); pg.click("#rSave"); settle()
    check("Saved" in pg.inner_text("#rMsg"), "rates saved on the host")
    pg.screenshot(path=f"{SHOTS}/28-loose-cargo-rates.png")
    pg.click("#lRatesDlg [data-close]"); settle()
    check("CONFIRM RATE" not in pg.inner_text("#lFlags"), "loose transport flag gone after entering the rate")
    pg.fill('[data-h="client"]', "SAMPLE CLIENT"); pg.fill('[data-h="bl"]', "MEDU1234567"); settle(700)
    pg.evaluate("window.scrollTo(0,0)"); pg.screenshot(path=f"{SHOTS}/29-loose-cargo-costing.png", full_page=True)
    # export
    with pg.expect_download() as dl:
        pg.click("#lExport")
    path = os.path.join(tempfile.mkdtemp(), dl.value.suggested_filename); dl.value.save_as(path)
    from openpyxl import load_workbook
    ws = load_workbook(path).active
    txt = " ".join(str(c.value) for row in ws.iter_rows() for c in row if c.value is not None)
    check(dl.value.suggested_filename.startswith("SAMPLE CLIENT MEDU1234567 LOOSE CARGO COSTING") and "Escort" in txt and "KPA storage" in txt and "Hydraulic Excavator" in txt,
          "Excel export has the lines and other charges")
    # quotation PDF opens in a new tab
    seen = []
    ctx.on("request", lambda rq: seen.append(rq.url))
    with ctx.expect_page() as newp:
        pg.click("#lQuote")
    qp = newp.value
    for _ in range(40):
        if any("/api/loose/view/" in u and u.endswith(".pdf") for u in seen): break
        pg.wait_for_timeout(250)
    check(any("/api/loose/view/" in u and u.endswith(".pdf") for u in seen), "Print quotation opens the PDF in a new tab")
    qr = pg.evaluate("fetch(document.querySelector('#lQuote') && '/api/loose/quote', {method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({job})}).then(r => r.json())")
    check(qr.get("pdf", "").startswith("SAMPLE CLIENT QUOTATION"), "quotation file named after the client")
    qp.close()
    # save, new, open
    g2 = num(pg.inner_text("#lTotal"))
    pg.click("#lSave"); settle(800)
    jid = pg.evaluate("job.id"); check(bool(jid), "Save works")
    pg.click("#lNew"); settle(1500)
    j = pg.evaluate("job")
    check(len(j["lines"]) == 1 and not j["lines"][0]["desc"] and not j["others"] and not j.get("header_f") and not j.get("id"), "New: one empty line, no other charges, no formulas, no id")
    check(pg.input_value('[data-h="client"]') == "" and pg.input_value('[data-h="facilitation"]') == "" and pg.locator("#lOthers input.nm").count() == 0, "New: fields cleared")
    check(num(pg.inner_text("#lTotal")) == 0 and pg.locator(".fx, .fx-err").count() == 0, "New: totals 0, no formula cells")
    pg.click("#lOpen"); pg.wait_for_selector("#lJobsList [data-job]"); pg.click("#lJobsList [data-job]"); settle(1500)
    check(pg.locator("#lgrid tbody tr[data-row]").count() == 7 and pg.locator("#lOthers input.nm").count() == 2 and pg.get_attribute(cell("cbm", 6), "data-formula") == "=L*W*H*QTY",
          "Open saved: lines, other charges and formulas back")
    check(abs(num(pg.inner_text("#lTotal")) - g2) < 0.02, "Open saved: same total")
    # CSV and the PDF message
    pg.click("#lNew"); settle(800)
    pg.set_input_files("#lFile", os.path.join(FIX, "sample-loose.csv")); settle(2000)
    check(pg.locator("#lgrid tbody tr[data-row]").count() == 3 and "tonnes" in pg.inner_text("#lImpNotes"), "CSV packing list (tonnes, LxWxH text) read")
    tmp = os.path.join(tempfile.mkdtemp(), "pl.pdf"); open(tmp, "wb").write(b"%PDF-1.4\n")
    pg.set_input_files("#lFile", tmp); settle(1500)
    check("Could not read" in pg.inner_text("#lImpStatus") and pg.locator("#lgrid tbody tr[data-row]").count() == 3, "broken PDF: clear message, lines kept")
    # v1.3.1: pictures – the real client screenshot (crushers)
    OCR = os.path.join(FIX, "ocr")
    pg.click("#lNew"); settle(800)
    check(pg.is_hidden("#lOcrBanner") and "image/*" in pg.get_attribute("#lFile", "accept") and ".jpg" in pg.get_attribute("#lFile", "accept"), "file box takes pictures; no banner yet")
    pg.set_input_files("#lFile", os.path.join(OCR, "client-crushers-packing-list.jpg"))
    pg.wait_for_function("document.querySelector('#lImpStatus').textContent.includes('read from the picture')", timeout=60000); settle(2500)
    j = pg.evaluate("job")
    check([l["desc"] for l in j["lines"]] == ["items1 cone crusher", "items2 jaw crusher", "items3 vibrating screen"], "picture: 3 items with descriptions")
    check([(l["type"], l["units"], l["gw"], l["l"], l["w"], l["h"]) for l in j["lines"]] == [("Machinery", 1, 53000, 19.2, 3.8, 3.88), ("Machinery", 1, 42000, 16.2, 3.3, 3.9),
          ("Machinery", 1, 29000, 14.8, 3.9, 3.8)], "picture: Machinery, 1 piece, tons → kg, L/W/H")
    check([l["cbm"] for l in j["lines"]] == [283.085, 208.494, 219.336], "picture: CBM = L×W×H")
    check([pg.inner_text(f"#tier{i}").strip() for i in range(3)] == ["NOT COVERED", "T3", "NOT COVERED"] and num(pg.inner_text("#trans1")) == 600000,
          "picture: tiers – cone NOT COVERED, jaw T3 600,000, screen NOT COVERED")
    check(pg.is_visible("#lOcrBanner") and "Imported from a picture – please check" in pg.inner_text("#lOcrBanner"), "banner: imported from a picture – please check")
    check(pg.evaluate("document.querySelector('#lOcrImg').complete && document.querySelector('#lOcrImg').naturalWidth > 500"), "banner shows the uploaded picture")
    check("tonnes – converted to kg" in pg.inner_text("#lImpNotes") and "1 piece per line" in pg.inner_text("#lImpNotes"), "notes: tons → kg, 1 piece per line")
    pg.evaluate("window.scrollTo(0,0)"); pg.screenshot(path=f"{SHOTS}/31-loose-cargo-client-picture-imported.png", full_page=True)
    # a phone photo: hard-to-read cells highlighted; editing one clears it
    pg.set_input_files("#lFile", os.path.join(OCR, "sample-photo.jpg"))
    pg.wait_for_function("document.querySelector('#lImpStatus').textContent.includes('sample-photo.jpg:')", timeout=60000); settle(2500)
    nchk = pg.locator("#lgrid td.chk").count()
    check(pg.locator("#lgrid tbody tr[data-row]").count() == 6 and nchk >= 1 and "highlighted cell(s)" in pg.inner_text("#lOcrLeft"), f"phone photo: 6 items, {nchk} cell(s) highlighted")
    pg.evaluate("window.scrollTo(0,0)"); pg.screenshot(path=f"{SHOTS}/32-loose-cargo-photo-highlighted-cells.png", full_page=True)
    first = pg.locator("#lgrid td.chk input").first; v = first.input_value(); first.fill(v or "1"); settle(600)
    check(pg.locator("#lgrid td.chk").count() == nchk - 1, "editing a highlighted cell clears its highlight")
    # scanned PDF and a text PDF
    pg.set_input_files("#lFile", os.path.join(OCR, "sample-scanned.pdf"))
    pg.wait_for_function("document.querySelector('#lImpStatus').textContent.includes('sample-scanned.pdf:')", timeout=60000); settle(2000)
    check("scanned PDF" in pg.inner_text("#lOcrTitle") and pg.locator("#lgrid tbody tr[data-row]").count() == 6, "scanned PDF read with the banner")
    pg.set_input_files("#lFile", os.path.join(OCR, "sample-text.pdf"))
    pg.wait_for_function("document.querySelector('#lImpStatus').textContent.includes('sample-text.pdf:')", timeout=60000); settle(2000)
    check("PDF text" in pg.inner_text("#lImpStatus") and pg.is_hidden("#lOcrBanner") and pg.locator("#lgrid td.chk").count() == 0, "text PDF read exactly, no banner")
    pg.click("#lNew"); settle(800)
    check(pg.is_hidden("#lOcrBanner"), "New hides the picture banner")
    pg.set_input_files("#lFile", os.path.join(FIX, "sample-loose.csv")); settle(2000)
    # tab links; duty calculator unchanged
    pg.click("#tabDuty"); pg.wait_for_selector("#grid tbody tr[data-row]", timeout=15000)
    check(pg.locator("#tabLoose").count() == 1 and pg.locator("#newBtn").count() == 1, "duty calculator opens from the tab, unchanged")
    pg.click("#tabLoose"); pg.wait_for_selector("#lgrid tbody tr[data-row]")
    check(pg.locator("#lgrid tbody tr[data-row]").count() == 3, "back to Loose Cargo: work on screen kept")
    pg.evaluate("fetch('/api/loose/rates', {method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({reset: true})})")
    check(not errs, "no page errors " + "; ".join(errs))
    b.close()
print("FAILS:", fails); sys.exit(1 if fails else 0)
