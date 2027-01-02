import { redirect } from "next/navigation";
import { canApproveSparePrice, canApproveSpares, canRequestSpareDelete } from "@/lib/permissions";
import { listSparePrices } from "@/server/spares";
import { SparePendingPrices } from "@/components/spare-pending-prices";
import { getCurrentUser } from "@/lib/session";
import { listSpareApprovals } from "@/server/spares";
import { pendingSpareDeleteIds } from "@/server/spares-delete";
import { SparesFlash, SparesNav } from "@/components/spares-nav";
import { SpareDeleteRequest } from "@/components/spare-delete-request";
import { SPARE_OUTSIDE_TRUCK, spareTruckOwnerLine } from "@/lib/spares";
import { SubmitButton } from "@/components/submit-button";
import { SpareEmpty } from "@/components/spare-empty";

export default async function SparesApprovalsPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!canApproveSpares(user)) redirect("/spares");
  const query = await searchParams;
  const board = await listSpareApprovals(user);
  const pendingPrices = canApproveSparePrice(user)
    ? (await listSparePrices(user)).filter((part) => part.pendingSellPriceKes != null)
    : [];
  const canDelete = canRequestSpareDelete(user);
  const waitingIssues = canDelete ? await pendingSpareDeleteIds("ISSUE", board.issues.filter((row) => row.kind !== "RETURN").map((row) => row.id)) : new Set<string>();
  const waitingReturns = canDelete ? await pendingSpareDeleteIds("RETURN", board.issues.filter((row) => row.kind === "RETURN").map((row) => row.id)) : new Set<string>();
  const waitingCounts = canDelete ? await pendingSpareDeleteIds("COUNT", board.counts.map((row) => row.id)) : new Set<string>();
  return (
    <>
      <SparesNav user={user} title="Manager approvals" />
      <SparesFlash ok={query.ok} error={query.error} />
      {canApproveSparePrice(user) ? (
        <section className="section" id="pending-prices">
          <h2>Pending prices</h2>
          <p className="muted">Review cost, proposed price and margin. Approve all after the review, or edit one price before approving it.</p>
          <SparePendingPrices
            rows={pendingPrices.map((part) => ({
              id: part.id,
              code: part.code,
              name: part.name,
              sellPriceKes: part.sellPriceKes,
              pendingSellPriceKes: part.pendingSellPriceKes || 0,
              floorCostKes: part.floorCostKes,
              costKes: "costKes" in part ? part.costKes : part.floorCostKes,
              latestReceiptCostKes: part.latestReceiptCostKes,
              pendingMarginPercent: "pendingMarginPercent" in part ? part.pendingMarginPercent : undefined,
            }))}
          />
        </section>
      ) : null}
      {board.issues.length === 0 ? <SpareEmpty>No issue or sale requests waiting. New requests from Issue / Sale and job cards will show here.</SpareEmpty> : null}
      {board.issues.map((issue) => (
        <article key={issue.id} className="section">
          <h2>{issue.kind} · {issue.plate}</h2>
          <p>{spareTruckOwnerLine(issue.plate, issue.ownerName)}</p>
          {issue.outsideTruck ? <p className="flash bad">{SPARE_OUTSIDE_TRUCK}</p> : null}
          <p>{issue.customer} · {issue.payMode}{issue.jobCardNo ? ` · Job ${issue.jobCardNo}` : ""}</p>
          {issue.jobCardId && !issue.oldPartReady ? <p className="flash bad">Record the old part return, or approve No old part, before approving.</p> : null}
          {issue.contactName || issue.contactPhone ? <p>Contact {issue.contactName || "—"} · {issue.contactPhone || "—"}</p> : null}
          {issue.duplicateHold ? <p className="flash bad">{issue.duplicateWarning || `Same part to this truck within ${board.duplicateDays} days.`} Tick manager OK to approve.</p> : null}
          {issue.tyreSerialHold ? <p className="flash bad">{issue.tyreSerialWarning || "This tyre serial is already fitted on another truck."} Tick manager OK to approve.</p> : null}
          {!issue.duplicateHold && issue.softWarning ? <p className="spares-repeat-warn">{issue.softWarning}</p> : null}
          <ul>
            {issue.lines.map((line) => (
              <li key={`${issue.id}-${line.code}`}>{line.name} · {line.code} · {line.qty} · price {line.sellPriceKes.toLocaleString("en-KE")}{line.tyres?.length ? ` · ${line.tyres.join("; ")}` : ""}</li>
            ))}
          </ul>
          <form className="row" action="/api/spares" method="post">
            <input type="hidden" name="action" value="decide-issue" />
            <input type="hidden" name="back" value="/spares/approvals" />
            <input type="hidden" name="issueId" value={issue.id} />
            {issue.duplicateHold ? <label className="own-fleet-check"><input type="checkbox" name="duplicateOk" value="1" /> Manager OK for repeat issue</label> : null}
            {issue.tyreSerialHold ? <label className="own-fleet-check"><input type="checkbox" name="tyreSerialOk" value="1" /> Manager OK for tyre serial already on another truck</label> : null}
            <SubmitButton className="btn" name="decision" value="approve">Approve</SubmitButton>
            <SubmitButton className="btn secondary" name="decision" value="reject">Reject</SubmitButton>
          </form>
          {canDelete ? (
            <SpareDeleteRequest
              entity={issue.kind === "RETURN" ? "RETURN" : "ISSUE"}
              entityId={issue.id}
              back="/spares/approvals"
              waiting={issue.kind === "RETURN" ? waitingReturns.has(issue.id) : waitingIssues.has(issue.id)}
              canRequest
            />
          ) : null}
        </article>
      ))}
      <h2>Stock counts</h2>
      {board.counts.length === 0 ? <SpareEmpty>No stock counts waiting for approval.</SpareEmpty> : null}
      {board.counts.map((count) => (
        <article key={count.id} className="section">
          <ul>
            {count.lines.map((line) => (
              <li key={`${count.id}-${line.code}`}>{line.code} · system {line.systemQty} · counted {line.countedQty} · gap {line.gap}</li>
            ))}
          </ul>
          <form className="row" action="/api/spares" method="post">
            <input type="hidden" name="action" value="decide-count" />
            <input type="hidden" name="back" value="/spares/approvals" />
            <input type="hidden" name="countId" value={count.id} />
            <SubmitButton className="btn" name="decision" value="approve">Approve adjustment</SubmitButton>
            <SubmitButton className="btn secondary" name="decision" value="reject">Reject</SubmitButton>
          </form>
          {canDelete ? <SpareDeleteRequest entity="COUNT" entityId={count.id} back="/spares/approvals" waiting={waitingCounts.has(count.id)} canRequest /> : null}
        </article>
      ))}
      <p className="muted">Approved issues get a receipt from Reports.</p>
    </>
  );
}
