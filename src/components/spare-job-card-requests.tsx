import type { SpareJobCardPartRequestRow } from "@/server/spares-jobs";
import { SubmitButton } from "@/components/submit-button";

export function SpareJobCardRequests({ rows, canHandOver }: { rows: SpareJobCardPartRequestRow[]; canHandOver: boolean }) {
  return (
    <section className="section spare-job-requests" id="from-job-cards">
      <h2>Approved from job cards — hand over</h2>
      <p className="muted">Approved job card parts ready to hand over. Pending requests stay on Approvals. Do not type the same request again on Issue / Sale.</p>
      {rows.length === 0 ? <p className="muted">No approved job card parts are waiting to be handed over.</p> : (
        <div className="spare-job-request-list">
          {rows.map((row) => (
            <article key={row.lineId} className="spare-job-request-row">
              <a href={row.href}>
                <b>{row.jobCardNo}</b>
                <span>{row.plate} · {row.ownerName || "—"}</span>
                <span>{row.code} · {row.name} · qty {row.qty}</span>
                <span>Old part: {row.oldPartLabel}</span>
                <span>{row.requestStatus}</span>
              </a>
              {canHandOver ? (
                <form action="/api/spares/jobs" method="post">
                  <input type="hidden" name="action" value="hand-over" />
                  <input type="hidden" name="back" value="/spares/issue" />
                  <input type="hidden" name="lineId" value={row.lineId} />
                  <SubmitButton className="btn spares-big">Handed over</SubmitButton>
                </form>
              ) : null}
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
