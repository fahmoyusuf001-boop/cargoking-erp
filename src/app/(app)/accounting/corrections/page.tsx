import Link from "next/link";
import { redirect } from "next/navigation";
import { AccountsNav } from "@/components/accounts-nav";
import { canDecideChargeCorrection, canRequestChargeCorrection } from "@/lib/charge-correction";
import { formatNairobiDateTime } from "@/lib/dates";
import { getCurrentUser } from "@/lib/session";
import { countPendingChargeCorrections, listPendingChargeCorrections } from "@/server/charge-correction";
import { canSeeShippingDue } from "@/server/shipping-due";

export default async function CorrectionsPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const user = (await getCurrentUser())!;
  if (!canRequestChargeCorrection(user) && !canSeeShippingDue(user)) redirect("/accounting");
  const query = await searchParams;
  const [rows, count] = await Promise.all([listPendingChargeCorrections(), countPendingChargeCorrections()]);
  const canDecide = canDecideChargeCorrection(user);
  return (
    <>
      {query.ok ? <p className="flash good">{query.ok}</p> : null}
      {query.error ? <p className="flash bad">{query.error}</p> : null}
      <div className="page-head">
        <div>
          <p className="label">Accounts</p>
          <h1>Charge corrections</h1>
          <p>{canDecide ? "Approve a request to change the charge. Reject leaves it as it is." : "Your requests stay here until an Admin approves them. Nothing on the statement changes before that."}</p>
        </div>
        <Link className="btn secondary" href="/accounting/shipping-due">Approved for Payment</Link>
      </div>
      {canSeeShippingDue(user) ? <AccountsNav active="corrections" counts={{ corrections: count }} /> : null}
      <section className="section">
        <table>
          <thead>
            <tr><th>BL</th><th>Charge</th><th>Requested by</th><th>Change</th><th>Reason</th><th></th></tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}>
                <td>{row.blNumber}{row.containerBadge ? ` ${row.containerBadge}` : ""}<div className="muted">{row.consignee}</div></td>
                <td><span className="pill amber">{row.action === "VOID" ? "VOID" : "EDIT"}</span> {row.label} · {row.currency}</td>
                <td>{row.requestedByName}<div className="muted">{formatNairobiDateTime(row.requestedAt)}</div></td>
                <td>{row.diffs.map((diff) => <div key={diff.field}>{diff.field}: {diff.from} → {diff.to}</div>)}</td>
                <td>{row.reason}</td>
                <td>
                  {canDecide ? (
                    <div className="row">
                      <form action="/api/accounting/correction/decide" method="post">
                        <input type="hidden" name="requestId" value={row.id} />
                        <input type="hidden" name="decision" value="APPROVE" />
                        <button className="btn" type="submit">Approve</button>
                      </form>
                      <form action="/api/accounting/correction/decide" method="post" className="row">
                        <input type="hidden" name="requestId" value={row.id} />
                        <input type="hidden" name="decision" value="REJECT" />
                        <input name="note" placeholder="Note (optional)" />
                        <button className="btn secondary" type="submit">Reject</button>
                      </form>
                    </div>
                  ) : <span className="pill amber">Waiting for Admin</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 ? <p className="muted">No correction is waiting.</p> : null}
      </section>
    </>
  );
}
