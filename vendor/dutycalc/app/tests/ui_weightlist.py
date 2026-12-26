"""Browser test v1.3.6: upload AYG's header-less coil weight list (.xls, 30 Nov 2026) on the Loose Cargo tab – it used to fail with
'No header row with weight / CBM / dimensions was found'. Screenshot: SHOTS/loose-tab-after-upload-v136.png"""
import os, re, sys
from playwright.sync_api import sync_playwright
BASE = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:8766"
PIN = os.environ.get("PIN", "1234")
SHOTS = os.environ.get("SHOTS", "/workspace/duty-calculator/ui-screenshots")
FIX = os.path.join(os.path.dirname(os.path.abspath(__file__)), "fixtures", "loose", "coil-weight-list-no-headers.xls")
fails = []
def check(c, m):
    print(("PASS " if c else "FAIL ") + m)
    if not c: fails.append(m)

with sync_playwright() as p:
    try: b = p.chromium.launch(channel="chrome")
    except Exception: b = p.chromium.launch()
    pg = b.new_context(viewport={"width": 1600, "height": 1100}).new_page(); errs = []
    pg.on("pageerror", lambda e: errs.append(str(e))); pg.on("dialog", lambda d: d.accept())
    pg.goto(BASE + "/loose"); pg.wait_for_selector("#pin"); pg.fill("#pin", PIN); pg.fill("#initials", "QA"); pg.click("#loginBtn")
    pg.wait_for_selector("#lgrid tbody tr[data-row]", timeout=30000)
    pg.evaluate("localStorage.removeItem('dutycalc.loose')"); pg.click("#lNew"); pg.wait_for_timeout(1500)
    pg.fill('[data-h="client"]', "AYG TEST"); pg.fill('[data-h="description"]', "Coils 630*0.7 (weight list, no column titles)")
    pg.set_input_files("#lFile", os.path.join(FIX)); pg.wait_for_timeout(4000)
    st = pg.inner_text("#lImpStatus")
    check("Could not read" not in st and "5 group(s)" in st, "upload works: " + st[:120])
    check(pg.locator("#lgrid tbody tr[data-row]").count() == 5, "5 lines (one per coil group)")
    tot = pg.inner_text("#lTotals")
    check("503,777.00" in tot and "503.777" in tot and "71" in tot, "total gross weight 503,777 kg, 503.777 t, 71 pieces")
    check("no column titles" in pg.inner_text("#lImpNotes") and "503,777" in pg.inner_text("#lImpNotes"), "notes explain how the file was read")
    check(pg.input_value('#lgrid input[data-i="0"][data-k="units"]') == "21" and pg.input_value('#lgrid input[data-i="0"][data-k="gw"]') == "149265", "line 1: 21 coils, 149,265 kg")
    pg.wait_for_timeout(800)
    pg.screenshot(path=f"{SHOTS}/loose-tab-after-upload-v136.png", full_page=False, clip={"x": 0, "y": 0, "width": 1600, "height": 1100})
    check(not errs, "no page errors " + "; ".join(errs))
    b.close()
print("FAILS:", fails)
sys.exit(1 if fails else 0)
