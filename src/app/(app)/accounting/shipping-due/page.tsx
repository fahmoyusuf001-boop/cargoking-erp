import Link from "next/link";
import { redirect } from "next/navigation";
import { formatDisplayDate, formatNairobiDateTime } from "@/lib/dates";
import { entryNeedsDo } from "@/lib/office";
import { dueTotals } from "@/lib/shipping-due";
import { getCurrentUser } from "@/lib/session";
import { isAdmin } from "@/lib/permissions";
import { isSuperAdmin } from "@/lib/account-guards";
import { canSeeShippingDue, listShippingDue } from "@/server/shipping-due";

export default async function ShippingDuePage({ searchParams }: { searchParams: Promise<{ on?: string; view?: string; ok?: string; error?: string }> }) {
  const user = (await getCurrentUser())!;
  if (!canSeeShippingDue(user)) redirect("/");
  const query = await searchParams;
  const on = /^\d{4}-\d{2}-\d{2}$/.test(query.on || "") ? query.on! : null;
  const paidView = query.view === "paid";
  const { lines, cleared, rate, rateOn } = await listShippingDue(on);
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
          <h1>{paidView ? "Shipping charges paid" : "Shipping Charges Due"}</h1>
          <p>{paidView ? "Cleared after DO Paid and a proof of payment. The charge is kept." : on ? `Approved on ${formatDisplayDate(on)}` : "Due today · an approved shipping charge stays here until DO Paid has a proof of payment."} Rate 1 USD = {rate} KSh ({rateOn}).</p>
        </div>
        <div className="row">
          <a className="btn" href={printHref}>Print PDF</a>
          <Link className="btn secondary" href="/accounting">Back</Link>
        </div>
      </div>
      <div className="tabs">
        <Link className={paidView ? "tab" : "tab on"} href="/accounting/shipping-due">Due {lines.length}</Link>
        <Link className={paidView ? "tab on" : "tab"} href="/accounting/shipping-due?view=paid">Paid {cleared.length}</Link>
      </div>
      <form action="/accounting/shipping-due" method="get" className="row">
        <label className="field">Approved on
          <input type="date" name="on" defaultValue={on || ""} />
        </label>
        <button className="btn secondary" type="submit">Filter</button>
        {on ? <Link href="/accounting/shipping-due">Clear</Link> : null}
      </form>
      <section className="section">
        <table>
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
                <td>{line.charge}{line.flag ? <small style={{ display: "block" }}>{line.flag}</small> : null}{paidView && line.popId ? <small style={{ display: "block" }}><a href={`/api/attachments/${line.popId}`}>{line.popName || "Proof of payment"}</a> · {line.paidBy} · {line.paidAt}</small> : null}</td>
                <td>{line.approvedBy}</td>
                <td>{line.approvedAt.slice(0, 16).replace("T", " ")}</td>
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
        </table>
        {shown.length === 0 ? <p className="muted">{paidView ? "Nothing has been cleared." : "Nothing is due."}</p> : null}
      </section>
    </>
  );
}
