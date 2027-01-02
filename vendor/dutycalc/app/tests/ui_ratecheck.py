"""v1.3.7 browser test: Cross Check ACD must not show a green ALL MATCH when the arithmetic adds up but the rates are
wrong (AYG's BORAKEN sheet with machinery at 35%/25%). Saves a screenshot of the new result."""
import os, sys
from playwright.sync_api import sync_playwright
BASE = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:8766"
PIN = os.environ.get("PIN", "1234")
SHOTS = os.environ.get("SHOTS", "/workspace/duty-calculator/ui-screenshots")
FX = os.path.join(os.path.dirname(os.path.abspath(__file__)), "fixtures", "crosscheck", "boraken-wrong-rates-v137.xlsx")
SRC = os.environ.get("CCFILE", FX)
fails = []
def check(c, m):
    print(("PASS " if c else "FAIL ") + m)
    if not c: fails.append(m)

with sync_playwright() as p:
    try:
        b = p.chromium.launch(channel="chrome")
    except Exception:
        b = p.chromium.launch()
    ctx = b.new_context(viewport={"width": 1600, "height": 1100}, accept_downloads=True)
    pg = ctx.new_page(); errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.on("dialog", lambda d: d.accept("QA") if d.type == "prompt" else d.accept())
    pg.goto(BASE); pg.wait_for_selector("#pin")
    pg.fill("#pin", PIN); pg.fill("#initials", "QA"); pg.click("#loginBtn")
    pg.wait_for_selector("#grid tbody tr[data-row]", timeout=15000)
    pg.set_input_files("#ccFile", SRC)
    pg.wait_for_selector("#ccRatesTable", timeout=30000)
    v = pg.locator("#ccVerdict")
    cls = v.get_attribute("class") or ""
    txt = v.inner_text()
    check("bad" in cls and "ok" not in cls.split(), f"verdict banner is red, not green ({cls})")
    check(txt.startswith("✖ WRONG RATE on 5 lines") and "ALL MATCH –" not in txt.split("Arithmetic check")[0], "headline: WRONG RATE on 5 lines (no green ALL MATCH)")
    check("Machinery charged import duty: line 1 BOTTLE RINSING MACHINE 35% → 0%" in txt and "25% → 0%" in txt, "machine lines named first: 35% → 0%, 25% → 0%")
    check("3,788,931.96" in txt and "-243,441.71" in txt, "corrected total and difference in the banner")
    check("Arithmetic check: ALL MATCH" in txt, "arithmetic result still shown, as the second line")
    rows = pg.locator("#ccRatesTable tr.wrong")
    check(rows.count() == 5, f"5 red WRONG RATE rows ({rows.count()})")
    r1 = rows.nth(0).inner_text()
    check("WRONG RATE" in r1 and "35% → 0%" in r1 and "367,491.30" in r1, "line 1 row: sheet 35% → expected 0%, corrected KES 367,491.30")
    check("10% → 35%" in rows.nth(2).inner_text() and "EAC/160/2026" in rows.nth(2).inner_text(), "line 3: 10% → 35% with the Gazette source")
    box = pg.inner_text("#ccRates")
    check("Exchange rate: the sheet uses 130.38" in box and "3,777,888.90" in box, "FX note: 130.38 vs 130, total at 130 shown")
    check(not errs, "no page errors " + "; ".join(errs))
    pg.evaluate("document.querySelector('#ccSection').scrollIntoView(); window.scrollBy(0, -90)")
    pg.wait_for_timeout(400)
    pg.screenshot(path=f"{SHOTS}/crosscheck-rates-v137.png", full_page=False)
    b.close()
print("FAILS:", fails)
sys.exit(1 if fails else 0)
