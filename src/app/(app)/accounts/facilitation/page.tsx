import Link from "next/link";
import { redirect } from "next/navigation";
import { formatDisplayDate, isoDate } from "@/lib/dates";
import { containerSummary } from "@/lib/office";
import { formatMoney } from "@/lib/money";
import { can } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";

export default async function FacilitationPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!can(user, "ACCOUNTS", "view") && !user.roleKeys.includes("OWNER")) redirect("/");
  const rows = await prisma.facilitationEntry.findMany({ include: { bl: { include: { containers: { select: { size: true, containerType: true } } } } }, orderBy: { paidAt: "desc" } });
  const names = new Map((await prisma.user.findMany()).map((person) => [person.id, person.name]));
  return (
    <>
      <div className="page-head"><div><p className="label">Internal only</p><h1>Facilitation</h1></div></div>
      <section className="section">
        <table>
          <thead><tr><th>Date</th><th>BL</th><th>To</th><th>By</th><th>Stage</th><th className="num">Amount</th><th></th></tr></thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}>
                <td>{formatDisplayDate(isoDate(row.paidAt))}</td>
                <td><Link href={`/bls/${row.blId}`}>{row.bl.blNumber}{containerSummary(row.bl.containers) ? ` ${containerSummary(row.bl.containers)}` : ""}</Link></td>
                <td>{row.paidTo}</td>
                <td>{names.get(row.paidById) || "Staff"}</td>
                <td>{row.stage}</td>
                <td className="num">{formatMoney(Number(row.amount), row.currency)}</td>
                <td>{row.pendingApproval ? "Awaiting approval" : row.billedToClient ? "Billed" : "Absorbed"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </>
  );
}
