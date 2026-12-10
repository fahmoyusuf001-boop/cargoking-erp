"""Browser test v1.2.5: optional Excel-style formulas in number cells + SQM column + Save then New gives a clean page."""
import os, re, sys
from playwright.sync_api import sync_playwright
BASE = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:8766"
PIN = os.environ.get("PIN", "1234")
SHOTS = os.environ.get("SHOTS", "/workspace/duty-calculator/ui-screenshots")
fails = []
num = lambda s: float(re.sub(r"[^\d.\-]", "", s) or 0)
def check(c, m):
    print(("PASS " if c else "FAIL ") + m)
    if not c: fails.append(m)

with sync_playwright() as p:
    try: b = p.chromium.launch(channel="chrome")
    except Exception: b = p.chromium.launch()
    ctx = b.new_context(viewport={"width": 1700, "height": 1250}, accept_downloads=True)
    pg = ctx.new_page(); errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.on("dialog", lambda d: d.accept("QA") if d.type == "prompt" else d.accept())
    pg.goto(BASE); pg.wait_for_selector("#pin"); pg.fill("#pin", PIN); pg.fill("#initials", "QA"); pg.click("#loginBtn")
    pg.wait_for_selector("#grid tbody tr[data-row]", timeout=15000)
    cell = lambda k, i=0: f'#grid input[data-i="{i}"][data-k="{k}"]'
    def typ(sel, text):
        pg.click(sel); pg.keyboard.press("Control+A"); pg.keyboard.type(text); pg.keyboard.press("Tab"); pg.wait_for_timeout(200)
    def settle(): pg.wait_for_timeout(1600)

    # plain numbers keep working exactly as before
    pg.fill('[data-h="consignee"]', "FORMULA TEST"); typ('[data-p="fx"]', "129.8"); typ('[data-p="freight"]', "3000")
    typ(cell("desc"), "CERAMIC TILES"); typ(cell("hs"), "69072100"); typ(cell("qty"), "1200"); typ(cell("gw"), "21400")
    typ(cell("fob"), "5000"); settle()
    check(num(pg.inner_text("#cv_usd0")) == 8000, "plain FOB 5000 + freight 3000 -> CV 8,000 (unchanged behaviour)")
    check("fx" not in (pg.get_attribute(cell("fob"), "class") or "").split(), "plain number is not marked as formula")
    # AYG's case: =3.6*QTY in FOB
    typ(cell("fob"), "=3.6*QTY"); settle()
    check(pg.input_value(cell("fob")) == "4320", f"=3.6*QTY shows 4320 when not focused (got {pg.input_value(cell('fob'))})")
    check(num(pg.inner_text("#cv_usd0")) == 7320, "CV uses the computed FOB (4320 + 3000)")
    pg.click(cell("fob")); check(pg.input_value(cell("fob")) == "=3.6*QTY", "focused cell shows the formula"); pg.keyboard.press("Tab")
    check("fx" in pg.get_attribute(cell("fob"), "class"), "formula cell is marked (green corner)")
    # friendly names, %, SQM column, dependent recalculation
    typ(cell("sqm"), "=qty*1.44"); typ(cell("duty"), "=30+5"); typ(cell("exc_amt"), "=0*SQM"); settle()
    check(pg.input_value(cell("sqm")) == "1728", "SQM =qty*1.44 -> 1728 (case-insensitive)")
    check(pg.input_value(cell("duty")) == "35" and abs(pg.evaluate("job.lines[0].duty") - 0.35) < 1e-12, "Duty =30+5 -> 35%")
    com = pg.inner_text("#comments")
    check("confirm SQM quantity" in com and "SQM entered: 1,728.00" in com, "SQM feeds the tiles confirm-SQM check")
    typ(cell("qty"), "1000"); settle()
    check(pg.input_value(cell("fob")) == "3600" and pg.input_value(cell("sqm")) == "1440", "changing QTY recomputes FOB and SQM formulas")
    typ(cell("fob"), "=0.7*Gross Weight"); settle()
    check(pg.input_value(cell("fob")) == "14980", "=0.7*Gross Weight -> 14,980")
    typ('[data-p="freight"]', "=2*1500"); settle()
    check(pg.input_value('[data-p="freight"]') == "3000" and num(pg.inner_text("#freight0")) == 3000, "B7 freight =2*1500 -> 3000")
    # errors: red cell + check, never silently 0
    typ(cell("fob"), "=3.6*"); settle()
    check("fx-err" in pg.get_attribute(cell("fob"), "class") and pg.input_value(cell("fob")) == "=3.6*", "invalid formula: red cell showing the formula (not 0)")
    com = pg.inner_text("#comments")
    check("formula =3.6* cannot be calculated" in com and "incomplete" in com, "invalid formula: error check message")
    typ(cell("fob"), "=CV*1.1"); settle()
    check("circular reference" in pg.inner_text("#comments"), "cycle FOB -> CV -> FOB is reported")
    typ(cell("fob"), "=__import__('os')"); settle()
    check("is not allowed" in pg.inner_text("#comments"), "unsafe text is rejected by the safe evaluator")
    typ(cell("fob"), "=3.6*QTY"); settle()
    check("fx-err" not in pg.get_attribute(cell("fob"), "class") and "cannot be calculated" not in pg.inner_text("#comments"), "fixed formula clears the error")
    pg.evaluate("window.scrollTo(0,0)"); pg.screenshot(path=f"{SHOTS}/23-formulas.png", full_page=True)
    # formulas are saved with the job and survive a reload
    st = pg.evaluate("JSON.parse(localStorage.getItem('dutycalc.job'))")
    check(st["lines"][0]["_f"]["fob"] == "=3.6*QTY" and st["params_f"]["freight"] == "=2*1500", "formulas kept in the job")
    pg.reload(); pg.wait_for_selector("#grid tbody tr[data-row]"); settle()
    check(pg.get_attribute(cell("fob"), "data-formula") == "=3.6*QTY" and pg.input_value(cell("fob")) == "3600", "after reload: formula kept, value shown")
    # export: computed value in Excel, formula as a note
    pg.click("#saveBtn"); pg.wait_for_timeout(800)
    saved = pg.evaluate("job.id"); check(bool(saved), "Save works")
    r = pg.evaluate("fetch('/api/export', {method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({job})}).then(r => r.json())")
    check(bool(r.get("xlsx")), "export with formulas works")
    # Save, then New -> completely fresh
    pg.click("#newBtn"); pg.wait_for_timeout(1800)
    j = pg.evaluate("job")
    check(len(j["lines"]) == 1 and not j["lines"][0].get("desc") and not j["lines"][0].get("hs") and not j["lines"][0].get("_f"), "New: one empty line, no formulas")
    check(all(not v for k, v in j["lines"][0].items() if k not in ("fob_mode", "basis", "duty")), "New: no leftover typed numbers on the line")
    print("  header after New:", j.get("header"), j.get("id"), j.get("params_f"), j.get("header_f"))
    check(not j.get("params_f") and not j.get("header_f") and not j.get("id") and not any(v not in ("", None, 0) for v in j["header"].values()), "New: no job id, header empty, no parameter formulas")
    check(all(pg.input_value(f'[data-h="{h}"]') == "" for h in ("consignee", "bl", "containers", "container_count", "container_nos", "invoice", "date", "supplier", "idf_no")), "New: header fields cleared")
    check(pg.input_value('[data-p="freight"]') in ("0", ""), "New: freight not carried over")
    check(pg.locator(".fx, .fx-err").count() == 0 and pg.locator("#grid tbody tr[data-row]").count() == 1, "New: no formula cells, one row")
    check(pg.input_value(cell("fob")) in ("0", "") and pg.input_value(cell("qty")) in ("0", ""), "New: grid inputs empty")
    check("cannot be calculated" not in pg.inner_text("#comments") and "TILES" not in pg.inner_text("#comments"), "New: no leftover checks")
    check(pg.is_hidden("#idfOut") and pg.is_hidden("#ccOut"), "New: IDF and Cross Check panels cleared")
    pg.evaluate("window.scrollTo(0,0)"); pg.screenshot(path=f"{SHOTS}/24-new-after-save.png", full_page=True)
    # ---- v1.2.6: AYG's exact flows (real clicks and keys, fresh page after New)
    def fresh_line():
        for k, v in (("desc", "CERAMIC TILES"), ("hs", "69072100"), ("qty", "1200"), ("gw", "21400")):
            pg.click(cell(k)); pg.keyboard.type(v); pg.keyboard.press("Tab")
    fresh_line()
    check(pg.input_value(cell("qty")) == "1200", "clicking a blank 0 cell and typing replaces the 0 (1200, not 12000/01200)")
    pg.click(cell("fob")); pg.keyboard.type("=3.6*quantity"); pg.keyboard.press("Enter"); pg.wait_for_timeout(1500)
    check(pg.input_value(cell("fob")) == "4320", f"type =3.6*quantity + Enter -> FOB shows 4320 (got {pg.input_value(cell('fob'))})")
    check(pg.evaluate("document.activeElement.dataset.k") != "fob", "Enter moves focus on (like Excel)")
    pg.click(cell("qty")); pg.keyboard.press("Control+A"); pg.keyboard.type("=600*2"); pg.keyboard.press("Enter"); pg.wait_for_timeout(1500)
    check(pg.input_value(cell("qty")) == "1200" and pg.input_value(cell("fob")) == "4320", "Qty =600*2 + Enter -> 1200, FOB stays 4320")
    pg.click(cell("qty")); pg.keyboard.press("Control+A"); pg.keyboard.type("1200"); pg.keyboard.press("Enter")
    # point-and-click: =3.6* then click Qty
    pg.click(cell("fob")); pg.keyboard.press("Control+A"); pg.keyboard.type("=3.6*"); pg.click(cell("qty"))
    check(pg.input_value(cell("fob")) == "=3.6*QTY" and pg.evaluate("document.activeElement.dataset.k") == "fob", "click Qty while typing =3.6* inserts QTY and keeps focus in FOB")
    check(pg.locator("#grid td.fx-ref").count() == 1, "referenced cell is highlighted")
    pg.click(cell("gw")); check(pg.input_value(cell("fob")) == "=3.6*GW", "clicking another cell replaces the reference just inserted")
    pg.click(cell("qty")); pg.keyboard.press("Enter"); pg.wait_for_timeout(1500)
    check(pg.input_value(cell("fob")) == "4320" and pg.locator(".fx-ref").count() == 0, "Enter commits =3.6*QTY -> 4320, highlight cleared")
    pg.click(cell("qty")); pg.keyboard.press("Control+A"); pg.keyboard.type("1000"); pg.keyboard.press("Enter"); pg.wait_for_timeout(1500)
    check(pg.input_value(cell("fob")) == "3600", "changing Qty to 1000 -> FOB 3600")
    # plain click (no formula being typed) still just moves focus
    pg.click(cell("gw")); check(pg.evaluate("document.activeElement.dataset.k") == "gw", "normal click without a formula moves focus as before")
    pg.keyboard.press("Escape")
    # another line -> Excel-style D14
    pg.click("#addBtn"); pg.wait_for_timeout(300)
    pg.click(cell("qty", 1)); pg.keyboard.type("50"); pg.keyboard.press("Tab")
    pg.click(cell("gw", 1)); pg.keyboard.type("=2*"); pg.click(cell("qty", 0))
    check(pg.input_value(cell("gw", 1)) == "=2*D13", "clicking a cell on another line inserts D13")
    pg.keyboard.press("Enter"); pg.wait_for_timeout(1500)
    check(pg.input_value(cell("gw", 1)) == "2000", "=2*D13 -> 2000")
    pg.click(cell("cbm", 0)); pg.keyboard.press("Control+A"); pg.keyboard.type("=GW (kg)/1000"); pg.keyboard.press("Enter")
    pg.click(cell("sqm", 0)); pg.keyboard.type("=Vol (CBM)*2"); pg.keyboard.press("Enter"); pg.wait_for_timeout(1500)
    check(pg.input_value(cell("cbm", 0)) == "21.4" and pg.input_value(cell("sqm", 0)) == "42.8", "column headings as shown (GW (kg), Vol (CBM)) work")
    # Enter in a parameter box
    pg.click('[data-p="freight"]'); pg.keyboard.press("Control+A"); pg.keyboard.type("=1500*2"); pg.keyboard.press("Enter"); pg.wait_for_timeout(1500)
    check(pg.input_value('[data-p="freight"]') == "3000", "Enter commits a parameter formula (B7 =1500*2 -> 3000)")
    pg.evaluate("window.scrollTo(0,0)"); pg.screenshot(path=f"{SHOTS}/25-point-and-click.png", full_page=True)
    check(not errs, "no page errors " + "; ".join(errs))
    b.close()
print("FAILS:", fails); sys.exit(1 if fails else 0)
