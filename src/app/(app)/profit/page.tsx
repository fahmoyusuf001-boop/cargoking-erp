import Link from "next/link";
import { DocLink, SheetLink } from "@/components/file-link";
import { forbidden } from "next/navigation";
import { isSuperAdmin } from "@/lib/account-guards";
import { nairobiToday } from "@/lib/dates";
import { getCurrentUser } from "@/lib/session";
import { loadProfit } from "@/server/profit-store";

function ksh(value: number | null): string {
  if (value == null) return "—";
  return `KSh ${value.toLocaleString("en-KE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function tone(profit: number | null, notBilled: boolean): string {
  if (notBilled) return "amber";
  if (profit == null) return "ink";
  return profit < 0 ? "red" : "green";
}

export default async function ProfitPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await getCurrentUser();
  if (!user || !isSuperAdmin(user)) forbidden();
  const query = await searchParams;
  const month = query.month || nairobiToday().slice(0, 7);
  const report = await loadProfit(user, { client: query.client || "ALL", month, from: query.from, to: query.to });
  const back = `/profit?client=${encodeURIComponent(report.client)}&month=${encodeURIComponent(month)}${query.from ? `&from=${query.from}&to=${query.to || ""}` : ""}`;
  const exportQuery = back.slice("/profit".length);
  return (
    <section>
      <div className="page-head">
        <div>
          <h1>Profit & Loss</h1>
          <p className="muted">PRIVATE – Super Admin. Costs come from each client statement. Profit is the amount charged minus that cost.</p>
        </div>
      </div>
      {query.error ? <p className="flash bad">{query.error}</p> : null}
      {query.ok ? <p className="flash good">{query.ok}</p> : null}
      <form className="form-grid" method="get">
        <label>Client
          <select name="client" defaultValue={report.client}>
            <option value="ALL">All clients</option>
            {report.clients.map((client) => <option key={client} value={client}>{client}</option>)}
          </select>
        </label>
        <label>Month
          <input type="month" name="month" defaultValue={month} />
        </label>
        <label>From
          <input type="date" name="from" defaultValue={query.from || ""} />
        </label>
        <label>To
          <input type="date" name="to" defaultValue={query.to || ""} />
        </label>
        <button className="btn" type="submit">Show</button>
      </form>
      <p>
        <SheetLink className="btn ghost" href={`/api/profit/export${exportQuery}&format=xlsx`}>Excel</SheetLink>{" "}
        <DocLink className="btn ghost" href={`/api/profit/export${exportQuery}&format=pdf`}>PDF</DocLink>
      </p>
      <p className="muted">Period {report.period.label} (Nairobi). 1 USD = {report.rate} KSh, the rate stored for statements. Net profit counts only files with an amount charged. Not billed files stay out of the net.</p>
      {report.client === "ALL" ? (
        <table>
          <thead>
            <tr><th>Client</th><th>Files</th><th>Total cost</th><th>Total charged</th><th>Net profit / loss</th><th>Not billed</th></tr>
          </thead>
          <tbody>
            {report.totals.map((row) => (
              <tr key={row.client}>
                <td><Link href={`/profit?client=${encodeURIComponent(row.client)}&month=${encodeURIComponent(month)}`}>{row.client}</Link></td>
                <td>{row.files}</td>
                <td>{ksh(row.costKsh)}</td>
                <td>{ksh(row.chargedKsh)}</td>
                <td>{row.unbilled === row.files ? <span className="pill amber">Not billed</span> : <span className={`pill ${tone(row.profitKsh, false)}`}>{ksh(row.profitKsh)}</span>}</td>
                <td>{row.unbilled}</td>
              </tr>
            ))}
            {!report.totals.length ? <tr><td colSpan={6}>No statement files in this period.</td></tr> : null}
          </tbody>
          <tfoot>
            <tr>
              <th>Grand total</th>
              <th>{report.rows.length}</th>
              <th>{ksh(report.grand.costKsh)}</th>
              <th>{ksh(report.grand.chargedKsh)}</th>
              <th>{report.grand.unbilled === report.rows.length && report.rows.length ? <span className="pill amber">Not billed</span> : ksh(report.grand.profitKsh)}</th>
              <th>{report.grand.unbilled}</th>
            </tr>
          </tfoot>
        </table>
      ) : (
        <>
          {report.rows.map((row) => (
            <details key={row.id} className="section" open>
              <summary>
                <strong>{row.blNumber}</strong> · {row.consignee} · {row.containers} · {row.date || "—"} · cost {ksh(row.costKsh)} · {" "}
                {row.notBilled ? <span className="pill amber">Not billed</span> : <span className={`pill ${tone(row.profitKsh, false)}`}>{ksh(row.profitKsh)}{row.margin == null ? "" : ` · ${row.margin}%`}</span>}
              </summary>
              <table>
                <thead><tr><th>Charge</th><th>Currency</th><th>Amount</th><th>Rate</th><th>KSh</th></tr></thead>
                <tbody>
                  {row.lines.map((line, index) => (
                    <tr key={`${row.id}-${index}`}>
                      <td>{line.label}</td>
                      <td>{line.currency}</td>
                      <td>{line.original.toLocaleString("en-KE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                      <td>{line.rate}</td>
                      <td>{ksh(line.ksh)}</td>
                    </tr>
                  ))}
                  {!row.lines.length ? <tr><td colSpan={5}>No charges on this statement.</td></tr> : null}
                </tbody>
              </table>
              <p>Charged to client: {row.chargedSource === "invoice" ? `${ksh(row.chargedKsh)} from invoice ${row.invoiceRef}` : row.chargedKsh == null ? "Not billed" : `${ksh(row.chargedKsh)}${row.invoiceRef ? ` · ${row.invoiceRef}` : ""}`}</p>
              {row.chargedSource === "invoice" ? null : (
                <form className="form-grid" action="/api/profit/charge" method="post" encType="multipart/form-data">
                  <input type="hidden" name="blId" value={row.id} />
                  <input type="hidden" name="back" value={back} />
                  <label>Amount charged (KSH)
                    <input name="amountKsh" inputMode="decimal" defaultValue={row.chargedKsh ?? ""} required />
                  </label>
                  <label>Invoice ref
                    <input name="invoiceRef" defaultValue={row.invoiceRef} />
                  </label>
                  <label>Invoice file
                    <input type="file" name="file" accept="application/pdf,image/*" />
                  </label>
                  <button className="btn" type="submit">Save amount charged</button>
                  {row.hasInvoiceFile ? <DocLink href={`/api/profit/file?bl=${row.id}`}>View invoice file</DocLink> : null}
                </form>
              )}
            </details>
          ))}
          {!report.rows.length ? <p>No statement files for this client in this period.</p> : null}
          <table>
            <tfoot>
              <tr>
                <th>Total cost {ksh(report.grand.costKsh)}</th>
                <th>Total charged {ksh(report.grand.chargedKsh)}</th>
                <th>Net profit / loss {ksh(report.grand.profitKsh)}</th>
              </tr>
            </tfoot>
          </table>
        </>
      )}
    </section>
  );
}
