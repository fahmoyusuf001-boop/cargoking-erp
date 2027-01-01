import { redirect } from "next/navigation";
import { isAdmin } from "@/lib/permissions";
import { isSuperAdmin } from "@/lib/account-guards";
import { SPARE_FITS, spareFitsOptionLabel } from "@/lib/spares-catalog";
import { getCurrentUser } from "@/lib/session";
import { listAllSpareCategories } from "@/server/spares-catalog";
import { SparesFlash, SparesNav } from "@/components/spares-nav";

export default async function SpareCategoriesPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!isAdmin(user) && !isSuperAdmin(user)) redirect("/spares");
  const query = await searchParams;
  const categories = await listAllSpareCategories(user);
  return (
    <>
      <SparesNav user={user} title="Spare categories" />
      <SparesFlash ok={query.ok} error={query.error} />
      <p>Categories set the 3-letter code prefix and the default fits. New categories can be added here without a code change.</p>
      {categories.map((category) => (
        <form key={category.id} className="section spares-form" action="/api/spares" method="post">
          <input type="hidden" name="action" value="category" />
          <input type="hidden" name="back" value="/spares/categories" />
          <input type="hidden" name="id" value={category.id} />
          <label className="field">Name
            <input name="name" defaultValue={category.name} required />
          </label>
          <label className="field">Prefix
            <input name="prefix" defaultValue={category.prefix} required maxLength={3} />
          </label>
          <label className="field">Default fits
            <select name="defaultFits" defaultValue={category.defaultFits}>
              {SPARE_FITS.map((item) => <option key={item} value={item}>{spareFitsOptionLabel(item)}</option>)}
            </select>
          </label>
          <label className="field">Active
            <select name="active" defaultValue={category.active ? "1" : "0"}>
              <option value="1">Active</option>
              <option value="0">Inactive</option>
            </select>
          </label>
          <p className="muted">Part types: {category.partTypes.map((item) => item.aliases.length ? `${item.name} (${item.aliases.join(", ")})` : item.name).join(", ") || "None yet"}</p>
          <button className="btn" type="submit">Save category</button>
        </form>
      ))}
      <form className="section spares-form" action="/api/spares" method="post">
        <input type="hidden" name="action" value="category" />
        <input type="hidden" name="back" value="/spares/categories" />
        <h2>Add category</h2>
        <label className="field">Name
          <input name="name" required />
        </label>
        <label className="field">Prefix
          <input name="prefix" required maxLength={3} />
        </label>
        <label className="field">Default fits
          <select name="defaultFits" defaultValue="BOTH">
            {SPARE_FITS.map((item) => <option key={item} value={item}>{spareFitsOptionLabel(item)}</option>)}
          </select>
        </label>
        <button className="btn" type="submit">Add category</button>
      </form>
    </>
  );
}
