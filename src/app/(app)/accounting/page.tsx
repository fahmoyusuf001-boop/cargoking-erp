import Link from "next/link";
import { redirect } from "next/navigation";
import { RateForm } from "@/components/rate-form";
import { formatDisplayDate } from "@/lib/dates";
import { can, canOverrideReady } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { listAccounting } from "@/server/office-store";
import { getSettings } from "@/server/queries";

export default async function AccountingPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const user = (await getCurrentUser())!;
  if (!can(user, "ACCOUNTS", "view")) redirect("/updates");
  const query = await searchParams;
  const [rows, settings] = await Promise.all([listAccounting(), getSettings()]);
  const names = [...new Set(rows.map((row) => row.consigneeName))];
  return (
    <>
      {query.ok ? <p className="flash good">{query.ok}</p> : null}
      {query.error ? <p className="flash bad">{query.error}</p> : null}
      <div className="page-head">
        <div>
          <p className="label">Accounting · 1 USD = {settings.usdToKsh} KSH</p>
          <h1>Discharged files</h1>
          <p>These are the BLs the updates team has gated in. Amounts are in KSH unless the shipping box says USD.</p>
        </div>
        <div className="row">
          <a className="btn secondary" href="/api/export/accounting?format=xlsx">Excel</a>
          <a className="btn secondary" href="/api/export/accounting?format=pdf">PDF</a>
        </div>
      </div>
      {canOverrideReady(user) ? <RateForm rate={settings.usdToKsh} /> : null}
      <section className="section">
        <h2>Statement for one consignee</h2>
        <form className="form-grid" action="/api/export/accounting" method="get">
          <label className="field">Consignee
            <input name="consignee" list="consignees" required />
            <datalist id="consignees">{names.map((name) => <option key={name} value={name} />)}</datalist>
          </label>
          <label className="field">ETA from<input type="date" name="from" /></label>
          <label className="field">ETA to<input type="date" name="to" /></label>
          <label className="field">Format
            <select name="format"><option value="xlsx">Excel</option><option value="pdf">PDF</option></select>
          </label>
          <button className="btn" type="submit">Download statement</button>
        </form>
      </section>
      <section className="section">
        <table>
          <thead>
            <tr><th>Gate in</th><th>Consignee</th><th>BL</th><th>Cargo</th><th>Destination</th><th>Invoices</th><th className="num">Total KSH</th></tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id} className={row.missingInvoiceLabels.length ? "priority" : undefined}>
                <td>{formatDisplayDate(row.gateInDate)}</td>
                <td>{row.consigneeName}</td>
                <td><Link href={`/accounting/${row.id}`}>{row.blNumber}</Link></td>
                <td>{row.summary}</td>
                <td>{row.draft.destination}</td>
                <td>{row.missingInvoiceLabels.length ? <span className="pill red">Invoice required</span> : <span className="pill green">On file</span>}</td>
                <td className="num">{row.totalKsh.toLocaleString("en-KE", { minimumFractionDigits: 2 })}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 ? <p>No discharged files yet.</p> : null}
      </section>
    </>
  );
}

