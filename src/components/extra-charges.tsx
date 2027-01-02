import { ChargeCorrectionForm } from "@/components/charge-correction-form";
import { DocLink, FileLink } from "@/components/file-link";
import { RecordPaymentForm } from "@/components/record-payment-form";
import { UploadSlot } from "@/components/upload-slot";
import { formatNairobiDateTime } from "@/lib/dates";
import { EXTRA_CHARGE_TYPES, chargeLabel, doInvoiceSlot, extraPopSlot, unpaidApprovedExtra } from "@/lib/office";

type ExtraRow = {
  id: string;
  kind: string;
  chargeType: string;
  description: string | null;
  currency: string;
  amount: { toString(): string } | number;
  status: string;
  rejectReason?: string | null;
  paidAmount: { toString(): string } | number | null;
  paidAt: Date | string | null;
  paidByName?: string | null;
};

type KeptFile = { id: string; slotKey: string; fileName: string; superseded: boolean; missingNote?: string | null; version?: number };

export function ExtraCharges({
  blId,
  editable,
  canCorrect,
  canApply,
  pendingIds,
  extras,
  files,
  highlight,
  paidAtDefault,
}: {
  blId: string;
  editable: boolean;
  canCorrect: boolean;
  canApply: boolean;
  pendingIds: string[];
  extras: ExtraRow[];
  files: KeptFile[];
  highlight?: string;
  paidAtDefault: string;
}) {
  const back = `/delivery/${blId}`;
  return (
    <section className="section" id="extras">
      <h2>Extra charges</h2>
      <p className="muted">Detention, demurrage, storage, or another charge. It can be added after the delivery order is issued or paid. Accounts still approves it, and each approved charge is paid on its own.</p>
      {extras.map((extra) => {
        const currency = extra.currency === "USD" ? "USD" : "KSH";
        const amount = Number(extra.amount);
        const paid = extra.paidAmount == null ? null : Number(extra.paidAmount);
        const label = chargeLabel(extra.kind, extra.chargeType, extra.description);
        const invoiceFiles = files.filter((file) => file.slotKey === doInvoiceSlot(extra.id));
        const pop = files.find((file) => file.slotKey === extraPopSlot(extra.id) && !file.superseded && !file.missingNote);
        const unpaid = unpaidApprovedExtra({ kind: extra.kind, status: extra.status, paidAmount: extra.paidAmount });
        return (
          <div key={extra.id}>
            <p>
              <span className="pill amber">ADDITIONAL</span> <b>{label}</b> · {currency} {amount.toLocaleString("en-KE")} · {extra.status === "VOID" ? "Voided" : extra.status}
            </p>
            {extra.status === "REJECTED" && extra.rejectReason ? <p className="flash bad">{extra.rejectReason}</p> : null}
            {paid != null && extra.status !== "VOID" ? (
              <p className="flash good">
                Paid {currency} {paid.toLocaleString("en-KE")}
                {extra.paidAt ? ` · ${formatNairobiDateTime(extra.paidAt)}` : ""}
                {extra.paidByName ? ` · ${extra.paidByName}` : ""}
                {pop ? <> · <DocLink href={`/api/attachments/${pop.id}`}>Proof of payment</DocLink></> : null}
              </p>
            ) : null}
            {extra.status === "REJECTED" && editable ? (
              <form action="/api/delivery/redo" method="post">
                <input type="hidden" name="paymentId" value={extra.id} />
                <button className="btn secondary" type="submit">Re-do</button>
              </form>
            ) : null}
            {(extra.status === "DRAFT" || highlight === extra.id) && editable ? (
              <>
                <UploadSlot blId={blId} slot={doInvoiceSlot(extra.id)} label="Invoice (required)" back={`${back}?extra=${extra.id}`} />
                <form action="/api/delivery/extra" method="post">
                  <input type="hidden" name="paymentId" value={extra.id} />
                  <button className="btn" type="submit">Send to Accounts</button>
                </form>
              </>
            ) : null}
            {unpaid && editable ? (
              <RecordPaymentForm
                blId={blId}
                paymentId={extra.id}
                slot={extraPopSlot(extra.id)}
                currency={currency}
                approved={amount}
                hasPop={Boolean(pop)}
                existingPop={pop ? { id: pop.id, fileName: pop.fileName } : null}
                paidAt={paidAtDefault}
                intro={`Approved ${currency} ${amount.toLocaleString("en-KE")}. This payment is only for this extra charge. The delivery order stays as it is.`}
                submitLabel="Record payment"
              />
            ) : null}
            {(extra.status === "APPROVED" || paid != null) && extra.status !== "VOID" && canCorrect ? (
              <ChargeCorrectionForm
                paymentId={extra.id}
                back={back}
                canApply={canApply}
                pending={pendingIds.includes(extra.id)}
                currency={currency}
                chargeType={extra.chargeType}
                kind={extra.kind}
              />
            ) : null}
            {invoiceFiles.map((file) => (
              <div key={file.id} className={`fileline ${file.superseded ? "old" : ""}`}>
                <FileLink file={file} />
                <span>{file.version ? `v${file.version}` : "Invoice"}{file.superseded ? " · replaced" : ""}</span>
              </div>
            ))}
          </div>
        );
      })}
      {editable ? (
        <form action="/api/delivery/extra" method="post" className="form-grid">
          <input type="hidden" name="blId" value={blId} />
          <input type="hidden" name="additional" value="1" />
          <label className="field"><input type="checkbox" name="confirmAdditional" required /> This is an additional charge, not a second shipping payment</label>
          <label className="field">Type
            <select name="chargeType" required>
              {EXTRA_CHARGE_TYPES.map((type) => <option key={type.key} value={type.key}>{type.label}</option>)}
            </select>
          </label>
          <label className="field">Description (required for Other)<input name="description" /></label>
          <label className="field">Amount<input name="amount" inputMode="decimal" required /></label>
          <label className="field">Currency
            <select name="currency"><option>KSH</option><option>USD</option></select>
          </label>
          <button className="btn secondary" type="submit">Add charge</button>
        </form>
      ) : null}
    </section>
  );
}
