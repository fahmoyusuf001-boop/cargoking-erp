import { redirect } from "next/navigation";
import { SearchBanner } from "@/components/search-banner";
import { SpecialCargoBanner } from "@/components/special-cargo-banner";
import { canUseCustoms } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { searchInModule } from "@/server/module-search";

export default async function CustomsPage({ searchParams }: { searchParams: Promise<{ find?: string }> }) {
  const user = await getCurrentUser();
  if (!user || !canUseCustoms(user)) redirect("/");
  const find = (await searchParams).find || "";
  const notice = find ? await searchInModule(user, "customs", find) : null;
  return (
    <div className="customs-frame">
      <SpecialCargoBanner />
      <SearchBanner notice={notice} />
      <iframe src="/customs/ui" title="Duty Calculator" />
      <p className="page-footer">© 2027 Cargoking Express Limited · In loving memory of Abdulahi Yusuf Gudweyne</p>
    </div>
  );
}
