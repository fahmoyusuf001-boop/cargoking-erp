"""Learn HS duty rates from new ACD duty sheets (safe to run every 2 hours; offline; idempotent).

  python tools/learn_rates.py            # scan, learn, write learn/last-run.md + learn/history.md
  python tools/learn_rates.py --dry-run  # report only, change nothing

Reads every duty sheet (.pdf/.xlsx/.xlsm/.xls) under /workspace/customs/acd-*/ and the sample corpus, skipping files
already in the hash ledger. A sheet is learned only if Cross Check ACD reproduces it (ALL MATCH within KES 0.50, or
the whole sheet matches with VAT 0% = VAT-exempt), has no unreadable rows and no typed-over / edited formula cells.
New observations are appended to the bundled past-sheets memory (dutycalc/data_seed/hs_memory_seed.json) - nothing
is overwritten; an HS seen with a different rate combination is listed as a conflict.
"""
import argparse, datetime, glob, hashlib, json, os, re, sys, time

APP = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, APP)
ROOT = os.path.dirname(APP)
_SD = os.environ.get("LEARN_SEED_DIR") or os.path.join(APP, "dutycalc", "data_seed")   # overridable for tests
SEED = os.path.join(_SD, "hs_memory_seed.json")
META = os.path.join(_SD, "rates_meta.json")
LEARN = os.environ.get("LEARN_DIR") or os.path.join(ROOT, "learn")
LEDGER = os.path.join(LEARN, "ledger.json")
CONFLICTS = os.path.join(LEARN, "conflicts.json")
SOURCES = (os.environ["LEARN_SOURCES"].split(os.pathsep) if os.environ.get("LEARN_SOURCES")
           else ["/workspace/customs/acd-*/**/*", os.path.join(ROOT, "samples", "duty-pdfs", "*")])
EXTS = (".pdf", ".xlsx", ".xlsm", ".xls")

# Customs Desk corrections applied once, then re-queued sheets are judged with the new rules.
CORRECTIONS_ID = "2026-12-04-hs-desk"


def _now():
    return datetime.datetime.now().strftime("%Y-%m-%d %H:%M")


def _load(p, default):
    try:
        return json.load(open(p, encoding="utf-8"))
    except Exception:
        return default


def _save(p, obj):
    tmp = p + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, indent=0)
    os.replace(tmp, p)


def _sha(p):
    h = hashlib.sha256()
    with open(p, "rb") as f:
        for b in iter(lambda: f.read(1 << 20), b""):
            h.update(b)
    return h.hexdigest()


def combo(o):
    return (round(float(o.get("duty") or 0), 4), round(float(o.get("spec") or 0), 4), round(float(o.get("exc_rate") or 0), 4),
            round(float(o.get("exc_amt") or 0), 4), (o.get("basis") or "kg").lower())


def fmt_combo(c):
    d, s, er, ea, b = c
    t = f"duty {d * 100:g}%" + (f" / spec USD {s:g}/t" if s else "")
    if er or ea:
        t += f", excise {er * 100:g}%" + (f" / {ea:g} per {b}" if ea else "")
    return t


def sheet_date(path):
    m = re.search(r"/(\d{4}-\d{2}-\d{2})/", path)
    return m.group(1) if m else datetime.date.fromtimestamp(os.path.getmtime(path)).isoformat()


def _src_blob(o):
    return ((o.get("src") or "") + " " + (o.get("date") or "")).upper()


def apply_corrections(mem, ledger, meta):
    """Drop observations Customs Desk has overruled and re-queue those sheets for a fresh judge.

    - GETTEL JT8261102 was learned as ALL MATCH (PET 3920.62 / USD 0.75/kg) but is mostly BOPP.
    - 21069090 @ 25% is an invalid Kenya line (food supplements are 21069091 @ 0%).
    - 84137000 is 0%; a 10% observation from ALEXA BL2 is wrong.
    - 82021000 is already 35% (Kenya stay) in the current-rates list and in memory.
    """
    if meta.get("corrections_id") == CORRECTIONS_ID:
        return False
    retracted = 0

    def keep(hs, o):
        blob = _src_blob(o)
        if "GETTEL" in blob and "JT8261102" in blob:
            return False
        if hs == "21069090":
            return False
        if hs == "84137000" and abs(float(o.get("duty") or 0) - 0.10) < 1e-6:
            return False
        return True

    for hs in list(mem):
        obs = [o for o in mem[hs].get("obs", []) if keep(hs, o)]
        if len(obs) != len(mem[hs].get("obs", [])):
            retracted += len(mem[hs]["obs"]) - len(obs)
            if obs:
                mem[hs]["obs"] = obs
            else:
                del mem[hs]

    def should_requeue(path, rec):
        name = os.path.basename(path).upper()
        st = str(rec.get("status") or "")
        if not st.startswith("learn"):
            return False
        if "GETTEL" in name and "JT8261102" in name:
            return True
        if "GCAT-1X20-GCAT001" in name and "DUTY" in name:
            return True
        return False

    drop = [p for p, rec in list(ledger.get("files", {}).items()) if should_requeue(p, rec)]
    for p in drop:
        ledger.get("files", {}).pop(p, None)
    for k, v in list(ledger.get("sheets", {}).items()):
        if v in drop:
            ledger["sheets"].pop(k, None)
    meta["corrections_id"] = CORRECTIONS_ID
    meta["corrections_retracted"] = retracted
    meta["corrections_requeued"] = [os.path.basename(p) for p in drop]
    return True


def judge(path):

    """Cross Check ACD the sheet. Returns (status, reason, report) - status: learn | skip | not_duty_sheet."""
    from dutycalc.crosscheck import cross_check
    try:
        r = cross_check(path)
    except ValueError as e:
        return "not_duty_sheet", str(e)[:120], None
    except Exception as e:
        return "skip", f"could not be read ({str(e)[:100]})", None
    if not r["lines"]:
        return "not_duty_sheet", "no item lines", None
    if r["unreadable"]:
        return "skip", f"{len(r['unreadable'])} row(s) not readable", r
    if not r.get("sheet_total") and r["source"] == "pdf":
        return "not_duty_sheet", "no grand total", None
    if r["typed_other"] or any(c.get("typed") or c.get("changed") for l in r["lines"] for c in l["cells"]) \
            or any(l.get("typed_note") for l in r["lines"]):
        return "skip", "typed-over or edited formula cells", r
    if (r.get("currency") or "USD") != "USD":
        return "skip", f"sheet priced in {r['currency']} (not USD): USD/kg and MSS would be wrong", r
    if r["verdict"].startswith("NOT CHECKED"):
        return "skip", "Excel file without saved results (cannot be verified)", r
    # v1.3.7: the arithmetic can add up while the rates are wrong (e.g. machinery typed at 35%): never learn those
    try:
        from dutycalc.ratecheck import OfficialRates, review
        rv = review(r["params"], [dict(l["inputs"]) for l in r["lines"]], OfficialRates(SEED), r.get("sheet_total"))
        wrong = [x for x in rv["rows"] if x["level"] == "wrong"]
    except Exception:
        wrong = []
    if wrong:
        return "skip", ("rates differ from the expected rate (current list / CET book, not supported by past sheets): "
                        + "; ".join(f"line {x['line']} HS {x['hs']} " + "; ".join(x["issues"]) for x in wrong[:3]))[:240], r
    # Description / packing-list / FOB / FX integrity: arithmetic ALL MATCH is not enough.
    try:
        from dutycalc.tradecheck import sheet_integrity_flags
        flags = sheet_integrity_flags(path, r)
    except Exception:
        flags = []
    r["integrity_flags"] = flags
    blocking = [f for f in flags if f.get("block")]
    if blocking:
        # blockers first so FOB / HS mismatch is not cut off; FX-off still included
        ordered = blocking + [f for f in flags if f not in blocking]
        return "skip", "; ".join(f["msg"] for f in ordered)[:800], r
    if r["all_match"]:
        return "learn", "ALL MATCH", r
    if r["sheet_reason"] and "VAT (B8) is 0%" in r["sheet_reason"] and not any(
            t for t in r["totals"] if not t["ok"] and t["label"] not in ("Total VAT", "GRAND TOTAL PAYABLE", "Payable per Container")
            and not t["label"].startswith("TOTALS")):
        return "learn_vat0", "matches with VAT 0% (VAT-exempt)", r
    return "skip", "Cross Check ACD differences: " + r["verdict"][:120], r


def obs_from(r, path, sha, vat):
    out = []
    for l in r["lines"]:
        hs = re.sub(r"\D", "", str(l.get("hs") or ""))[:8]
        if len(hs) != 8:
            continue
        i = l["inputs"]
        gw, fob = float(i.get("gw") or 0), float(i.get("fob") or 0)
        out.append((hs, {"desc": (l.get("desc") or "").upper()[:120], "duty": round(float(i.get("duty") or 0), 4),
                         "spec": float(i.get("spec") or 0), "exc_rate": round(float(i.get("exc_rate") or 0), 4),
                         "exc_amt": float(i.get("exc_amt") or 0), "basis": (i.get("basis") or "kg"),
                         "vat": vat, "usd_per_kg": round(fob / gw, 4) if gw and fob else None,
                         "src": os.path.basename(path)[:80], "date": sheet_date(path), "sha": sha[:12]}))
    return out


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--quiet", action="store_true")
    a = ap.parse_args(argv)
    t0 = time.time()
    os.makedirs(LEARN, exist_ok=True)
    mem = _load(SEED, {})
    ledger = _load(LEDGER, {"files": {}, "sheets": {}})
    conflicts = _load(CONFLICTS, [])
    meta = _load(META, {})
    hs_before = len([k for k, v in mem.items() if v.get("obs")])
    pairs_before = {(hs, combo(o)) for hs, v in mem.items() for o in v.get("obs", [])}
    corrected = apply_corrections(mem, ledger, meta)
    if corrected and not a.dry_run:
        _save(LEDGER, ledger)
        _save(META, meta)
    first_run = not ledger["files"]
    if first_run:
        # first run: rebuild the bundled memory from verified sheets only (the old seed was built without Cross Check ACD);
        # the previous file is kept as learn/hs_memory_seed.before.json
        if not os.path.exists(os.path.join(LEARN, "hs_memory_seed.before.json")) and not a.dry_run:
            _save(os.path.join(LEARN, "hs_memory_seed.before.json"), mem)
        old_mem, mem = mem, {}
    files = sorted({p for g in SOURCES for p in glob.glob(g, recursive=True)
                    if os.path.isfile(p) and p.lower().endswith(EXTS)})
    stats = {"scanned": len(files), "new": 0, "learned": [], "skipped": [], "not_duty": 0, "dup": 0}
    new_obs, new_conf = 0, []
    for p in files:
        st = os.stat(p)
        quick = f"{st.st_size}:{int(st.st_mtime)}"
        rec = ledger["files"].get(p)
        if rec and rec.get("quick") == quick:
            continue
        sha = _sha(p)
        if rec and rec.get("sha") == sha:
            rec["quick"] = quick
            continue
        if any(v.get("sha") == sha for v in ledger["files"].values()):      # same file saved again elsewhere
            ledger["files"][p] = {"sha": sha, "quick": quick, "status": "duplicate file", "at": _now()}
            stats["dup"] += 1
            continue
        stats["new"] += 1
        status, reason, r = judge(p)
        entry = {"sha": sha, "quick": quick, "status": status, "reason": reason, "at": _now()}
        if status == "not_duty_sheet":
            stats["not_duty"] += 1
            ledger["files"][p] = entry
            continue
        key = None
        if r and r.get("sheet_total"):
            key = f"{round(r['sheet_total'], 2)}|{len(r['lines'])}|{'/'.join(sorted(str(l.get('hs')) for l in r['lines']))}"
        if key and key in ledger["sheets"] and status.startswith("learn"):
            entry.update(status="duplicate sheet", reason="same sheet as " + os.path.basename(ledger["sheets"][key])[:80])
            ledger["files"][p] = entry
            stats["dup"] += 1
            continue
        src = os.path.basename(p)[:80]
        if status.startswith("learn"):
            if True:
                vat = 0.0 if status == "learn_vat0" else float(r["params"].get("vat") or 0)
                for hs, o in obs_from(r, p, sha, vat):
                    e = mem.setdefault(hs, {"obs": []})
                    known = {combo(x) for x in e["obs"]}
                    if known and combo(o) not in known:
                        cnts = {}
                        for x in e["obs"]:
                            cnts[fmt_combo(combo(x))] = cnts.get(fmt_combo(combo(x)), 0) + 1
                        new_conf.append({"hs": hs, "new": fmt_combo(combo(o)), "desc": o["desc"], "src": o["src"],
                                         "date": o["date"], "existing": cnts, "at": _now()})
                    e["obs"].append(o)
                    new_obs += 1
            stats["learned"].append((src, reason))
            if key:
                ledger["sheets"][key] = p
        else:
            stats["skipped"].append((src, reason))
        ledger["files"][p] = entry
    hs_after = len([k for k, v in mem.items() if v.get("obs")])
    pairs_after = {(hs, combo(o)) for hs, v in mem.items() for o in v.get("obs", [])}
    new_hs = sorted({hs for hs, _ in pairs_after} - {hs for hs, _ in pairs_before})
    new_pairs = sorted(pairs_after - pairs_before)
    removed = 0
    if first_run:
        old_n = sum(len(v.get("obs", [])) for v in old_mem.values())
        removed = old_n
        changed = json.dumps(mem, sort_keys=True) != json.dumps(old_mem, sort_keys=True)
    else:
        changed = bool(new_obs) or corrected
    now = _now()
    if changed and not a.dry_run:
        _save(SEED, mem)
        if first_run:
            meta["replaced_srcs"] = sorted({o.get("src") for v in old_mem.values() for o in v.get("obs", []) if not o.get("sha")})
        meta.update(rates_updated=now, hs_codes=hs_after, observations=sum(len(v["obs"]) for v in mem.values()),
                    sheets_learned=len([1 for v in ledger["files"].values() if str(v.get("status", "")).startswith("learn")]))
        _save(META, meta)
        _save(CONFLICTS, conflicts + new_conf)
    if not a.dry_run:
        _save(LEDGER, ledger)
    # ---- reports
    secs = time.time() - t0
    L = [f"# Learn HS rates – last run {now} (EAT)", "",
         f"- Files scanned: {stats['scanned']} · new/changed: **{stats['new']}** · duplicates: {stats['dup']} · not duty sheets: {stats['not_duty']}",
         f"- Sheets learned: **{len(stats['learned'])}** · skipped (Cross Check ACD not clean): **{len(stats['skipped'])}**",
         f"- HS codes in memory: {hs_before} → **{hs_after}** · new HS codes: **{len(new_hs)}** · new HS+rate pairs: **{len(new_pairs)}** · new conflicts: **{len(new_conf)}**",
         (f"- FIRST RUN: memory rebuilt from verified sheets only – {new_obs} observations (the old bundled memory had {removed}; "
          f"it is kept in learn/hs_memory_seed.before.json). Conflicts listed are the baseline: HS codes past sheets used with different rates."
          if first_run else f"- Observations added: {new_obs}"
          + (f" · retracted {meta.get('corrections_retracted', 0)} (Customs Desk corrections {CORRECTIONS_ID})" if corrected else "")),
         f"- HS codes in memory used with more than one rate combination (all-time): {len([1 for v in mem.values() if len({combo(o) for o in v.get('obs', [])}) > 1])}",
         f"- Rates changed: **{'YES' if changed else 'no'}**" + (f" · rates updated {meta.get('rates_updated')}" if meta.get("rates_updated") else "")
         + (" · DRY RUN (nothing saved)" if a.dry_run else ""), f"- Time: {secs:.1f} s", ""]
    if new_hs:
        L += ["## New HS codes", ""] + [f"- {hs}: " + "; ".join(sorted({fmt_combo(combo(o)) + ' – ' + o['desc'][:40] for o in mem[hs]['obs']}))[:200] for hs in new_hs] + [""]
    gone_hs = sorted({hs for hs, _ in pairs_before} - {hs for hs, _ in pairs_after})
    gone_pairs = sorted(pairs_before - pairs_after)
    if gone_hs or gone_pairs:
        L += ["## No longer in memory (only came from sheets that are not clean or were mis-read before)", ""] + \
             [f"- HS {hs}" for hs in gone_hs] + [f"- {hs}: {fmt_combo(c)}" for hs, c in gone_pairs if hs not in gone_hs] + [""]
    if new_pairs:
        L += ["## New HS + rate pairs", ""] + [f"- {hs}: {fmt_combo(c)}" for hs, c in new_pairs[:200]] + [""]
    if new_conf:
        L += ["## Conflicts (same HS, different rates – not overwritten; staff to confirm)", ""] + [
            f"- {c['hs']} {c['desc'][:40]}: new {c['new']} ({c['src'][:60]}, {c['date']}) vs " + ", ".join(f"{k} ×{v}" for k, v in c["existing"].items())
            for c in new_conf] + [""]
    if stats["skipped"]:
        L += ["## Not learned", ""] + [f"- {s}: {r}" for s, r in stats["skipped"]] + [""]
    if stats["learned"]:
        L += ["## Learned", ""] + [f"- {s} ({r})" for s, r in stats["learned"]] + [""]
    open(os.path.join(LEARN, "last-run.md"), "w", encoding="utf-8").write("\n".join(L))
    if stats["new"] and not a.dry_run:      # keep the details of every run that saw new files
        os.makedirs(os.path.join(LEARN, "runs"), exist_ok=True)
        open(os.path.join(LEARN, "runs", now.replace(":", "").replace(" ", "_") + ".md"), "w", encoding="utf-8").write("\n".join(L))
    with open(os.path.join(LEARN, "history.md"), "a", encoding="utf-8") as h:
        if os.path.getsize(os.path.join(LEARN, "history.md")) == 0:
            h.write("| Run (EAT) | New files | Learned | Skipped | HS before→after | New HS | New pairs | Conflicts | Changed |\n|---|---|---|---|---|---|---|---|---|\n")
        h.write(f"| {now}{' (dry run)' if a.dry_run else ''} | {stats['new']} | {len(stats['learned'])} | {len(stats['skipped'])} | {hs_before}→{hs_after} | "
                f"{len(new_hs)} | {len(new_pairs)} | {len(new_conf)} | {'yes' if changed else 'no'} |\n")
    if not a.quiet:
        print("\n".join(L[:9]))
    return 0 if not changed else 10   # exit 10 = rates changed (routine may rebuild the zip)


if __name__ == "__main__":
    sys.exit(main())
