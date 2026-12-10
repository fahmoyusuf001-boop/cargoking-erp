"""Headless walk-through of the UI + screenshots. Server must be running on BASE with a fresh data dir."""
import sys, os, glob
from playwright.sync_api import sync_playwright
BASE = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:8765"
OUT = os.environ.get("SHOTS", "/workspace/duty-calculator/ui-screenshots")
PL = glob.glob("/workspace/duty-calculator/samples/packing-lists/*MIF-011*")[0]
errors = []
with sync_playwright() as p:
    b = p.chromium.launch()
    pg = b.new_page(viewport={"width": 1600, "height": 1000})
    pg.on("pageerror", lambda e: errors.append(str(e)))
    pg.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    pg.goto(BASE); pg.wait_for_timeout(800)
    pg.screenshot(path=f"{OUT}/01-first-start-set-pin.png")
    pg.fill("#pin", "4321"); pg.fill("#initials", "AK"); pg.click("#loginBtn"); pg.wait_for_selector("#grid tbody tr[data-row]"); pg.wait_for_timeout(2500)
    pg.fill('[data-h="consignee"]', "MSINGIFULL"); pg.fill('[data-h="containers"]', "2X40"); pg.fill('[data-h="container_count"]', "2")
    pg.fill('[data-h="invoice"]', "MIF-011"); pg.fill('[data-h="bl"]', "MEDUXY123456"); pg.fill('[data-h="date"]', "20.11.26")
    pg.fill('[data-p="freight"]', "0")
    pg.screenshot(path=f"{OUT}/02-start-screen-network-address.png")
    pg.set_input_files("#plFile", PL); pg.wait_for_selector("#impPanel:not(.hidden)", timeout=30000); pg.wait_for_timeout(2500)
    pg.click("#fixBtn"); pg.wait_for_timeout(300)
    pg.screenshot(path=f"{OUT}/03-packing-list-imported-column-fix.png", full_page=True)
    pg.click("#fixBtn")
    # add a wrong line: glass cups under 9403
    pg.click("#addBtn"); pg.wait_for_timeout(200)
    n = pg.eval_on_selector_all("#grid tbody tr[data-row]", "r => r.length") - 1
    pg.fill(f'input[data-i="{n}"][data-k="desc"]', "GLASS CUPS")
    pg.fill(f'input[data-i="{n}"][data-k="hs"]', "94032000")
    pg.fill(f'input[data-i="{n}"][data-k="gw"]', "1200")
    pg.select_option(f'select[data-i="{n}"][data-k="fob_mode"]', "perkg"); pg.wait_for_timeout(300)
    pg.fill(f'input[data-i="{n}"][data-k="fob_rate"]', "0.9")
    pg.fill(f'input[data-i="{n}"][data-k="duty"]', "35"); pg.click("#note"); pg.wait_for_timeout(3500)
    pg.screenshot(path=f"{OUT}/04-grid-live-checks.png", full_page=True)
    pg.locator("#comments").scroll_into_view_if_needed()
    pg.screenshot(path=f"{OUT}/05-comments-box.png")
    # apply suggestion for glass cups
    btn = pg.locator("#comments .cm", has_text="GLASS CUPS").locator("button[data-apply]").first
    btn.click(); pg.wait_for_timeout(2500)
    # confirm the first remaining warn
    pg.once("dialog", lambda d: d.accept("AK"))
    c = pg.locator("#comments button[data-confirm]").first
    if c.count(): c.click(); pg.wait_for_timeout(2000)
    pg.fill("#note", "Checked against BL weights. OK to pay.")
    pg.locator("#comments").scroll_into_view_if_needed()
    pg.screenshot(path=f"{OUT}/06-after-apply-and-confirm.png")
    pg.once("dialog", lambda d: d.accept())
    pg.click("#exportBtn"); pg.wait_for_selector("#exportBody a", timeout=60000); pg.wait_for_timeout(500)
    pg.screenshot(path=f"{OUT}/07-export-done.png")
    print(pg.inner_text("#exportBody"))
    pg.click("#exportDlg [data-close]")
    ph = b.new_page(viewport={"width": 390, "height": 844}, is_mobile=True)
    ph.goto(BASE); ph.wait_for_timeout(800)
    ph.screenshot(path=f"{OUT}/08-phone-login.png")
    b.close()
print("JS errors:", errors)
