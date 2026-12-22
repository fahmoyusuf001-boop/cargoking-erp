import Link from "next/link";
import { FileRow } from "@/components/file-row";
import { SheetLink } from "@/components/file-link";
import { formatMonthLabel, nairobiToday, parseMonthQuery, shiftMonth } from "@/lib/dates";
import { formatContainerQty, formatMoney } from "@/lib/money";
import { containerSummary } from "@/lib/office";
import { can } from "@/lib/permissions";
import { compareUrgency } from "@/lib/urgency";
import { getCurrentUser } from "@/lib/session";
import { monthBundle } from "@/server/queries";

export default async function MonthPage({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  const user = (await getCurrentUser())!;
  const query = await searchParams;
  const month = parseMonthQuery(query.m || "") || nairobiToday().slice(0, 7);
  const { rows, noEta } = await monthBundle(user, month);
  const sorted = [...rows].sort((a, b) =>
    compareUrgency(
      { colour: a.summary.urgency.colour, deadline: a.full.deadline, missingCount: a.summary.missingCount, blNumber: a.summary.blNumber },
      { colour: b.summary.urgency.colour, deadline: b.full.deadline, missingCount: b.summary.missingCount, blNumber: b.summary.blNumber },
    ),
  );
  const accounts = can(user, "ACCOUNTS", "view");
  const twenties = sorted.reduce((sum, row) => sum + row.full.containers.filter((container) => container.size === "20").length, 0);
  const forties = sorted.reduce((sum, row) => sum + row.full.containers.filter((container) => container.size === "40").length, 0);
  const tonnes = sorted.reduce((sum, row) => sum + row.full.looseLines.reduce((inner, line) => inner + line.weightKg, 0), 0) / 1000;
  const ready = sorted.filter((row) => row.full.ready).length;
  const closed = sorted.filter((row) => row.full.closed).length;
  const billed = sorted.reduce((sum, row) => sum + row.full.profit.billed, 0);
  const spent = sorted.reduce((sum, row) => sum + row.full.profit.spent, 0);
  const outstanding = sorted.reduce((sum, row) => sum + row.full.clientBalance, 0);

  return (
    <>
      <div className="page-head">
        <div>
          <p className="label">Records by ETA</p>
          <h1>{formatMonthLabel(month)}</h1>
          <p>Changing a BL’s ETA moves it into the new month and writes a log.</p>
        </div>
        <div className="row">
          <Link className="btn secondary" href={`/month?m=${shiftMonth(month, -1)}`}>Previous</Link>
          <Link className="btn secondary" href={`/month?m=${shiftMonth(month, 1)}`}>Next</Link>
          <form action="/month" method="get">
            <input name="m" placeholder="Nov 2026" aria-label="Month" />
          </form>
          <SheetLink className="btn" href={`/api/export/month?m=${month}`}>Excel</SheetLink>
        </div>
      </div>
      <div className="grid stats">
        <div className="stat"><span>BLs</span><b>{sorted.length}</b></div>
        <div className="stat"><span>20 / 40</span><b>{twenties} / {forties}</b></div>
        <div className="stat"><span>Loose tonnes</span><b>{tonnes.toFixed(1)}</b></div>
        <div className="stat"><span>Ready / closed</span><b>{ready} / {closed}</b></div>
      </div>
      {accounts ? (
        <div className="grid stats">
          <div className="stat"><span>Billed</span><b>{formatMoney(billed)}</b></div>
          <div className="stat"><span>Spent</span><b>{formatMoney(spent)}</b></div>
          <div className="stat"><span>Profit</span><b>{formatMoney(billed - spent)}</b></div>
          <div className="stat"><span>Outstanding</span><b>{formatMoney(outstanding)}</b></div>
        </div>
      ) : null}
      <section className="section">
        <table>
          <thead>
            <tr>
              <th>BL</th><th>Consignee</th><th>Cargo</th><th>Stage</th><th>Missing</th><th></th>
            </tr>
          </thead>
          <tbody>
            {sorted.map((row) => (
              <tr key={row.summary.id}>
                <td><Link href={`/bls/${row.summary.id}`}>{row.summary.blNumber}{row.full.containers.length ? ` ${containerSummary(row.full.containers)}` : ""}</Link></td>
                <td>{row.summary.consigneeName}</td>
                <td>{formatContainerQty(row.full.cargoType, row.full.containers.map((container) => container.size))}</td>
                <td>{row.summary.stageLabel}</td>
                <td><span className={`pill ${row.summary.urgency.colour}`}>{row.summary.missingCount}</span></td>
                <td><span className={`pill ${row.summary.urgency.colour}`}>{row.summary.urgency.colour}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <section className="board">
        {sorted.map((row) => <FileRow key={row.summary.id} item={row} />)}
      </section>
      {noEta.length ? (
        <section className="section">
          <h2>No ETA yet</h2>
          <div className="board">{noEta.map((row) => <FileRow key={row.summary.id} item={row} />)}</div>
        </section>
      ) : null}
    </>
  );
}
