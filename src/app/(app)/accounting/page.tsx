import Link from "next/link";
import { redirect } from "next/navigation";
import { formatDisplayDate } from "@/lib/dates";
import { accountingBreakdown, inFirstWeek, previousMonthKey } from "@/lib/office";
import { can, isAdmin } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { listApprovals, listStatements } from "@/server/flow-store";

export default async function AccountingPage({ searchParams }: { searchParams: Promise<{ tab?: string; ok?: string; error?: string; month?: string; client?: string }> }) {
  const user = (await getCurrentUser())!;
  if (!can(user, "ACCOUNTS", "view")) redirect("/");
  const query = await searchParams;
  const tab = query.tab === "statements" ? "statements" : "approval";
  const approvals = tab === "approval" ? await listApprovals() : [];
  const statements = tab === "statements" ? await listStatements() : null;
  const admin = isAdmin(user);
  const reminder = statements && inFirstWeek(statements.today)
    ? statements.rows.filter((row) => row.monthKey === statements.previousMonth && !row.complete)
    : [];
  const months = statements
    ? [...new Set(statements.rows.map((row) => row.monthKey))].filter((month) => !query.month || month === query.month)
    : [];
  return (
    <>
      {query.ok ? <p className="flash good">{query.ok}</p> : null}
      {query.error ? <p className="flash bad">{query.error}</p> : null}
      <div className="page-head">
        <div>
          <p className="label">Accounting</p>
          <h1>{tab === "approval" ? "Pending approval" : "Statements"}</h1>
        </div>
        <div className="row">
          <Link className={tab === "approval" ? "btn" : "btn secondary"} href="/accounting?tab=approval">Pending approval</Link>
          <Link className={tab === "statements" ? "btn" : "btn secondary"} href="/accounting?tab=statements">Statements</Link>
        </div>
      </div>
      {tab === "approval" ? (
        <section className="section">
          <table>
            <thead><tr><th>BL</th><th>Client</th><th>Type</th><th>Amount</th><th>Invoice</th><th></th></tr></thead>
            <tbody>
              {approvals.map((row) => (
                <tr key={row.id}>
                  <td>{row.blNumber}</td>
                  <td>{row.clientLabel}</td>
                  <td>{row.doPayment ? "DO payment" : row.label}</td>
                  <td>{row.currency} {row.amount.toLocaleString("en-KE")} · KSH {row.ksh.toLocaleString("en-KE")}</td>
                  <td>{row.fileId ? <a href={`/api/attachments/${row.fileId}`}>{row.fileName}</a> : "Missing"}</td>
                  <td>
                    {can(user, "ACCOUNTS", "edit") ? (
                      <form action="/api/accounting/decide" method="post" className="row">
                        <input type="hidden" name="paymentId" value={row.id} />
                        <input name="reason" placeholder="Reason if rejecting" style={{ width: 160 }} />
                        <button className="btn" name="decision" value="approve" type="submit">Approve</button>
                        <button className="btn secondary" name="decision" value="reject" type="submit">Reject</button>
                      </form>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {approvals.length === 0 ? <p className="muted">No payments are waiting.</p> : null}
        </section>
      ) : null}
      {statements ? (
        <>
          {reminder.length ? (
            <section className="section">
              <h2>Previous month still incomplete</h2>
              {reminder.map((row) => <p key={row.id}><Link href={`/accounting/${row.id}`}>{row.blNumber}</Link> · {row.clientLabel}</p>)}
            </section>
          ) : null}
          {months.map((month) => {
            const inMonth = statements.rows.filter((row) => row.monthKey === month && (!query.client || row.clientLabel === query.client || row.clientKey === query.client));
            const clients = [...new Set(inMonth.map((row) => row.clientLabel))];
            const locked = inMonth.some((row) => row.locked);
            return (
              <section className="section" key={month}>
                <div className="page-head">
                  <h2>Gate in {month} {locked ? <span className="pill ink">Locked</span> : null}</h2>
                  <div className="row">
                    <a className="btn secondary" href={`/api/export/accounting?month=${month}&format=xlsx`}>Excel</a>
                    <a className="btn secondary" href={`/api/export/accounting?month=${month}&format=pdf`}>PDF</a>
                    {admin && !locked ? (
                      <form action="/api/accounting/month" method="post">
                        <input type="hidden" name="monthKey" value={month} />
                        <button className="btn" type="submit">Close month</button>
                      </form>
                    ) : null}
                  </div>
                </div>
                {clients.map((client) => (
                  <div key={client}>
                    <h3>{client}</h3>
                    <div className="row">
                      <a className="btn secondary" href={`/api/export/accounting?month=${month}&client=${encodeURIComponent(client)}&format=xlsx`}>Excel this client</a>
                      <a className="btn secondary" href={`/api/export/accounting?month=${month}&client=${encodeURIComponent(client)}&format=pdf`}>PDF this client</a>
                    </div>
                    <table>
                      <thead><tr><th>Gate in</th><th>BL</th><th>Entry</th><th>Total KSH</th><th></th></tr></thead>
                      <tbody>
                        {inMonth.filter((row) => row.clientLabel === client).map((row) => {
                          const money = accountingBreakdown(row.draft);
                          const extra = row.extras.reduce((sum, line) => sum + line.ksh, 0);
                          return (
                            <tr key={row.id} className={row.complete ? undefined : "priority"}>
                              <td>{formatDisplayDate(row.gateInDate)}</td>
                              <td><Link href={`/accounting/${row.id}`}>{row.blNumber}</Link></td>
                              <td>{row.entryNumber || "—"}</td>
                              <td>{(money.totalKsh + extra).toLocaleString("en-KE")}</td>
                              <td>{row.complete ? <span className="pill green">Complete</span> : <span className="pill red">CFS missing</span>}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                ))}
              </section>
            );
          })}
          {statements.rows.length === 0 ? <p className="muted">Approved DO payments appear here.</p> : null}
          {!inFirstWeek(statements.today) ? <p className="muted">Incomplete {previousMonthKey(statements.today)} statements are listed on the dashboard during the first week of the month.</p> : null}
        </>
      ) : null}
    </>
  );
}
