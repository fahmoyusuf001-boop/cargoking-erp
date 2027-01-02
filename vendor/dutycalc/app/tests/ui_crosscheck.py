"""Browser test for v1.1.0: container/freight check + Cross-check screen (read-only). Saves screenshots."""
import os, re, sys
from playwright.sync_api import sync_playwright
BASE = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:8766"
PIN = os.environ.get("PIN", "1234")
SHOTS = os.environ.get("SHOTS", "/workspace/duty-calculator/ui-screenshots")
FX = os.path.join(os.path.dirname(os.path.abspath(__file__)), "fixtures", "crosscheck")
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
    check(pg.inner_text(".brand") != "", "app loaded")
    # --- container field + freight check
    pg.fill('[data-h="consignee"]', "TEST")
    pg.click('[data-h="containers"]'); pg.keyboard.type("2x40"); pg.keyboard.press("Tab")
    pg.click('[data-p="freight"]'); pg.keyboard.press("Control+A"); pg.keyboard.type("3,000"); pg.keyboard.press("Tab")
    pg.click('#grid [data-k="desc"]'); pg.keyboard.type("STEEL PIPE"); pg.keyboard.press("Tab")
    pg.fill('#grid [data-k="gw"]', "1000"); pg.fill('#grid [data-k="fob"]', "1500"); pg.keyboard.press("Tab")
    pg.wait_for_timeout(1800)
    check(pg.input_value('[data-h="container_count"]') == "2", "No. of containers auto-filled to 2 from 2x40 (D47)")
    check("expected freight USD 6,000" in pg.inner_text("#cntHint"), "hint shows expected freight USD 6,000")
    com = pg.inner_text("#comments")
    check("Freight USD 3,000 entered but 2x40 expects USD 6,000" in com, "freight mismatch check shown")
    check(pg.input_value('[data-p="freight"]').replace(",", "") in ("3000", "3000.0"), "B7 not changed automatically")
    pg.evaluate("document.querySelector('#hsPop').classList.add('hidden')"); pg.mouse.click(5, 5)
    pg.evaluate("window.scrollTo(0, 0)")
    pg.screenshot(path=f"{SHOTS}/11-container-freight-check.png", full_page=False)
    btn = pg.locator("#comments .cm", has_text="expects USD 6,000").locator("[data-confirm]")
    btn.click(); pg.wait_for_timeout(1500)
    check("CONFIRMED OK by QA" in pg.locator("#comments .cm", has_text="expects USD 6,000").inner_text(), "Keep mine (confirm) with initials works")
    # 5x40 -> 15,000 hint, count follows
    pg.fill('[data-h="containers"]', "5x40"); pg.keyboard.press("Tab"); pg.wait_for_timeout(1200)
    check(pg.input_value('[data-h="container_count"]') == "5" and "USD 15,000" in pg.inner_text("#cntHint"), "5x40 -> 5 containers, USD 15,000")
    pg.fill('[data-h="containers"]', "1x20+1x40"); pg.keyboard.press("Tab"); pg.wait_for_timeout(1200)
    check("USD 5,000" in pg.inner_text("#cntHint"), "1x20+1x40 -> USD 5,000")
    # --- cross-check MIF-010 PDF
    pg.set_input_files("#ccFile", os.path.join(FX, "MIF-010 1X40FT.pdf"))
    pg.wait_for_selector("#ccOut:not(.hidden)", timeout=30000)
    v = pg.inner_text("#ccVerdict")
    check("4 differences" in v and "-72,426.93" in v, "MIF-010 verdict shows differences and grand total gap")
    check("Excise does not follow" in pg.inner_text("#ccLines"), "MIF-010 reason shown")
    check(pg.locator("#ccSection button", has_text="Apply").count() == 0 and pg.locator("#ccSection [data-apply]").count() == 0,
          "no Apply buttons in cross-check")
    pg.locator("#ccSection").scroll_into_view_if_needed()
    pg.evaluate("document.querySelector('#ccSection').scrollIntoView()")
    pg.screenshot(path=f"{SHOTS}/12-crosscheck-MIF-010-differences.png", full_page=False)
    pg.locator("#ccSection").screenshot(path=f"{SHOTS}/13-crosscheck-MIF-010-full.png")
    with pg.expect_download() as d:
        pg.click("#ccPdf")
    check(d.value.suggested_filename.endswith(".pdf"), "report PDF downloads: " + d.value.suggested_filename)
    with pg.expect_download() as d:
        pg.click("#ccXlsx")
    check(d.value.suggested_filename.endswith(".xlsx"), "report Excel downloads: " + d.value.suggested_filename)
    # --- BOLESI all match
    pg.set_input_files("#ccFile", os.path.join(FX, "BOLESI 1X40FT.pdf"))
    pg.wait_for_function("document.querySelector('#ccStatus').textContent.includes('Checked BOLESI')", timeout=30000)
    check("ALL MATCH" in pg.inner_text("#ccVerdict"), "BOLESI verdict ALL MATCH")
    pg.locator("#ccSection").screenshot(path=f"{SHOTS}/14-crosscheck-BOLESI-all-match.png")
    # --- explicit copy into workings, exactly as uploaded
    pg.click("#ccCopy"); pg.wait_for_timeout(2000)
    check(abs(pg.evaluate("last.res.totals.total") - 905581.15) < 0.01, "Copy into workings exactly as uploaded reproduces 905,581.15")
    check(not errs, "no page errors " + "; ".join(errs))
    b.close()
print("FAILED:" if fails else "ALL PASSED", fails)
sys.exit(1 if fails else 0)
