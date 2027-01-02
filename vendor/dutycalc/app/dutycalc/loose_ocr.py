"""Packing list from an image or PDF (v1.3.1) – fully offline.
Images (JPG/PNG/phone photos/screenshots) and scanned PDF pages are read with RapidOCR (PP-OCR models on onnxruntime, bundled);
text PDFs are read with pypdfium2 (exact text + positions). The word boxes are turned into a table grid (rows by height,
columns from the header row) that the normal packing-list reader then parses. Each cell keeps its OCR confidence so the screen
can highlight cells that need checking."""
import math, os, re, statistics, threading

_engine = None
_lock = threading.Lock()
NUMERIC = re.compile(r"^[\s\d.,:;()\-+xX×*/%]*\d[\s\d.,:;()\-+xX×*/%a-zA-Z]{0,6}$")


class OcrUnavailable(RuntimeError):
    pass


def add_ocr_path():
    """The Windows portable build keeps the picture reader (numpy, OpenCV, onnxruntime) in python\\Lib\\ocr-packages, outside the
    normal path, so the main program never loads it; only the picture-reading worker adds it."""
    import sys
    d = os.path.join(os.path.dirname(sys.executable), "Lib", "ocr-packages")
    if os.path.isdir(d) and d not in sys.path:
        sys.path.insert(0, d)


def engine():
    global _engine
    with _lock:
        if _engine is None:
            add_ocr_path()
            try:
                from rapidocr_onnxruntime import RapidOCR
            except Exception as e:  # noqa
                raise OcrUnavailable(f"the image reader (OCR) is not installed in this copy ({e}). Update to v1.3.1 or later.")
            _engine = RapidOCR()
        return _engine


def _is_num(t):
    return bool(NUMERIC.match(t or "")) and sum(ch.isdigit() for ch in t) >= 1 and sum(ch.isalpha() for ch in t) <= 3


# ------------------------------------------------------------------ OCR
def _prep(img):
    """RGB, EXIF-rotated, scaled so that text is ~30-45 px high (small screenshots up, big photos down)."""
    from PIL import ImageOps
    img = ImageOps.exif_transpose(img).convert("RGB")
    w, h = img.size
    long_side = max(w, h)
    target = 2200 if long_side < 1400 else min(long_side, 2600)
    s = max(0.5, min(2.5, target / long_side))
    if abs(s - 1) > 0.05:
        from PIL import Image
        img = img.resize((int(w * s), int(h * s)), Image.LANCZOS)
    return img


def _unwarp(img):
    """Phone photo of a sheet: find the paper (largest 4-corner shape) and flatten it (perspective correction).
    Returns (image, True) when a sheet was found, else (image, False)."""
    try:
        import cv2
        import numpy as np
    except Exception:  # noqa
        return img, False
    a = np.asarray(img)
    H, W = a.shape[:2]
    k = 900.0 / max(H, W)
    small = cv2.resize(a, (int(W * k), int(H * k)), interpolation=cv2.INTER_AREA) if k < 1 else a.copy()
    k = min(k, 1.0)
    g = cv2.GaussianBlur(cv2.cvtColor(small, cv2.COLOR_RGB2GRAY), (5, 5), 0)
    best = None
    for edges in (cv2.Canny(g, 40, 120), cv2.threshold(g, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)[1]):
        edges = cv2.dilate(edges, np.ones((3, 3), np.uint8), iterations=2)
        cnts, _ = cv2.findContours(edges, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        for c in sorted(cnts, key=cv2.contourArea, reverse=True)[:5]:
            area = cv2.contourArea(c) / (small.shape[0] * small.shape[1])
            if not 0.2 < area < 0.97:
                continue
            ap = cv2.approxPolyDP(c, 0.02 * cv2.arcLength(c, True), True)
            if len(ap) == 4 and cv2.isContourConvex(ap):
                if best is None or area > best[0]:
                    best = (area, ap.reshape(4, 2).astype(np.float32) / k)
                break
    if best is None:
        return img, False
    q = best[1]
    sm, df = q.sum(1), np.diff(q, axis=1).ravel()
    tl, br, tr, bl = q[np.argmin(sm)], q[np.argmax(sm)], q[np.argmin(df)], q[np.argmax(df)]
    w = int(max(np.linalg.norm(tr - tl), np.linalg.norm(br - bl)))
    h = int(max(np.linalg.norm(bl - tl), np.linalg.norm(br - tr)))
    if w < 200 or h < 100:
        return img, False
    M = cv2.getPerspectiveTransform(np.float32([tl, tr, br, bl]), np.float32([[0, 0], [w, 0], [w, h], [0, h]]))
    out = cv2.warpPerspective(a, M, (w, h), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)
    from PIL import Image
    return Image.fromarray(out), True


def _run(img):
    import numpy as np
    arr = np.array(img)[:, :, ::-1].copy()
    res, _ = engine()(arr, use_cls=False)
    toks = []
    for box, text, conf in res or []:
        xs, ys = [p[0] for p in box], [p[1] for p in box]
        ang = math.degrees(math.atan2(box[1][1] - box[0][1], box[1][0] - box[0][0])) if box[1][0] != box[0][0] else 0.0
        toks.append({"text": str(text).strip(), "x0": min(xs), "x1": max(xs), "y0": min(ys), "y1": max(ys), "conf": float(conf),
                     "angle": ang, "w": math.dist(box[0], box[1])})
    return [t for t in toks if t["text"]]


def ocr_image(img, flatten=False):
    """Return (tokens, info). Rescales so letters are ~36 px high (spaces between words survive), then straightens a
    skewed photo (angle from the text boxes)."""
    from PIL import Image
    img = _prep(img)
    flat = False
    if flatten:
        img, flat = _unwarp(img)
        if not flat:
            return [], {"flattened": False, "img": img, "rotated": 0.0}
        img = _prep(img)
    toks = _run(img)
    if len(toks) >= 3:
        hm = statistics.median(t["y1"] - t["y0"] for t in toks)
        s = 36.0 / max(hm, 1)
        if (s > 1.3 or s < 0.6) and img.width * img.height * s * s < 14e6:
            img2 = img.resize((int(img.width * s), int(img.height * s)), Image.LANCZOS)
            toks2 = _run(img2)
            if len(toks2) >= len(toks) * 0.8:
                img, toks = img2, toks2
    info = {"rotated": 0.0, "flattened": flat, "engine": "RapidOCR (PP-OCRv3, offline)"}
    long_boxes = [t["angle"] for t in toks if t["w"] > 60]
    if len(long_boxes) >= 3:
        ang = statistics.median(long_boxes)
        if 0.6 < abs(ang) < 30:
            img2 = img.rotate(ang, resample=Image.BICUBIC, expand=True, fillcolor=(255, 255, 255))
            toks2 = _run(img2)
            if len(toks2) >= len(toks) * 0.8:
                toks, info["rotated"], img = toks2, round(ang, 1), img2
    info["img"] = img
    return toks, info


def preview_image(path, max_side=1600):
    """The uploaded picture (or page 1 of a PDF) as a small RGB image for the screen."""
    from PIL import Image, ImageOps
    if path.lower().endswith(".pdf"):
        import pypdfium2 as pdfium
        img = pdfium.PdfDocument(path)[0].render(scale=1.6).to_pil()
    else:
        img = ImageOps.exif_transpose(Image.open(path))
    img = img.convert("RGB")
    img.thumbnail((max_side, max_side))
    return img


# ------------------------------------------------------------------ PDF
def pdf_has_text(path, max_pages=10):
    """True when every page carries real text (no picture reader needed) – checked without numpy / OCR."""
    import pypdfium2 as pdfium
    pdf = pdfium.PdfDocument(path)
    n = min(len(pdf), max_pages)
    return n > 0 and all(len((pdf[i].get_textpage().get_text_range() or "").strip()) >= 25 for i in range(n))


def pdf_pages(path, max_pages=10):
    """Yield (kind, tokens, image) per page: kind 'text' (exact, image None) or 'ocr' (scanned page, OCR'd)."""
    import pypdfium2 as pdfium
    pdf = pdfium.PdfDocument(path)
    for n in range(min(len(pdf), max_pages)):
        page = pdf[n]
        tp = page.get_textpage()
        nchar = tp.count_chars()
        W, H = page.get_size()
        words, cur = [], None
        for i in range(nchar):
            ch = tp.get_text_range(i, 1)
            try:
                l, b, r, t = tp.get_charbox(i)
            except Exception:  # noqa
                continue
            if not ch.strip():
                if cur: words.append(cur); cur = None
                continue
            hgt = max(1.0, t - b, (cur["y1"] - cur["y0"]) if cur else 0)
            # same word: small gap and same baseline (dots / commas have tiny boxes on the baseline)
            if cur and (l - cur["x1"] > hgt * 0.3 or abs((H - b) - cur["y1"]) > hgt * 0.45):
                words.append(cur); cur = None
            if cur is None:
                cur = {"text": ch, "x0": l, "x1": r, "y0": H - t, "y1": H - b, "conf": 1.0}
            else:
                cur["text"] += ch; cur["x1"] = max(cur["x1"], r); cur["y0"] = min(cur["y0"], H - t); cur["y1"] = max(cur["y1"], H - b)
        if cur: words.append(cur)
        if sum(len(w["text"]) for w in words) >= 25:
            # glue words of one phrase ("Gross", "Weight") – gap smaller than a character
            yield "text", _glue(words), None
        else:
            toks, info = ocr_image(page.render(scale=2.2).to_pil())
            yield "ocr", toks, info["img"]


def _glue(words):
    words = sorted(words, key=lambda w: (round(w["y0"] / 3), w["x0"]))
    out = []
    for w in words:
        if out:
            p = out[-1]
            h = max(1.0, w["y1"] - w["y0"])
            if abs(p["y0"] - w["y0"]) < h * 0.5 and 0 <= w["x0"] - p["x1"] < h * 0.6 and not (_is_num(p["text"]) and _is_num(w["text"])):
                p["text"] += " " + w["text"]; p["x1"] = w["x1"]; p["y1"] = max(p["y1"], w["y1"]); continue
        out.append(dict(w))
    return out


# ------------------------------------------------------------------ word boxes -> table grid
def _read_cell(img, box, h):
    """Second look at an empty number cell: single digits ("1", "6") are often missed by the text finder.
    Returns (text, conf) or None. Recovered values always get a low confidence so the screen highlights them."""
    import numpy as np
    from PIL import Image, ImageOps
    x0, y0, x1, y1 = [int(round(v)) for v in box]
    x0, y0 = max(0, x0), max(0, y0); x1, y1 = min(img.width, x1), min(img.height, y1)
    if x1 - x0 < 4 or y1 - y0 < 4:
        return None
    g = np.asarray(img.crop((x0, y0, x1, y1)).convert("L")).astype(np.int16)
    bg = int(np.median(g))
    ink = g < bg - 70
    # drop table rules (rows / columns that are mostly dark)
    ink[ink.mean(axis=1) > 0.6, :] = False
    ink[:, ink.mean(axis=0) > 0.6] = False
    ys, xs = np.where(ink)
    if len(ys) < max(6, 0.02 * h * h):
        return None
    # keep the main blob (ignore specks at the cell edge)
    yc, xc = np.median(ys), np.median(xs)
    keep = (abs(ys - yc) < h * 0.9) & (abs(xs - xc) < h * 3)
    ys, xs = ys[keep], xs[keep]
    if len(ys) < 6:
        return None
    bh, bw = ys.max() - ys.min() + 1, xs.max() - xs.min() + 1
    if bh < h * 0.35:
        return None                                  # a dash or dot, not a number
    ch, cw = ink.shape
    if bh > ch * 0.92 or ys.min() <= 1 and ys.max() >= ch - 2:
        return None                                  # runs from top to bottom: a table rule, not a digit
    if bw <= bh * 0.42 and (xs.min() < h * 0.25 or xs.max() > cw - h * 0.25) and cw > h * 1.2:
        return None                                  # a thin stroke hugging the cell edge: the column rule
    p = int(bh * 0.35) + 2
    c = img.crop((x0 + xs.min() - p, y0 + ys.min() - p, x0 + xs.max() + 1 + p, y0 + ys.max() + 1 + p)).convert("RGB")
    c = c.resize((max(8, int(c.width * 48 / c.height)), 48), Image.BICUBIC)
    try:
        (txt, sc), = engine().text_recognizer([np.asarray(c)[:, :, ::-1].copy()])[0]
    except Exception:  # noqa
        txt, sc = "", 0.0
    import unicodedata
    txt = unicodedata.normalize("NFKC", str(txt)).strip().lstrip("¥$").strip()
    if txt and _is_num(txt) and float(sc) >= 0.3:
        return txt, min(float(sc), 0.45)
    if bw <= bh * 0.42:                                # one narrow upright stroke = "1"
        return "1", 0.4
    return None


def tokens_to_grid(toks, score_fn, img=None):
    """Rows by vertical position, columns from the header row. Returns (grid, conf_grid, header_row_index)."""
    if not toks:
        return [], [], None
    hs = [t["y1"] - t["y0"] for t in toks]
    h = statistics.median(hs) or 10
    for t in toks:
        t["yc"] = (t["y0"] + t["y1"]) / 2; t["xc"] = (t["x0"] + t["x1"]) / 2
    rows = []
    for t in sorted(toks, key=lambda t: t["yc"]):
        if rows and abs(t["yc"] - rows[-1]["yc"]) < h * 0.55:
            r = rows[-1]; r["toks"].append(t); r["yc"] = sum(x["yc"] for x in r["toks"]) / len(r["toks"])
        else:
            rows.append({"yc": t["yc"], "toks": [t]})
    for r in rows:
        r["toks"].sort(key=lambda t: t["x0"])
        r["num"] = sum(1 for t in r["toks"] if _is_num(t["text"]))

    # header row = the row naming the most packing-list fields (before most of the numbers)
    best, hi = 0, None
    for i, r in enumerate(rows[:25]):
        fields = {}
        for t in r["toks"]:
            for f, s in score_fn(t["text"]).items():
                fields[f] = max(fields.get(f, 0), s)
        key = {k for k in fields if k in ("gw", "nw", "cbm", "l", "w", "h", "dims", "units", "desc")}
        sc = sum(fields.values()) if len(key) >= 2 and r["num"] <= len(r["toks"]) // 2 else 0
        if sc > best:
            best, hi = sc, i
    if hi is None:
        return [], [], None
    band = [hi]
    for j in (hi - 1, hi + 1, hi + 2):                  # 2-3 line titles ("Gross" / "Weight (kg)")
        if 0 <= j < len(rows) and rows[j]["num"] == 0 and abs(rows[j]["yc"] - rows[hi]["yc"]) < h * 2.6:
            spans = [sum(1 for u in rows[hi]["toks"] if _overlap(t, u, 0.5)) for t in rows[j]["toks"]]
            if any(spans) and max(spans) <= 1:     # a title line over the whole table is not part of the column titles
                band.append(j)
    band.sort()
    cols = []
    for j in band:
        for t in _split_titles(rows[j]["toks"], score_fn):
            c = next((c for c in cols if _overlap(t, c, 0.3)), None)
            if c:
                c["text"] += " " + t["text"]; c["x0"] = min(c["x0"], t["x0"]); c["x1"] = max(c["x1"], t["x1"])
            else:
                cols.append({"text": t["text"], "x0": t["x0"], "x1": t["x1"]})
    cols.sort(key=lambda c: c["x0"])
    # a title that is only a unit, e.g. "(KGS)" next to "计划重量 (毛重)", belongs to the title on its left
    k = 1
    while k < len(cols):
        if re.fullmatch(r"\s*[(（][^)）]{1,8}[)）]\s*", cols[k]["text"]) and cols[k]["x0"] - cols[k - 1]["x1"] < h * 1.5:
            cols[k - 1]["text"] += " " + cols[k]["text"]; cols[k - 1]["x1"] = cols[k]["x1"]; del cols[k]
        else:
            k += 1
    data = rows[band[-1] + 1:]
    gap = h * 0.25
    # an unlabelled first column (descriptions with no title, e.g. "items1 cone crusher")
    if any(t["xc"] < cols[0]["x0"] - gap for r in data for t in r["toks"]):
        cols.insert(0, {"text": "", "x0": min(t["x0"] for r in data for t in r["toks"]), "x1": cols[0]["x0"] - gap})
    bounds = [cols[i + 1]["x0"] - gap for i in range(len(cols) - 1)]

    def col_of(x):
        for i, b in enumerate(bounds):
            if x < b:
                return i
        return len(cols) - 1

    grid, conf = [[c["text"] for c in cols]], [[1.0] * len(cols)]
    # number columns (by their title) get a second look at empty cells
    NUMF = ("no", "units", "gw", "nw", "cbm", "l", "w", "h")
    numcol = []
    for c in cols:
        sc = score_fn(c["text"]) if c["text"] else {}
        numcol.append(bool(sc) and max(sc, key=sc.get) in NUMF)
    for r in data:
        cells, cc = [""] * len(cols), [1.0] * len(cols)
        for t in r["toks"]:
            parts = [(t["text"], t["xc"])]
            a, b = col_of(t["x0"] + h * 0.2), col_of(t["x1"] - h * 0.2)
            sp = t["text"].split()
            if b > a and len(sp) == b - a + 1 and all(_is_num(p) for p in sp):   # one box over several number columns
                parts = [(p, t["x0"] + (t["x1"] - t["x0"]) * (k + 0.5) / len(sp)) for k, p in enumerate(sp)]
            elif b > a and len(sp) >= 2 and _is_num(sp[-1]) and not _is_num(sp[-2]):
                # text cut off at the cell edge glued to the next cell's number ("…Membrar 8477800000")
                cut = t["x0"] + (t["x1"] - t["x0"]) * (len(t["text"]) - len(sp[-1])) / max(1, len(t["text"]))
                parts = [(" ".join(sp[:-1]), (t["x0"] + cut) / 2), (sp[-1], (cut + t["x1"]) / 2)]
            for txt, x in parts:
                k = col_of(x)
                cells[k] = (cells[k] + " " + txt).strip() if cells[k] else txt
                cc[k] = min(cc[k], t["conf"])
        if img is not None and any(cells):
            y0 = min(t["y0"] for t in r["toks"]); y1 = max(t["y1"] for t in r["toks"])
            for k in range(len(cols)):
                if cells[k] or not numcol[k]:
                    continue
                left = bounds[k - 1] if k else cols[0]["x0"] - h
                right = bounds[k] if k < len(bounds) else min(img.width, cols[k]["x1"] + h * 6)
                got = _read_cell(img, (left + h * 0.15, y0 - h * 0.1, right - h * 0.05, y1 + h * 0.1), h)
                if got:
                    cells[k], cc[k] = got
        grid.append(cells); conf.append(cc)
    return grid, conf, 0


SPLIT_AT = re.compile(r"(?<=[)）])(?=\S)|(?=[/|](?=[A-Z\u4e00-\u9fff]))|(?<=\.)(?=[A-Z\u4e00-\u9fff])|\s+|(?<=[a-z\)])(?=[A-Z][a-z]*[\(（])|"
                      r"(?<=[\u4e00-\u9fff])(?=[\u4e00-\u9fff])")


def _split_titles(toks, score_fn):
    """Column titles that the text finder glued together ("Measurement(CBM)L(cm)", "No.Description") are cut where
    each part names a different field; the box is shared out by character count."""
    out = []
    for t in toks:
        txt = t["text"]
        cuts = [0] + [m.start() for m in SPLIT_AT.finditer(txt) if 0 < m.start() < len(txt)] + [len(txt)]
        cuts = sorted(set(cuts))
        pieces = [txt[a:b] for a, b in zip(cuts, cuts[1:])]
        if len(pieces) < 2:
            out.append(t); continue
        # best cut into parts that each name a different field (all parts must name one)
        m = len(pieces)
        best = {0: (0, [])}
        for i in range(1, m + 1):
            for j in range(i):
                if j not in best:
                    continue
                seg = "".join(pieces[j:i])
                f = score_fn(seg.strip(" /|\\"))       # a table rule read as "/" or "|" between two titles
                if not f or not re.search(r"[A-Za-z\u4e00-\u9fff]", re.sub(r"[(（][^)）]*[)）]?", "", seg)):   # "(kg)" alone is not a title
                    continue
                key = max(f, key=f.get)
                if best[j][1] and best[j][1][-1][1] == key:
                    continue                           # two parts naming the same field = one title
                cand = (best[j][0] + 1, best[j][1] + [(seg, key)])
                if i not in best or cand[0] > best[i][0]:
                    best[i] = cand
        groups = best.get(m, (0, []))[1]
        if len(groups) < 2 or len({k for _, k in groups}) < len(groups):
            out.append(t); continue
        n = len(txt); x = t["x0"]; pos = 0
        for g, _ in groups:
            a, b = pos, pos + len(g); pos = b
            x0 = t["x0"] + (t["x1"] - t["x0"]) * a / n; x1 = t["x0"] + (t["x1"] - t["x0"]) * b / n
            if g.strip(" /|\\"):
                out.append(dict(t, text=g.strip(" /|\\"), x0=x0, x1=x1, xc=(x0 + x1) / 2))
    return out


def _overlap(a, b, frac=0.2):
    inter = min(a["x1"], b["x1"]) - max(a["x0"], b["x0"])
    return inter > frac * min(a["x1"] - a["x0"], b["x1"] - b["x0"])
