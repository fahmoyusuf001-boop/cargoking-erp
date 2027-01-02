import re


def total_tag(total):
    t = float(total or 0)
    if t >= 1e6:
        s = f"{t/1e6:.1f}".rstrip("0").rstrip(".")
        return s + "M"
    if t >= 1e3:
        return f"{t/1e3:.0f}K"
    return f"{t:.0f}"


def file_stem(header, total):
    parts = [header.get("consignee") or header.get("supplier") or "DUTY",
             (header.get("containers") or "").replace(" ", "").upper(),
             header.get("invoice") or header.get("ref") or ""]
    stem = "-".join(p.strip() for p in parts if p and p.strip())
    stem = f"{stem} ACD DUTY {total_tag(total)}"
    return re.sub(r'[\\/:*?"<>|\r\n]+', " ", stem).strip().upper()
