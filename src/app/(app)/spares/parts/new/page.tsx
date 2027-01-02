import { redirect } from "next/navigation";
import { canProposeSparePrice } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { listSpareCatalog } from "@/server/spares-catalog";
import { SparesFlash, SparesNav } from "@/components/spares-nav";
import { SparePartForm } from "@/components/spare-part-form";

export default async function NewSparePartPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!canProposeSparePrice(user)) redirect("/spares");
  const query = await searchParams;
  const categories = await listSpareCatalog(user);
  return (
    <>
      <SparesNav user={user} title="Add part" />
      <SparesFlash ok={query.ok} error={query.error} />
      <p>The display name is built from part type, position, make/model, and size. The code is assigned from the category and fits.</p>
      <SparePartForm categories={categories} />
    </>
  );
}
