"use client";

import { useState } from "react";
import { InvoiceCheckBanner } from "@/components/invoice-check-banner";
import type { InvoiceCheck } from "@/lib/shipping-invoice";

export function ApprovePaymentForm({
  paymentId,
  duplicate,
  admin,
  invoiceCheck,
  proceeded,
}: {
  paymentId: string;
  duplicate: boolean;
  admin: boolean;
  invoiceCheck: InvoiceCheck | null;
  proceeded: boolean;
}) {
  const [ask, setAsk] = useState(false);
  const [acked, setAcked] = useState(false);
  const flagged = Boolean(invoiceCheck?.flagged);

  if (duplicate && !admin) {
    return (
      <>
        <p className="flash bad">Possible double payment. An Admin must approve with a reason.</p>
        <form action="/api/accounting/decide" method="post" className="row">
          <input type="hidden" name="paymentId" value={paymentId} />
          <input type="hidden" name="decision" value="reject" />
          <input name="reason" required placeholder="Reason to reject" />
          <button className="btn secondary" type="submit">Reject</button>
        </form>
      </>
    );
  }

  return (
    <>
      <form
        action="/api/accounting/decide"
        method="post"
        className="row"
        onSubmit={(event) => {
          if (!flagged) return;
          if (ask && acked) return;
          event.preventDefault();
          setAsk(true);
        }}
      >
        <input type="hidden" name="paymentId" value={paymentId} />
        <input type="hidden" name="decision" value="approve" />
        {flagged && acked ? <input type="hidden" name="invoiceAck" value="1" /> : null}
        {duplicate ? <input name="overrideReason" required placeholder="Reason to override the duplicate" /> : null}
        <button className="btn" type="submit">Approve</button>
      </form>
      <form action="/api/accounting/decide" method="post" className="row">
        <input type="hidden" name="paymentId" value={paymentId} />
        <input type="hidden" name="decision" value="reject" />
        <input name="reason" required placeholder="Reason to reject" />
        <button className="btn secondary" type="submit">Reject</button>
      </form>
      {ask && invoiceCheck ? (
        <div className="modal-back" role="presentation">
          <div className="modal invoice-ack-modal" role="dialog" aria-modal="true" aria-labelledby={`invoice-ack-${paymentId}`}>
            <h2 id={`invoice-ack-${paymentId}`}>Invoice warning</h2>
            <InvoiceCheckBanner check={invoiceCheck} proceeded={proceeded} audience="accounts" />
            <label className="tick">
              <input type="checkbox" checked={acked} onChange={(event) => setAcked(event.target.checked)} />
              I have reviewed this shipping invoice warning
            </label>
            <div className="row">
              <button className="btn secondary" type="button" onClick={() => { setAsk(false); setAcked(false); }}>Cancel</button>
              <button
                className="btn"
                type="button"
                disabled={!acked}
                onClick={() => {
                  const form = document.createElement("form");
                  form.method = "post";
                  form.action = "/api/accounting/decide";
                  const fields: Record<string, string> = { paymentId, decision: "approve", invoiceAck: "1" };
                  for (const [name, value] of Object.entries(fields)) {
                    const input = document.createElement("input");
                    input.type = "hidden";
                    input.name = name;
                    input.value = value;
                    form.appendChild(input);
                  }
                  document.body.appendChild(form);
                  form.submit();
                }}
              >
                Confirm approval
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
