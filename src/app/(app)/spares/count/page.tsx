import { redirect } from "next/navigation";
import { canReceiveSpares } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { spareLookups } from "@/server/spares";
import { SparesFlash, SparesNav } from "@/components/spares-nav";

export default async function SparesCountPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!canReceiveSpares(user)) redirect("/spares");
  const query = await searchParams;
  const lookups = await spareLookups();
  return (
    <>
      <SparesNav user={user} title="Weekly stock count" />
      <SparesFlash ok={query.ok} error={query.error} />
      <p>Enter the counted quantity. The gap is counted minus the system quantity. A manager must approve any adjustment.</p>
      <form className="section spares-form" action="/api/spares" method="post">
        <input type="hidden" name="action" value="count" />
        <input type="hidden" name="back" value="/spares/count" />
        {lookups.parts.map((part) => (
          <label key={part.id} className="field">
            {part.code} · {part.name} · system {part.qty}
            <input type="hidden" name="partId" value={part.id} />
            <input name={`counted_${part.id}`} inputMode="numeric" placeholder="Counted qty" />
          </label>
        ))}
        <button className="btn spares-big" type="submit">Send count for approval</button>
      </form>
    </>
  );
}
