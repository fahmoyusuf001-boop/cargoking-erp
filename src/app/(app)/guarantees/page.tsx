import Link from "next/link";
import { redirect } from "next/navigation";
import { formatDisplayDate, isoDate } from "@/lib/dates";
import { containerSummary } from "@/lib/office";
import { formatMoney } from "@/lib/money";
import { can } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { specialCargoLabel } from "@/lib/transport-rates";
import { SpecialCargoTag } from "@/components/special-cargo-tag";

export default async function GuaranteesPage() {
  const user = (await getCurrentUser())!;
  if (!can(user, "GUARANTEES", "view") && !can(user, "ACCOUNTS", "view")) redirect("/");
  const accounts = can(user, "ACCOUNTS", "view");
  const rows = await prisma.guarantee.findMany({ include: { container: true, bl: { include: { containers: { select: { size: true, containerType: true } } } } }, orderBy: { expiryDate: "asc" } });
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
                <td><Link href={`/bls/${row.blId}`}>{row.bl.blNumber}{containerSummary(row.bl.containers) ? ` ${containerSummary(row.bl.containers)}` : ""}</Link></td>
                <td>{row.container.number}<SpecialCargoTag label={specialCargoLabel({ transportType: row.container.transportType, containerType: row.container.containerType, dg: row.container.dg })} /></td>
                <td>{row.depot || "—"}</td>
                <td>{row.dropStatus}</td>
                <td>{formatDisplayDate(isoDate(row.expiryDate))}</td>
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
