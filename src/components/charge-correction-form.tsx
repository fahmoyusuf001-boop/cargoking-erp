import { EXTRA_CHARGE_TYPES } from "@/lib/office";

export function ChargeCorrectionForm({
  paymentId,
  back,
  canApply,
  pending,
  currency,
  chargeType,
  kind,
}: {
  paymentId: string;
  back: string;
  canApply: boolean;
  pending: boolean;
  currency: string;
  chargeType: string;
  kind: string;
}) {
  if (pending) return <p className="pill amber">Correction waiting for Admin</p>;
  return (
    <details>
      <summary>{canApply ? "Correct this charge" : "Request correction"}</summary>
      <form action="/api/accounting/correction" method="post" className="grid">
        <input type="hidden" name="paymentId" value={paymentId} />
        <input type="hidden" name="back" value={back} />
        <label className="field">What should change?
          <select name="correctionAction" required defaultValue="VOID">
            <option value="VOID">Void / cancel this charge</option>
            <option value="EDIT">Edit amount, type, or paid details</option>
          </select>
        </label>
        <label className="field">Reason
          <input name="reason" required minLength={8} placeholder="Why this charge should change" />
        </label>
        <label className="field">Amount (blank keeps {currency})
          <input name="amount" inputMode="decimal" />
        </label>
        <label className="field">Currency
          <select name="currency" defaultValue="">
            <option value="">Keep {currency}</option>
            <option>USD</option>
            <option>KSH</option>
          </select>
        </label>
        {kind === "EXTRA" ? (
          <label className="field">Type
            <select name="chargeType" defaultValue="">
              <option value="">Keep {chargeType}</option>
              {EXTRA_CHARGE_TYPES.map((type) => <option key={type.key} value={type.key}>{type.label}</option>)}
            </select>
          </label>
        ) : null}
        <label className="field">Description (blank keeps the current one)
          <input name="description" />
        </label>
        <label className="field">Paid amount (blank keeps it)
          <input name="paidAmount" inputMode="decimal" />
        </label>
        <label className="field">Paid at (blank keeps it)
          <input type="datetime-local" name="paidAt" />
        </label>
        <div className="row">
          <button className="btn secondary" name="mode" value="request" type="submit">Request correction</button>
          {canApply ? <button className="btn" name="mode" value="apply" type="submit">Apply now</button> : null}
        </div>
        <p className="muted">A request does not change the charge or the statement until an Admin approves it.</p>
      </form>
    </details>
  );
}
