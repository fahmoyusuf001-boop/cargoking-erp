"""Browser test v1.2.2: 'current rate' check on a furniture line + Current rates screen (host edit) + screenshots."""
import os, sys
from playwright.sync_api import sync_playwright
BASE = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:8766"
PIN = os.environ.get("PIN", "1234")
SHOTS = os.environ.get("SHOTS", "/workspace/duty-calculator/ui-screenshots")
fails = []
def check(c, m):
    print(("PASS " if c else "FAIL ") + m)
    if not c: fails.append(m)
with sync_playwright() as p:
    try: b = p.chromium.launch(channel="chrome")
    except Exception: b = p.chromium.launch()
    pg = b.new_context(viewport={"width": 1600, "height": 1250}).new_page(); errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.on("dialog", lambda d: d.accept("QA") if d.type == "prompt" else d.accept())
    pg.goto(BASE); pg.wait_for_selector("#pin"); pg.fill("#pin", PIN); pg.fill("#initials", "QA"); pg.click("#loginBtn")
    pg.wait_for_selector("#grid tbody tr[data-row]", timeout=15000)
    check(pg.locator("header button", has_text="Current rates").count() == 1, "header has Current rates button")
    pg.evaluate("""() => { job.header.consignee = 'TEST FURNITURE'; job.params.fx = 129.5; job.params.freight = 3000;
      job.lines = [Object.assign(blankLine(), {desc: 'OFFICE DESK', hs: '94033000', qty: 50, gw: 2500, fob_mode: 'manual', fob: 6000, duty: 0.35}),
                   Object.assign(blankLine(), {desc: 'WARDROBE', hs: '94035000', qty: 20, gw: 1800, fob_mode: 'manual', fob: 4000, duty: 0.45, exc_rate: 0.30})];
      loadForm(); renderGrid(); scheduleCalc(0); }""")
    pg.wait_for_timeout(2500)
    com = pg.inner_text("#comments")
    check("Furniture 9403: current rate 45% ID + 30% excise (you entered 35%, no excise) — confirm" in com, "furniture current-rate check text")
    check(pg.evaluate("job.lines[0].duty") == 0.35 and pg.evaluate("job.lines[0].exc_rate") == 0, "user values unchanged (read-only check)")
    check("Use CET" not in com, "no 'Use CET' button for a line with a current rate")
    pg.evaluate("document.querySelector('#hsPop').classList.add('hidden'); window.scrollTo(0,0)")
    pg.screenshot(path=f"{SHOTS}/20-current-rate-check-furniture.png", full_page=True)
    pg.click("#curBtn"); pg.wait_for_selector("#curDlg:not(.hidden)"); pg.wait_for_timeout(600)
    n = pg.locator("#curTable tbody tr").count()
    check(n > 150, f"Current rates screen lists {n} entries")
    check(pg.locator("#curSave").is_visible(), "host can edit (Save visible)")
    pg.fill("#curFind", "9403"); pg.wait_for_timeout(300)
    vis = pg.locator("#curTable tbody tr:not(.hidden)").count()
    check(1 <= vis <= 4, f"find '9403' shows {vis} rows")
    pg.screenshot(path=f"{SHOTS}/19-current-rates-screen.png")
    pg.fill("#curFind", "")
    pg.click("#curAdd")
    row = pg.locator("#curTable tbody tr").first
    row.locator('[data-f="hs"]').fill("8504.40"); row.locator('[data-f="desc"]').fill("Inverters (test)")
    row.locator('[data-f="duty"]').fill("10"); row.locator('[data-f="source"]').fill("UI test")
    pg.click("#curSave"); pg.wait_for_timeout(800)
    check("Saved" in pg.inner_text("#curMsg"), "saved: " + pg.inner_text("#curMsg"))
    r = pg.evaluate("fetch('/api/hs/85044000').then(r => r.json())")
    check(r.get("current") and abs(r["current"]["duty"] - 0.10) < 1e-9, "new entry active for 8504.40")
    # remove the test row again
    pg.evaluate("""() => [...document.querySelectorAll('#curTable tbody tr')].find(tr => tr.querySelector('[data-f=desc]').value === 'Inverters (test)').querySelector('.curDel').click()""")
    pg.click("#curSave"); pg.wait_for_timeout(600)
    check(pg.evaluate("fetch('/api/hs/85044000').then(r => r.json())").get("current") is None, "test row deleted")
    # v1.2.4: saving from the screen keeps hidden fields (exclusions, CET condition) and the SQM check settings
    ents = pg.evaluate("fetch('/api/current_rates').then(r => r.json())")["entries"]
    t = next(e for e in ents if e["id"] == "tiles-6907-icms")
    check(t.get("sqm", {}).get("excise") == "USD 400" and not t.get("edited"), "tiles SQM check kept, entry not marked edited")
    check(any(e.get("exclude") for e in ents) and any(e.get("only_if_cet") is not None for e in ents), "exclude / only_if_cet kept after save")
    pg.fill("#curFind", "6907"); pg.wait_for_timeout(300)
    tr = pg.locator("#curTable tbody tr:not(.hidden)", has=pg.locator('[data-f="sqm_excise"][value="USD 400"]'))
    check(tr.count() == 1 and tr.locator('[data-f="sqm_on"]').is_checked(), "screen shows the tiles SQM check (USD 3 / USD 400)")
    pg.screenshot(path=f"{SHOTS}/21-current-rates-tiles-sqm.png")
    pg.click("#curDlg [data-close]")
    pg.evaluate("""() => { job.header.consignee = 'TEST TILES'; job.lines = [
        Object.assign(blankLine(), {desc: 'CERAMIC TILES', hs: '69072100', qty: 1500, gw: 24000, fob_mode: 'manual', fob: 9000, duty: 0.35, exc_rate: 0.05}),
        Object.assign(blankLine(), {desc: 'FLOAT GLASS', hs: '70052900', qty: 100, gw: 20000, fob_mode: 'manual', fob: 8000, duty: 0.25, exc_rate: 0.35})];
      loadForm(); renderGrid(); scheduleCalc(0); }""")
    pg.wait_for_timeout(2500)
    com = pg.inner_text("#comments")
    check("Tiles 6907: ID 35% or USD 3/sqm, excise 5% or USD 400/sqm (whichever higher), VAT 16% — confirm SQM quantity" in com, "tiles confirm-SQM check in the calculator")
    check("Glass 7005:" in com and "KES 500/sqm" in com, "glass confirm-SQM check in the calculator")
    check(pg.evaluate("job.lines[0].spec") == 0 and pg.evaluate("job.lines[0].exc_amt") == 0, "per-sqm rate not applied")
    pg.evaluate("window.scrollTo(0,0)")
    pg.screenshot(path=f"{SHOTS}/22-confirm-sqm-tiles-glass.png", full_page=True)
    check(not errs, "no page errors " + "; ".join(errs))
    b.close()
print("FAILS:", fails); sys.exit(1 if fails else 0)
