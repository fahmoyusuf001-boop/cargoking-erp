import { redirect } from "next/navigation";
import { canApproveSpares } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { spareLookups } from "@/server/spares";
import { SparesFlash, SparesNav } from "@/components/spares-nav";
import { SparePartSearch } from "@/components/spare-part-search";

export default async function SparesOrdersPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string; category?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!canApproveSpares(user)) redirect("/spares");
  const query = await searchParams;
  const lookups = await spareLookups();
  return (
    <>
      <SparesNav user={user} title="Purchase orders" />
      <SparesFlash ok={query.ok} error={query.error} />
      <p><a className="btn" href="/spares/parts/new">Add part</a></p>
      <form className="section spares-form" action="/api/spares" method="post">
        <input type="hidden" name="action" value="order" />
        <input type="hidden" name="back" value="/spares/orders" />
        <label className="field">Supplier
          <input name="supplierName" required />
        </label>
        <SparePartSearch pickPart />
        <label className="field">Part
          <select name="partId" required>
            <option value="">Choose part</option>
            {lookups.parts.map((part) => <option key={part.id} value={part.id}>{part.name} · {part.code}</option>)}
          </select>
        </label>
        <label className="field">Quantity
          <input name="qty" required />
        </label>
        <label className="field">Unit cost (KES)
          <input name="unitCostKes" required />
        </label>
        <button className="btn spares-big" type="submit">Save purchase order</button>
      </form>
    </>
  );
}
