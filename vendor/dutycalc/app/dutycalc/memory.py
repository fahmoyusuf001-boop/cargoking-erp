"""HS rate memory (seeded from 139 past ACD sheets) + EAC CET 2022 lookup + supplier column mappings.
All writable data lives in the shared DATA folder on the host PC."""
import collections, json, os, re, threading, time

HERE = os.path.dirname(os.path.abspath(__file__))
SEED = os.path.join(HERE, "data_seed")
_lock = threading.RLock()
_cet = None


def cet():
    global _cet
    if _cet is None:
        _cet = json.load(open(os.path.join(SEED, "eac_cet2022.json"), encoding="utf-8"))
    return _cet


def rates_meta():
    try:
        return json.load(open(os.path.join(SEED, "rates_meta.json"), encoding="utf-8"))
    except Exception:
        return {}


def parse_rate(r):
    """'25%' -> (0.25, 0); '25% or $200/MT whichever is higher' -> (0.25, 200); 'SI' -> (None, None)."""
    import re
    if not r:
        return None, None
    m = re.match(r"(\d+(?:\.\d+)?)%", r.strip())
    pct = float(m.group(1)) / 100 if m else None
    m2 = re.search(r"(?:\$|USD\s*)(\d+(?:\.\d+)?)\s*/?\s*(MT|tonne|t)?", r, re.I)
    spec = float(m2.group(1)) if m2 else 0.0
    return pct, spec


def cet_line(hs):
    hs8 = (hs or "")[:8]
    from .hscheck import NATIONAL_HS, INVALID_HS
    if hs8 in INVALID_HS:
        return None  # withdrawn / invalid Kenya line; see hscheck.INVALID_HS
    e = NATIONAL_HS.get(hs8) or cet().get(hs8)
    if not e:
        return None
    rate = e.get("r", "")
    if rate == "SI" and e.get("si"):
        rate = e["si"]
    pct, spec = parse_rate(rate)
    return {"code": hs[:8], "desc": e.get("d", ""), "heading": e.get("h", ""), "unit": e.get("u", ""),
            "rate_text": rate, "pct": pct, "spec": spec, "sensitive": e.get("r") == "SI"}


class Store:
    def __init__(self, data_dir):
        self.dir = data_dir
        os.makedirs(os.path.join(data_dir, "jobs"), exist_ok=True)
        os.makedirs(os.path.join(data_dir, "output"), exist_ok=True)
        self.mem_path = os.path.join(data_dir, "hs_memory.json")
        self.map_path = os.path.join(data_dir, "column_mappings.json")
        self.settings_path = os.path.join(data_dir, "settings.json")
        self.settings = json.load(open(self.settings_path, encoding="utf-8")) if os.path.exists(self.settings_path) else {}
        meta = rates_meta()
        fresh = not os.path.exists(self.mem_path)
        if fresh:
            seed = json.load(open(os.path.join(SEED, "hs_memory_seed.json"), encoding="utf-8"))
            self._write(self.mem_path, seed)
        self.mem = json.load(open(self.mem_path, encoding="utf-8"))
        stamp = meta.get("rates_updated")
        if stamp and self.settings.get("seed_rates") != stamp:
            if not fresh:
                self._merge_seed(meta)
            self.save_settings(seed_rates=stamp)
        self.maps = json.load(open(self.map_path, encoding="utf-8")) if os.path.exists(self.map_path) else {}
        from .current import CurrentRates
        self.cur = CurrentRates(data_dir)

    def current(self, hs):
        """Today's rate for an HS code from DATA\\current_rates.json (None when the code is not on that list)."""
        if not getattr(self, "cur", None):
            return None
        ce = cet_line(re.sub(r"\D", "", str(hs or ""))[:8])
        return self.cur.lookup(hs, (ce or {}).get("pct"))

    def sqm(self, hs):
        """'Confirm SQM' info (tiles, glass) from the current-rates list, or None."""
        cur = getattr(self, "cur", None)
        return cur.sqm(hs) if cur else None

    def _merge_seed(self, meta):
        """A newer bundled past-sheets memory arrived (update): replace the old bundled observations, keep the
        observations this office recorded itself on export."""
        seed = json.load(open(os.path.join(SEED, "hs_memory_seed.json"), encoding="utf-8"))
        replaced = set(meta.get("replaced_srcs", []))
        with _lock:
            for hs in list(self.mem):
                obs = [o for o in self.mem[hs].get("obs", []) if not (o.get("sha") or o.get("src") in replaced)]
                if obs:
                    self.mem[hs]["obs"] = obs
                else:
                    del self.mem[hs]
            for hs, v in seed.items():
                self.mem.setdefault(hs, {"obs": []})["obs"] = v.get("obs", []) + self.mem.get(hs, {}).get("obs", [])
            self._write(self.mem_path, self.mem)

    def _write(self, path, obj):
        tmp = path + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(obj, f, ensure_ascii=False, indent=0)
        os.replace(tmp, path)

    # ---- settings (PIN, last FX ...)
    def save_settings(self, **kw):
        with _lock:
            self.settings.update(kw)
            self._write(self.settings_path, self.settings)

    # ---- column mappings per supplier layout
    def save_mapping(self, signature, mapping):
        with _lock:
            self.maps[signature] = mapping
            self._write(self.map_path, self.maps)

    # ---- HS memory
    def summary(self, hs):
        hs = (hs or "")[:8]
        e = self.mem.get(hs)
        if not e or not e.get("obs"):
            return None
        combos = collections.Counter((o["duty"], o["spec"]) for o in e["obs"])
        exc = collections.Counter((o["exc_rate"], o["exc_amt"], o["basis"]) for o in e["obs"])
        descs = collections.Counter(o["desc"] for o in e["obs"] if o.get("desc"))
        (duty, spec), n = combos.most_common(1)[0]
        (er, ea, basis), _ = exc.most_common(1)[0]
        kg = [o for o in e["obs"] if o.get("usd_per_kg")]
        last_kg = kg[-1]["usd_per_kg"] if kg else None
        return {"hs": hs, "n": sum(combos.values()), "duty": duty, "spec": spec, "duty_n": n,
                "exc_rate": er, "exc_amt": ea, "basis": basis,
                "combos": [{"duty": d, "spec": s, "n": c} for (d, s), c in combos.most_common()],
                "desc": descs.most_common(1)[0][0] if descs else "", "last_usd_per_kg": last_kg}

    def find_by_desc(self, desc, prefix=""):
        """Most-used HS code in memory whose recorded descriptions share words with desc (optionally under a prefix)."""
        import re
        from . import hscheck
        words = {w for w in re.findall(r"[a-z]{3,}", (desc or "").lower())} - {"and", "the", "for", "with", "other"}
        best = None
        for hs, e in self.mem.items():
            if prefix and not hs.startswith(prefix):
                continue
            # Keyword guard: never offer PET 3920.62 for BOPP / polypropylene film, etc.
            hit = hscheck.check_description(desc, hs)
            if hit and hit[0] in ("warn", "error"):
                continue
            if hscheck.INVALID_HS.get((hs or "")[:8]):
                continue
            for o in e.get("obs", []):
                ow = set(re.findall(r"[a-z]{3,}", o.get("desc", "").lower()))
                sc = len(words & ow)
                if sc and (best is None or (sc, len(e["obs"])) > best[0]):
                    best = ((sc, len(e["obs"])), hs)
        return best[1] if best else None

    def record(self, lines, source):
        with _lock:
            for l in lines:
                hs = (l.get("hs") or "")[:8]
                if len(hs) < 8:
                    continue
                gw = float(l.get("gw") or 0)
                fob = float(l.get("_fob") or 0)
                o = {"desc": (l.get("desc") or "").upper(), "duty": round(float(l.get("duty") or 0), 4),
                     "spec": float(l.get("spec") or 0), "exc_rate": round(float(l.get("exc_rate") or 0), 4),
                     "exc_amt": float(l.get("exc_amt") or 0), "basis": l.get("basis") or "kg",
                     "usd_per_kg": round(fob / gw, 4) if gw and fob else None,
                     "src": source[:80], "date": time.strftime("%Y-%m-%d")}
                if l.get("fob_mode") == "perkg" and l.get("fob_rate"):
                    o["usd_per_kg"] = float(l["fob_rate"])
                self.mem.setdefault(hs, {"obs": []})["obs"].append(o)
            self._write(self.mem_path, self.mem)
