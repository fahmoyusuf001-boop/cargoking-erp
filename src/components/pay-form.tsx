"use client";

import { useEffect, useState } from "react";
import { amountOrZero, toKsh, type MoneyCurrency } from "@/lib/office";
import type { InvoiceCheck } from "@/lib/shipping-invoice";
import { InvoiceCheckBanner } from "@/components/invoice-check-banner";
import { UploadSlot } from "@/components/upload-slot";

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
  const [invoiceReady, setInvoiceReady] = useState(hasInvoice);
  const [check, setCheck] = useState<InvoiceCheck | null>(null);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const value = amountOrZero(amount);
  const ready = invoiceReady && value > 0;
  const ksh = toKsh(value, currency, fxRate);
  const flagged = Boolean(check?.flagged);

  async function runCheck() {
    if (!invoiceReady || !(value > 0)) {
      setCheck(null);
      return;
    }
    setChecking(true);
    try {
      const body = new FormData();
      body.set("blId", blId);
      body.set("amount", String(value));
      body.set("currency", currency);
      const response = await fetch("/api/delivery/invoice-check", {
        method: "POST",
        body,
        credentials: "include",
        headers: { accept: "application/json" },
      });
      const payload = (await response.json().catch(() => null)) as { check?: InvoiceCheck; error?: string } | null;
      if (!response.ok || !payload?.check) {
        setError(payload?.error || "The invoice could not be checked");
        setCheck(null);
        return;
      }
      setError("");
      setCheck(payload.check);
    } finally {
      setChecking(false);
    }
  }

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void runCheck();
    }, 250);
    return () => window.clearTimeout(timer);
    // Recheck when the typed amount, currency, or attached invoice changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [amount, currency, invoiceReady, blId]);

  async function submit(proceedAnyway: boolean) {
    if (!ready || blocked) return;
    setPending(true);
    setError("");
    try {
      const body = new FormData();
      body.set("blId", blId);
      body.set("amount", String(value));
      body.set("currency", currency);
      if (proceedAnyway) body.set("proceedAnyway", "1");
      const response = await fetch("/api/delivery/pay", {
        method: "POST",
        body,
        credentials: "include",
        headers: { accept: "application/json" },
      });
      const payload = (await response.json().catch(() => null)) as { error?: string; check?: InvoiceCheck; message?: string } | null;
      if (response.status === 409 && payload?.check) {
        setCheck(payload.check);
        setError("");
        return;
      }
      if (!response.ok) {
        setError(payload?.error || "Payment was not requested");
        return;
      }
      window.location.href = "/delivery?tab=approval";
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="grid">
      <UploadSlot
        blId={blId}
        slot="doinvoice:shipping"
        label="Shipping invoice (required)"
        back={`/delivery/${blId}`}
        onStored={() => {
          setInvoiceReady(true);
          setCheck(null);
        }}
      />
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
      {!invoiceReady ? <p className="flash bad">Invoice required</p> : null}
      {blocked ? <p className="flash bad">{blocked}</p> : null}
      {checking ? <p className="muted">Checking the shipping invoice…</p> : null}
      {check ? <InvoiceCheckBanner check={check} audience="submit" /> : null}
      {error ? <p className="flash bad" role="alert">{error}</p> : null}
      <div className="row">
        <button className="btn" type="button" disabled={!ready || Boolean(blocked) || pending || flagged} onClick={() => void submit(false)}>
          {resubmit ? "Re-do and request payment" : "Request payment"}
        </button>
        {flagged ? (
          <button className="btn secondary" type="button" disabled={!ready || Boolean(blocked) || pending} onClick={() => void submit(true)}>
            Proceed anyway
          </button>
        ) : null}
      </div>
      {flagged ? <p className="muted">You can correct the amount above, replace the invoice, or proceed anyway.</p> : null}
    </div>
  );
}
