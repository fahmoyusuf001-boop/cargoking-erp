import { redirect } from "next/navigation";
import { canReceiveSpares } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { spareLookups } from "@/server/spares";
import { SparesFlash, SparesNav } from "@/components/spares-nav";
import { SpareIssueForm } from "@/components/spare-issue-form";

export default async function SparesIssuePage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!canReceiveSpares(user)) redirect("/spares");
  const query = await searchParams;
  const lookups = await spareLookups();
  return (
    <>
      <SparesNav user={user} title="Issue / Sale request" />
      <SparesFlash ok={query.ok} error={query.error} />
      <SpareIssueForm customers={lookups.customers} trucks={lookups.trucks} parts={lookups.parts} jobCards={lookups.jobCards} />
      <form className="section spares-form" action="/api/spares" method="post">
        <input type="hidden" name="action" value="customer" />
        <input type="hidden" name="back" value="/spares/issue" />
        <label className="field">New customer
          <input name="name" required />
        </label>
        <button className="btn secondary" type="submit">Add customer</button>
      </form>
    </>
  );
}
