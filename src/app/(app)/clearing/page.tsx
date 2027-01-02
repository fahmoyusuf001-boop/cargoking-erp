import Link from "next/link";
import { redirect } from "next/navigation";
import { can } from "@/lib/permissions";
import { STAGES } from "@/lib/stages";
import { getCurrentUser } from "@/lib/session";
import { filesFor } from "@/server/queries";

export default async function ClearingPage() {
  const user = (await getCurrentUser())!;
  if (!can(user, "CLEARING", "view")) redirect("/");
  const rows = await filesFor(user, { closedAt: null });
  return (
    <>
      <div className="page-head"><div><p className="label">Pipeline</p><h1>Clearing and release</h1></div></div>
      <div className="kanban">
        {STAGES.map((stage) => (
          <div key={stage.key} className="col">
            <strong>{stage.label}</strong>
            {rows.filter((row) => row.full.stage === stage.key).map((row) => (
              <p key={row.summary.id}><Link href={`/bls/${row.summary.id}`}>{row.summary.blNumber}</Link><br /><small>{row.summary.consigneeName}</small></p>
            ))}
          </div>
        ))}
      </div>
    </>
  );
}
