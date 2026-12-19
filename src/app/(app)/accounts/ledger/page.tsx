import { redirect } from "next/navigation";
import { formatDisplayDate, isoDate } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { can } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { accountsReports } from "@/server/queries";

export default async function LedgerPage() {
  const user = (await getCurrentUser())!;
  if (!can(user, "ACCOUNTS", "view")) redirect("/");
  const { entries } = await accountsReports();
  return (
    <>
      <div className="page-head"><div><p className="label">Double entry</p><h1>Ledger</h1></div></div>
      <section className="section">
        <table>
          <thead><tr><th>Date</th><th>Memo</th><th>Account</th><th className="num">Debit</th><th className="num">Credit</th><th>Rate</th></tr></thead>
          <tbody>
            {entries.map((entry) => entry.lines.map((line) => (
              <tr key={line.id}>
                <td>{formatDisplayDate(isoDate(entry.date))}</td>
                <td>{entry.memo}</td>
                <td>{line.account.code} {line.account.name}</td>
                <td className="num">{Number(line.debit) ? formatMoney(Number(line.debit), entry.currency) : ""}</td>
                <td className="num">{Number(line.credit) ? formatMoney(Number(line.credit), entry.currency) : ""}</td>
                <td>{entry.currency === "USD" ? entry.fxRate.toString() : "1"}</td>
              </tr>
            )))}
          </tbody>
        </table>
      </section>
    </>
  );
}
