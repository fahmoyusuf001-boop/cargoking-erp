import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { DoStatusForm } from "@/components/do-status-form";
import { HistoryPanel } from "@/components/history-panel";
import { PayForm } from "@/components/pay-form";
import { RecordPaymentForm } from "@/components/record-payment-form";
import { DocLink, FileLink } from "@/components/file-link";
import { DoPerformanceMark } from "@/components/do-performance-mark";
import { IssuedDoRecord } from "@/components/issued-do-record";
import { UploadSlot } from "@/components/upload-slot";
import { DepositFields } from "@/components/deposit-fields";
import { formatDisplayDate, formatNairobiDateTime, formatNairobiStamp, isoDate, nairobiDateTimeLocal, nairobiToday } from "@/lib/dates";
import { depositAnswerOf } from "@/lib/deposits";
import { prisma } from "@/lib/prisma";
import { EXTRA_CHARGE_TYPES, GUARANTEE_SLOT, chargeLabel, doInvoiceSlot, POP_SLOT, toKsh } from "@/lib/office";
import { deliveryClock, scoreDo } from "@/lib/do-performance";
import { telexAnswerOf } from "@/lib/office";
import { can } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { getDoPerformanceRules, stepActorsByBl } from "@/server/do-performance";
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
  const stamp = (name?: string | null, at?: Date | string | null) => (name && at ? `${name} · ${formatNairobiStamp(at)}` : "");
  const payment = row.payment;
  const showPayForm = editable && (!payment || payment.status === "DRAFT" || payment.status === "REJECTED");
  const showRecord = editable && payment?.status === "APPROVED" && !row.doRecord?.paid;
  const showStatus = Boolean(row.doRecord?.paid);
  const people = showStatus ? await prisma.user.findMany({ where: { active: true, deletedAt: null }, select: { id: true, name: true }, orderBy: { name: "asc" } }) : [];
  const telex = telexAnswerOf(row.doRecord?.telexConfirmed);
  const deposit = showStatus ? await prisma.containerDeposit.findUnique({ where: { blId: row.id } }) : null;
  const depositProof = row.files.find((file) => file.slotKey === "depositproof" && !file.superseded && !file.missingNote) || null;
  const depositProps = {
    blId: row.id,
    answer: depositAnswerOf(row.doRecord?.containerDepositNeeded),
    shippingLine: deposit?.shippingLine || row.shippingLine,
    amount: deposit ? String(Number(deposit.amount)) : "",
    currency: deposit?.currency || "USD",
    approvedBy: deposit?.approvedBy || "",
    paidOn: deposit ? isoDate(deposit.paidOn) || "" : "",
    today: nairobiToday(),
    hasProof: Boolean(depositProof),
    proof: depositProof ? { id: depositProof.id, fileName: depositProof.fileName } : null,
    readOnly: !editable,
  };
  const issued = Boolean(row.doRecord?.issued);
  const kept = row.files.filter((file) => !file.superseded && !file.missingNote);
  const [rules, actors] = await Promise.all([getDoPerformanceRules(), stepActorsByBl([row.id])]);
  const performance = scoreDo(deliveryClock({
    id: row.id,
    blNumber: row.blNumber,
    client: row.clientLabel,
    consignee: row.consigneeName,
    issued,
    receivedAt: row.receivedAt,
    etaAt: row.etaAt,
    dischargeAt: row.dischargeAt,
    gateAt: row.gateAt,
    popAt: row.popAt,
    popBy: row.popBy,
    requestedAt: row.requestedAt,
    requestedBy: row.requestedBy,
    approvedAt: payment?.status === "APPROVED" ? payment.reviewedAt : null,
    approvedBy: row.reviewedByName,
    paidAt: row.doRecord?.paid ? row.doRecord.paidAt : null,
    paidBy: row.doRecord?.paidByName || "",
    lodgedAt: row.doRecord?.lodged ? row.doRecord.lodgedAt : null,
    lodgedBy: row.doRecord?.lodgedByName || "",
    telexAt: row.doRecord?.telexConfirmed ? row.doRecord.telexAt : null,
    telexBy: row.doRecord?.telexConfirmedBy || "",
    issuedAt: issued ? row.doRecord?.issuedAt : null,
    issuedBy: row.doRecord?.issuedByName || "",
    actors: actors.get(row.id),
  }), rules);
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
          {row.dangerousConfirmedBy ? <p className="muted">Confirmed by {row.dangerousConfirmedBy}, {formatDisplayDate(isoDate(row.dangerousConfirmedAt))}</p> : null}
        </div>
        <div className="row">
          <Link className="btn secondary" href={`/files/${row.id}/audit`}>Audit</Link>
          <Link className="btn secondary" href={issued ? "/delivery?tab=issued" : "/delivery"}>Back</Link>
        </div>
      </div>
      {issued ? (
        <>
        <IssuedDoRecord mark={performance} record={{
          id: row.id,
          blNumber: row.blNumber,
          client: row.clientLabel,
          consignee: row.consigneeName,
          containers: row.containers.map((container) => ({ size: container.size, number: container.number })),
          shippingLine: row.shippingLine,
          gateIn: row.gateInDate,
          discharge: row.dischargeDate,
          received: row.dateReceived,
          eta: row.eta,
          paidAt: row.doRecord?.paidAt ?? null,
          paidBy: row.doRecord?.paidByName || "",
          lodgedAt: row.doRecord?.lodgedAt ?? null,
          lodgedBy: row.doRecord?.lodgedByName || "",
          telexAt: row.doRecord?.telexAt ?? null,
          telexBy: row.doRecord?.telexConfirmedBy || "",
          issuedAt: row.doRecord?.issuedAt ?? null,
          issuedBy: row.doRecord?.issuedByName || "",
          doExpiry: row.doExpiry,
          guaranteeExpiry: row.guaranteeExpiry,
          guaranteeNumber: row.doRecord?.guaranteeNumber || "",
          guaranteeDepot: row.doRecord?.guaranteeDepot || "",
          currency: payment?.currency === "USD" ? "USD" : "KSH",
          amount: payment ? Number(payment.amount) : 0,
          approvedAmount: payment?.approvedAmount == null ? null : Number(payment.approvedAmount),
          status: payment?.status || "—",
          reviewedBy: row.reviewedByName,
          reviewedAt: payment?.reviewedAt ?? null,
          shippingFiles: kept.filter((file) => file.slotKey === doInvoiceSlot()),
          pops: kept.filter((file) => file.slotKey === POP_SLOT),
          guaranteeFiles: kept.filter((file) => file.slotKey === GUARANTEE_SLOT),
          extras: row.extras.map((extra) => ({
            id: extra.id,
            label: chargeLabel(extra.kind, extra.chargeType, extra.description),
            currency: extra.currency === "USD" ? "USD" : "KSH",
            amount: Number(extra.amount),
            status: extra.status,
            files: kept.filter((file) => file.slotKey === doInvoiceSlot(extra.id)),
          })),
        }} />
        <section className="section">
          <h2>Container deposit</h2>
          <p>Saving this does not move the delivery order.</p>
          <form action="/api/delivery/deposit" method="post" className="grid">
            <input type="hidden" name="action" value="answer" />
            <input type="hidden" name="blId" value={row.id} />
            <input type="hidden" name="returnTo" value={`/delivery/${row.id}`} />
            <DepositFields {...depositProps} />
            {editable ? <button className="btn" type="submit">Save container deposit</button> : null}
          </form>
        </section>
        </>
      ) : (<>
      {row.doRecord?.paid ? <section className="section"><DoPerformanceMark score={performance} /></section> : null}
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
          <p className="flash bad">Rejected{row.reviewedByName ? ` by ${row.reviewedByName}` : ""}{payment.reviewedAt ? ` · ${formatNairobiDateTime(payment.reviewedAt)}` : ""}: {payment.rejectReason}</p>
        ) : null}
        {row.paymentBlock && !showRecord ? <p className="flash bad">{row.paymentBlock}</p> : null}
        {showPayForm ? (
          <>
            <UploadSlot blId={row.id} slot={doInvoiceSlot()} label="Shipping invoice (required)" back={`/delivery/${row.id}`} />
            {row.files.filter((file) => file.slotKey === doInvoiceSlot()).map((file) => (
              <div key={file.id} className={`fileline ${file.superseded ? "old" : ""}`}>
                <FileLink file={file} />
                <span>v{file.version} · {file.uploadedBy} · {formatNairobiStamp(file.uploadedAt)}{file.superseded ? " · replaced" : ""}</span>
              </div>
            ))}
            <PayForm blId={row.id} hasInvoice={row.hasShippingInvoice} fxRate={row.fxRate} amountDefault={payment ? Number(payment.amount) : undefined} currencyDefault={payment?.currency === "USD" ? "USD" : "KSH"} blocked={payment?.status === "REJECTED" ? null : row.paymentBlock} resubmit={payment?.status === "REJECTED"} />
          </>
        ) : null}
        {(() => {
          const pop = row.files.find((file) => file.slotKey === POP_SLOT && !file.superseded && !file.missingNote);
          return (
            <>
              {showRecord && payment ? (
                <RecordPaymentForm blId={row.id} currency={payment.currency} approved={Number(payment.approvedAmount ?? payment.amount)} hasPop={Boolean(pop)} existingPop={pop ? { id: pop.id, fileName: pop.fileName } : null} paidAt={nairobiDateTimeLocal()} />
              ) : null}
              {pop && !showRecord ? <p className="flash good">Proof of payment attached: {pop.fileName} <DocLink href={`/api/attachments/${pop.id}`}>View</DocLink></p> : null}
            </>
          );
        })()}
      </section>

      <section className="section">
        <h2>Extra charges</h2>
        <p className="muted">ADDITIONAL charge on this BL (demurrage, detention, storage, or other). It is not a second shipping payment. Accounts still has to approve it.</p>
        {row.extras.map((extra) => (
          <div key={extra.id}>
            <p><span className="pill amber">ADDITIONAL</span> <b>{chargeLabel(extra.kind, extra.chargeType, extra.description)}</b> · {extra.currency} {Number(extra.amount).toLocaleString("en-KE")} · {extra.status}</p>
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

      {showStatus ? (
        <section className="section" id="status">
          <h2>D.O status</h2>
          {row.doRecord?.issued ? (
            <>
              <p>DO expiry: {formatDisplayDate(row.doExpiry) || "—"} <span className={`pill ${row.doState === "overdue" || row.doState === "soon" ? "red" : "ink"}`}>{row.doState}</span></p>
              <p>Guarantee expiry: {formatDisplayDate(row.guaranteeExpiry) || "—"} <span className={`pill ${row.guaranteeState === "overdue" || row.guaranteeState === "soon" ? "red" : "ink"}`}>{row.guaranteeState}</span></p>
            </>
          ) : null}
          <p>Entry number {row.entryNumber || "—"}</p>
          <DoStatusForm
            blId={row.id}
            lodged={Boolean(row.doRecord?.lodged)}
            telex={telex}
            telexBy={row.doRecord?.telexConfirmedBy ?? ""}
            askedWho={row.doRecord?.telexAskedWho ?? ""}
            followUpId={row.doRecord?.telexFollowUpId ?? ""}
            currentUserId={user.id}
            people={people}
            issued={Boolean(row.doRecord?.issued)}
            doExpiry={row.doExpiry ?? ""}
            guaranteeExpiry={row.guaranteeExpiry ?? ""}
            guaranteeNumber={row.doRecord?.guaranteeNumber ?? ""}
            guaranteeDepot={row.doRecord?.guaranteeDepot ?? ""}
            hasGuarantee={row.hasGuarantee}
            readOnly={!editable}
            stamps={{
              lodged: stamp(row.doRecord?.lodgedByName, row.doRecord?.lodgedAt),
              telex: stamp(telex === "yes" ? row.doRecord?.telexConfirmedBy : row.doRecord?.telexAskedWho, telex === "yes" ? row.doRecord?.telexAt : row.doRecord?.telexNoAt),
              issued: stamp(row.doRecord?.issuedByName, row.doRecord?.issuedAt),
            }}
            files={row.files}
            depositAnswer={depositProps.answer}
            depositShippingLine={depositProps.shippingLine}
            depositAmount={depositProps.amount}
            depositCurrency={depositProps.currency}
            depositApprovedBy={depositProps.approvedBy}
            depositPaidOn={depositProps.paidOn}
            today={depositProps.today}
            hasDepositProof={depositProps.hasProof}
          />
          <HistoryPanel rows={history} />
        </section>
      ) : null}
      </>)}
    </>
  );
}
