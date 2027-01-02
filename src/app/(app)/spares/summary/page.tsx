import { redirect } from "next/navigation";
import { canSeeSparesSummary } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { SPARE_PERIODS } from "@/lib/spares-summary";
import { formatMonthLabel } from "@/lib/dates";
import { sparesSummary } from "@/server/spares";
import { SparesFlash, SparesNav } from "@/components/spares-nav";
import { DocLink, SheetLink } from "@/components/file-link";

function kes(value: number | undefined): string {
  return `KES ${(value ?? 0).toLocaleString("en-KE")}`;
}

export default async function SparesSummaryPage({ searchParams }: { searchParams: Promise<{ period?: string; from?: string; to?: string; ok?: string; error?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!canSeeSparesSummary(user)) redirect("/spares");
  const query = await searchParams;
  const summary = await sparesSummary(user, { period: query.period, from: query.from, to: query.to });
  const exportQuery = `period=${encodeURIComponent(summary.period.key)}&from=${summary.period.from}&to=${summary.period.to}`;
  return (
    <>
      <SparesNav user={user} title="Summary" />
      <SparesFlash ok={query.ok} error={query.error} />
      <form className="spares-form" action="/spares/summary" method="get">
        <div className="spares-period">
          {SPARE_PERIODS.map((item) => (
            <button key={item.key} className={`btn ${summary.period.key === item.key ? "" : "secondary"} tiny`} name="period" value={item.key} type="submit">{item.label}</button>
          ))}
        </div>
        <div className="form-grid">
          <label className="field">From<input type="date" name="from" defaultValue={summary.period.from} /></label>
          <label className="field">To<input type="date" name="to" defaultValue={summary.period.to} /></label>
          <button className="btn secondary" name="period" value="custom" type="submit">Custom range</button>
        </div>
      </form>
      <p className="muted">{summary.period.label}. Sales use the invoice date. Purchases use the received date.</p>
      <div className="spares-export">
        <SheetLink className="btn secondary" href={`/api/spares/summary?format=xlsx&${exportQuery}`}>Export Excel</SheetLink>
        <DocLink className="btn secondary" href={`/api/spares/summary?format=pdf&${exportQuery}`} name="AYG AUTO SPARES Summary.pdf">Export PDF</DocLink>
      </div>
      <div className="grid stats">
        <div className="stat"><span>Total sales</span><b>{kes(summary.salesKes)}</b></div>
        {summary.seeCost ? <div className="stat"><span>Total cost (COGS)</span><b>{kes(summary.costKes)}</b></div> : null}
        {summary.seeProfit ? <div className="stat"><span>Total profit</span><b>{kes(summary.profitKes)}</b></div> : null}
        {summary.seeProfit ? <div className="stat"><span>Margin</span><b>{summary.marginPct ?? 0}%</b></div> : null}
        {summary.seeCost ? <div className="stat"><span>Purchases</span><b>{kes(summary.purchasesKes)}</b></div> : null}
        {summary.seeStockValue ? <div className="stat"><span>Stock value at period end</span><b>{kes(summary.stockValueKes)}</b></div> : null}
      </div>
      <section className="section spares-top-parts">
        <h2>Top-selling parts</h2>
        <p className="muted">Selected period · by quantity and by sales value.</p>
        <div className="spares-top-grid">
          <div>
            <h3>By quantity</h3>
            <div className="table-scroll">
              <table>
                <thead><tr><th>Part</th><th>Qty</th><th>Sales</th></tr></thead>
                <tbody>
                  {summary.topByQty.map((row) => (
                    <tr key={`qty-${row.code}`}><td>{row.code} · {row.name}</td><td>{row.qty}</td><td>{row.salesKes.toLocaleString("en-KE")}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <div>
            <h3>By sales value</h3>
            <div className="table-scroll">
              <table>
                <thead><tr><th>Part</th><th>Sales</th><th>Qty</th></tr></thead>
                <tbody>
                  {summary.topBySales.map((row) => (
                    <tr key={`sales-${row.code}`}><td>{row.code} · {row.name}</td><td>{row.salesKes.toLocaleString("en-KE")}</td><td>{row.qty}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </section>
      <section className="section">
        <h2>Sales by payment method</h2>
        <p>Cash {kes(summary.payments.cashKes)}</p>
        <p>M-PESA {kes(summary.payments.mpesaKes)}</p>
        <p>Credit {kes(summary.payments.creditKes)}</p>
      </section>
      <section className="section">
        <h2>Month by month</h2>
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Month</th><th>Sales</th><th>Cash</th><th>M-PESA</th><th>Credit</th>
                {summary.seeCost ? <th>Cost</th> : null}
                {summary.seeCost ? <th>Purchases</th> : null}
                {summary.seeProfit ? <th>Profit</th> : null}
                {summary.seeProfit ? <th>Margin</th> : null}
              </tr>
            </thead>
            <tbody>
              {summary.months.map((row) => (
                <tr key={row.month}>
                  <td>{formatMonthLabel(row.month)}</td>
                  <td>{row.salesKes.toLocaleString("en-KE")}</td>
                  <td>{row.cashKes.toLocaleString("en-KE")}</td>
                  <td>{row.mpesaKes.toLocaleString("en-KE")}</td>
                  <td>{row.creditKes.toLocaleString("en-KE")}</td>
                  {summary.seeCost ? <td>{(row.costKes ?? 0).toLocaleString("en-KE")}</td> : null}
                  {summary.seeCost ? <td>{(row.purchasesKes ?? 0).toLocaleString("en-KE")}</td> : null}
                  {summary.seeProfit ? <td>{(row.profitKes ?? 0).toLocaleString("en-KE")}</td> : null}
                  {summary.seeProfit ? <td>{row.marginPct ?? 0}%</td> : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <section className="section">
        <h2>Credit aging</h2>
        <p>Not due {kes(summary.aging.notDue)}</p>
        <p>1-7 days overdue {kes(summary.aging.d1to7)}</p>
        <p>8-30 days overdue {kes(summary.aging.d8to30)}</p>
        <p className={summary.aging.d30plus ? "spares-overdue" : ""}>30+ days overdue {kes(summary.aging.d30plus)}</p>
      </section>
      <section className="section">
        <h2>Slow-moving stock</h2>
        <p className="muted">No sale in 60+ days.</p>
        {summary.slowMoving.length === 0 ? <p>None.</p> : null}
        {summary.slowMoving.map((row) => <p key={row.code}>{row.code} · {row.name} · {row.qty} · last sale {row.lastSold || "never"}</p>)}
      </section>
      {summary.seeProfit ? (
        <section className="section">
          <h2>Top 10 parts by profit</h2>
          {summary.topByProfit.map((row) => <p key={row.code}>{row.code} · {row.name} · {kes(row.profitKes)}</p>)}
        </section>
      ) : null}
    </>
  );
}
