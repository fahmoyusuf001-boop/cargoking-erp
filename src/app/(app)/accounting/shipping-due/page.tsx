import Link from "next/link";
import { redirect } from "next/navigation";
import { formatDisplayDate } from "@/lib/dates";
import { dueTotals } from "@/lib/shipping-due";
import { getCurrentUser } from "@/lib/session";
import { canSeeShippingDue, listShippingDue } from "@/server/shipping-due";

export default async function ShippingDuePage({ searchParams }: { searchParams: Promise<{ on?: string }> }) {
  const user = (await getCurrentUser())!;
  if (!canSeeShippingDue(user)) redirect("/");
  const query = await searchParams;
  const on = /^\d{4}-\d{2}-\d{2}$/.test(query.on || "") ? query.on! : null;
  const { lines, rate, rateOn } = await listShippingDue(on);
  const totals = dueTotals(lines);
  const printHref = on ? `/api/export/shipping-due?on=${on}` : "/api/export/shipping-due";
  return (
    <>
      <div className="page-head">
        <div>
          <p className="label">Accounts</p>
          <h1>Shipping Charges Due</h1>
          <p>{on ? `Approved on ${formatDisplayDate(on)}` : "Due today · every approved shipping charge that is not yet DO Paid."} Rate 1 USD = {rate} KSh ({rateOn}).</p>
        </div>
        <div className="row">
          <a className="btn" href={printHref}>Print PDF</a>
          <Link className="btn secondary" href="/accounting">Back</Link>
        </div>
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
              <th>#</th><th>Consignee</th><th>Client</th><th>BL No.</th><th>Shipping line</th><th>Containers</th><th>Charge</th><th>Approved by</th><th>Approved at</th><th>USD</th><th>KSh</th>
            </tr>
          </thead>
          <tbody>
            {lines.map((line, index) => (
              <tr key={line.id} className={line.flag ? "priority" : undefined}>
                <td>{index + 1}</td>
                <td>{line.consignee}</td>
                <td>{line.client}</td>
                <td>{line.blNumber}</td>
                <td>{line.shippingLine}</td>
                <td>{line.containersLabel}</td>
                <td>{line.charge}{line.flag ? <small style={{ display: "block" }}>{line.flag}</small> : null}</td>
                <td>{line.approvedBy}</td>
                <td>{line.approvedAt.slice(0, 16).replace("T", " ")}</td>
                <td className="num">{line.usd.toLocaleString("en-KE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                <td className="num">{line.ksh.toLocaleString("en-KE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th colSpan={9}>Total</th>
              <th className="num">{totals.usd.toLocaleString("en-KE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</th>
              <th className="num">{totals.ksh.toLocaleString("en-KE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</th>
            </tr>
          </tfoot>
        </table>
        {lines.length === 0 ? <p className="muted">Nothing is due.</p> : null}
      </section>
    </>
  );
}
