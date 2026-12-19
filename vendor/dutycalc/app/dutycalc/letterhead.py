"""Official Cargoking Express letterhead (v1.3.2) on every PDF the program makes – offline, vector (no blurry images).

The letterhead (assets/cargoking-letterhead.pdf, Adobe Illustrator, 216.8 × 303.6 mm = A4 + 3.3 mm bleed) is placed under each A4
portrait page, bleed trimmed. Measured on the artwork: the header (logo, contacts) ends 103 pt below the A4 top and the footer
(office addresses) starts 67 pt above the A4 bottom – page content must stay in BODY.

* under(pdf)  – for pages already laid out for the body area (loose-cargo quotation): letterhead goes underneath.
* fit(pdf)    – for any other PDF (duty sheet from Excel / LibreOffice / built-in, cross-check report, often landscape): each page's
                printed area is cut out and scaled into the body of a portrait letterhead page (never enlarged, never over the
                header/footer)."""
import os

A4W, A4H = 595.276, 841.89
LH_FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "assets", "cargoking-letterhead.pdf")
HEADER_PT = 103.5           # letterhead header height on the A4 page (measured 112.8 pt on the artwork − 9.4 pt bleed)
FOOTER_PT = 67.0            # letterhead footer height (artwork 76.9 − 9.4)
GAP = 14                    # breathing space between letterhead and content
BODY = {"left": 34, "right": A4W - 34, "top": A4H - HEADER_PT - GAP, "bottom": FOOTER_PT + GAP}
# ReportLab margins for content made for the body area
MARGINS = dict(leftMargin=BODY["left"], rightMargin=A4W - BODY["right"], topMargin=HEADER_PT + GAP, bottomMargin=FOOTER_PT + GAP)


def available():
    return os.path.exists(LH_FILE)


def _lh_page():
    from pypdf import PdfReader
    p = PdfReader(LH_FILE).pages[0]
    return p, float(p.mediabox.width), float(p.mediabox.height)


def _blank_with_letterhead(writer):
    from pypdf import Transformation
    lh, w, h = _lh_page()
    page = writer.add_blank_page(A4W, A4H)
    page.merge_transformed_page(lh, Transformation().translate(-(w - A4W) / 2, -(h - A4H) / 2))
    return page


def under(pdf_path):
    """Put the letterhead under every page of an A4 portrait PDF whose content already keeps to BODY."""
    from pypdf import PdfReader, PdfWriter
    if not available():
        return False
    src = PdfReader(pdf_path)
    w = PdfWriter()
    for p in src.pages:
        page = _blank_with_letterhead(w)
        page.merge_page(p)
    _save(w, src, pdf_path)
    return True


def _ink_box(pdf_path, n, page):
    """Printed area of page n in PDF points (x0, y0, x1, y1), from a quick render; None when the page is blank."""
    import pypdfium2 as pdfium
    doc = pdfium.PdfDocument(pdf_path)
    pg = doc[n]
    scale = 1.5
    img = pg.render(scale=scale).to_pil().convert("L")
    W, H = img.size
    px = img.load()
    rows = [y for y in range(H) if any(px[x, y] < 245 for x in range(0, W, 2))]
    if not rows:
        return None
    y0, y1 = rows[0], rows[-1]
    cols = [x for x in range(W) if any(px[x, y] < 245 for y in range(y0, y1 + 1, 2))]
    x0, x1 = cols[0], cols[-1]
    pw, ph = pg.get_size()
    m = 3
    return (max(0, x0 / scale - m), max(0, ph - (y1 + 1) / scale - m), min(pw, (x1 + 1) / scale + m), min(ph, ph - y0 / scale + m))


def fit(pdf_path):
    """Each page's printed area scaled (at most 100 %) into the body of a letterhead page, centred, top-aligned."""
    from pypdf import PdfReader, PdfWriter, Transformation
    from pypdf.generic import ContentStream, FloatObject, NameObject
    if not available():
        return False
    src = PdfReader(pdf_path)
    scratch = PdfWriter(clone_from=src)          # pages attached to a writer can have their content edited (pypdf ≥ 7)
    w = PdfWriter()
    bw, bh = BODY["right"] - BODY["left"], BODY["top"] - BODY["bottom"]
    for n, p in enumerate(scratch.pages):
        page = _blank_with_letterhead(w)
        box = _ink_box(pdf_path, n, p)
        if not box:
            continue
        ox, oy = float(p.mediabox.left), float(p.mediabox.bottom)
        x0, y0, x1, y1 = box[0] + ox, box[1] + oy, box[2] + ox, box[3] + oy
        cw, ch = x1 - x0, y1 - y0
        s = min(1.0, bw / cw, bh / ch)
        tx = BODY["left"] + (bw - cw * s) / 2
        ty = BODY["top"] - ch * s
        # clip to the printed area so nothing outside it (white boxes, page frames) can reach the header / footer
        cs = ContentStream(p.get_contents(), scratch)
        cs.operations.insert(0, ([], b"n"))
        cs.operations.insert(0, ([], b"W"))
        cs.operations.insert(0, ([FloatObject(x0), FloatObject(y0), FloatObject(cw), FloatObject(ch)], b"re"))
        cs.operations.insert(0, ([], b"q"))
        cs.operations.append(([], b"Q"))
        p.replace_contents(cs)
        page.merge_transformed_page(p, Transformation().translate(-x0, -y0).scale(s).translate(tx, ty))
    _save(w, src, pdf_path)
    return True


def _save(w, src, path):
    try:
        if src.metadata:
            w.add_metadata({k: v for k, v in src.metadata.items() if isinstance(v, str)})
    except Exception:  # noqa
        pass
    try:                                         # the letterhead is shared once, not copied per page
        w.compress_identical_objects(remove_duplicates=True, remove_orphans=True)
    except TypeError:
        try:
            w.compress_identical_objects(remove_identicals=True, remove_orphans=True)
        except Exception:  # noqa
            pass
    except Exception:  # noqa
        pass
    tmp = path + ".lh.tmp"
    with open(tmp, "wb") as f:
        w.write(f)
    os.replace(tmp, path)
