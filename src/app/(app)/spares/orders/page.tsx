import { redirect } from "next/navigation";
import { canApproveSpares } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { spareLookups, suggestSpareCode } from "@/server/spares";
import { SparesFlash, SparesNav } from "@/components/spares-nav";

export default async function SparesOrdersPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string; category?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!canApproveSpares(user)) redirect("/spares");
  const query = await searchParams;
  const lookups = await spareLookups();
  const category = query.category || "Filters";
  const suggested = await suggestSpareCode(category);
  return (
    <>
      <SparesNav user={user} title="Purchase orders" />
      <SparesFlash ok={query.ok} error={query.error} />
      <form className="section spares-form" action="/api/spares" method="post">
        <input type="hidden" name="action" value="part" />
        <input type="hidden" name="back" value="/spares/orders" />
        <label className="field">Category
          <select name="category" defaultValue={category}>
            {lookups.categories.map((item) => <option key={item.prefix} value={item.name}>{item.name} · {item.prefix}</option>)}
          </select>
        </label>
        <label className="field">Code
          <input name="code" defaultValue={suggested} />
        </label>
        <label className="field">Name
          <input name="name" required />
        </label>
        <label className="field">Unit
          <input name="unit" defaultValue="pcs" />
        </label>
        <label className="field">Reorder level
          <input name="reorderLevel" defaultValue="2" />
        </label>
        <button className="btn" type="submit">Add part</button>
      </form>
      <form className="section spares-form" action="/api/spares" method="post">
        <input type="hidden" name="action" value="order" />
        <input type="hidden" name="back" value="/spares/orders" />
        <label className="field">Supplier
          <input name="supplierName" required />
        </label>
        <label className="field">Part
          <select name="partId" required>
            {lookups.parts.map((part) => <option key={part.id} value={part.id}>{part.code} · {part.name}</option>)}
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
