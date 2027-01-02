"""Calculation engine. Mirrors the formulas of AYG-Duty-Calculator-Template.xlsx EXACTLY.

Row formulas (row r), taken from the template:
  H = IF(OR(E=0,E=""),0, E/SUMIF(E13:E37,">0")*B7)        freight share by GW
  I = IF(OR(G="",G=0),0, G+H)                              CV USD
  J = IF(I=0,0, I*B6)                                      CV KES
  K = IF(OR(E="",E=0),0, E/1000)                           tonnes
  N = IF(OR(L="",L=0),0, IF(OR(M="",M=0),B10,M)*K*B6)      specific duty KES
  O = IF(OR(L="",J=0),0, L*J)                              ad valorem KES
  P = IF(OR(L="",L=0),0, MAX(N,O))                         import duty
  T = IF(J=0,0, MAX(Q*(J+P), IF(R>0, IF(LOWER(S)="unit",R*D,R*E), 0)))  excise, higher of ad valorem and specific
  U = IF(J=0,0, B8*(J+P+T))                                VAT
  V = IF(J=0,0, B9*J)                                      IDF/RDL
  W = IF(OR(E="",E=0),0, B11*B6*K)                         MSS levy
  Y = X*J                                                  EIP amount
  Z = P+T+U+V+W+Y                                          total
"""
from dataclasses import dataclass, field, asdict


def unit_basis(value):
    """UNIT means specific excise is rate × quantity. Blank or any other basis stays weight (kg)."""
    return str(value or "kg").strip().lower() == "unit"


def num(v):
    if v is None or v == "":
        return 0.0
    if isinstance(v, (int, float)):
        return float(v)
    s = str(v).replace(",", "").replace("%", "").strip()
    try:
        return float(s)
    except ValueError:
        return 0.0


DEFAULT_PARAMS = {"fx": 130.0, "freight": 0.0, "vat": 0.16, "idf": 0.045,
                  "global_spec": 0.0, "mss": 1.5}


def fob_of(line):
    """FOB as chosen by staff: 'manual'/'invoice' = typed value, 'perkg' = rate*GW, 'perunit' = rate*Qty."""
    mode = line.get("fob_mode") or "manual"
    rate = num(line.get("fob_rate"))
    if mode == "perkg":
        return rate * num(line.get("gw"))
    if mode == "perunit":
        return rate * num(line.get("qty"))
    return num(line.get("fob"))


def calc(params, lines):
    raw = params or {}
    p = dict(DEFAULT_PARAMS)
    p.update({k: num(v) for k, v in raw.items() if k in DEFAULT_PARAMS})
    fx, freight = p["fx"], p["freight"]
    currency = str(raw.get("currency") or "USD").upper()
    if currency == "RMB":
        currency = "CNY"
    fx_usd = num(raw.get("fx_usd") or raw.get("fxUsd")) or (fx if currency == "USD" else 0.0)
    source_per_usd = num(raw.get("source_per_usd") or raw.get("sourcePerUsd")) or (1.0 if currency == "USD" else 0.0)
    usd_fx = fx if currency == "USD" else (fx_usd or fx)
    p["currency"] = currency
    p["fx_usd"] = usd_fx
    p["source_per_usd"] = source_per_usd
    total_gw = sum(num(l.get("gw")) for l in lines if num(l.get("gw")) > 0)
    total_fob = sum(fob_of(l) for l in lines if fob_of(l) > 0)
    out = []
    tot = {k: 0.0 for k in ("qty", "gw", "cbm", "fob", "freight", "cv_usd", "cv_kes", "tonnes",
                            "spec_kes", "adval", "duty", "excise", "vat", "idf", "mss", "eip", "total")}
    for l in lines:
        D, E, F = num(l.get("qty")), num(l.get("gw")), num(l.get("cbm"))
        G = fob_of(l)
        L, M = num(l.get("duty")), num(l.get("spec"))
        Q, R = num(l.get("exc_rate")), num(l.get("exc_amt"))
        S = (l.get("basis") or "kg")
        X = num(l.get("eip"))
        if total_gw > 0:
            H = 0.0 if E == 0 else E / total_gw * freight
        elif total_fob > 0 and G > 0:
            H = G / total_fob * freight
        else:
            H = 0.0
        if currency == "USD":
            I = 0.0 if G == 0 else G + H
            J = 0.0 if I == 0 else I * fx
        else:
            fob_usd = (G / source_per_usd) if source_per_usd else ((G * fx) / usd_fx if usd_fx else 0.0)
            I = 0.0 if G == 0 else fob_usd + H
            J = 0.0 if G == 0 else G * fx + H * usd_fx
        K = 0.0 if E == 0 else E / 1000
        N = 0.0 if L == 0 else (p["global_spec"] if M == 0 else M) * K * usd_fx
        O = 0.0 if J == 0 else L * J
        P = 0.0 if L == 0 else max(N, O)
        if J == 0:
            T = 0.0
        else:
            specific = (R * D if unit_basis(S) else R * E) if R > 0 else 0.0
            T = max(Q * (J + P), specific)
        U = 0.0 if J == 0 else p["vat"] * (J + P + T)
        V = 0.0 if J == 0 else p["idf"] * J
        W = 0.0 if E == 0 else p["mss"] * usd_fx * K
        Y = X * J
        Z = P + T + U + V + W + Y
        r = {"fob": G, "freight": H, "cv_usd": I, "cv_kes": J, "tonnes": K, "spec_kes": N,
             "adval": O, "duty": P, "excise": T, "vat": U, "idf": V, "mss": W, "eip": Y, "total": Z}
        out.append(r)
        for k in ("fob", "freight", "cv_usd", "cv_kes", "tonnes", "spec_kes", "adval", "duty",
                  "excise", "vat", "idf", "mss", "eip", "total"):
            tot[k] += r[k]
        tot["qty"] += D; tot["gw"] += E; tot["cbm"] += F
    return {"params": p, "lines": out, "totals": tot}
