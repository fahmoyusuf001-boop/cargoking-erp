import { redirect } from "next/navigation";
import { CustomsDesk } from "@/components/customs-desk";
import { canUseCustoms, isAdmin } from "@/lib/permissions";
import { isSuperAdmin } from "@/lib/account-guards";
import { getCurrentUser } from "@/lib/session";
import { listCustomsJobs } from "@/server/customs";

export default async function CustomsPage() {
  const user = await getCurrentUser();
  if (!user || !canUseCustoms(user)) redirect("/");
  const jobs = await listCustomsJobs(user);
  return <CustomsDesk admin={isAdmin(user) || isSuperAdmin(user)} jobs={jobs.map((job) => ({ id: job.id, kind: job.kind, clientKey: job.clientKey, consignee: job.consignee, blNumber: job.blNumber, updatedAt: job.updatedAt.toISOString() }))} />;
}
