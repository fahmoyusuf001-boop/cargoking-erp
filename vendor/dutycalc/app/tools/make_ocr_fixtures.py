"""Builds image / PDF versions of the loose-cargo packing-list fixtures for the OCR tests (v1.3.1):
Excel-like screenshots (Chromium), phone-photo-like versions (skew, perspective, blur, noise, uneven light, JPEG),
a text PDF and a scanned (image-only) PDF. Ground truth = the spreadsheet itself."""
import html, os, random, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from PIL import Image, ImageFilter, ImageEnhance
import numpy as np
from dutycalc.plimport import read_workbook

FIX = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "tests", "fixtures", "loose")
OUT = os.path.join(FIX, "ocr")
os.makedirs(OUT, exist_ok=True)


def cell(v):
    if v is None: return ""
    if isinstance(v, float) and v.is_integer(): v = int(v)
    return html.escape(str(v).replace("\n", " "))


def html_table(rows, title=""):
    trs = "".join("<tr>" + "".join(f"<td class='{'n' if isinstance(v, (int, float)) else 't'}'>{cell(v)}</td>" for v in r) + "</tr>" for r in rows)
    return f"""<html><head><meta charset='utf-8'><style>
    body{{margin:0;display:inline-block;background:#fff;font-family:Carlito,Calibri,'Noto Sans CJK SC','Noto Serif CJK SC',sans-serif;font-size:15px}}
    table{{border-collapse:collapse;margin:8px}} td{{border:1px solid #d4d4d4;padding:3px 6px;white-space:nowrap;max-width:330px;overflow:hidden}}
    td.n{{text-align:right}} h3{{margin:8px;font-size:17px}}</style></head><body>{title}<table>{trs}</table></body></html>"""


def screenshot(rows, path, title=""):
    from playwright.sync_api import sync_playwright
    with sync_playwright() as p:
        b = p.chromium.launch(); pg = b.new_page(viewport={"width": 1400, "height": 400}, device_scale_factor=1)
        pg.set_content(html_table(rows, title)); pg.locator("body").screenshot(path=path); b.close()


def photo(src, dst, seed=1, angle=4.0, blur=1.3, noise=9, quality=60):
    """Phone-photo look: slight perspective + rotation, soft focus, uneven light, sensor noise, JPEG q=60."""
    rnd = random.Random(seed)
    im = Image.open(src).convert("RGB")
    w, h = im.size
    pad = int(0.05 * max(w, h))
    paper = Image.new("RGB", (w + 2 * pad, h + 2 * pad), (246, 245, 240)); paper.paste(im, (pad, pad))
    desk = int(0.10 * max(paper.size))
    im = Image.new("RGB", (paper.width + 2 * desk, paper.height + 2 * desk), (96, 84, 70)); im.paste(paper, (desk, desk))
    W, H = im.size
    d = 0.06                                             # camera not square to the sheet: perspective
    quad = [(rnd.uniform(0, d) * W, rnd.uniform(0, d) * H), (rnd.uniform(0, d) * W, H - rnd.uniform(0, d) * H),
            (W - rnd.uniform(0, d) * W, H - rnd.uniform(0, d) * H), (W - rnd.uniform(0, d) * W, rnd.uniform(0, d) * H)]
    # QUAD maps that source quadrilateral onto the output rectangle -> inverse: content and paper distort together
    im = im.transform((W, H), Image.QUAD, [c for pt in quad for c in pt], Image.BICUBIC, fillcolor=(96, 84, 70))
    im = im.rotate(angle, resample=Image.BICUBIC, expand=True, fillcolor=(96, 84, 70))
    im = im.resize((int(im.width * 1.6), int(im.height * 1.6)), Image.BICUBIC).filter(ImageFilter.GaussianBlur(blur))
    a = np.asarray(im).astype(np.float32)
    yy, xx = np.mgrid[0:a.shape[0], 0:a.shape[1]]
    light = 0.80 + 0.25 * (xx / a.shape[1]) * (1 - 0.4 * yy / a.shape[0])          # darker left/bottom
    a = a * light[..., None] + np.random.default_rng(seed).normal(0, noise, a.shape)
    im = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))
    im = ImageEnhance.Contrast(im).enhance(0.85)
    im.save(dst, quality=quality)


def main():
    # synthetic list: the whole table as it appears in Excel
    g = read_workbook(os.path.join(FIX, "sample-loose-packing-list.xlsx"))[0][1]
    rows = [r for r in g[5:13]]
    screenshot(rows, os.path.join(OUT, "sample-screenshot.png"), "<h3>SAMPLE HEAVY EQUIPMENT CO., LTD. – PACKING LIST (B/L MEDU1234567)</h3>")
    # ELONG real list: the columns a phone screenshot shows (No., Chinese name, English description, HS, pieces, NW, GW, CBM, L, W, H)
    g = read_workbook(os.path.join(FIX, "ELONG-LOOSE-CARGO-HHD20261120.xls"))[0][1]
    keep = [0, 1, 2, 3, 7, 8, 9, 10, 11, 12, 13]
    rows = [[r[c] if c < len(r) else None for c in keep] for r in g[:27]]
    screenshot(rows, os.path.join(OUT, "elong-screenshot.png"))
    photo(os.path.join(OUT, "sample-screenshot.png"), os.path.join(OUT, "sample-photo.jpg"), seed=3, angle=4.0)
    photo(os.path.join(OUT, "elong-screenshot.png"), os.path.join(OUT, "elong-photo.jpg"), seed=5, angle=-3.0)
    photo(os.path.join(OUT, "client-crushers-packing-list.jpg"), os.path.join(OUT, "crushers-photo.jpg"), seed=7, angle=5.0)
    # held-out variants (different seed / angle / blur / noise / JPEG) – accuracy check only, not tuned on
    photo(os.path.join(OUT, "elong-screenshot.png"), os.path.join(OUT, "heldout-elong-photo2.jpg"), seed=11, angle=6.5, blur=1.6, noise=12, quality=50)
    photo(os.path.join(OUT, "sample-screenshot.png"), os.path.join(OUT, "heldout-sample-photo2.jpg"), seed=13, angle=-7.0, blur=1.8, noise=12, quality=45)
    photo(os.path.join(OUT, "client-crushers-packing-list.jpg"), os.path.join(OUT, "heldout-crushers-photo2.jpg"), seed=17, angle=-8.0, blur=1.7, noise=14, quality=45)
    # scanned (image-only) PDF and a text PDF of the synthetic list
    Image.open(os.path.join(OUT, "sample-photo.jpg")).convert("RGB").save(os.path.join(OUT, "sample-scanned.pdf"), resolution=150)
    from playwright.sync_api import sync_playwright
    g = read_workbook(os.path.join(FIX, "sample-loose-packing-list.xlsx"))[0][1]
    with sync_playwright() as p:
        b = p.chromium.launch(); pg = b.new_page()
        pg.set_content(html_table(g[5:13], "<h3>PACKING LIST – SAMPLE HEAVY EQUIPMENT CO., LTD.</h3>"))
        pg.pdf(path=os.path.join(OUT, "sample-text.pdf"), format="A4", landscape=True); b.close()
    print("fixtures in", OUT)


if __name__ == "__main__":
    main()
