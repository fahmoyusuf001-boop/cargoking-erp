"use client";

import { useState } from "react";
import { amountOrZero, toKsh, type MoneyCurrency } from "@/lib/office";

export function PayForm({
  blId,
  hasInvoice,
  fxRate,
  currencyDefault,
  amountDefault,
  blocked,
  resubmit,
}: {
  blId: string;
  hasInvoice: boolean;
  fxRate: number;
  currencyDefault?: MoneyCurrency;
  amountDefault?: number;
  blocked?: string | null;
  resubmit?: boolean;
}) {
  const [amount, setAmount] = useState(amountDefault ? String(amountDefault) : "");
  const [currency, setCurrency] = useState<MoneyCurrency>(currencyDefault || "KSH");
  const value = amountOrZero(amount);
  const ready = hasInvoice && value > 0;
  const ksh = toKsh(value, currency, fxRate);
  return (
    <form action="/api/delivery/pay" method="post" className="grid">
      <input type="hidden" name="blId" value={blId} />
      <label className="field">
        Shipping charges
        <input name="amount" inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} />
      </label>
      <label className="field">
        Currency
        <select name="currency" value={currency} onChange={(event) => setCurrency(event.target.value as MoneyCurrency)}>
          <option value="KSH">KSH</option>
          <option value="USD">USD</option>
        </select>
      </label>
      {currency === "USD" ? <p>USD {value.toLocaleString("en-KE")} × {fxRate} = KSH {ksh.toLocaleString("en-KE")}</p> : null}
      {!hasInvoice ? <p className="flash bad">Invoice required</p> : null}
      {blocked ? <p className="flash bad">{blocked}</p> : null}
      <button className="btn" type="submit" disabled={!ready || Boolean(blocked)}>{resubmit ? "Re-do and request payment" : "Request payment"}</button>
    </form>
  );
}
