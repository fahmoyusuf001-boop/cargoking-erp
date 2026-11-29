import Link from "next/link";
import { FileRow } from "@/components/file-row";
import { formatMonthLabel, nairobiToday, parseMonthQuery } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { can, canSeeBl } from "@/lib/permissions";
import { compareUrgency } from "@/lib/urgency";
import { getCurrentUser } from "@/lib/session";
import { filesFor, monthBundle } from "@/server/queries";

export default async function Dashboard({ searchParams }: { searchParams: Promise<{ month?: string; scope?: string }> }) {
  const user = (await getCurrentUser())!;
  const query = await searchParams;
  const month = parseMonthQuery(query.month || "") || nairobiToday().slice(0, 7);
  if (!canSeeBl(user)) {
    return (
      <section className="section">
        <h1>Nothing is assigned to this login</h1>
        <p className="muted">Ask the owner to give this user a module.</p>
      </section>
    );
  }
  const bundle = query.scope === "all" ? { rows: await filesFor(user, { closedAt: null }), noEta: [] } : await monthBundle(user, month);
  const rows = [...bundle.rows].sort((a, b) =>
    compareUrgency(
      { colour: a.summary.urgency.colour, deadline: a.full.deadline, missingCount: a.summary.missingCount, blNumber: a.summary.blNumber },
      { colour: b.summary.urgency.colour, deadline: b.full.deadline, missingCount: b.summary.missingCount, blNumber: b.summary.blNumber },
    ),
  );
  const accounts = can(user, "ACCOUNTS", "view");
  const containers = rows.reduce((sum, row) => sum + row.full.containers.length, 0);
  const tonnes = rows.reduce((sum, row) => sum + row.full.looseLines.reduce((inner, line) => inner + line.weightKg, 0), 0) / 1000;
  const billed = rows.reduce((sum, row) => sum + (accounts ? row.full.profit.billed : 0), 0);
  const spent = rows.reduce((sum, row) => sum + (accounts ? row.full.profit.spent : 0), 0);
  const alerts = rows.flatMap((row) => {
    const notes: string[] = [];
    if ((can(user, "PORT", "view") || can(user, "CLEARING", "view")) && row.full.remarshallingRisk) notes.push(`${row.full.blNumber}: storage / remarshalling risk`);
    if ((can(user, "PORT", "view") || can(user, "CLEARING", "view")) && row.full.entryOverdue) notes.push(`${row.full.blNumber}: entry not registered`);
    if (can(user, "GUARANTEES", "view") && row.full.guaranteeDaysLeft != null && row.full.guaranteeDaysLeft <= 2) notes.push(`${row.full.blNumber}: guarantee expiring`);
    if (accounts && row.full.invoiceOverdue) notes.push(`${row.full.blNumber}: invoice overdue`);
    if (can(user, "TRANSPORT", "view") && row.full.looseLines.some((line) => line.remainingPieces > 0)) notes.push(`${row.full.blNumber}: loose cargo still at port`);
    return notes;
  });

  return (
    <>
      <div className="page-head">
        <div>
          <p className="label">Pending files</p>
          <h1>{query.scope === "all" ? "All open BLs" : formatMonthLabel(month)}</h1>
          <p>Red first, then the files with the most gaps. DEMO figures only.</p>
        </div>
        <div className="row">
          <Link className="btn secondary" href={query.scope === "all" ? "/" : "/?scope=all"}>
            {query.scope === "all" ? "This ETA month" : "All open BLs"}
          </Link>
          {can(user, "CLEARING", "edit") ? (
            <Link className="btn" href="/bls/new">
              New BL
            </Link>
          ) : null}
        </div>
      </div>
      <div className="grid stats">
        <div className="stat"><span>BLs</span><b>{rows.length}</b></div>
        <div className="stat"><span>Containers</span><b>{containers}</b></div>
        <div className="stat"><span>Loose tonnes</span><b>{tonnes.toFixed(1)}</b></div>
        <div className="stat">
          <span>{accounts ? "Profit" : "Your open items"}</span>
          <b>{accounts ? formatMoney(billed - spent) : rows.reduce((sum, row) => sum + row.summary.missingCount, 0)}</b>
          {accounts ? <small className="muted">Billed {formatMoney(billed)} · spent {formatMoney(spent)}</small> : null}
        </div>
      </div>
      {alerts.length ? (
        <section className="section">
          <h2>Alerts</h2>
          <div className="board">
            {alerts.slice(0, 8).map((alert) => (
              <p key={alert} className="warn">{alert}</p>
            ))}
          </div>
        </section>
      ) : null}
      <section className="board">
        {rows.map((row) => (
          <FileRow key={row.summary.id} item={row} />
        ))}
        {rows.length === 0 ? <p className="muted">No BLs in this month.</p> : null}
      </section>
    </>
  );
}
