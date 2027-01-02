import { redirect } from "next/navigation";
import { canApproveSparePrice, canReceiveSpares, canRequestSpareDelete, canSeeSpareCost, canSeeSpares } from "@/lib/permissions";
import { sparePartAudit } from "@/server/spares-catalog";
import { formatNairobiStamp } from "@/lib/dates";
import { getCurrentUser } from "@/lib/session";
import { sparePartDetail } from "@/server/spares-catalog";
import { pendingSpareDeleteIds } from "@/server/spares-delete";
import { SparesFlash, SparesNav } from "@/components/spares-nav";
import { SparePartLabel } from "@/components/spare-part-label";
import { SpareDeleteRequest } from "@/components/spare-delete-request";
import { spareFitsLabel } from "@/lib/spares-catalog";

export default async function SparePartPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; error?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!canSeeSpares(user)) redirect("/");
  const { id } = await params;
  const query = await searchParams;
  const part = await sparePartDetail(user, id);
  const canAlias = canReceiveSpares(user);
  const canDelete = canRequestSpareDelete(user);
  const waiting = canDelete ? await pendingSpareDeleteIds("PART", [part.id]) : new Set<string>();
  const canEditMoney = canApproveSparePrice(user);
  const audit = canEditMoney ? await sparePartAudit(part.id) : [];
  return (
    <>
      <SparesNav user={user} title="Part" />
      <SparesFlash ok={query.ok} error={query.error} />
      <section className="section">
        <h2><SparePartLabel name={part.name} code={part.code} /></h2>
        <p>{part.partType || "—"} · Fits {spareFitsLabel(part.fits)} · Shelf {part.shelfLocation || "—"} · Qty {part.qty} {part.unit}</p>
        {canSeeSpareCost(user) ? <p>Buying cost KES {part.costKes.toLocaleString("en-KE")} · Selling price {part.sellPriceKes > 0 ? `KES ${part.sellPriceKes.toLocaleString("en-KE")}` : "No price yet"}</p> : <p>Selling price {part.sellPriceKes > 0 ? `KES ${part.sellPriceKes.toLocaleString("en-KE")}` : "No price yet"}</p>}
        <p>Aliases: {part.aliases.length ? part.aliases.join(", ") : "None yet"}</p>
      </section>
      {canEditMoney ? (
        <form className="section spares-form" action="/api/spares" method="post">
          <input type="hidden" name="action" value="part-edit" />
          <input type="hidden" name="back" value={`/spares/parts/${part.id}`} />
          <input type="hidden" name="partId" value={part.id} />
          <h2>Edit buying cost and unit</h2>
          <label className="field">Buying cost (KES)
            <input name="costKes" inputMode="numeric" defaultValue={part.costKes} required />
          </label>
          <label className="field">Unit
            <input name="unit" defaultValue={part.unit} required />
          </label>
          <p className="muted">Selling price stays on Prices and Approvals. Buying cost must stay below an approved selling price.</p>
          <button className="btn" type="submit">Save part</button>
        </form>
      ) : null}
      {audit.length ? (
        <section className="section">
          <h2>Audit</h2>
          {audit.map((row) => (
            <p key={row.id}>{formatNairobiStamp(row.at)} · {row.user?.name || "Unknown"} · {row.summary}</p>
          ))}
        </section>
      ) : null}
      {canAlias ? (
        <form className="section spares-form" action="/api/spares" method="post">
          <input type="hidden" name="action" value="alias" />
          <input type="hidden" name="back" value={`/spares/parts/${part.id}`} />
          <input type="hidden" name="partId" value={part.id} />
          <label className="field">Add alias
            <input name="alias" required placeholder="Shop wording, e.g. airbag" />
          </label>
          <button className="btn" type="submit">Save alias</button>
        </form>
      ) : null}
      {canDelete ? (
        <section className="section">
          <SpareDeleteRequest entity="PART" entityId={part.id} back={`/spares/parts/${part.id}`} waiting={waiting.has(part.id)} canRequest />
        </section>
      ) : null}
    </>
  );
}
