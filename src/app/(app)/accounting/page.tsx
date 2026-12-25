import Link from "next/link";
import { redirect } from "next/navigation";
import { AccountsNav } from "@/components/accounts-nav";
import { BlMark } from "@/components/bl-mark";
import { CorrectionBanner } from "@/components/correction-banner";
import { DocLink, SheetLink } from "@/components/file-link";
import { Tabs } from "@/components/tabs";
import { formatDisplayDate } from "@/lib/dates";
import { accountingBreakdown, destinationLabel, inFirstWeek, previousMonthKey, statementClientTabs } from "@/lib/office";
import { can, isAdmin } from "@/lib/permissions";
import { isSuperAdmin } from "@/lib/account-guards";
import { getCurrentUser } from "@/lib/session";
import { ContainerDeposits } from "@/components/container-deposits";
import { SearchBanner } from "@/components/search-banner";
import { listApprovals, listStatements } from "@/server/flow-store";
import { countDeposits } from "@/server/deposits";
import { searchInModule } from "@/server/module-search";

export default async function AccountingPage({ searchParams }: { searchParams: Promise<{ tab?: string; ok?: string; error?: string; month?: string; client?: string; q?: string; find?: string; deposit?: string; line?: string }> }) {
  const user = (await getCurrentUser())!;
  if (!can(user, "ACCOUNTS", "view")) redirect("/");
  const query = await searchParams;
  const deposits = query.tab === "deposits";
  const [notice, depositCounts, approvals, statements] = await Promise.all([
    query.find ? searchInModule(user, deposits ? "deposits" : "accounts", query.find) : Promise.resolve(null),
    countDeposits(user),
    listApprovals(),
    listStatements(user),
  ]);
  const tab = deposits ? "deposits" : notice?.tab === "approval" || notice?.tab === "statements" ? notice.tab : query.tab === "statements" ? "statements" : "approval";
  const admin = isAdmin(user) || isSuperAdmin(user);
  const reminder = statements && inFirstWeek(statements.today)
    ? statements.rows.filter((row) => row.monthKey === statements.previousMonth && !row.complete)
    : [];
  const months = statements
    ? [...new Set(statements.rows.map((row) => row.monthKey))].filter((month) => !query.month || month === query.month)
    : [];
  return (
    <>
      <CorrectionBanner />
      {query.ok ? <p className="flash good">{query.ok}</p> : null}
      {query.error ? <p className="flash bad">{query.error}</p> : null}
      <SearchBanner notice={notice} />
      <div className="page-head">
        <div>
          <p className="label">Accounting</p>
          <h1>{tab === "deposits" ? "Container deposits paid" : tab === "approval" ? "Pending Approvals" : "Statements"}</h1>
        </div>
        <div className="row">
          <AccountsNav active={tab === "deposits" ? "deposits" : tab === "statements" ? "statements" : "approval"} counts={{ approval: approvals.length, statements: statements.rows.length, deposits: depositCounts.pending }} />
          <Link className="btn secondary" href="/accounting/shipping-due">Print shipping charges due</Link>
        </div>
      </div>
      {tab === "deposits" ? <ContainerDeposits user={user} base="/accounting" query={query} notice={notice} /> : null}
      {tab === "approval" ? (
        <section className="section">
          <table>
            <thead><tr><th>BL</th><th>Client</th><th>Type</th><th>Amount</th><th>Invoice</th><th></th></tr></thead>
            <tbody>
              {approvals.map((row) => (
                <tr key={row.id}>
                  <td><BlMark blNumber={row.blNumber} badge={row.containerBadge} /></td>
                  <td>{row.clientLabel}</td>
                  <td>{row.additional ? <span className="pill amber">ADDITIONAL</span> : null} {row.doPayment ? "DO payment" : row.label}{row.duplicate ? <div className="pill red">Possible double payment</div> : null}</td>
                  <td>{row.currency} {row.amount.toLocaleString("en-KE")} · KSH {row.ksh.toLocaleString("en-KE")}</td>
                  <td>{row.fileId ? <DocLink href={`/api/attachments/${row.fileId}`}>{row.fileName}</DocLink> : "Missing"}</td>
                  <td>
                    {can(user, "ACCOUNTS", "edit") ? (
                      row.duplicate && !admin ? (
                        <>
                          <p className="flash bad">Possible double payment. An Admin must approve with a reason.</p>
                          <form action="/api/accounting/decide" method="post" className="row">
                            <input type="hidden" name="paymentId" value={row.id} />
                            <input type="hidden" name="decision" value="reject" />
                            <input name="reason" required placeholder="Reason to reject" />
                            <button className="btn secondary" type="submit">Reject</button>
                          </form>
                        </>
                      ) : (
                        <>
                          <form action="/api/accounting/decide" method="post" className="row">
                            <input type="hidden" name="paymentId" value={row.id} />
                            <input type="hidden" name="decision" value="approve" />
                            {row.duplicate ? <input name="overrideReason" required placeholder="Reason to override the duplicate" /> : null}
                            <button className="btn" type="submit">Approve</button>
                          </form>
                          <form action="/api/accounting/decide" method="post" className="row">
                            <input type="hidden" name="paymentId" value={row.id} />
                            <input type="hidden" name="decision" value="reject" />
                            <input name="reason" required placeholder="Reason to reject" />
                            <button className="btn secondary" type="submit">Reject</button>
                          </form>
                        </>
                      )
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {approvals.length === 0 ? <p className="muted">No payments are waiting.</p> : null}
        </section>
      ) : null}
      {tab === "statements" ? (
        <>
          {(() => {
            const clientTabs = statementClientTabs(statements.rows.map((row) => row.clientLabel));
            const selected = query.client && clientTabs.includes(query.client) ? query.client : clientTabs[0];
            return (
          <>
          <Tabs tabs={clientTabs.map((client) => ({
            href: `/accounting?tab=statements&client=${encodeURIComponent(client)}`,
            label: client,
            count: statements.rows.filter((row) => row.clientLabel === client).length,
            active: selected === client,
          }))} />
          <form action="/accounting" method="get" className="row">
            <input type="hidden" name="tab" value="statements" />
            <input type="hidden" name="client" value={selected} />
            <input name="q" placeholder="Find a BL or destination" aria-label="Find a BL or destination" defaultValue={query.q || ""} />
            <button className="btn" type="submit">Find</button>
          </form>
          {reminder.length ? (
            <section className="section">
              <h2>Previous month still incomplete</h2>
              {reminder.map((row) => <p key={row.id}><Link href={`/accounting/${row.id}`}><BlMark blNumber={row.blNumber} badge={row.containerBadge} /></Link> · {row.clientLabel}</p>)}
            </section>
          ) : null}
          {months.map((month) => {
            const q = (query.q || "").trim().toLowerCase();
            const inMonth = statements.rows.filter((row) => {
              if (row.monthKey !== month) return false;
              if (row.clientLabel !== selected && row.clientKey !== selected) return false;
              if (!q) return true;
              return `${row.blNumber} ${row.consigneeName} ${row.destination || ""} ${row.entryNumber} ${row.clientLabel} ${row.goodsDescription} ${row.vessel} ${row.voyage} ${row.shippingLine}`.toLowerCase().includes(q);
            });
            const clients = [...new Set(inMonth.map((row) => row.clientLabel))];
            const locked = inMonth.some((row) => row.locked);
            return (
              <section className="section" key={month}>
                <div className="page-head">
                  <h2>Gate in {month} {locked ? <span className="pill ink">Locked</span> : null}</h2>
                  <div className="row">
                    <SheetLink className="btn secondary" href={`/api/export/accounting?month=${month}&client=${encodeURIComponent(selected)}&format=xlsx`}>Excel</SheetLink>
                    <DocLink className="btn secondary" href={`/api/export/accounting?month=${month}&client=${encodeURIComponent(selected)}&format=pdf`}>PDF</DocLink>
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
                      <SheetLink className="btn secondary" href={`/api/export/accounting?month=${month}&client=${encodeURIComponent(client)}&format=xlsx`}>Excel this client</SheetLink>
                      <DocLink className="btn secondary" href={`/api/export/accounting?month=${month}&client=${encodeURIComponent(client)}&format=pdf`}>PDF this client</DocLink>
                    </div>
                    <div className="table-scroll">
                    <table className="statements-table">
                      <thead><tr><th>Gate in</th><th>BL</th><th>Consignee</th><th>Destination</th><th>Description of Goods</th><th>Entry</th><th>Total KSH</th><th></th><th></th></tr></thead>
                      <tbody>
                        {inMonth.filter((row) => row.clientLabel === client).map((row) => {
                          const money = accountingBreakdown(row.draft);
                          const extra = row.extras.reduce((sum, line) => sum + line.ksh, 0);
                          return (
                            <tr key={row.id} className={row.complete ? undefined : "priority"}>
                              <td>{formatDisplayDate(row.gateInDate)}</td>
                              <td><Link href={`/accounting/${row.id}`}><BlMark blNumber={row.blNumber} badge={row.containerBadge} /></Link>{row.vessel ? <div>{row.vessel}{row.voyage ? ` / ${row.voyage}` : ""} · {row.shippingLine || "Line not set"}</div> : null}</td>
                              <td>{row.consigneeName || "—"}</td>
                              <td className="destination-cell">{destinationLabel(row.destination)}</td>
                              <td title={row.goodsDescription || "Not set"}>{(row.goodsDescription || "Not set").slice(0, 40)}</td>
                              <td>{row.entryNumber || "—"}</td>
                              <td className="total-cell">
                                {(money.totalKsh + extra).toLocaleString("en-KE")}
                                {row.extras.filter((line) => line.label === "Plugging charges (CFS/KPA)").map((line) => (
                                  <div key={line.label}>Plugging charges (CFS/KPA){line.invoiceRef ? ` · ${line.invoiceRef}` : ""}{line.sideBySide ? ` · ${line.sideBySide}` : ""}</div>
                                ))}
                              </td>
                              <td>{row.complete ? <span className="pill green">Complete</span> : <span className="pill red">CFS missing</span>}</td>
                              <td className="row">
                                <SheetLink className="btn secondary tiny" href={`/api/export/charges?bl=${row.id}&format=xlsx`}>Excel</SheetLink>
                                <DocLink className="btn secondary tiny" href={`/api/export/charges?bl=${row.id}&format=pdf`}>PDF</DocLink>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                    </div>
                  </div>
                ))}
              </section>
            );
          })}
          {statements.rows.filter((row) => row.clientLabel === selected).length === 0 ? <p className="muted">No statements for {selected}.</p> : null}
          {!inFirstWeek(statements.today) ? <p className="muted">Incomplete {previousMonthKey(statements.today)} statements are listed on the dashboard during the first week of the month.</p> : null}
        </>
            );
          })()}
        </>
      ) : null}
    </>
  );
}
