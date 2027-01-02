"""Convert the official EAC CET 2022 PDF (eac.int, 'updated June 2025') into a JSON lookup:
code8 -> {d: description, h: heading text, u: unit, r: Schedule-1 rate, si: Schedule-2 rate text}."""
import json, re, subprocess, sys

def main(pdf, out):
    txt = subprocess.run(["pdftotext", "-layout", pdf, "-"], capture_output=True, text=True).stdout
    lines = txt.splitlines()
    s2 = next(i for i, l in enumerate(lines) if "SENSITIVE ITEMS" in l and i > 30000)
    code_re = re.compile(r"^\s*(?:(\d{2}\.\d{2})\s+)?(\d{4}\.\d{2}\.\d{2})\s+(.*)$")
    head_re = re.compile(r"^\s*(\d{2}\.\d{2})\s{2,}([A-Z].*)$")
    rate_re = re.compile(r"\s{2,}(?:(\S{1,12})\s+)?((?:\d+%|SI|Free)(?:\s*or\b.*)?)\s*$")
    cet, heading, cur = {}, "", None

    def parse(block, sched):
        nonlocal heading, cur
        for l in block:
            if (not l.strip() or "COMMON EXTERNAL TARIFF" in l or "Heading" in l and "Code" in l
                    or re.search(r"Tariff No\.|Quantity\s*$|^\s*No\.\s*$|Description\s+Unit", l)):
                continue
            m = code_re.match(l)
            if m:
                if m.group(1):
                    pass
                rest = m.group(3)
                rm = rate_re.search(rest)
                desc = rest[:rm.start()].strip() if rm else rest.strip()
                unit = rm.group(1) if rm else ""
                rate = rm.group(2).strip() if rm else ""
                code = m.group(2).replace(".", "")
                cur = code
                e = cet.setdefault(code, {"d": "", "h": heading, "u": "", "r": ""})
                if sched == 1:
                    e.update(d=desc.lstrip("- ").strip(), u=unit, r=rate, h=heading)
                else:
                    e["si"] = rate
                    if not e["d"]:
                        e["d"] = desc.lstrip("- ").strip()
                continue
            hm = head_re.match(l)
            if hm and not re.search(r"\d+%\s*$", l):
                heading = hm.group(2).strip()
                cur = None
                continue
            # continuation line
            t = l.strip()
            if cur and re.match(r"^(whichever|per |higher|\$|USD)", t) and " or" in (cet[cur].get("r", "") + " " + cet[cur].get("si", "")):
                key = "si" if sched == 2 else "r"
                cet[cur][key] = (cet[cur].get(key, "") + " " + t).strip()
                continue
            if t.startswith("-"):
                cur = None
                continue
            if cur and sched == 2 and re.match(r"^(whichever|per|or )", t):
                cet[cur]["si"] = (cet[cur].get("si", "") + " " + t).strip()
            elif cur and len(t) < 90 and not re.search(r"\d+%$", t):
                if sched == 1 and len(cet[cur]["d"]) < 160:
                    cet[cur]["d"] = (cet[cur]["d"] + " " + t).strip()
            elif not cur and heading and len(t) < 90 and sched == 1:
                heading = (heading + " " + t).strip()

    start = next(i for i, l in enumerate(lines) if re.match(r"^\s*0101\.21\.00", l)) - 5
    parse(lines[start:s2], 1)
    parse(lines[s2:], 2)
    for v in cet.values():
        v["d"] = re.sub(r"\s{2,}", " ", v["d"] or "").strip()
        v["h"] = re.sub(r"\s{2,}", " ", re.sub(r"H\.S\. Code /.*$", "", v["h"] or "")).strip()
        if v["d"].endswith("is higher"):
            v["d"] = v["d"][:-9].strip()
            v["r"] = (v["r"] + " is higher").strip()
    # descriptions are cleaned of "____ Chapter NN" page junk afterwards (see README)
    json.dump(cet, open(out, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    n_si = sum(1 for v in cet.values() if v.get("si"))
    print(f"{len(cet)} tariff lines, {n_si} with Schedule-2 (sensitive) rates -> {out}")

if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
