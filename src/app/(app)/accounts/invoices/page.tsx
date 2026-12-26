import Link from "next/link";
import { redirect } from "next/navigation";
import { formatMoney } from "@/lib/money";
import { containerSummary } from "@/lib/office";
import { can } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";

export default async function InvoicesPage({ searchParams }: { searchParams: Promise<{ error?: string; ok?: string }> }) {
  const user = (await getCurrentUser())!;
  if (!can(user, "ACCOUNTS", "view")) redirect("/");
  const query = await searchParams;
  const invoices = await prisma.invoice.findMany({ include: { lines: true, receipts: true, bl: { include: { containers: { select: { size: true, containerType: true } } } }, client: true }, orderBy: { issuedAt: "desc" } });
  return (
    <>
      {query.error ? <p className="flash bad">{query.error}</p> : null}
      <div className="page-head"><div><p className="label">One invoice per BL</p><h1>Invoices</h1></div></div>
      <section className="section">
        <table>
          <thead><tr><th>Number</th><th>Client</th><th>BL</th><th>Status</th><th className="num">Total</th><th className="num">Balance</th><th></th></tr></thead>
          <tbody>
            {invoices.map((invoice) => {
              const total = invoice.lines.reduce((sum, line) => sum + Number(line.amount), 0);
              const paid = invoice.receipts.reduce((sum, line) => sum + Number(line.amount), 0);
              return (
                <tr key={invoice.id}>
                  <td>{invoice.number}</td>
                  <td>{invoice.client.name}</td>
                  <td><Link href={`/bls/${invoice.blId}`}>{invoice.bl.blNumber}{containerSummary(invoice.bl.containers) ? ` ${containerSummary(invoice.bl.containers)}` : ""}</Link></td>
                  <td>{invoice.status}</td>
                  <td className="num">{formatMoney(total, invoice.currency)}</td>
                  <td className="num">{formatMoney(total - paid, invoice.currency)}</td>
                  <td>
                    {can(user, "ACCOUNTS", "edit") && total - paid > 0.5 ? (
                      <form action="/api/forms" method="post" className="row">
                        <input type="hidden" name="_action" value="receipt" />
                        <input type="hidden" name="invoiceId" value={invoice.id} />
                        <input type="hidden" name="_back" value="/accounts/invoices" />
                        <input name="amount" placeholder="Amount" style={{ width: 90 }} />
                        <input name="reference" placeholder="Ref" style={{ width: 80 }} />
                        <button className="btn tiny" type="submit">Receipt</button>
                      </form>
                    ) : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>
    </>
  );
}
