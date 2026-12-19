import { redirect } from "next/navigation";
import { ConfirmForm } from "@/components/confirm-form";
import { isSuperAdmin } from "@/lib/account-guards";
import { isAdmin } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { getSettings } from "@/server/queries";

export default async function DepotsPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const user = (await getCurrentUser())!;
  if (!isAdmin(user)) redirect("/");
  const query = await searchParams;
  const [depots, settings] = await Promise.all([prisma.depot.findMany({ orderBy: { name: "asc" } }), getSettings()]);
  return (
    <>
      {query.ok ? <p className="flash good">{query.ok}</p> : null}
      {query.error ? <p className="flash bad">{query.error}</p> : null}
      <div className="page-head"><div><p className="label">Admin</p><h1>Depots</h1><p>Empty return uses this list. Loaded-but-no-drop alerts start after {settings.emptyDropDays} days.</p></div></div>
      <form className="row" action="/api/admin/depots" method="post">
        <input type="hidden" name="action" value="days" />
        <label className="field">Days before a loaded container with no drop is flagged<input name="days" type="number" min={1} defaultValue={settings.emptyDropDays} /></label>
        <button className="btn" type="submit">Save</button>
      </form>
      <form className="row" action="/api/admin/depots" method="post">
        <input type="hidden" name="action" value="add" />
        <label className="field">Depot<input name="name" required /></label>
        <button className="btn" type="submit">Add depot</button>
      </form>
      <ul>
        {depots.filter((depot) => depot.active).map((depot) => (
          <li key={depot.id}>
            {depot.name}
            {isSuperAdmin(user) ? (
              <form action="/api/admin/depots" method="post">
                <input type="hidden" name="action" value="archive" />
                <input type="hidden" name="id" value={depot.id} />
                <button className="btn secondary tiny" type="submit">Remove</button>
              </form>
            ) : (
              <ConfirmForm action="/api/admin/depots" subject={depot.name}>
                <input type="hidden" name="action" value="archive" />
                <input type="hidden" name="id" value={depot.id} />
                <button className="btn secondary tiny" type="submit">Request deletion</button>
              </ConfirmForm>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}
