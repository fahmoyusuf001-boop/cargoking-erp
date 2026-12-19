"use client";

import { useState } from "react";
import { UploadSlot } from "@/components/upload-slot";
import { DEPOSIT_REFUND_SLOT, money, shortAmount } from "@/lib/deposits";

export function RefundDepositForm({ id, blId, paid, currency, back }: { id: string; blId: string; paid: number; currency: string; back: string }) {
  const [received, setReceived] = useState(String(paid));
  const [open, setOpen] = useState(false);
  const amount = Number(received.replace(/,/g, ""));
  const gap = Number.isFinite(amount) ? money(paid - amount) : 0;
  const short = Number.isFinite(amount) ? shortAmount(paid, amount) : 0;
  return (
    <form action="/api/delivery/deposit" method="post" className="grid">
      <input type="hidden" name="action" value="refund" />
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="returnTo" value={back} />
      <button className="btn secondary tiny" type="button" onClick={() => setOpen((value) => !value)}>{open ? "Close" : "Mark refunded"}</button>
      {open ? (
        <>
          <label className="field">Collected by<input name="collectedBy" required /></label>
          <label className="field">Refund date<input type="date" name="refundDate" required /></label>
          <label className="field">Amount received<input name="received" inputMode="decimal" value={received} onChange={(event) => setReceived(event.target.value)} required /></label>
          {short > 0 ? (
            <>
              <p className="warn">Short amount {currency} {short.toLocaleString("en-KE")}</p>
              <label className="field">Reason for short refund<textarea name="shortReason" required /></label>
            </>
          ) : null}
          {gap < 0 ? (
            <label className="field">Amount received is more than the deposit. A note is required<textarea name="overNote" required /></label>
          ) : null}
          <UploadSlot blId={blId} slot={DEPOSIT_REFUND_SLOT} label="Refund proof (required)" />
          <button className="btn" type="submit">Save refund</button>
        </>
      ) : null}
    </form>
  );
}
