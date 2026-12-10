import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { AccountingForm } from "@/components/accounting-form";
import { formatDisplayDate } from "@/lib/dates";
import { can } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { getAccounting } from "@/server/office-store";

export default async function AccountingFilePage({ params }: { params: Promise<{ id: string }> }) {
  const user = (await getCurrentUser())!;
  if (!can(user, "ACCOUNTS", "view")) redirect("/updates");
  const { id } = await params;
  const loaded = await getAccounting(id);
  if (!loaded) notFound();
  const { row, fxRate } = loaded;
  return (
    <>
      <div className="page-head">
        <div>
          <p className="label">Accounting · updates are read-only</p>
          <h1>{row.blNumber}</h1>
        </div>
        <Link className="btn secondary" href="/accounting">All discharged</Link>
      </div>
      <section className="section">
        <div className="kvs">
          <span>Consignee</span><b>{row.consigneeName}</b>
          <span>Cargo</span><b>{row.cargoType === "LOOSE" ? "LOOSE CARGO" : "CONTAINERIZED"} · {row.summary}</b>
          <span>Received</span><b>{formatDisplayDate(row.dateReceived)}</b>
          <span>ETA</span><b>{formatDisplayDate(row.eta)}</b>
          <span>Gate In</span><b>{formatDisplayDate(row.gateInDate)}</b>
        </div>
        {row.containers.length ? (
          <table>
            <thead><tr><th>Container</th><th>Size</th></tr></thead>
            <tbody>{row.containers.map((container) => <tr key={container.id}><td>{container.number}</td><td>{container.size}</td></tr>)}</tbody>
          </table>
        ) : null}
      </section>
      {can(user, "ACCOUNTS", "edit") ? (
        <AccountingForm id={row.id} cargoType={row.cargoType} fxRate={fxRate} initial={row.draft} invoices={row.invoices} />
      ) : (
        <p>Total KSH {row.totalKsh.toLocaleString("en-KE")}</p>
      )}
    </>
  );
}
