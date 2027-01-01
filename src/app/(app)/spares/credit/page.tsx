import { redirect } from "next/navigation";
import { canApproveSpares, isAdmin } from "@/lib/permissions";
import { isSuperAdmin } from "@/lib/account-guards";
import { SPARE_OUTSIDE_TRUCK, spareTruckOwnerLine } from "@/lib/spares";
import { SPARE_CREDIT_TERMS } from "@/lib/spares";
import { getCurrentUser } from "@/lib/session";
import { listOverdueSpareInvoices, listPendingSaleCredit } from "@/server/spares";
import { SparesFlash, SparesNav } from "@/components/spares-nav";
import { SubmitButton } from "@/components/submit-button";
import { SpareEmpty } from "@/components/spare-empty";

export default async function SparesCreditPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!canApproveSpares(user)) redirect("/spares");
  const query = await searchParams;
  const pending = await listPendingSaleCredit(user);
  const overdue = await listOverdueSpareInvoices(user);
  const admin = isAdmin(user) || isSuperAdmin(user);
  return (
    <>
      <SparesNav user={user} title="Credit approval" />
      <SparesFlash ok={query.ok} error={query.error} />
      <p>A clerk cannot approve their own credit request. The due date is printed on the invoice.</p>
      {pending.length === 0 ? <SpareEmpty>No credit waiting. Approved sales on credit will show here for a manager to approve.</SpareEmpty> : null}
      {pending.map((row) => (
        <form key={row.id} className="section spares-form" action="/api/spares" method="post">
          <input type="hidden" name="action" value="decide-credit" />
          <input type="hidden" name="issueId" value={row.id} />
          <h2>{row.customer} · {row.plate}</h2>
          <p>{spareTruckOwnerLine(row.plate, row.ownerName)}</p>
          {row.outsideTruck ? <p className="flash bad">{SPARE_OUTSIDE_TRUCK}</p> : null}
          {row.contactName || row.contactPhone ? <p>Contact {row.contactName || "—"} · {row.contactPhone || "—"}</p> : null}
          <p>{row.lines} · KES {row.totalKes.toLocaleString("en-KE")}</p>
          {row.outsideTruck && !admin ? <p className="flash bad">Outside truck credit needs Admin approval.</p> : null}
          <p>Requested term {row.creditTerm || "—"} · due {row.dueDate ? row.dueDate.toISOString().slice(0, 10) : "—"}</p>
          <label className="field">Due term
            <select name="creditTerm" defaultValue={row.creditTerm || "1W"}>
              {SPARE_CREDIT_TERMS.map((term) => <option key={term.key} value={term.key}>{term.label}</option>)}
            </select>
          </label>
          <label className="field">Custom due date
            <input type="date" name="customDate" defaultValue={row.dueDate ? row.dueDate.toISOString().slice(0, 10) : ""} />
          </label>
          {row.outsideTruck && !admin ? null : <SubmitButton className="btn spares-big" name="decision" value="approve">Approve credit</SubmitButton>}
          <SubmitButton className="btn secondary" name="decision" value="reject">Reject credit</SubmitButton>
        </form>
      ))}
      <section className="section">
        <h2>Overdue credit invoices</h2>
        {overdue.length === 0 ? <p className="muted">None overdue.</p> : null}
        {overdue.map((row) => (
          <p key={row.id} className="spares-overdue">{row.invoiceNo} · {row.customer} · {row.plate} · due {row.dueDate?.toISOString().slice(0, 10)} · KES {row.balanceKes.toLocaleString("en-KE")}</p>
        ))}
      </section>
    </>
  );
}
