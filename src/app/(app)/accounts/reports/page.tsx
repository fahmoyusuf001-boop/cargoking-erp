import { redirect } from "next/navigation";
import { formatMoney } from "@/lib/money";
import { can } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { accountsReports } from "@/server/queries";

export default async function ReportsPage() {
  const user = (await getCurrentUser())!;
  if (!can(user, "ACCOUNTS", "view")) redirect("/");
  const { reports } = await accountsReports();
  const block = (title: string, rows: { name: string; amount: number }[], total: number) => (
    <section className="section">
      <h2>{title}</h2>
      <table>
        <tbody>
          {rows.map((row) => <tr key={row.name}><td>{row.name}</td><td className="num">{formatMoney(row.amount)}</td></tr>)}
          <tr className="total"><td>Total</td><td className="num">{formatMoney(total)}</td></tr>
        </tbody>
      </table>
    </section>
  );
  return (
    <>
      <div className="page-head"><div><p className="label">KES books, USD converted at each entry’s rate</p><h1>Reports</h1></div></div>
      {block("Profit and loss", [...reports.profitAndLoss.income, ...reports.profitAndLoss.expenses.map((row) => ({ ...row, amount: -row.amount }))], reports.profitAndLoss.net)}
      {block("Balance sheet — assets", reports.balanceSheet.assets, reports.balanceSheet.assetsTotal)}
      {block("Balance sheet — liabilities and equity", [...reports.balanceSheet.liabilities, ...reports.balanceSheet.equity, { name: "Current earnings", code: "", amount: reports.balanceSheet.currentEarnings }], reports.balanceSheet.liabilitiesAndEquity)}
      <section className="section">
        <h2>Trial balance</h2>
        <p>{reports.trialBalance.balanced ? "Debits equal credits." : "Out of balance."} {formatMoney(reports.trialBalance.debit)}</p>
        <table>
          <thead><tr><th>Account</th><th className="num">Debit KES</th><th className="num">Credit KES</th><th className="num">Debit USD</th><th className="num">Credit USD</th></tr></thead>
          <tbody>
            {reports.lines.filter((row) => row.debitKes || row.creditKes || row.debitUsd || row.creditUsd).map((row) => (
              <tr key={row.code}>
                <td>{row.code} {row.name}</td>
                <td className="num">{row.debitKes ? formatMoney(row.debitKes) : ""}</td>
                <td className="num">{row.creditKes ? formatMoney(row.creditKes) : ""}</td>
                <td className="num">{row.debitUsd ? formatMoney(row.debitUsd, "USD") : ""}</td>
                <td className="num">{row.creditUsd ? formatMoney(row.creditUsd, "USD") : ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </>
  );
}
