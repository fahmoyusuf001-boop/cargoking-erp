"""'Current rates' layer: today's Kenya import duty / excise / VAT for HS codes whose rate changed after the
EAC CET 2022 book (EAC Gazette stays and remissions, Finance Act excise). Wins over the CET 2022 book and over
rates learned from past sheets. Kept in DATA\\current_rates.json (plain JSON, editable on the host screen)."""
import json, os, re, threading, time

HERE = os.path.dirname(os.path.abspath(__file__))
SEED = os.path.join(HERE, "data_seed", "current_rates_seed.json")
_lock = threading.RLock()
FIELDS_DUTY = ("duty", "spec")
FIELDS_EXC = ("exc_rate", "exc_amt", "basis")


def _seed():
    try:
        return json.load(open(SEED, encoding="utf-8"))
    except Exception:
        return {"version": "", "entries": []}


def _codes(v):
    if isinstance(v, str):
        v = re.split(r"[,;\s]+", v)
    return [re.sub(r"\D", "", str(c)) for c in (v or []) if re.sub(r"\D", "", str(c))]


def _num(v):
    if v in (None, ""):
        return None
    try:
        return float(v)
    except (TypeError, ValueError):
        return None


def clean_entry(e):
    """Normalise one entry from the screen/file. Percentages are stored as fractions (0.45)."""
    out = {"id": str(e.get("id") or "") or f"user-{int(time.time() * 1000)}", "hs": _codes(e.get("hs")),
           "desc": str(e.get("desc") or "").strip()[:120], "source": str(e.get("source") or "").strip()[:600],
           "note": str(e.get("note") or "").strip()[:600], "effective": str(e.get("effective") or "")[:10],
           "expires": str(e.get("expires") or "")[:10], "confirm": bool(e.get("confirm"))}
    for k in ("duty", "spec", "exc_rate", "exc_amt", "vat"):
        v = _num(e.get(k))
        if v is not None:
            out[k] = v
    if "exc_rate" in out or "exc_amt" in out:
        out.setdefault("exc_rate", 0.0); out.setdefault("exc_amt", 0.0)
        out["basis"] = "unit" if str(e.get("basis") or "kg").lower() == "unit" else "kg"
    if "duty" in out:
        out.setdefault("spec", 0.0)
    ex = _codes(e.get("exclude"))
    if ex:
        out["exclude"] = ex
    oc = _num(e.get("only_if_cet"))
    if oc is not None:
        out["only_if_cet"] = oc
    sq = e.get("sqm")
    if isinstance(sq, dict):
        # read-only "confirm SQM" check (tiles, glass): per-sqm alternatives are text for the check, never applied
        out["sqm"] = {k: str(sq.get(k) or "").strip()[:40] for k in ("label", "duty", "excise")}
    if e.get("edited"):
        out["edited"] = True
    return out


class CurrentRates:
    def __init__(self, data_dir):
        self.path = os.path.join(data_dir, "current_rates.json")
        seed = _seed()
        if not os.path.exists(self.path):
            self.doc = {"version": seed.get("version", ""), "entries": seed.get("entries", []), "deleted": []}
            self.save()
        else:
            try:
                self.doc = json.load(open(self.path, encoding="utf-8"))
            except Exception:
                # unreadable after a hand edit: keep a copy and fall back to the bundled list
                os.replace(self.path, self.path + f".bad-{time.strftime('%Y%m%d-%H%M%S')}")
                self.doc = {"version": seed.get("version", ""), "entries": seed.get("entries", []), "deleted": []}
                self.save()
            self.doc.setdefault("entries", []); self.doc.setdefault("deleted", [])
            if seed.get("version") and seed.get("version") > str(self.doc.get("version") or ""):
                self.merge_seed(seed)
        self._index()

    def merge_seed(self, seed):
        """Update arrived with a newer bundled list: add new entries, refresh untouched ones, keep the office's edits
        and never bring back entries the office deleted."""
        have = {e.get("id"): i for i, e in enumerate(self.doc["entries"])}
        gone = set(self.doc.get("deleted", []))
        for e in seed.get("entries", []):
            if e["id"] in gone:
                continue
            if e["id"] in have:
                if not self.doc["entries"][have[e["id"]]].get("edited"):
                    self.doc["entries"][have[e["id"]]] = e
            else:
                self.doc["entries"].append(e)
        # entries retired from the bundled list (replaced by a newer source) go, unless the office edited or added them
        ids = {e["id"] for e in seed.get("entries", [])}
        self.doc["entries"] = [e for e in self.doc["entries"]
                               if e.get("id") in ids or e.get("edited") or str(e.get("id", "")).startswith("user-")]
        self.doc["version"] = seed.get("version", "")
        self.save()

    def save(self):
        with _lock:
            tmp = self.path + ".tmp"
            with open(tmp, "w", encoding="utf-8") as f:
                json.dump(self.doc, f, ensure_ascii=False, indent=1)
            os.replace(tmp, self.path)

    def _index(self):
        self.entries = [clean_entry(e) for e in self.doc.get("entries", [])]

    def replace_all(self, entries):
        """Save from the host screen. Entries changed from the bundled list are marked 'edited' so updates keep them."""
        seed = {e["id"]: clean_entry(e) for e in _seed().get("entries", [])}
        new = []
        for e in entries:
            c = clean_entry(e)
            if not c["hs"]:
                continue
            base = seed.get(c["id"])
            if base is not None:
                comp = lambda x: {k: v for k, v in x.items() if k != "edited"}
                if comp(base) != comp(c):
                    c["edited"] = True
                else:
                    c.pop("edited", None)
            new.append(c)
        ids = {e["id"] for e in new}
        deleted = set(self.doc.get("deleted", [])) | {i for i in seed if i not in ids}
        deleted -= ids
        with _lock:
            self.doc["entries"] = new
            self.doc["deleted"] = sorted(deleted)
            self.save()
            self._index()

    def sqm(self, hs):
        return _sqm_info(self.entries, hs)

    def lookup(self, hs, cet_pct=None):
        """Current rate for an 8-digit HS: longest matching code/prefix wins, separately for duty and for excise.
        'exclude' codes are skipped; 'only_if_cet' entries (e.g. 'all lines of 87.03 now at 25%') only match lines whose
        EAC CET 2022 rate is that value."""
        hs = re.sub(r"\D", "", str(hs or ""))[:8]
        if len(hs) < 4:
            return None
        best = {}
        today = time.strftime("%Y-%m-%d")
        for e in self.entries:
            if (e.get("effective") and e["effective"] > today) or (e.get("expires") and e["expires"] < today):
                continue  # not in force today (e.g. a one-year EAC stay that has ended: the CET book applies again)
            if any(hs.startswith(x) for x in e.get("exclude", [])):
                continue
            if e.get("only_if_cet") is not None and (cet_pct is None or abs(cet_pct - e["only_if_cet"]) > 1e-9):
                continue
            for c in e["hs"]:
                if hs.startswith(c):
                    for grp, keys in (("duty", FIELDS_DUTY), ("exc", FIELDS_EXC), ("vat", ("vat",))):
                        if keys[0] in e and (grp not in best or len(c) > best[grp][0]):
                            best[grp] = (len(c), e)
        if not best:
            return None
        out = {"hs": hs, "entries": []}
        for grp, keys in (("duty", FIELDS_DUTY), ("exc", FIELDS_EXC), ("vat", ("vat",))):
            if grp in best:
                e = best[grp][1]
                for k in keys:
                    out[k] = e.get(k)
                if e not in out["entries"]:
                    out["entries"].append(e)
        out["desc"] = " / ".join(e["desc"] for e in out["entries"] if e["desc"])
        out["source"] = " | ".join(e["source"] for e in out["entries"] if e["source"])
        out["note"] = " ".join(e["note"] for e in out["entries"] if e["note"])
        out["confirm"] = any(e.get("confirm") for e in out["entries"])
        out["has_duty"] = "duty" in out
        out["has_exc"] = "exc_rate" in out
        return out


def _sqm_info(entries, hs):
    """Longest-prefix 'confirm SQM' info for an HS code (tiles, glass), or None."""
    hs = re.sub(r"\D", "", str(hs or ""))[:8]
    if len(hs) < 4:
        return None
    today = time.strftime("%Y-%m-%d")
    out = {"label": "", "duty": "", "excise": "", "source": "", "hs": hs}
    # fill each field from the longest matching entry that has it
    cands = sorted([(max(len(c) for c in e["hs"] if hs.startswith(c)), e) for e in entries if "sqm" in e
                    and any(hs.startswith(c) for c in e["hs"]) and not any(hs.startswith(x) for x in e.get("exclude", []))
                    and not ((e.get("effective") and e["effective"] > today) or (e.get("expires") and e["expires"] < today))],
                   key=lambda t: -t[0])
    if not cands:
        return None
    for _, e in cands:
        for k in ("label", "duty", "excise"):
            if not out[k] and e["sqm"].get(k):
                out[k] = e["sqm"][k]
        if not out["source"] and e.get("source"):
            out["source"] = e["source"]
    return out


def _fmt_exc(cur):
    """'5%' / 'KES 200/kg or 25%' for the excise part of a lookup."""
    if cur.get("exc_amt"):
        return f"KES {cur['exc_amt']:g}/{cur.get('basis') or 'kg'}" + (f" or {cur['exc_rate'] * 100:g}%" if cur.get("exc_rate") else "")
    return f"{(cur.get('exc_rate') or 0) * 100:g}%"


def rate_text(cur):
    """'45% ID + 35% excise' style text for a current-rate lookup."""
    parts = []
    if cur.get("has_duty"):
        parts.append(f"{cur['duty'] * 100:g}% ID" + (f" or USD {cur['spec']:g}/t" if cur.get("spec") else ""))
    if cur.get("has_exc"):
        if cur.get("exc_amt"):
            parts.append(f"excise KES {cur['exc_amt']:g}/{cur.get('basis') or 'kg'}" +
                         (f" (or {cur['exc_rate'] * 100:g}%)" if cur.get("exc_rate") else ""))
        elif cur.get("exc_rate"):
            parts.append(f"{cur['exc_rate'] * 100:g}% excise")
        else:
            parts.append("no excise")
    if cur.get("vat") is not None:
        parts.append(f"{cur['vat'] * 100:g}% VAT")
    return " + ".join(parts)
