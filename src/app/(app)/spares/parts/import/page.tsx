import { redirect } from "next/navigation";
import { canProposeSparePrice } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { SparesFlash, SparesNav } from "@/components/spares-nav";
import { SparePartImport } from "@/components/spare-part-import";

export default async function SparePartImportPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!canProposeSparePrice(user)) redirect("/spares");
  const query = await searchParams;
  return (
    <>
      <SparesNav user={user} title="Import parts from Excel" />
      <SparesFlash ok={query.ok} error={query.error} />
      <p>Columns: Code (optional), Category prefix or name, Fits (P/T/B, default B), Part type, Position, Make/model, Spec, Unit, Amount (KES, optional), As written on list (optional alias). A blank amount creates the part with cost 0.</p>
      <SparePartImport />
    </>
  );
}
