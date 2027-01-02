import { redirect } from "next/navigation";
import { canHandOverSpareJobPart, canOpenSpareJobCard, canReceiveSpares, canSeeSpareJobCardRequests } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { spareLookups } from "@/server/spares";
import { listSpareJobCardHandoverRequests, listSpareJobCardPartRequests } from "@/server/spares-jobs";
import { SparesFlash, SparesNav } from "@/components/spares-nav";
import { SpareIssueForm } from "@/components/spare-issue-form";
import { SpareJobCardRequests } from "@/components/spare-job-card-requests";
import { SubmitButton } from "@/components/submit-button";

export default async function SparesIssuePage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const canIssue = canReceiveSpares(user);
  const canSeeRequests = canSeeSpareJobCardRequests(user);
  if (!canIssue && !canSeeRequests) redirect("/spares");
  const query = await searchParams;
  const lookups = canIssue ? await spareLookups() : null;
  const jobCardRequests = canSeeRequests ? await listSpareJobCardPartRequests(user) : [];
  const handoverRows = canSeeRequests ? await listSpareJobCardHandoverRequests(user) : [];
  return (
    <>
      <SparesNav user={user} title="Issue / Sale request" />
      <SparesFlash ok={query.ok} error={query.error} />
      {canSeeRequests ? <SpareJobCardRequests rows={handoverRows} canHandOver={canHandOverSpareJobPart(user)} /> : null}
      {canIssue && lookups ? (
        <SpareIssueForm
          customers={lookups.customers}
          trucks={lookups.trucks}
          parts={lookups.parts}
          jobCards={lookups.jobCards}
          canOpenJobCard={canOpenSpareJobCard(user)}
          jobCardRequests={jobCardRequests.map((row) => ({
            truckId: row.truckId,
            plate: row.plate,
            partId: row.partId,
            jobCardId: row.jobCardId,
            jobCardNo: row.jobCardNo,
            href: row.href,
          }))}
        />
      ) : null}
      {canIssue ? (
        <form className="section spares-form" action="/api/spares" method="post">
          <input type="hidden" name="action" value="customer" />
          <input type="hidden" name="back" value="/spares/issue" />
          <label className="field">New customer
            <input name="name" required />
          </label>
          <SubmitButton className="btn secondary">Add customer</SubmitButton>
        </form>
      ) : null}
    </>
  );
}
