"""Duty Calculator web server. One PC (the host) runs it; every PC/phone on the same network opens
http://<host-ip>:<port>. Works fully offline on one PC (http://localhost:<port>)."""
import datetime, hashlib, json, os, re, secrets, socket, sys, threading, time, uuid
from flask import Flask, jsonify, request, session, send_from_directory, abort
from werkzeug.utils import secure_filename
from . import __version__, hscheck
from .engine import calc, num, fob_of, DEFAULT_PARAMS
from .memory import Store, cet, cet_line, rates_meta
from .checks import run_checks, suggest_code
from .plimport import import_packing_list
from .template import fill_template, TEMPLATE
from .pdfout import make_pdf
from .naming import file_stem
from .containers import rates_of

HERE = os.path.dirname(os.path.abspath(__file__))
STATIC = os.path.join(HERE, "static")


def _money(value):
    return f"{float(value):,.2f}"


def pdf_import_checks(parsed):
    checks = []
    text = parsed.get("text") or ""
    if len(re.findall(r"[A-Za-z]", text)) < 20:
        return ["This PDF looks like a scanned image, with little or no selectable text. Upload the Excel file or a PDF whose text can be selected."]
    items = parsed.get("items") or []
    if not items:
        checks.append("No goods table or line items were found. Check that this is a packing list or invoice, then upload it again.")
    missing = parsed.get("missing_columns") or []
    if missing and items:
        checks.append("These columns were missing or unclear: " + ", ".join(missing) + ". Check Description and FOB on each line.")
    skipped = parsed.get("skipped") or []
    if skipped:
        shown = "; ".join(skipped[:3])
        checks.append(f"{len(skipped)} goods row(s) were skipped because the description or amount could not be read"
                      + (f": {shown}" if shown else "") + ". Check those rows on the file.")
    bad = [item.get("desc") or "(no description)" for item in items
           if not (item.get("desc") or "").strip() or (item.get("amount") or 0) <= 0]
    if bad:
        checks.append("Some imported lines have a missing description or a zero FOB: " + "; ".join(bad[:3]) + ".")
    line_sum = sum(float(item.get("amount") or 0) for item in items)
    printed = parsed.get("total_fob")
    if printed is None and parsed.get("total_cfr") is not None and parsed.get("freight") is not None:
        printed = float(parsed["total_cfr"]) - float(parsed["freight"])
    if items and printed is not None and abs(line_sum - float(printed)) > 0.05:
        diff = abs(line_sum - float(printed))
        checks.append(f"Line FOB values add up to USD {_money(line_sum)}, but the document total is USD {_money(printed)} "
                      f"(difference USD {_money(diff)}). A line may be missing or a column may have been misread.")
    return checks


def excel_import_checks(chosen, lines):
    checks = []
    if not chosen or not chosen.get("ok"):
        return ["No goods table was found in the first rows. Check the column titles, or use Fix columns."]
    has = chosen.get("has") or {}
    missing = []
    if not has.get("desc"):
        missing.append("Description")
    if not has.get("amount"):
        missing.append("FOB / Amount")
    if missing:
        checks.append("These columns were missing or unclear: " + ", ".join(missing) + ". Check Description and FOB, or use Fix columns.")
    if not lines:
        checks.append("No goods rows were imported. Check the packing list and upload it again.")
    unparsed = chosen.get("unparsed") or []
    if unparsed:
        checks.append(f"{len(unparsed)} goods row(s) were skipped because the description or amount could not be read: "
                      + "; ".join(unparsed[:3]) + ". Check those rows on the file.")
    packing_weights = any(num(line.get("gw")) > 0 or num(line.get("cbm")) > 0 for line in lines)
    bad = [line.get("desc") or "(no description)" for line in lines if not (line.get("desc") or "").strip() or (num(line.get("fob")) <= 0 and not packing_weights)]
    if bad:
        checks.append("Some imported lines have a missing description or a zero FOB: " + "; ".join(bad[:3]) + ".")
    printed = chosen.get("printed_fob")
    line_sum = sum(num(line.get("fob")) for line in lines)
    if lines and printed is not None and abs(line_sum - float(printed)) > 0.05:
        diff = abs(line_sum - float(printed))
        checks.append(f"Line FOB values add up to USD {_money(line_sum)}, but the sheet total is USD {_money(printed)} "
                      f"(difference USD {_money(diff)}). A line may be missing or a column may have been misread.")
    return checks


def lan_ips():
    ips = set()
    for target in ("8.8.8.8", "192.168.1.1", "10.255.255.255"):
        try:
            s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
            s.settimeout(0.2)
            s.connect((target, 80))
            ips.add(s.getsockname()[0])
            s.close()
        except Exception:
            pass
    try:
        for info in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET):
            ips.add(info[4][0])
    except Exception:
        pass
    good = [ip for ip in ips if not ip.startswith(("127.", "169.254.", "0."))]
    # private ranges first
    good.sort(key=lambda ip: (not ip.startswith(("192.168.", "10.", "172.")), ip))
    return good


def _hash_pin(pin, salt):
    return hashlib.pbkdf2_hmac("sha256", pin.encode(), salt.encode(), 120000).hex()


def create_app(data_dir, port=8765):
    store = Store(data_dir)
    os.makedirs(os.path.join(data_dir, "uploads"), exist_ok=True)
    online_cache = os.path.join(data_dir, "online_hs_cache.json")
    if not store.settings.get("secret"):
        store.save_settings(secret=secrets.token_hex(32))
    app = Flask(__name__, static_folder=None)
    app.secret_key = store.settings["secret"]
    app.config.update(MAX_CONTENT_LENGTH=40 * 1024 * 1024, SESSION_COOKIE_SAMESITE="Lax",
                      PERMANENT_SESSION_LIFETIME=datetime.timedelta(days=14))
    state = {"online": None, "checked": 0}

    def is_local():
        return request.remote_addr in ("127.0.0.1", "::1", "localhost")

    def rates_editable():
        # The ERP proxy always connects from this machine, so the host-PC check
        # would let every Customs Desk user edit Kenya rates. The proxy sends
        # X-Duty-Admin only for an Admin or Super Admin.
        if trusted():
            return request.headers.get("X-Duty-Admin") == "1"
        return is_local()

    def trusted():
        token = os.environ.get("DUTYCALC_INTERNAL_TOKEN", "")
        return bool(token) and request.headers.get("X-Duty-Token") == token

    def authed():
        if trusted():
            return True
        if not store.settings.get("pin_hash"):
            return False
        return session.get("ok") == store.settings.get("pin_hash")[:16]

    @app.before_request
    def guard():
        if trusted():
            session["user"] = (request.headers.get("X-Duty-User") or "ERP")[:24]
            session["ok"] = "trusted"
            return None
        p = request.path
        if p in ("/", "/loose") or p.startswith("/static/") or p in ("/api/status", "/api/login", "/api/setup"):
            return None
        if not authed():
            return jsonify(error="login required"), 401

    def _probe():
        try:
            hscheck._online_state["checked"] = 0
            state["online"] = hscheck.online_available()
        finally:
            state["checked"] = time.time()
            state["probing"] = False

    def online():
        """Never blocks a request: the internet probe runs in the background every 30 s."""
        if time.time() - state["checked"] > 30 and not state.get("probing"):
            state["probing"] = True
            threading.Thread(target=_probe, daemon=True).start()
        return state["online"]

    def asset_version():
        h = hashlib.sha1(__version__.encode())
        for fn in ("app.js", "style.css"):
            try:
                h.update(open(os.path.join(STATIC, fn), "rb").read())
            except OSError:
                pass
        return h.hexdigest()[:10]

    @app.route("/")
    def index():
        html = open(os.path.join(STATIC, "index.html"), encoding="utf-8").read().replace("__V__", asset_version())
        r = app.response_class(html, mimetype="text/html")
        r.headers["Cache-Control"] = "no-store, max-age=0"
        return r

    @app.route("/loose")
    def loose_page():
        h = hashlib.sha1(__version__.encode())
        for fn in ("loose.js", "style.css", "loose.css"):
            try:
                h.update(open(os.path.join(STATIC, fn), "rb").read())
            except OSError:
                pass
        html = open(os.path.join(STATIC, "loose.html"), encoding="utf-8").read().replace("__V__", h.hexdigest()[:10]).replace("__VERSION__", __version__)
        r = app.response_class(html, mimetype="text/html")
        r.headers["Cache-Control"] = "no-store, max-age=0"
        return r

    @app.route("/static/<path:f>")
    def static_files(f):
        r = send_from_directory(STATIC, f, max_age=0)
        # versioned URLs (?v=hash) change whenever the files change; still revalidate every time
        r.headers["Cache-Control"] = "no-cache, max-age=0, must-revalidate"
        return r

    @app.get("/api/status")
    def status():
        ips = lan_ips()
        return jsonify(version=__version__, authed=authed(), needs_setup=not store.settings.get("pin_hash"),
                       is_host=is_local(), port=port, lan_urls=[f"http://{ip}:{port}" for ip in ips],
                       local_url=f"http://localhost:{port}", online=online() if authed() else None,
                       data_dir=data_dir if authed() else None, user=session.get("user"),
                       rates_updated=rates_meta().get("rates_updated"), rates_hs=rates_meta().get("hs_codes"))

    @app.post("/api/setup")
    def setup():
        if store.settings.get("pin_hash"):
            return jsonify(error="PIN already set"), 400
        if not is_local():
            return jsonify(error="Set the PIN on the host PC first (open http://localhost:%d there)." % port), 403
        pin = str((request.json or {}).get("pin", "")).strip()
        if len(pin) < 4:
            return jsonify(error="PIN must be at least 4 characters"), 400
        salt = secrets.token_hex(8)
        store.save_settings(pin_salt=salt, pin_hash=_hash_pin(pin, salt))
        session.permanent = True
        session["ok"] = store.settings["pin_hash"][:16]
        return jsonify(ok=True)

    fails = {}

    @app.post("/api/login")
    def login():
        ip = request.remote_addr
        f = fails.get(ip, [0, 0])
        if f[0] >= 5 and time.time() - f[1] < 60:
            return jsonify(error="Too many wrong PINs. Wait 1 minute."), 429
        body = request.json or {}
        pin = str(body.get("pin", "")).strip()
        if store.settings.get("pin_hash") and _hash_pin(pin, store.settings["pin_salt"]) == store.settings["pin_hash"]:
            fails.pop(ip, None)
            session.permanent = True
            session["ok"] = store.settings["pin_hash"][:16]
            session["user"] = str(body.get("initials", ""))[:8].upper()
            return jsonify(ok=True)
        fails[ip] = [f[0] + 1, time.time()]
        return jsonify(error="Wrong PIN"), 403

    @app.post("/api/logout")
    def logout():
        session.clear()
        return jsonify(ok=True)

    @app.post("/api/change_pin")
    def change_pin():
        body = request.json or {}
        if _hash_pin(str(body.get("old", "")), store.settings["pin_salt"]) != store.settings["pin_hash"]:
            return jsonify(error="Old PIN is wrong"), 403
        new = str(body.get("new", "")).strip()
        if len(new) < 4:
            return jsonify(error="PIN must be at least 4 characters"), 400
        salt = secrets.token_hex(8)
        store.save_settings(pin_salt=salt, pin_hash=_hash_pin(new, salt))
        session["ok"] = store.settings["pin_hash"][:16]
        return jsonify(ok=True)

    @app.get("/api/netinfo")
    def netinfo():
        state["checked"] = 0 if request.args.get("recheck") else state["checked"]
        return jsonify(lan_urls=[f"http://{ip}:{port}" for ip in lan_ips()], online=online(), port=port)

    def freight_missing(job):
        """AYG (30 Nov 2026): freight must always be specified before any duty calculation. Blank B7 (no formula) blocks;
        0 typed counts as specified."""
        p = job.get("params") or {}
        if (job.get("params_f") or {}).get("freight"):
            return False
        raw = p.get("freight")
        return raw is None or str(raw).strip() == "" or num(raw) == 0

    @app.get("/api/defaults")
    def defaults():
        # a new calculation starts clean: standard rates, no freight; only the last exchange rate is offered again
        p = dict(DEFAULT_PARAMS)
        p["freight"] = ""                          # blank: staff must type it (0 counts)
        fx = (store.settings.get("last_params") or {}).get("fx")
        try:
            if fx and float(fx) > 0:
                p["fx"] = float(fx)
        except (TypeError, ValueError):
            pass
        return jsonify(params=p, freight_rates=rates_of(store.settings))

    def hs_info(hs):
        hs = re.sub(r"\D", "", str(hs or ""))
        cur = store.current(hs) if len(hs) == 8 else None
        if cur:
            from .current import rate_text
            cur = {k: v for k, v in cur.items() if k != "entries"}
            cur["text"] = rate_text(cur)
        out = {"hs": hs, "cet": cet_line(hs) if len(hs) == 8 else None, "current": cur,
               "memory": store.summary(hs) if len(hs) == 8 else None,
               "heading": hscheck.heading_text(hs[:4]) if len(hs) >= 4 else None}
        return out

    @app.post("/api/calc")
    def api_calc():
        body = request.json or {}
        from .formula import resolve_job, formula_checks
        fr_missing = freight_missing(body.get("job", {}))
        job, resolved, ferr = resolve_job(body.get("job", {}))
        res = calc(job.get("params", {}), job.get("lines", []))
        use_online = body.get("online", True) and online()
        comments = formula_checks(job, ferr) + run_checks(job, store, bool(use_online), online_cache)
        resolved["errors"] = ferr
        info = [hs_info(l.get("hs")) for l in job.get("lines", [])]
        from .checks import suggest_hs
        suggestions = []
        for line in job.get("lines", []):
            hs_now = re.sub(r"\D", "", str(line.get("hs") or ""))
            if not hs_now and (line.get("desc") or "").strip():
                suggestions.append(suggest_hs(line.get("desc"), store))
            else:
                suggestions.append(None)
        return jsonify(res=res, comments=comments, hs=info, online=bool(use_online), freight_rates=rates_of(store.settings),
                       resolved=resolved, freight_missing=fr_missing, suggestions=suggestions)

    @app.get("/api/hs/<code>")
    def api_hs(code):
        i = hs_info(code)
        if online() and len(i["hs"]) >= 4:
            i["online_heading"] = hscheck.online_heading(i["hs"][:4], online_cache)
        return jsonify(i)

    def _cur_rate(r):
        c = store.current(r["hs"])
        if c and c.get("has_duty"):
            from .current import rate_text
            r["rate"], r["src"] = rate_text(dict(c, vat=None)), "current rate"
        return r

    @app.get("/api/current_rates")
    def current_rates_get():
        return jsonify(entries=store.cur.entries, version=store.cur.doc.get("version"), path=store.cur.path,
                       can_edit=rates_editable(), deleted=store.cur.doc.get("deleted", []))

    @app.post("/api/current_rates")
    def current_rates_post():
        if not rates_editable():
            return jsonify(error="Current rates can only be changed on the host PC (open http://localhost:%d there)." % port), 403
        b = request.json or {}
        ents = b.get("entries")
        if not isinstance(ents, list):
            return jsonify(error="entries list missing"), 400
        store.cur.replace_all(ents)
        return jsonify(ok=True, entries=store.cur.entries)

    @app.get("/api/hs_search")
    def hs_search():
        q = (request.args.get("q") or "").strip().lower()
        if len(q) < 2:
            return jsonify(results=[])
        out = []
        if q.isdigit():
            for c, e in cet().items():
                if c.startswith(q):
                    out.append(_cur_rate({"hs": c, "desc": f"{e.get('h','')[:60]} — {e.get('d','')[:50]}", "rate": e.get("r", ""), "src": "CET"}))
                if len(out) >= 25:
                    break
        else:
            words = re.findall(r"[a-z0-9]{3,}", q)
            seen = set()
            for hs, e in store.mem.items():
                for o in e.get("obs", []):
                    if all(w in o.get("desc", "").lower() for w in words) and hs not in seen:
                        seen.add(hs)
                        s = store.summary(hs)
                        out.append(_cur_rate({"hs": hs, "desc": o["desc"][:80], "rate": f"{s['duty']*100:g}%" + (f" + {s['spec']:g}/t" if s['spec'] else ""),
                                    "src": f"past sheets ×{s['n']}"}))
            for c, e in cet().items():
                txt = (e.get("h", "") + " " + e.get("d", "")).lower()
                if all(w in txt for w in words) and c not in seen:
                    out.append(_cur_rate({"hs": c, "desc": f"{e.get('h','')[:60]} — {e.get('d','')[:50]}", "rate": e.get("r", ""), "src": "CET"}))
                if len(out) >= 30:
                    break
        return jsonify(results=out[:30])

    def to_line(it):
        """Packing-list item -> calculator line with rate suggestions from memory/CET."""
        raw = re.sub(r"\D", "", str(it.get("hs") or ""))
        hs = raw
        if len(raw) > 8:
            hs = raw[:8] if raw[:8] in cet() else ""
            if not hs and len(raw) >= 6:
                hit = store.find_by_desc(it.get("desc") or "", raw[:6]) or suggest_code(it.get("desc") or "", raw[:4], store)
                hs = hit if hit and hit.startswith(raw[:6]) else next((c for c in sorted(cet()) if c.startswith(raw[:6])), raw[:8])
        suggested = False
        reason = ""
        if not hs and it.get("desc"):
            from .checks import suggest_hs
            sug = suggest_hs(it.get("desc"), store)
            if sug.get("confident"):
                hs = sug["hs"]
                suggested = True
                reason = sug.get("reason") or ""
        m = store.summary(hs) if len(hs) == 8 else None
        ce = cet_line(hs) if len(hs) == 8 else None
        cur = store.current(hs) if len(hs) == 8 else None
        amount = num(it.get("amount"))
        line = {"desc": (it.get("desc") or it.get("desc_cn") or "").strip(), "desc_cn": it.get("desc_cn") or "",
                "hs": hs, "hs_supplier": raw, "qty": num(it.get("qty")) or num(it.get("pkgs")) or 0,
                "gw": num(it.get("gw")), "cbm": num(it.get("cbm")),
                "invoice_fob": amount, "fob_mode": "invoice" if amount else "perkg", "fob": amount,
                "fob_rate": (m or {}).get("last_usd_per_kg") or 0,
                "duty": m["duty"] if m else (ce["pct"] if ce and ce["pct"] is not None else 0.25),
                "spec": m["spec"] if m else ((ce or {}).get("spec") or 0),
                "exc_rate": m["exc_rate"] if m else 0, "exc_amt": m["exc_amt"] if m else 0,
                "basis": m["basis"] if m else "kg", "eip": 0,
                "rate_source": "past sheets" if m else ("EAC CET" if ce else "default"),
                "hs_suggested": suggested, "hs_reason": reason}
        # current rates win over the CET 2022 book and over past-sheet rates
        if cur and cur.get("has_duty"):
            line["duty"], line["spec"], line["rate_source"] = cur["duty"], cur.get("spec") or 0, "current rate"
        if cur and cur.get("has_exc"):
            line["exc_rate"], line["exc_amt"], line["basis"] = cur.get("exc_rate") or 0, cur.get("exc_amt") or 0, cur.get("basis") or "kg"
            line["rate_source"] = "current rate"
        if it.get("currency") and it.get("currency") != "USD":
            line["currency"] = it.get("currency")
            line["note"] = f"Invoice amount is in {it.get('currency')} – confirm the conversion rate before using it as USD FOB."
        return line

    def idf_response(path, orig):
        from .idf import parse_idf
        d = parse_idf(path)
        if not d:
            return None
        lines = []
        for it in d["items"]:
            ln = to_line({"desc": it["desc"], "hs": it["hs"], "qty": it["qty"], "gw": it["net"], "amount": it["fob"]})
            ln.update(idf_item=it["no"], origin=it["origin"], unit=it["unit"], net_mass=it["net"])
            if it.get("note"):
                ln["note"] = it["note"]
            lines.append(ln)
        from .hscheck import description_warning
        warnings = []
        for i, it in enumerate(d["items"]):
            note = description_warning(it.get("desc"), it.get("hs"))
            it["hs_warning"] = note or ""
            if note:
                warnings.append({"line": it.get("no") or i + 1, "desc": it.get("desc") or "", "hs": it.get("hs") or "", "msg": note})
        verdict = ("IDF items read, with HS description warning" + ("s" if len(warnings) > 1 else "") + " to confirm"
                   if warnings else "IDF items read. No HS description warnings.")
        return {"kind": "idf", "file": orig, "idf": d["header"], "items": d["items"], "lines": lines, "totals": d["totals"],
                "unreadable": d["unreadable"], "notes": d["notes"], "sum_checks": d["sum_checks"],
                "hs_warnings": warnings, "headline": verdict, "headline_level": "warn" if warnings else "ok"}

    @app.post("/api/idf")
    def api_idf():
        f = request.files.get("file")
        if not f or not f.filename.lower().endswith(".pdf"):
            return jsonify(error="Choose the IDF (Import Declaration Form) PDF"), 400
        path = os.path.join(data_dir, "uploads", time.strftime("%Y%m%d-%H%M%S-") + "idf.pdf")
        f.save(path)
        try:
            r = idf_response(path, f.filename)
            if r:
                json.dump(r, open(os.path.join(data_dir, "idf-last.json"), "w", encoding="utf-8"), ensure_ascii=False, default=str)
        except Exception as e:
            return jsonify(error=f"Could not read this PDF: {e}"), 400
        if not r:
            return jsonify(error="This PDF is not a KRA Import Declaration Form (IDF, Form C.61 A). "
                                 "Finished duty sheets go to Cross Check ACD."), 400
        return jsonify(r)

    @app.post("/api/import")
    def api_import():
        f = request.files.get("file")
        sheet = request.form.get("sheet") or None
        override = json.loads(request.form["override"]) if request.form.get("override") else None
        saved = request.form.get("saved")
        if f:
            name = time.strftime("%Y%m%d-%H%M%S-") + (secure_filename(f.filename) or "upload.xlsx")
            # keep original extension even when the name is non-ASCII
            ext = os.path.splitext(f.filename)[1].lower()
            if not name.lower().endswith(ext):
                name += ext
            path = os.path.join(data_dir, "uploads", name)
            f.save(path)
        elif saved:
            path = os.path.join(data_dir, "uploads", os.path.basename(saved))
        else:
            return jsonify(error="no file"), 400
        if path.lower().endswith(".pdf"):     # auto-detect an IDF uploaded as the packing list
            try:
                r = idf_response(path, f.filename if f else os.path.basename(path))
            except Exception as e:
                return jsonify(error=f"Could not read this PDF: {e}"), 400
            if r:
                return jsonify(r)
            from .pdfdocs import parse_pdf_document
            parsed = parse_pdf_document(path)
            if parsed["kind"] == "duty_sheet":
                return jsonify(error="This PDF is a finished duty sheet. Finished duty sheets go to Cross Check ACD."), 400
            checks = pdf_import_checks(parsed)
            if not parsed["items"]:
                return jsonify(saved=os.path.basename(path), file=f.filename if f else os.path.basename(path),
                               sheets=[{"name": "PDF", "n_items": 0}], notes=[], freight=None,
                               totals={"gw": 0, "cbm": 0, "amount": 0}, containers=[], lines=[],
                               import_checks=checks,
                               chosen={"name": "PDF", "ok": False, "warnings": [], "n_items": 0})
            lines = []
            for item in parsed["items"]:
                line = to_line({"desc": item.get("desc"), "hs": item.get("hs"), "qty": item.get("qty"), "gw": item.get("gw") or 0, "cbm": item.get("cbm") or 0, "amount": item.get("amount") or 0})
                if item.get("qty") in (None, ""):
                    line["qty"] = ""
                if item.get("gw") in (None, ""):
                    line["gw"] = ""
                if item.get("sqm") not in (None, ""):
                    line["sqm"] = item["sqm"]
                lines.append(line)
            gw_total = sum(num(line.get("gw")) for line in lines)
            amount = sum(num(line.get("fob")) for line in lines)
            freight = parsed.get("freight")
            note = "PDF packing list" if parsed["kind"] == "packing" else "PDF invoice: weights left blank where the invoice has none"
            notes = [note]
            if freight:
                notes.append(f"Freight USD {freight:g} filled from the invoice")
            return jsonify(saved=os.path.basename(path), file=f.filename if f else os.path.basename(path), sheets=[{"name": "PDF", "n_items": len(lines)}],
                           notes=notes, freight=freight, totals={"gw": gw_total, "cbm": sum(num(line.get("cbm")) for line in lines), "amount": amount,
                                                                "fob": parsed.get("total_fob"), "cfr": parsed.get("total_cfr"), "freight": freight},
                           containers=[], lines=lines, import_checks=checks,
                           chosen={"name": "PDF", "ok": True, "warnings": [], "n_items": len(lines)})
        try:
            r = import_packing_list(path, store.maps, sheet, override)
        except Exception as e:
            return jsonify(error=f"Could not read this file: {e}. Save it as .xlsx and try again."), 400
        ch = r["chosen"]
        lines = [to_line(it) for it in (ch or {}).get("items", [])]
        return jsonify(saved=os.path.basename(path), file=r["file"], sheets=r["sheets"], notes=r["notes"],
                       totals=r["totals"], containers=r["containers"], lines=lines,
                       import_checks=excel_import_checks(ch, lines),
                       chosen={k: ch.get(k) for k in ("name", "ok", "header_row", "two_row", "columns", "headers", "warnings",
                                                       "signature", "remembered", "skipped_rows", "n_items")} if ch else None)

    @app.post("/api/mapping")
    def api_mapping():
        b = request.json or {}
        if b.get("signature") and b.get("override"):
            store.save_mapping(b["signature"], b["override"])
        return jsonify(ok=True)

    jobs_dir = os.path.join(data_dir, "jobs")

    @app.get("/api/jobs")
    def jobs_list():
        out = []
        for fn in sorted(os.listdir(jobs_dir), reverse=True):
            if fn.endswith(".json"):
                try:
                    j = json.load(open(os.path.join(jobs_dir, fn), encoding="utf-8"))
                    out.append({"id": j.get("id"), "title": j.get("title") or fn, "saved": j.get("saved"), "by": j.get("saved_by"),
                                "total": j.get("total")})
                except Exception:
                    pass
        return jsonify(jobs=out[:300])

    @app.get("/api/jobs/<jid>")
    def job_get(jid):
        p = os.path.join(jobs_dir, secure_filename(jid) + ".json")
        if not os.path.exists(p):
            abort(404)
        return jsonify(json.load(open(p, encoding="utf-8")))

    @app.post("/api/jobs")
    def job_save():
        job = request.json or {}
        job["id"] = job.get("id") or time.strftime("%Y%m%d-%H%M%S-") + uuid.uuid4().hex[:4]
        job["saved"] = time.strftime("%Y-%m-%d %H:%M")
        job["saved_by"] = session.get("user")
        from .formula import resolve_job
        rj = resolve_job(job)[0]          # formulas are saved as typed; the total uses their values
        res = calc(rj.get("params", {}), rj.get("lines", []))
        job["total"] = res["totals"]["total"]
        h = job.get("header", {})
        job["title"] = file_stem(h, job["total"])
        p = os.path.join(jobs_dir, secure_filename(job["id"]) + ".json")
        tmp = p + ".tmp"
        json.dump(job, open(tmp, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
        os.replace(tmp, p)
        return jsonify(id=job["id"], title=job["title"], saved=job["saved"])

    @app.post("/api/export")
    def export():
        body = request.json or {}
        from .formula import resolve_job, formula_checks
        if freight_missing(body.get("job", {})):
            return jsonify(error="Enter the FREIGHT (USD) in B7 first. Freight is required and cannot be blank or zero."), 400
        job, _, ferr = resolve_job(body.get("job", {}))
        lines = job.get("lines", [])
        res = calc(job.get("params", {}), lines)
        comments = formula_checks(job, ferr) + run_checks(job, store, online(), online_cache)
        stem = file_stem(job.get("header", {}), res["totals"]["total"])
        out_dir = os.path.join(data_dir, "output")
        xlsx = os.path.join(out_dir, stem + ".xlsx")
        k = 2
        while os.path.exists(xlsx) and not body.get("overwrite"):
            xlsx = os.path.join(out_dir, f"{stem} ({k}).xlsx"); k += 1
        fill_template(job, xlsx, comments)
        pdf = xlsx[:-5] + ".pdf"
        method = make_pdf(xlsx, pdf, job, res, comments, prefer=store.settings.get("pdf_method"))
        for i, l in enumerate(lines):
            if i < len(res["lines"]):
                l["_fob"] = res["lines"][i]["fob"]
        store.record(lines, stem)
        store.save_settings(last_params=job.get("params", {}))
        open_issues = [c for c in comments if c["level"] in ("error", "warn") and not c.get("confirmed")]
        return jsonify(xlsx=os.path.basename(xlsx), pdf=os.path.basename(pdf) if method else None, pdf_method=method,
                       total=res["totals"]["total"], open_issues=len(open_issues))

    @app.get("/api/download/<path:name>")
    def download(name):
        return send_from_directory(os.path.join(data_dir, "output"), os.path.basename(name), as_attachment=True)

    @app.get("/api/instructions")
    def instructions():
        from openpyxl import load_workbook
        try:
            ws = load_workbook(TEMPLATE, read_only=True)["Instructions"]
            rows = [[str(c) for c in r if c is not None] for r in ws.iter_rows(values_only=True)]
            return jsonify(rows=[r for r in rows if r])
        except Exception as e:
            return jsonify(rows=[[f"Instructions sheet not available: {e}"]])

    # ---------------- Cross-check (strictly read-only: the uploaded sheet is never changed)
    cc_dir = os.path.join(data_dir, "crosscheck")
    os.makedirs(cc_dir, exist_ok=True)

    @app.post("/api/crosscheck")
    def api_crosscheck():
        from .crosscheck import cross_check
        f = request.files.get("file")
        if not f or not f.filename:
            return jsonify(error="Choose the finished duty sheet (.xlsx, .xls or .pdf)"), 400
        ext = os.path.splitext(f.filename)[1].lower()
        if ext not in (".xlsx", ".xlsm", ".xls", ".pdf"):
            return jsonify(error="Upload the duty sheet as .xlsx, .xls or .pdf"), 400
        cid = time.strftime("%Y%m%d-%H%M%S-") + uuid.uuid4().hex[:6]
        path = os.path.join(cc_dir, cid + ext)
        f.save(path)
        try:
            rep = cross_check(path, store, run_checks, bool(online()), online_cache, orig_name=f.filename)
        except Exception as e:
            return jsonify(error=f"Could not cross-check this file: {e}"), 400
        rep.update(id=cid, version=__version__, by=session.get("user") or "",
                   checked_at=datetime.datetime.now().strftime("%d/%m/%Y %H:%M"))
        json.dump(rep, open(os.path.join(cc_dir, cid + ".json"), "w", encoding="utf-8"), ensure_ascii=False, default=str)
        return jsonify(rep)

    def _cc_load(cid):
        if not re.fullmatch(r"[\w-]+", cid or ""):
            abort(404)
        p = os.path.join(cc_dir, cid + ".json")
        if not os.path.exists(p):
            abort(404)
        return json.load(open(p, encoding="utf-8"))

    @app.get("/api/idf/export")
    def api_idf_export():
        from .ccreport import idf_xlsx, idf_pdf
        path = os.path.join(data_dir, "idf-last.json")
        if not os.path.exists(path):
            return jsonify(error="Upload an IDF first"), 404
        rep = json.load(open(path, encoding="utf-8"))
        fmt = request.args.get("fmt", "pdf")
        name = "CONFIRM IDF DUTY - " + ("HS TO CONFIRM" if rep.get("hs_warnings") else "NO HS WARNING") + ("." + ("xlsx" if fmt == "xlsx" else "pdf"))
        out = os.path.join(data_dir, "output", name)
        os.makedirs(os.path.dirname(out), exist_ok=True)
        (idf_xlsx if fmt == "xlsx" else idf_pdf)(rep, out)
        return send_from_directory(os.path.join(data_dir, "output"), name, as_attachment=True)

    @app.get("/api/crosscheck/<cid>/export")
    def api_cc_export(cid):
        from .ccreport import to_xlsx, to_pdf
        rep = _cc_load(cid)
        fmt = request.args.get("fmt", "pdf")
        stem = re.sub(r"[^\w .-]+", "", os.path.splitext(rep["file"])[0])[:60].strip() or "sheet"
        name = f"CROSS CHECK ACD {stem} - {('WRONG RATES' if (rep.get('rates') or {}).get('n_wrong') else 'RATES TO CONFIRM' if (rep.get('rates') or {}).get('n_check') else 'HS TO CONFIRM' if rep.get('hs_warnings') else 'ALL MATCH' if rep['all_match'] else 'DIFFERENCES')}." + ("xlsx" if fmt == "xlsx" else "pdf")
        out = os.path.join(data_dir, "output", name)
        (to_xlsx if fmt == "xlsx" else to_pdf)(rep, out)
        return send_from_directory(os.path.join(data_dir, "output"), name, as_attachment=True)

    @app.get("/api/crosscheck/<cid>/job")
    def api_cc_job(cid):
        """Separate, explicit action: the inputs exactly as uploaded, for the workings screen (no value changed)."""
        return jsonify(_cc_load(cid)["job_copy"])

    @app.post("/api/settings")
    def settings():
        b = request.json or {}
        allowed = {k: b[k] for k in ("pdf_method",) if k in b}
        for k in ("freight_rate_40", "freight_rate_20"):
            if k in b:
                v = num(b[k])
                if not 0 < v < 1e6:
                    return jsonify(error="Freight rate must be a positive USD amount"), 400
                allowed[k] = v
        store.save_settings(**allowed)
        return jsonify(ok=True, freight_rates=rates_of(store.settings))

    # ---------------- Loose Cargo tab (v1.3.0) – separate screen, own files; the duty screens are not touched
    from . import loose as LC
    from . import machduty as MD

    def loose_run(job, rates):
        j, res = LC.run(job, rates)
        res["mach"] = MD.calc(j, store, j.get("lines"), MD.load_types(data_dir))   # duty by weight: own section, not in the loose totals
        return j, res

    @app.get("/api/cargo_types")
    def cargo_types_get():
        return jsonify(types=MD.load_types(data_dir), defaults=MD.DEFAULT_TYPES)

    @app.post("/api/cargo_types")
    def cargo_types_save():
        b = request.json or {}
        if b.get("reset"):
            try:
                os.remove(os.path.join(data_dir, MD.TYPES_FILE))
            except OSError:
                pass
            return jsonify(types=MD.load_types(data_dir))
        return jsonify(types=MD.save_types(data_dir, b.get("types") or []))

    loose_dir = os.path.join(data_dir, "loose_jobs")
    os.makedirs(loose_dir, exist_ok=True)

    @app.get("/api/loose/rates")
    def loose_rates_get():
        return jsonify(rates=LC.load_rates(data_dir), defaults=LC.DEFAULT_RATES)

    @app.post("/api/loose/rates")
    def loose_rates_save():
        b = request.json or {}
        if b.get("reset"):
            try:
                os.remove(os.path.join(data_dir, LC.RATES_FILE))
            except OSError:
                pass
            return jsonify(rates=LC.load_rates(data_dir))
        return jsonify(rates=LC.save_rates(data_dir, b.get("rates") or {}))

    @app.post("/api/loose/calc")
    def loose_calc():
        j, res = loose_run((request.json or {}).get("job") or {}, LC.load_rates(data_dir))
        return jsonify(res)

    @app.post("/api/loose/import")
    def loose_import():
        f = request.files.get("file")
        if not f:
            return jsonify(error="no file"), 400
        ext = os.path.splitext(f.filename or "")[1].lower()
        if ext not in (".xlsx", ".xlsm", ".xls", ".csv", ".pdf") + LC.IMAGE_EXT:
            msg = ("iPhone HEIC photos cannot be read – set the camera to 'Most Compatible' (JPG) or send a screenshot."
                   if ext in (".heic", ".heif") else "Upload the packing list as Excel (.xlsx/.xls), CSV, PDF or a picture (JPG/PNG).")
            return jsonify(error=msg), 400
        name = time.strftime("%Y%m%d-%H%M%S-loose-") + (secure_filename(f.filename) or "packing" + ext)
        if not name.lower().endswith(ext):
            name += ext
        path = os.path.join(data_dir, "uploads", name)
        f.save(path)
        try:
            r = LC.parse_packing_list(path)
        except Exception as e:
            from .loose_ocr import OcrUnavailable
            if isinstance(e, OcrUnavailable):
                return jsonify(error=f"Pictures and scanned PDFs cannot be read: {e}"), 400
            return jsonify(error=f"Could not read this packing list: {e}"), 400
        r["file"] = f.filename
        if ext == ".pdf" or ext in LC.IMAGE_EXT:
            try:                                    # small picture of what was read, shown next to the lines
                from .loose_ocr import preview_image
                pv = name + ".preview.jpg"
                preview_image(path).save(os.path.join(data_dir, "uploads", pv), quality=82)
                r["preview"] = "/api/loose/upload/" + pv
            except Exception:  # noqa
                pass
        return jsonify(r)

    @app.get("/api/loose/upload/<name>")
    def loose_upload_preview(name):
        name = os.path.basename(name)
        if "-loose-" not in name or not name.endswith(".preview.jpg"):
            return jsonify(error="not found"), 404
        return send_from_directory(os.path.join(data_dir, "uploads"), name, max_age=0)

    @app.get("/api/loose/jobs")
    def loose_jobs():
        out = []
        for fn in sorted(os.listdir(loose_dir), reverse=True)[:300]:
            if fn.endswith(".json"):
                try:
                    j = json.load(open(os.path.join(loose_dir, fn), encoding="utf-8"))
                    out.append({k: j.get(k) for k in ("id", "title", "saved", "saved_by", "grand_kes")})
                except (OSError, ValueError):
                    pass
        return jsonify(jobs=out)

    @app.get("/api/loose/jobs/<jid>")
    def loose_job_get(jid):
        p = os.path.join(loose_dir, secure_filename(jid) + ".json")
        if not os.path.exists(p):
            return jsonify(error="not found"), 404
        return jsonify(json.load(open(p, encoding="utf-8")))

    @app.post("/api/loose/jobs")
    def loose_job_save():
        job = request.json or {}
        job["id"] = secure_filename(job.get("id") or "") or time.strftime("%Y%m%d-%H%M%S-") + uuid.uuid4().hex[:4]
        job["saved"] = time.strftime("%Y-%m-%d %H:%M")
        job["saved_by"] = session.get("user")
        _, res = LC.run(job, LC.load_rates(data_dir))
        job["grand_kes"] = res["grand_kes"]
        h = job.get("header") or {}
        job["title"] = re.sub(r'[\\/:*?"<>|\r\n]+', " ", " ".join(x for x in (h.get("client"), h.get("bl"), "LOOSE CARGO") if x)).strip().upper()
        p = os.path.join(loose_dir, job["id"] + ".json")
        json.dump(job, open(p + ".tmp", "w", encoding="utf-8"), ensure_ascii=False, indent=1)
        os.replace(p + ".tmp", p)
        return jsonify(id=job["id"], title=job["title"], saved=job["saved"])

    @app.post("/api/loose/export")
    def loose_export():
        job = (request.json or {}).get("job") or {}
        rates = LC.load_rates(data_dir)
        j, res = LC.run(job, rates)
        h = j.get("header") or {}
        stem = " ".join(x for x in (h.get("client"), h.get("bl"), "LOOSE CARGO COSTING") if x)
        stem = re.sub(r'[\\/:*?"<>|\r\n]+', " ", stem).strip().upper() or "LOOSE CARGO COSTING"
        out_dir = os.path.join(data_dir, "output"); os.makedirs(out_dir, exist_ok=True)
        path, k = os.path.join(out_dir, stem + ".xlsx"), 2
        while os.path.exists(path):
            path = os.path.join(out_dir, f"{stem} ({k}).xlsx"); k += 1
        LC.export_xlsx(j, res, rates, path)           # j keeps the typed formulas in _f (noted on the cells)
        return jsonify(xlsx=os.path.basename(path), grand_kes=res["grand_kes"], flags=res["flags"])

    @app.post("/api/loose/quote")
    def loose_quote():
        from .loose_pdf import make_quote_pdf
        job = (request.json or {}).get("job") or {}
        rates = LC.load_rates(data_dir)
        j, res = loose_run(job, rates)
        h = j.get("header") or {}
        qno = (h.get("quote_no") or "").strip() or "CKE-LQ-" + time.strftime("%Y%m%d-%H%M%S")
        stem = re.sub(r'[\\/:*?"<>|\r\n]+', " ", " ".join(x for x in (h.get("client"), "QUOTATION", qno) if x)).strip().upper()
        out_dir = os.path.join(data_dir, "output"); os.makedirs(out_dir, exist_ok=True)
        path, k = os.path.join(out_dir, stem + ".pdf"), 2
        while os.path.exists(path):
            path = os.path.join(out_dir, f"{stem} ({k}).pdf"); k += 1
        make_quote_pdf(j, res, rates, path, qno)
        return jsonify(pdf=os.path.basename(path), quote_no=qno, flags=res["flags"])

    def _out_path(stem, ext=".pdf"):
        stem = re.sub(r'[\\/:*?"<>|\r\n]+', " ", stem).strip().upper() or "DUTY ESTIMATE"
        out_dir = os.path.join(data_dir, "output"); os.makedirs(out_dir, exist_ok=True)
        path, k = os.path.join(out_dir, stem + ext), 2
        while os.path.exists(path):
            path = os.path.join(out_dir, f"{stem} ({k}){ext}"); k += 1
        return path

    @app.post("/api/loose/estimate")
    def loose_estimate():
        """v1.3.5 DUTY ESTIMATE from the duty-by-weight section – duty and taxes only, on the letterhead."""
        from .estimate_pdf import make_estimate_pdf, from_mach
        job = (request.json or {}).get("job") or {}
        j, res = loose_run(job, LC.load_rates(data_dir))
        m = res["mach"]
        if not m["rows"]:
            return jsonify(error="Add the items in “4. Duty by weight” first."), 400
        if m["blocked"]:
            return jsonify(error=m["blocked"]), 400
        h = j.get("header") or {}
        ref = "CKE-DE-" + time.strftime("%Y%m%d-%H%M%S") + "-" + uuid.uuid4().hex[:3].upper()
        path = _out_path(" ".join(x for x in (h.get("client"), "DUTY ESTIMATE", ref) if x))
        make_estimate_pdf(from_mach(j, m), path, ref)
        return jsonify(pdf=os.path.basename(path), ref=ref, total=m["totals"]["total"], flags=m["flags"])

    @app.post("/api/estimate")
    def dutycalc_estimate():
        """v1.3.5 DUTY ESTIMATE from the duty calculator (same printout, duty and taxes only)."""
        from .estimate_pdf import make_estimate_pdf, from_dutycalc
        from .formula import resolve_job
        body = request.json or {}
        if freight_missing(body.get("job", {})):
            return jsonify(error="Enter the FREIGHT (USD) in B7 first. Freight is required and cannot be blank or zero."), 400
        job, _, ferr = resolve_job(body.get("job", {}))
        res = calc(job.get("params", {}), job.get("lines", []))
        d = from_dutycalc(job, res)
        if not d["items"]:
            return jsonify(error="Enter at least one line with a FOB value first."), 400
        h = job.get("header") or {}
        ref = "CKE-DE-" + time.strftime("%Y%m%d-%H%M%S") + "-" + uuid.uuid4().hex[:3].upper()
        path = _out_path(" ".join(x for x in (h.get("consignee"), "DUTY ESTIMATE", ref) if x))
        make_estimate_pdf(d, path, ref)
        return jsonify(pdf=os.path.basename(path), ref=ref, total=res["totals"]["total"])

    @app.get("/api/loose/view/<path:name>")
    def loose_view(name):
        return send_from_directory(os.path.join(data_dir, "output"), os.path.basename(name), mimetype="application/pdf", as_attachment=False)

    return app


def main(argv=None):
    import argparse, webbrowser
    ap = argparse.ArgumentParser(description="Duty Calculator server")
    base = os.path.dirname(os.path.dirname(HERE)) if not getattr(sys, "frozen", False) else os.path.dirname(sys.executable)
    ap.add_argument("--data", default=os.environ.get("DUTYCALC_DATA") or os.path.join(base, "data"))
    ap.add_argument("--port", type=int, default=int(os.environ.get("DUTYCALC_PORT", 8765)))
    ap.add_argument("--host", default="0.0.0.0")
    ap.add_argument("--no-browser", action="store_true")
    a = ap.parse_args(argv)
    app = create_app(os.path.abspath(a.data), a.port)
    print("=" * 64)
    print(f" Duty Calculator {__version__}")
    print(f" On this PC:        http://localhost:{a.port}")
    for ip in lan_ips():
        print(f" From other PCs/phones on the same network:  http://{ip}:{a.port}")
    print(f" Data folder: {os.path.abspath(a.data)}")
    print(" Keep this window open while people use the calculator. Close it to stop.")
    print("=" * 64)
    if not a.no_browser:
        threading.Timer(1.5, lambda: webbrowser.open(f"http://localhost:{a.port}")).start()
    from waitress import serve
    try:
        serve(app, host=a.host, port=a.port, threads=8)
    except OSError as e:
        print()
        print(f" Could not start on port {a.port}: {e}")
        print(f" Usually this means the Duty Calculator is ALREADY running (open http://localhost:{a.port}),")
        print(" or another program uses this port: start it with  --port 8800  instead.")
        if os.name == "nt":
            input(" Press Enter to close.")


if __name__ == "__main__":
    main()
