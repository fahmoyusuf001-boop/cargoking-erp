import Link from "next/link";
import { redirect } from "next/navigation";
import { formatDisplayDate } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { can } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";

export default async function GuaranteesPage() {
  const user = (await getCurrentUser())!;
  if (!can(user, "GUARANTEES", "view") && !can(user, "ACCOUNTS", "view")) redirect("/");
  const accounts = can(user, "ACCOUNTS", "view");
  const rows = await prisma.guarantee.findMany({ include: { container: true, bl: true }, orderBy: { expiryDate: "asc" } });
  return (
    <>
      <div className="page-head"><div><p className="label">Containerised cargo only</p><h1>Empties and guarantees</h1></div></div>
      <section className="section">
        <table>
          <thead>
            <tr>
              <th>BL</th><th>Container</th><th>Depot</th><th>Drop</th><th>Expiry</th><th>Refund</th>{accounts ? <th className="num">Amount</th> : null}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}>
                <td><Link href={`/bls/${row.blId}`}>{row.bl.blNumber}</Link></td>
                <td>{row.container.number}</td>
                <td>{row.depot || "—"}</td>
                <td>{row.dropStatus}</td>
                <td>{formatDisplayDate(row.expiryDate?.toISOString().slice(0, 10))}</td>
                <td>{row.refundStatus === "RECEIVED" ? "recorded" : "pending"}</td>
                {accounts ? <td className="num">{row.amount == null ? "—" : formatMoney(Number(row.amount), row.currency)}</td> : null}
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </>
  );
}
