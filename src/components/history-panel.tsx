import { formatNairobiStamp } from "@/lib/dates";

export function HistoryPanel({ rows }: { rows: { id: string; at: string; who: string; summary: string }[] }) {
  return (
    <section className="section">
      <h2>History</h2>
      {rows.length === 0 ? <p className="muted">No changes yet.</p> : rows.slice(0, 12).map((row) => (
        <p key={row.id}><small>{formatNairobiStamp(row.at)} · {row.who} · {row.summary}</small></p>
      ))}
    </section>
  );
}
