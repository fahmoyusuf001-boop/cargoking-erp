"""Named HS warnings. These only warn. They never change a code, rate, or total."""
import json, os, re

HERE = os.path.dirname(os.path.abspath(__file__))
_RULES = None


def rules():
    global _RULES
    if _RULES is None:
        path = os.path.join(HERE, "data_seed", "hs_warnings.json")
        with open(path, encoding="utf-8") as handle:
            _RULES = json.load(handle).get("rules") or []
    return _RULES


def named_warning(desc, hs, duty=None):
    code = re.sub(r"\D", "", hs or "")
    if len(code) < 8:
        return None
    text = desc or ""
    for rule in rules():
        if code[:8] != str(rule.get("hs") or ""):
            continue
        if rule.get("duty") is not None and duty is not None:
            try:
                if abs(float(duty) - float(rule["duty"])) > 0.001:
                    continue
            except (TypeError, ValueError):
                pass
        unless = rule.get("unless")
        if unless and re.search(unless, text, re.I):
            continue
        return rule.get("message")
    return None
