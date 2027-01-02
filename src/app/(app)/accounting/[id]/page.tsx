import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { AccountingForm } from "@/components/accounting-form";
import { DocLink, SheetLink } from "@/components/file-link";
import { UploadSlot } from "@/components/upload-slot";
import { formatDisplayDate } from "@/lib/dates";
import { PLUGGING_SLOT, doInvoiceSlot, toKsh } from "@/lib/office";
import { can } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { getStatement } from "@/server/flow-store";
import { listActiveDestinationCities } from "@/server/office-store";

export default async function StatementPage({ params }: { params: Promise<{ id: string }> }) {
  const user = (await getCurrentUser())!;
  if (!can(user, "ACCOUNTS", "view")) redirect("/");
  const { id } = await params;
  const row = await getStatement(id, user);
  if (!row) notFound();
  const destinations = await listActiveDestinationCities();
  const names = row.files;
  const invoices = names
    .filter((file) => file.slotKey === "invoice:portCfs" || file.slotKey === doInvoiceSlot())
    .map((file) => ({
      id: file.id,
      fieldKey: file.slotKey === doInvoiceSlot() ? "shipping" : "portCfs",
      fileName: file.fileName,
      version: file.version,
      uploadedBy: file.uploadedBy,
      uploadedAt: file.uploadedAt,
      superseded: file.superseded,
      missingNote: file.missingNote,
    }));
  return (
    <>
      <div className="page-head">
        <div>
          <p className="label">Statement · {row.monthKey} · {row.clientLabel}</p>
          <h1>{row.blNumber}{row.containerBadge ? ` ${row.containerBadge}` : ""}</h1>
        </div>
        <div className="row">
          <Link className="btn secondary" href="/accounting?tab=statements">Back</Link>
          <SheetLink className="btn secondary" href={`/api/export/charges?bl=${row.id}&format=xlsx`}>Excel</SheetLink>
          <DocLink className="btn secondary" href={`/api/export/charges?bl=${row.id}&format=pdf`}>PDF</DocLink>
          <Link className="btn secondary" href={`/files/${row.id}/audit`}>Audit</Link>
          <Link className="btn secondary" href="/accounting?tab=statements">Statements</Link>
        </div>
      </div>
      <section className="section">
        <div className="kvs">
          <span>Consignee</span><b>{row.consigneeName}</b>
          <span>Destination</span><b>{row.destination || "—"}</b>
          <span>Cargo</span><b>{row.cargoType === "LOOSE" ? "LOOSE CARGO" : "CONTAINERIZED"} · {row.summary}</b>
          <span>Date</span><b>{formatDisplayDate(row.gateInDate)}</b>
          <span>Client</span><b>{row.clientLabel}</b>
        </div>
      </section>
      {row.containers.some((container) => container.containerType === "REEFER") ? (
        <section className="section">
          <h2>Plugging charges (CFS/KPA)</h2>
          {(() => {
            const plug = row.extras.find((extra) => extra.label === "Plugging charges (CFS/KPA)");
            const amount = plug?.amount || 0;
            const currency = plug?.currency === "USD" ? "USD" : "KSH";
            const usd = currency === "USD" ? amount : amount / (row.fxRate || 135);
            const ksh = toKsh(amount, currency, row.fxRate);
            const invoice = row.files.find((file) => file.slotKey === PLUGGING_SLOT && !file.superseded);
            return (
              <>
                {amount > 0 ? <p>USD {usd.toLocaleString("en-KE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} · KSh {ksh.toLocaleString("en-KE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}{invoice ? ` · ${invoice.fileName}` : ""}</p> : <p className="muted">No plugging charge recorded yet.</p>}
                {can(user, "ACCOUNTS", "edit") ? (
                  <form action="/api/accounting/plugging" method="post" className="form-grid">
                    <input type="hidden" name="blId" value={row.id} />
                    <label className="field">Amount<input name="amount" inputMode="decimal" required defaultValue={amount || ""} /></label>
                    <label className="field">Currency
                      <select name="currency" defaultValue={currency}><option>KSH</option><option>USD</option></select>
                    </label>
                    <button className="btn" type="submit">Record plugging charge</button>
                  </form>
                ) : null}
                <UploadSlot blId={row.id} slot={PLUGGING_SLOT} label="Plugging invoice" back={`/accounting/${row.id}`} />
              </>
            );
          })()}
        </section>
      ) : null}
      {row.draft.transportBlock ? <p className="flash bad">{row.draft.transportBlock}</p> : null}
      {row.draft.transportLabel ? <p>{row.draft.transportLabel}</p> : null}
      {can(user, "ACCOUNTS", "edit") ? (
        <AccountingForm
          id={row.id}
          cargoType={row.cargoType}
          fxRate={row.fxRate}
          initial={row.draft}
          invoices={invoices}
          shippingLocked
          entryNumber={row.entryNumber}
          gateInDate={formatDisplayDate(row.gateInDate)}
          billed={row.extras.filter((extra) => extra.label !== "Plugging charges (CFS/KPA)")}
          locked={!row.canEdit}
          destinations={destinations}
        />
      ) : (
        <p>This login can view the statement. Accounts records the charges.</p>
      )}
    </>
  );
}
