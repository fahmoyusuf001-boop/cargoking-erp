import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { DoStatusForm } from "@/components/do-status-form";
import { HistoryPanel } from "@/components/history-panel";
import { PayForm } from "@/components/pay-form";
import { FileLink } from "@/components/file-link";
import { UploadSlot } from "@/components/upload-slot";
import { formatDisplayDate } from "@/lib/dates";
import { nairobiDateTimeLocal } from "@/lib/dates";
import { EXTRA_CHARGE_TYPES, chargeLabel, doInvoiceSlot, POP_SLOT, toKsh } from "@/lib/office";
import { can } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { auditTrail, getDelivery } from "@/server/flow-store";

export default async function DeliveryFilePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string; ok?: string; error?: string; extra?: string }> }) {
  const user = (await getCurrentUser())!;
  if (!can(user, "DELIVERY", "view")) redirect("/");
  const { id } = await params;
  const query = await searchParams;
  const row = await getDelivery(user, id);
  if (!row) notFound();
  const editable = can(user, "DELIVERY", "edit");
  const history = await auditTrail(row.id, user);
  const stamp = (name?: string | null, at?: Date | string | null) => (name && at ? `${name} · ${String(at).slice(0, 16).replace("T", " ")}` : "");
  const payment = row.payment;
  const showStatus = query.tab === "status" || row.approved;
  return (
    <>
      {query.ok ? <p className="flash good">{query.ok}</p> : null}
      {query.error ? <p className="flash bad">{query.error}</p> : null}
      <div className="page-head">
        <div>
          <p className="label">Delivery Order · {row.clientLabel}</p>
          <h1>{row.blNumber} {row.urgent ? <span className="pill red">Urgent</span> : null}</h1>
          <p>{row.consigneeName} · {row.cargoType === "LOOSE" ? "LOOSE CARGO" : "CONTAINERIZED"} · {row.summary}</p>
          {row.tag ? <p className={`pill ${row.tag.startsWith("DANGEROUS") ? "red" : "amber"}`}>{row.tag}</p> : null}
          {row.openTop ? <p className="pill red">OPEN TOP</p> : null}
          {row.reefer ? <p className="pill red">REEFER</p> : null}
          {row.reefer && row.plug ? <p>{row.plug}</p> : null}
          {row.hold ? <p>{row.hold}</p> : null}
          {row.dangerousConfirmedBy ? <p className="muted">Confirmed by {row.dangerousConfirmedBy}, {row.dangerousConfirmedAt?.slice(0, 10)}</p> : null}
        </div>
        <div className="row">
          <Link className="btn secondary" href={`/files/${row.id}/audit`}>Audit</Link>
          <Link className="btn secondary" href="/delivery">Back</Link>
        </div>
      </div>
      <section className="section">
        <div className="kvs">
          <span>Received</span><b>{formatDisplayDate(row.dateReceived)}</b>
          <span>ETA</span><b>{formatDisplayDate(row.eta)}</b>
          <span>Gate in</span><b>{formatDisplayDate(row.gateInDate)}</b>
          <span>Client</span><b>{row.clientLabel}</b>
        </div>
      </section>

      <section className="section" id="payment">
        <h2>Shipping charges</h2>
        {payment?.status === "PENDING" ? <p className="pill amber">With Accounts for approval</p> : null}
        {payment?.status === "APPROVED" ? <p className="pill green">Approved · {payment.currency} {Number(payment.amount).toLocaleString("en-KE")} = KSH {toKsh(Number(payment.amount), payment.currency === "USD" ? "USD" : "KSH", row.fxRate).toLocaleString("en-KE")}</p> : null}
        {payment?.status === "REJECTED" ? (
          <>
            <p className="flash bad">Rejected: {payment.rejectReason}</p>
            {editable ? (
              <form action="/api/delivery/redo" method="post">
                <input type="hidden" name="paymentId" value={payment.id} />
                <button className="btn" type="submit">Re-do</button>
              </form>
            ) : null}
          </>
        ) : null}
        {(!payment || payment.status === "DRAFT") && editable ? (
          <>
            <UploadSlot blId={row.id} slot={doInvoiceSlot()} label="Shipping invoice (required)" back={`/delivery/${row.id}`} />
            {row.files.filter((file) => file.slotKey === doInvoiceSlot()).map((file) => (
              <div key={file.id} className={`fileline ${file.superseded ? "old" : ""}`}>
                <FileLink file={file} />
                <span>v{file.version} · {file.uploadedBy} · {file.uploadedAt.slice(0, 16).replace("T", " ")}{file.superseded ? " · replaced" : ""}</span>
              </div>
            ))}
            <PayForm blId={row.id} hasInvoice={row.hasShippingInvoice} fxRate={row.fxRate} amountDefault={payment ? Number(payment.amount) : undefined} currencyDefault={payment?.currency === "USD" ? "USD" : "KSH"} />
          </>
        ) : null}
      </section>

      <section className="section">
        <h2>Extra charges</h2>
        <p className="muted">Detention, guarantee validation, or another charge. Each one needs an invoice and is labelled with its type, not as a DO payment.</p>
        {row.extras.map((extra) => (
          <div key={extra.id}>
            <p><b>{chargeLabel(extra.kind, extra.chargeType, extra.description)}</b> · {extra.currency} {Number(extra.amount).toLocaleString("en-KE")} · {extra.status}</p>
            {extra.status === "REJECTED" ? <p className="flash bad">{extra.rejectReason}</p> : null}
            {extra.status === "REJECTED" && editable ? (
              <form action="/api/delivery/redo" method="post">
                <input type="hidden" name="paymentId" value={extra.id} />
                <button className="btn secondary" type="submit">Re-do</button>
              </form>
            ) : null}
            {(extra.status === "DRAFT" || query.extra === extra.id) && editable ? (
              <>
                <UploadSlot blId={row.id} slot={doInvoiceSlot(extra.id)} label="Invoice (required)" back={`/delivery/${row.id}?extra=${extra.id}`} />
                <form action="/api/delivery/extra" method="post">
                  <input type="hidden" name="paymentId" value={extra.id} />
                  <button className="btn" type="submit">Send to Accounts</button>
                </form>
              </>
            ) : null}
            {row.files.filter((file) => file.slotKey === doInvoiceSlot(extra.id)).map((file) => (
              <div key={file.id} className={`fileline ${file.superseded ? "old" : ""}`}>
                <FileLink file={file} />
                <span>v{file.version}{file.superseded ? " · replaced" : ""}</span>
              </div>
            ))}
          </div>
        ))}
        {editable ? (
          <form action="/api/delivery/extra" method="post" className="form-grid">
            <input type="hidden" name="blId" value={row.id} />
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

      {showStatus && row.approved ? (
        <section className="section" id="status">
          <h2>D.O status</h2>
          {row.doRecord?.issued ? (
            <>
              <p>DO expiry: {formatDisplayDate(row.doExpiry) || "—"} <span className={`pill ${row.doState === "overdue" || row.doState === "soon" ? "red" : "ink"}`}>{row.doState}</span></p>
              <p>Guarantee expiry: {formatDisplayDate(row.guaranteeExpiry) || "—"} <span className={`pill ${row.guaranteeState === "overdue" || row.guaranteeState === "soon" ? "red" : "ink"}`}>{row.guaranteeState}</span></p>
            </>
          ) : null}
          <p>Entry number {row.entryNumber || "—"}</p>
          {editable ? (
            <DoStatusForm
              blId={row.id}
              paid={Boolean(row.doRecord?.paid)}
              lodged={Boolean(row.doRecord?.lodged)}
              telex={Boolean(row.doRecord?.telexConfirmed)}
              telexBy={row.doRecord?.telexConfirmedBy ?? ""}
              issued={Boolean(row.doRecord?.issued)}
              doExpiry={row.doExpiry ?? ""}
              guaranteeExpiry={row.guaranteeExpiry ?? ""}
              hasGuarantee={row.hasGuarantee}
              hasPop={row.files.some((file) => file.slotKey === POP_SLOT && !file.superseded && !file.missingNote)}
              paidAt={row.doRecord?.paidAt ? row.doRecord.paidAt.toISOString().slice(0, 16) : nairobiDateTimeLocal()}
              stamps={{
                paid: stamp(row.doRecord?.paidByName, row.doRecord?.paidAt),
                lodged: stamp(row.doRecord?.lodgedByName, row.doRecord?.lodgedAt),
                telex: stamp(row.doRecord?.telexConfirmedBy, row.doRecord?.telexAt),
                issued: stamp(row.doRecord?.issuedByName, row.doRecord?.issuedAt),
              }}
              files={row.files}
            />
          ) : null}
          <HistoryPanel rows={history} />
        </section>
      ) : null}
    </>
  );
}
