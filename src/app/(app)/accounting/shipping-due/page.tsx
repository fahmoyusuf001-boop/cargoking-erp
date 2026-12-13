import Link from "next/link";
import { redirect } from "next/navigation";
import { AccountsNav } from "@/components/accounts-nav";
import { DocLink } from "@/components/file-link";
import { formatDisplayDate, formatNairobiDateTime, formatNairobiStamp } from "@/lib/dates";
import { entryNeedsDo } from "@/lib/office";
import { dueTotals } from "@/lib/shipping-due";
import { getCurrentUser } from "@/lib/session";
import { isAdmin } from "@/lib/permissions";
import { isSuperAdmin } from "@/lib/account-guards";
import { canSeeShippingDue, listProcessedPayments, listShippingDue } from "@/server/shipping-due";

export default async function ShippingDuePage({ searchParams }: { searchParams: Promise<{ on?: string; view?: string; ok?: string; error?: string }> }) {
  const user = (await getCurrentUser())!;
  if (!canSeeShippingDue(user)) redirect("/");
  const query = await searchParams;
  const on = /^\d{4}-\d{2}-\d{2}$/.test(query.on || "") ? query.on! : null;
  const paidView = query.view === "paid";
  const processedView = query.view === "processed" || paidView;
  const { lines, cleared, rate, rateOn } = await listShippingDue(on);
  const processed = processedView ? await listProcessedPayments() : [];
  const admin = isAdmin(user) || isSuperAdmin(user);
  const printHref = on ? `/api/export/shipping-due?on=${on}` : "/api/export/shipping-due";
  const shown = [...(paidView ? cleared : lines)].sort((a, b) => Number(entryNeedsDo(b)) - Number(entryNeedsDo(a)));
  const totals = dueTotals(shown);
  return (
    <>
      {query.ok ? <p className="flash good">{query.ok}</p> : null}
      {query.error ? <p className="flash bad">{query.error}</p> : null}
      <div className="page-head">
        <div>
          <p className="label">Accounts</p>
          <h1>{processedView ? "Processed Payments" : "Approved for Payment"}</h1>
          <p>{processedView ? "Paid with proof of payment. Cleared from the other payment lists. The charge is kept." : on ? `Approved on ${formatDisplayDate(on)}` : "Approved by Accounts and still waiting to be paid. This list prints as Shipping charges due."} Rate 1 USD = {rate} KSh ({rateOn}).</p>
        </div>
        <div className="row">
          {processedView ? null : <DocLink className="btn" href={printHref}>Print PDF</DocLink>}
          <Link className="btn secondary" href="/accounting">Back</Link>
        </div>
      </div>
      <AccountsNav active={processedView ? "processed" : "approved"} counts={{ approved: lines.length, processed: processed.length || cleared.length }} />
      {processedView ? null : <form action="/accounting/shipping-due" method="get" className="row">
        <label className="field">Approved on
          <input type="date" name="on" defaultValue={on || ""} />
        </label>
        <button className="btn secondary" type="submit">Filter</button>
        {on ? <Link href="/accounting/shipping-due">Clear</Link> : null}
      </form>}
      <section className="section">
        {processedView ? null : <table>
          <thead>
            <tr>
              <th>#</th><th>Consignee</th><th>Client</th><th>BL No.</th><th>Entry Registered</th><th>Shipping line</th><th>Containers</th><th>Charge</th><th>Approved by</th><th>Approved at</th><th>USD</th><th>KSh</th>{paidView && admin ? <th></th> : null}
            </tr>
          </thead>
          <tbody>
            {shown.map((line, index) => (
              <tr key={line.id} className={entryNeedsDo(line) ? "entry-alert" : line.flag ? "priority" : undefined}>
                <td>{index + 1}</td>
                <td>{line.consignee}</td>
                <td>{line.client}</td>
                <td>{line.blNumber}</td>
                <td>{line.entryNumber ? <>{line.entryNumber}{line.entryRegisteredAt ? <small style={{ display: "block" }}>{formatNairobiDateTime(line.entryRegisteredAt)}</small> : null}</> : "—"}</td>
                <td>{line.shippingLine}</td>
                <td>{line.containersLabel}</td>
                <td>{line.charge}{line.flag ? <small style={{ display: "block" }}>{line.flag}</small> : null}{paidView && line.popId ? <small style={{ display: "block" }}><DocLink href={`/api/attachments/${line.popId}`}>{line.popName || "Proof of payment"}</DocLink> · {line.paidBy} · {line.paidAt}</small> : null}</td>
                <td>{line.approvedBy}</td>
                <td>{formatNairobiStamp(line.approvedAt)}</td>
                <td className="num">{line.usd.toLocaleString("en-KE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                <td className="num">{line.ksh.toLocaleString("en-KE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                {paidView && admin ? (
                  <td>
                    <form action="/api/accounting/undo-do-paid" method="post" className="grid">
                      <input type="hidden" name="blId" value={line.blId} />
                      <input name="reason" required placeholder="Reason" />
                      <button className="btn secondary tiny" type="submit">Undo</button>
                    </form>
                  </td>
                ) : null}
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th colSpan={10}>Total</th>
              <th className="num">{totals.usd.toLocaleString("en-KE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</th>
              <th className="num">{totals.ksh.toLocaleString("en-KE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</th>
            </tr>
          </tfoot>
        </table>}
        {shown.length === 0 && !processedView ? <p className="muted">Nothing is waiting to be paid.</p> : null}
        {processedView ? (
          <table>
            <thead><tr><th>BL</th><th>Client</th><th>Charge</th><th>Requested</th><th>Approved</th><th>Paid</th><th>Proof</th><th>Paid at</th><th>By</th></tr></thead>
            <tbody>
              {processed.map((row) => (
                <tr key={row.id} className={row.mismatch ? "priority" : undefined}>
                  <td>{row.blNumber}{row.additional ? <div className="pill amber">ADDITIONAL</div> : null}</td>
                  <td>{row.client}</td>
                  <td>{row.label}{row.mismatch ? <div className="pill red">Mismatch {row.currency} {row.paid.toLocaleString("en-KE")} paid vs {row.approved.toLocaleString("en-KE")} approved ({row.difference > 0 ? "+" : ""}{row.difference.toLocaleString("en-KE")})</div> : null}</td>
                  <td>{row.currency} {row.requested.toLocaleString("en-KE")}</td>
                  <td>{row.currency} {row.approved.toLocaleString("en-KE")}</td>
                  <td>{row.currency} {row.paid.toLocaleString("en-KE")}</td>
                  <td><DocLink href={`/api/attachments/${row.popId}`}>{row.popName}</DocLink></td>
                  <td>{row.paidAt ? formatNairobiDateTime(row.paidAt) : "—"}</td>
                  <td>{row.paidBy || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : null}
        {processedView && processed.length === 0 ? <p className="muted">Nothing has been paid with proof of payment.</p> : null}
      </section>
    </>
  );
}
