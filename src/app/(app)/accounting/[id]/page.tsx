import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { AccountingForm } from "@/components/accounting-form";
import { formatDisplayDate } from "@/lib/dates";
import { doInvoiceSlot } from "@/lib/office";
import { can } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { getStatement } from "@/server/flow-store";

export default async function StatementPage({ params }: { params: Promise<{ id: string }> }) {
  const user = (await getCurrentUser())!;
  if (!can(user, "ACCOUNTS", "view")) redirect("/");
  const { id } = await params;
  const row = await getStatement(id, user);
  if (!row) notFound();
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
    }));
  return (
    <>
      <div className="page-head">
        <div>
          <p className="label">Statement · {row.monthKey} · {row.clientLabel}</p>
          <h1>{row.blNumber}</h1>
        </div>
        <div className="row">
          <a className="btn secondary" href={`/api/export/charges?bl=${row.id}&format=xlsx`}>Excel</a>
          <a className="btn secondary" href={`/api/export/charges?bl=${row.id}&format=pdf`}>PDF</a>
          <Link className="btn secondary" href={`/files/${row.id}/audit`}>Audit</Link>
          <Link className="btn secondary" href="/accounting?tab=statements">Statements</Link>
        </div>
      </div>
      <section className="section">
        <div className="kvs">
          <span>Consignee</span><b>{row.consigneeName}</b>
          <span>Cargo</span><b>{row.cargoType === "LOOSE" ? "LOOSE CARGO" : "CONTAINERIZED"} · {row.summary}</b>
          <span>Date</span><b>{formatDisplayDate(row.gateInDate)}</b>
          <span>Client</span><b>{row.clientLabel}</b>
        </div>
      </section>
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
          billed={row.extras}
          locked={!row.canEdit}
        />
      ) : (
        <p>This login can view the statement. Accounts records the charges.</p>
      )}
    </>
  );
}
