import { redirect } from "next/navigation";
import { canReceiveSpares, canRequestSpareDelete, canSeeSpares } from "@/lib/permissions";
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
  return (
    <>
      <SparesNav user={user} title="Part" />
      <SparesFlash ok={query.ok} error={query.error} />
      <section className="section">
        <h2><SparePartLabel name={part.name} code={part.code} /></h2>
        <p>{part.partType || "—"} · Fits {spareFitsLabel(part.fits)} · Shelf {part.shelfLocation || "—"} · Qty {part.qty} {part.unit}</p>
        <p>Aliases: {part.aliases.length ? part.aliases.join(", ") : "None yet"}</p>
      </section>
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
