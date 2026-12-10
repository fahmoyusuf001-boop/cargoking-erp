"""Browser check: AYG's HONGHUI file imports with no Fix columns (fresh Chrome profile)."""
import sys
from playwright.sync_api import sync_playwright
BASE = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:8766"
F = "/workspace/duty-calculator/app/tests/fixtures/HONGHUI-QHHQ031-ayg.xlsx"
with sync_playwright() as p:
    try: b = p.chromium.launch(channel="chrome")
    except Exception: b = p.chromium.launch()
    pg = b.new_page(viewport={"width": 1600, "height": 1000}); errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto(BASE); pg.fill("#pin", "1234"); pg.click("#loginBtn"); pg.wait_for_selector("#grid tbody tr[data-row]")
    pg.set_input_files("#plFile", F); pg.wait_for_selector("#impPanel:not(.hidden)"); pg.wait_for_timeout(2000)
    st = pg.inner_text("#impStatus"); n = pg.evaluate("job.lines.length")
    print(st); print("version", pg.inner_text(".brand small"))
    ok = n == 6 and "51,012.00" in pg.inner_text("#t_gw") and "28,685.00" in pg.inner_text("#t_fob") and not errs
    pg.screenshot(path="/workspace/duty-calculator/ui-screenshots/10-honghui-ayg-imported.png", full_page=True)
    print("PASS" if ok else "FAIL", n, pg.inner_text("#t_gw"), pg.inner_text("#t_fob"), errs)
    b.close(); sys.exit(0 if ok else 1)
