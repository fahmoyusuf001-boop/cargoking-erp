import Link from "next/link";
import { redirect } from "next/navigation";
import { formatMoney } from "@/lib/money";
import { containerSummary } from "@/lib/office";
import { can } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { accountsSummary, filesFor } from "@/server/queries";

export default async function AccountsHome() {
  const user = (await getCurrentUser())!;
  if (!can(user, "ACCOUNTS", "view")) redirect("/");
  const [summary, files] = await Promise.all([accountsSummary(), filesFor(user, { closedAt: null })]);
  return (
    <>
      <div className="page-head">
        <div>
          <p className="label">Accounts</p>
          <h1>Money</h1>
        </div>
        <div className="row">
          <Link className="btn secondary" href="/accounts/ledger">Ledger</Link>
          <Link className="btn secondary" href="/accounts/invoices">Invoices</Link>
          <Link className="btn secondary" href="/accounts/statements">Statements</Link>
          <Link className="btn secondary" href="/accounts/reports">P&L / BS / TB</Link>
          <Link className="btn secondary" href="/accounts/facilitation">Facilitation</Link>
        </div>
      </div>
      <div className="grid stats">
        <div className="stat"><span>Trial balance</span><b>{summary.trialBalance.balanced ? "Balanced" : "Out"}</b></div>
        <div className="stat"><span>Net profit</span><b>{formatMoney(summary.profitAndLoss.net)}</b></div>
        <div className="stat"><span>Assets</span><b>{formatMoney(summary.balanceSheet.assetsTotal)}</b></div>
        <div className="stat"><span>Open files</span><b>{files.length}</b></div>
      </div>
      <section className="section">
        <h2>Job profitability</h2>
        <table>
          <thead><tr><th>BL</th><th>Consignee</th><th className="num">Billed</th><th className="num">Spent</th><th className="num">Profit</th></tr></thead>
          <tbody>
            {files.map((file) => (
              <tr key={file.summary.id}>
                <td><Link href={`/bls/${file.summary.id}`}>{file.summary.blNumber}{file.full.containers.length ? ` ${containerSummary(file.full.containers)}` : ""}</Link></td>
                <td>{file.summary.consigneeName}</td>
                <td className="num">{formatMoney(file.full.profit.billed)}</td>
                <td className="num">{formatMoney(file.full.profit.spent)}</td>
                <td className="num">{formatMoney(file.full.profit.profit)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </>
  );
}
