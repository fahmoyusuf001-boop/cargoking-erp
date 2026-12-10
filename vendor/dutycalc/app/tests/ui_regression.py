"""Browser regression test (real Chrome if installed, else Chromium), fresh profile each run.
Bug 29 Nov 2026: edits to B7 freight and Duty % did not recalculate after a packing-list import."""
import glob, os, re, sys, tempfile, zipfile
from playwright.sync_api import sync_playwright
BASE = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:8766"
PIN = os.environ.get("PIN", "1234")
PL = glob.glob("/workspace/duty-calculator/samples/packing-lists/*SENSIKI*")[0]
num = lambda s: float(re.sub(r"[^\d.\-]", "", s) or 0)
fails = []
def check(cond, msg):
    print(("PASS " if cond else "FAIL ") + msg)
    if not cond: fails.append(msg)

def type_into(pg, sel, text, key="Tab"):
    pg.click(sel); pg.keyboard.press("Control+A"); pg.keyboard.type(text)
    if key: pg.keyboard.press(key)

with sync_playwright() as p:
    for channel in ("chrome", None):
        try:
            b = p.chromium.launch(channel=channel) if channel else p.chromium.launch()
        except Exception as e:
            print("skip", channel, e); continue
        name = channel or "chromium"
        ctx = b.new_context(viewport={"width": 1600, "height": 1000}, accept_downloads=True)
        pg = ctx.new_page(); errs = []
        pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.goto(BASE); pg.wait_for_selector("#pin")
        pg.fill("#pin", PIN); pg.fill("#initials", "QA"); pg.click("#loginBtn")
        try:
            pg.wait_for_selector("#grid tbody tr[data-row]", timeout=15000)
        except Exception:
            print("login state:", pg.inner_text("#loginErr"), pg.inner_text("#loginMsg"), pg.is_visible("#login")); raise
        pg.set_input_files("#plFile", PL); pg.wait_for_selector("#impPanel:not(.hidden)"); pg.wait_for_timeout(1500)
        n = pg.evaluate("job.lines.length")
        check(pg.evaluate("job.lines[0].fob_mode") == "invoice", f"[{name}] imported lines use FOB source 'Invoice'")
        # (1) freight typed AFTER import, with a thousands comma, leaving with Tab
        type_into(pg, '[data-p="freight"]', "3,000"); pg.wait_for_timeout(1500)
        shares = [num(pg.inner_text(f"#freight{i}")) for i in range(n)]
        gws = pg.evaluate("job.lines.map(l => +l.gw)")
        check(abs(sum(shares) - 3000) < 0.05, f"[{name}] freight shares sum to 3,000 (got {sum(shares):,.2f})")
        check(all(abs(s - g / sum(gws) * 3000) < 0.006 for s, g in zip(shares, gws)), f"[{name}] each share = GW / total GW x 3,000")
        cv0 = num(pg.inner_text("#cv_usd0")); fob0 = pg.evaluate("job.lines[0].fob")
        check(abs(cv0 - (fob0 + shares[0])) < 0.011, f"[{name}] CV USD = FOB + freight share on line 1")
        # (2) duty 0 -> 35 typed (field has a 0/10/25/35/45 list), no Tab: must update while typing
        tot_before = num(pg.inner_text("#t_total"))
        check(num(pg.inner_text("#adval0")) == 0, f"[{name}] line 1 ad valorem starts at 0 (duty 0%)")
        pg.click('input[data-i="0"][data-k="duty"]'); pg.keyboard.press("Control+A"); pg.keyboard.type("35"); pg.wait_for_timeout(1500)
        cvk = num(pg.inner_text("#cv_kes0")); adv = num(pg.inner_text("#adval0"))
        check(abs(adv - 0.35 * cvk) < 0.011, f"[{name}] duty 0->35: ad valorem {adv:,.2f} = 35% x CV KES {cvk:,.2f}")
        check(num(pg.inner_text("#duty_kes0")) >= adv - 0.01 and adv > 0, f"[{name}] import duty KES updated")
        tot_after = num(pg.inner_text("#t_total"))
        check(tot_after > tot_before, f"[{name}] grand total went up ({tot_before:,.2f} -> {tot_after:,.2f})")
        summ = pg.inner_text("#summary")
        check(f"{tot_after:,.2f}" in summ, f"[{name}] payment summary GRAND TOTAL matches totals row")
        # (3) FX change on Enter recalculates every line
        type_into(pg, '[data-p="fx"]', "130", key="Enter"); pg.wait_for_timeout(1500)
        check(abs(num(pg.inner_text("#cv_kes0")) - num(pg.inner_text("#cv_usd0")) * 130) <= 0.66, f"[{name}] FX 130 + Enter recalculates CV KES")
        # (4) GW edit + blur recalculates freight shares
        type_into(pg, 'input[data-i="1"][data-k="gw"]', "9999"); pg.wait_for_timeout(1500)
        shares = [num(pg.inner_text(f"#freight{i}")) for i in range(n)]
        check(abs(sum(shares) - 3000) < 0.05, f"[{name}] after GW edit shares still sum to 3,000")
        # (5) export carries the edits into the Excel
        pg.once("dialog", lambda d: d.accept())
        pg.click("#exportBtn"); pg.wait_for_selector("#exportBody a", timeout=90000)
        with pg.expect_download() as dl:
            pg.click("#exportBody a >> nth=0")
        x = os.path.join(tempfile.mkdtemp(), "out.xlsx"); dl.value.save_as(x)
        from openpyxl import load_workbook
        ws = load_workbook(x)["Duty Calculator"]
        check(ws["B7"].value == 3000 and ws["B6"].value == 130 and abs(ws["L13"].value - 0.35) < 1e-9 and ws["E14"].value == 9999,
              f"[{name}] exported Excel has B7=3000, B6=130, L13=35%, E14=9999")
        xml = zipfile.ZipFile(x).read("xl/worksheets/sheet1.xml").decode()
        z = float(re.search(r'<c r="Z38"[^>]*><f>[^<]*</f><v>([^<]+)</v>', xml).group(1))
        check(abs(z - num(pg.inner_text("#t_total"))) < 0.01, f"[{name}] exported Z38 {z:,.2f} = on-screen total")
        check(not errs, f"[{name}] no JavaScript errors {errs}")
        b.close()
print("FAILED:" if fails else "ALL PASSED", fails)
sys.exit(1 if fails else 0)
