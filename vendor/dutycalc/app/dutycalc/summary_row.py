"""Detect invoice / packing-list summary and footer rows so they are never imported as goods."""
import re

CURRENCY = re.compile(r"\((?:usd|us\$|\$|kes|ksh|eur|cny|rmb|gbp)\)|\b(?:usd|us\$|kes|ksh|eur|cny|rmb|gbp)\b|[$€£¥]", re.I)
INCOTERM = r"(?:fob|cif|cfr|cnf|c\s*&\s*f|c\s+and\s+f)"
MONEY = r"(?:amount|value|total|price)"
FOOTER_LABEL = re.compile(
    r"|".join((
        rf"^{INCOTERM}(?:\s+{MONEY})?$",
        rf"^total\s+{INCOTERM}$",
        rf"^{INCOTERM}\s+total$",
        r"^(?:commercial\s+)?invoice\s+(?:amount|total|value)$",
        r"^total\s+invoice$",
        r"^grand\s+total$",
        r"^net\s+total$",
        r"^total\s+(?:amount|value)$",
        r"^amount\s+total$",
        r"^say(?:\s+total)?$",
        r"^(?:add\s*:?\s*)?(?:(?:ocean|sea|air)\s+)?freight(?:\s+charges?)?$",
        r"^insurance(?:\s+charges?)?$",
    )),
    re.I,
)
INCOTERM_PORT = re.compile(rf"^{INCOTERM}\s+(?:port\s+of\s+)?[a-z][a-z\s.'-]{{0,40}}$", re.I)
GOODS_WORD = re.compile(
    r"\b(fabric|fib(?:er|re)|yarn|machine|machinery|parts?|goods|product|items?|packing|carton|"
    r"steel|polyester|cotton|plastic|wood|paper|glass|tiles?|pipes?|coils?|rolls?|bags?|box(?:es)?|"
    r"equipment|accessor(?:y|ies)|materials?|components?|spares?|tools?|motors?|pumps?|valves?|"
    r"cables?|wires?|sheets?|plates?|bars?|rods?|tubes?|hoses?|belts?|filters?|bearings?|gears?|"
    r"engines?|vehicles?|furniture|chairs?|lamps?|shoes?|garments?|cloth|textiles?|chemicals?|"
    r"resin|pellets?|powder|paint|food|rice|sugar|tea|coffee|labels?|clips?|tags?|stickers?|"
    r"documents?|elevator|panel|kit)\b",
    re.I,
)


def has_valid_hs_code(hs):
    digits = re.sub(r"\D", "", str(hs or ""))
    return 8 <= len(digits) <= 10


def normalize_summary_label(text):
    label = str(text or "").replace("\u3000", " ").strip()
    label = CURRENCY.sub(" ", label)
    label = re.sub(r"[:：.]+$", "", label.strip())
    label = re.sub(r"[,，;；]+", " ", label)
    label = re.sub(r"\s+", " ", label).strip().lower()
    label = re.sub(r"\s+\d[\d\s,.]*$", "", label).strip()
    label = re.sub(r"[:：.]+$", "", label).strip()
    return label


def is_summary_footer_row(desc, hs=None):
    label = normalize_summary_label(desc)
    if not label:
        return False
    if FOOTER_LABEL.match(label):
        return True
    if has_valid_hs_code(hs):
        return False
    if not INCOTERM_PORT.match(label):
        return False
    rest = re.sub(rf"^{INCOTERM}\s+", "", label, flags=re.I)
    return bool(rest) and not GOODS_WORD.search(rest)
