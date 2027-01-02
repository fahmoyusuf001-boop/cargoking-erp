import Link from "next/link";
import { getCurrentUser } from "@/lib/session";
import { filesFor } from "@/server/queries";
import { SpecialCargoBanner } from "@/components/special-cargo-banner";

export default async function FieldPage() {
  const user = (await getCurrentUser())!;
  const rows = await filesFor(user, { closedAt: null });
  const mine = rows.filter((row) => row.full.allocatedToId === user.id || !row.full.allocatedToId);
  return (
    <div className="field-list">
      <SpecialCargoBanner />
      <div>
        <p className="label">Today on the ground</p>
        <h1>Your files</h1>
        <p className="muted">Update status and attach a photo. Amounts stay in the accounts office.</p>
      </div>
      {mine.map((row) => (
        <article key={row.summary.id} className={`field-card`} style={{ borderLeft: `8px solid ${row.summary.urgency.colour === "red" ? "#9d2c2c" : row.summary.urgency.colour === "amber" ? "#d0891f" : "#1d6b3a"}` }}>
          <strong>{row.summary.blNumber}</strong>
          <span>{row.summary.consigneeName}</span>
          <span className="muted">{row.summary.stageLabel} · {row.summary.missingCount} items for you · {row.summary.urgency.colour}</span>
          <span>Payment: {row.view.payment.duty === "recorded" && row.view.payment.port === "recorded" ? "recorded" : "pending"}</span>
          <Link className="btn" href={`/bls/${row.summary.id}`}>Open file</Link>
        </article>
      ))}
      {mine.length === 0 ? <p>No open files on this login.</p> : null}
    </div>
  );
}
