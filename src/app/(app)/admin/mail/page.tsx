import { redirect } from "next/navigation";
import { formatNairobiStamp } from "@/lib/dates";
import { isSuperAdmin } from "@/lib/account-guards";
import { getCurrentUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";

export default async function MailLogPage() {
  const user = (await getCurrentUser())!;
  if (!isSuperAdmin(user)) redirect("/");
  const rows = await prisma.mailLog.findMany({ orderBy: { at: "desc" }, take: 200 });
  return (
    <>
      <div className="page-head">
        <div>
          <p className="label">Admin</p>
          <h1>Mail log</h1>
          <p>Outbound mail attempts. Addresses are masked and passwords are never stored.</p>
        </div>
      </div>
      <section className="section">
        <table>
          <thead>
            <tr><th>When</th><th>Type</th><th>Recipient</th><th>Result</th><th>Detail</th></tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}>
                <td>{formatNairobiStamp(row.at)}</td>
                <td>{row.kind}</td>
                <td>{row.recipient}</td>
                <td>{row.result}</td>
                <td>{row.detail || "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 ? <p className="muted">No mail attempts yet.</p> : null}
      </section>
    </>
  );
}
