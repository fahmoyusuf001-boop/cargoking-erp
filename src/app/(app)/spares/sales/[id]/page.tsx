import { redirect } from "next/navigation";
import { canReceiveSpares, canRequestSpareDelete, canShareSparePendingInvoice } from "@/lib/permissions";
import { sparePendingUnpaid } from "@/lib/spares";
import { pendingSpareDeleteIds } from "@/server/spares-delete";
import { SpareDeleteRequest } from "@/components/spare-delete-request";
import { SPARE_CREDIT_TERMS, SPARE_OUTSIDE_TRUCK, spareTruckOwnerLine } from "@/lib/spares";
import { getCurrentUser } from "@/lib/session";
import { saleInvoiceDraft } from "@/server/spares";
import { SparesFlash, SparesNav } from "@/components/spares-nav";
import { DocLink } from "@/components/file-link";
import { SparePrintButton } from "@/components/spare-print-button";
import { SparePartLabel } from "@/components/spare-part-label";
import { SubmitButton } from "@/components/submit-button";

export default async function SpareSaleInvoicePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; error?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const { id } = await params;
  const query = await searchParams;
  const sale = await saleInvoiceDraft(user, id);
  const total = sale.lines.reduce((sum, line) => sum + line.qty * line.unitPriceKes, 0);
  const pendingShare = canShareSparePendingInvoice(user) && sparePendingUnpaid({ kind: sale.kind, status: sale.status, payMode: sale.payMode, invoiceStatus: sale.invoiceStatus, paidKes: sale.paidKes, totalKes: total });
  const pdf = `/api/spares/receipt?id=${sale.id}`;
  const canDelete = canRequestSpareDelete(user);
  const deleteEntity = sale.invoiceStatus === "INVOICED" ? "INVOICE" : "ISSUE";
  const waiting = canDelete ? await pendingSpareDeleteIds(deleteEntity, [sale.id]) : new Set<string>();
  return (
    <>
      <SparesNav user={user} title="Invoice and payment" />
      <SparesFlash ok={query.ok} error={query.error} />
      <section className="section">
        <h2>{sale.customer.name} · {sale.plate}</h2>
        <p>{spareTruckOwnerLine(sale.plate, sale.ownerName)}</p>
        {sale.outsideTruck ? <p className="flash bad">{SPARE_OUTSIDE_TRUCK}</p> : null}
        {sale.contactName || sale.contactPhone ? <p>Contact {sale.contactName || "—"} · {sale.contactPhone || "—"}</p> : null}
        <p>Job {sale.jobCardNo || "—"} · KES {total.toLocaleString("en-KE")}</p>
        {sale.repeatNote ? <p className="spares-repeat-warn">{sale.repeatNote}</p> : null}
        <ul>
          {sale.lines.map((line) => <li key={line.id}><SparePartLabel name={line.part.name} code={line.part.code} /> · {line.qty}</li>)}
        </ul>
      </section>
      {sale.invoiceStatus === "AWAITING_PAYMENT" && canReceiveSpares(user) ? (
        <form className="section spares-form" action="/api/spares" method="post">
          <input type="hidden" name="action" value="sale-pay" />
          <input type="hidden" name="back" value={`/spares/sales/${sale.id}`} />
          <input type="hidden" name="issueId" value={sale.id} />
          <p>Choose how this sale will be paid before the invoice is generated.{sale.outsideTruck ? " Outside trucks default to CASH or MPESA. CREDIT needs Admin approval." : ""}</p>
          <label className="spares-pay"><input type="radio" name="payMode" value="CASH" required defaultChecked={sale.outsideTruck} /> CASH</label>
          <label className="spares-pay"><input type="radio" name="payMode" value="MPESA" /> MPESA</label>
          <label className="field">M-PESA transaction code
            <input name="mpesaCode" placeholder="Optional" />
          </label>
          <label className="spares-pay"><input type="radio" name="payMode" value="CREDIT" /> CREDIT</label>
          {sale.outsideTruck ? (
            <>
              <label className="field">Contact name
                <input name="contactName" defaultValue={sale.contactName || ""} />
              </label>
              <label className="field">Contact phone
                <input name="contactPhone" defaultValue={sale.contactPhone || ""} />
              </label>
            </>
          ) : null}
          <label className="field">Credit term
            <select name="creditTerm" defaultValue="1W">
              {SPARE_CREDIT_TERMS.map((term) => <option key={term.key} value={term.key}>{term.label}</option>)}
            </select>
          </label>
          <label className="field">Custom due date
            <input type="date" name="customDate" />
          </label>
          <SubmitButton className="btn spares-big">Generate invoice</SubmitButton>
        </form>
      ) : null}
      {sale.invoiceStatus === "CREDIT_PENDING" ? <p className="flash bad">{sale.outsideTruck ? "Credit is waiting for Admin approval. The clerk cannot approve it." : "Credit is waiting for a Spares manager or admin. The clerk cannot approve it."}</p> : null}
      {pendingShare ? (
        <p className="spare-job-links"><DocLink className="btn" href={`/api/spares/pending?id=${sale.id}`} name={`PENDING UNPAID ${sale.plate}.pdf`}>Share PDF</DocLink></p>
      ) : null}
      {sale.invoiceStatus === "INVOICED" ? (
        <div className="row">
          <SparePrintButton href={pdf} />
          <DocLink className="btn" href={pdf} name={`${sale.invoiceNo || "AYG invoice"}.pdf`}>Share PDF</DocLink>
          <p>Payment {sale.payMode}{sale.mpesaCode ? ` · ${sale.mpesaCode}` : ""}{sale.dueDate ? ` · Due ${sale.dueDate.toISOString().slice(0, 10)}` : ""}</p>
        </div>
      ) : null}
      {canDelete ? (
        <section className="section">
          <SpareDeleteRequest entity={deleteEntity} entityId={sale.id} back={`/spares/sales/${sale.id}`} waiting={waiting.has(sale.id)} canRequest />
        </section>
      ) : null}
    </>
  );
}
