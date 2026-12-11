import { redirect } from "next/navigation";
import { canUseCustoms } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";

export default async function CustomsPage() {
  const user = await getCurrentUser();
  if (!user || !canUseCustoms(user)) redirect("/");
  return (
    <div className="customs-frame">
      <iframe src="/customs/ui" title="Duty Calculator" />
      <p className="page-footer">© 2027 Cargoking Express Limited · In loving memory of Abdulahi Yusuf Gudweyne</p>
    </div>
  );
}
