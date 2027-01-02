import { redirect } from "next/navigation";
import { ConfirmForm } from "@/components/confirm-form";
import { CorrectionBanner } from "@/components/correction-banner";
import { isOwnerEmail, isSuperAdmin } from "@/lib/account-guards";
import { ALL_CLIENTS } from "@/lib/client-access";
import { ROLE_PRESETS, isAdmin } from "@/lib/permissions";
import { isWaitingSignup } from "@/lib/email-policy";
import { STATEMENT_CLIENTS, displayRoles } from "@/lib/office";
import { getCurrentUser } from "@/lib/session";
import { listPeople } from "@/server/flow-store";
import { listPendingTripTruckChanges } from "@/server/trip-truck-change";
import { listPendingTripDeletes } from "@/server/trip-delete";
import { listPendingSpareDeletes } from "@/server/spares-delete";
import { listPendingSpareJobChanges } from "@/server/spares-jobs";
import { listPendingInspectionChanges } from "@/server/truck-inspection";
import { listPendingTransportRateOverrides } from "@/server/transport-rates";
import { formatNairobiDateTime } from "@/lib/dates";

export default async function ApprovalsPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const user = (await getCurrentUser())!;
  if (!isAdmin(user)) redirect("/");
  const superAdmin = isSuperAdmin(user);
  const query = await searchParams;
  const waiting = (await listPeople()).filter((person) => isWaitingSignup(person) && person.requestedRoleKey !== "CLIENT");
  const truckChanges = await listPendingTripTruckChanges();
  const tripDeletes = await listPendingTripDeletes();
  const spareDeletes = await listPendingSpareDeletes();
  const jobChanges = await listPendingSpareJobChanges(user);
  const inspectionChanges = await listPendingInspectionChanges(user);
  const underRates = await listPendingTransportRateOverrides();
  const roleChoices = ROLE_PRESETS.filter((role) => ["OWNER", "UPDATES", "DELIVERY", "ACCOUNTANT", "EMPTY", "TRANSPORT_CLERK", "SPARES_CLERK", "JOB_CARD_CLERK", "CUSTOMS", "PUMP_ATTENDANT", "OTHER"].includes(role.key));
  const requested = (value: string) => value.split(",").map((item) => item.trim().toUpperCase()).filter(Boolean);
  return (
    <>
      <CorrectionBanner />
      {query.ok ? <p className="flash good">{query.ok}</p> : null}
      {query.error ? <p className="flash bad">{query.error}</p> : null}
      <div className="page-head">
        <div>
          <p className="label">Approvals</p>
          <h1>Waiting for admin approval</h1>
          <p>{superAdmin ? "Self-registered accounts stay inactive until you approve them. They cannot sign in before that." : "You can see who is waiting. Only a Super Admin can approve or reject an account."}</p>
        </div>
      </div>
      <section className="section">
        <h2>Transport rates below the rate card</h2>
        <p className="muted">A statement rate below the rate card for that container type and destination waits here. Approving lets Accounts save that lower rate.</p>
        {underRates.map((row) => (
          <article key={row.id} className="field-card" style={{ marginBottom: 12 }}>
            <p><b>{row.bl.blNumber}</b> · {row.destination}</p>
            <p>Entered KSH {Number(row.enteredRate).toLocaleString("en-KE")} · rate card KSH {Number(row.cardRate).toLocaleString("en-KE")}</p>
            <div className="row">
              <form action="/api/admin/transport-rates" method="post">
                <input type="hidden" name="action" value="decide" />
                <input type="hidden" name="id" value={row.id} />
                <input type="hidden" name="decision" value="APPROVE" />
                <button className="btn" type="submit">Approve</button>
              </form>
              <form action="/api/admin/transport-rates" method="post">
                <input type="hidden" name="action" value="decide" />
                <input type="hidden" name="id" value={row.id} />
                <input type="hidden" name="decision" value="REJECT" />
                <button className="btn secondary" type="submit">Reject</button>
              </form>
            </div>
          </article>
        ))}
        {underRates.length === 0 ? <p className="muted">No under-rate transport requests are waiting.</p> : null}
      </section>
      <section className="section">
        <h2>Truck change requests</h2>
        <p className="muted">Transport staff can ask to move an unpaid trip onto another truck. Approving applies the change. Paid trips stay blocked.</p>
        {truckChanges.map((row) => (
          <article key={row.id} className="field-card" style={{ marginBottom: 12 }}>
            <p><b>{row.container}</b> · {row.blNumber}</p>
            <div className="compare-grid">
              <div>
                <p className="label">Current truck</p>
                <p><b>{row.currentPlate || "—"}</b></p>
                <p>{row.currentOwner || "No owner recorded"}</p>
              </div>
              <div>
                <p className="label">Proposed truck</p>
                <p><b>{row.proposedPlate}</b>{row.registerNew ? " · new registration" : ""}</p>
                <p>{row.proposedOwner || "No owner recorded"}</p>
              </div>
              <div>
                <p className="label">Field Loading</p>
                {row.fieldLoading ? (
                  <>
                    <p><b>{row.fieldLoading.plate || "—"}</b></p>
                    <p>{row.fieldLoading.owner || "No owner recorded"}</p>
                    {row.fieldMismatch ? <p className="flash bad">Field Loading truck does not match the current trip truck.</p> : null}
                  </>
                ) : <p className="muted">No Field Loading record for this container.</p>}
              </div>
            </div>
            {row.fuel.linked ? <p className="warn">Fuel is linked to this trip{row.fuel.records.length ? ` · ${row.fuel.records.length} fuel record${row.fuel.records.length === 1 ? "" : "s"}` : ""}{row.fuel.fuelPending ? " · waiting for a manager" : ""}.</p> : null}
            {row.paid ? <p className="flash bad">This trip now has a payment. Approval is blocked.</p> : null}
            <p>Requested by {row.requester} · {formatNairobiDateTime(row.requestedAt)}</p>
            <p>Reason: {row.reason}</p>
            {row.paid ? null : (
              <div className="row">
                <form action="/api/admin/trip-truck-change" method="post">
                  <input type="hidden" name="requestId" value={row.id} />
                  <input type="hidden" name="decision" value="APPROVE" />
                  {row.fuel.linked ? (
                    <>
                      <label><input type="checkbox" name="confirmFuel" value="yes" required /> Confirm linked fuel</label>
                      <label><input type="checkbox" name="updateFuel" value="yes" defaultChecked /> Update linked fuel records</label>
                    </>
                  ) : null}
                  <label><input type="checkbox" name="confirmOpenTrip" value="yes" /> Confirm if the target truck already has an open trip</label>
                  {row.needsMileage ? (
                    <label className="field">Driver Mileage amount (KES)
                      <select name="driverMileageAmount" required defaultValue="">
                        <option value="">Choose amount</option>
                        <option value="10000">10,000</option>
                        <option value="15000">15,000</option>
                        <option value="20000">20,000</option>
                        <option value="25000">25,000</option>
                      </select>
                    </label>
                  ) : null}
                  <button className="btn" type="submit">Approve</button>
                </form>
                <form action="/api/admin/trip-truck-change" method="post">
                  <input type="hidden" name="requestId" value={row.id} />
                  <input type="hidden" name="decision" value="REJECT" />
                  <label className="field">Rejection note<input name="decisionNote" placeholder="Optional" /></label>
                  <button className="btn secondary" type="submit">Reject</button>
                </form>
              </div>
            )}
          </article>
        ))}
        {truckChanges.length === 0 ? <p className="muted">No truck change requests are waiting.</p> : null}
      </section>
      <section className="section">
        <h2>Trip delete requests</h2>
        <p className="muted">Transport staff can ask to delete a wrongly recorded unpaid trip. Approving removes it from live lists so the same container can be recorded again. Fuel records stay on the container. Paid trips stay blocked.</p>
        {tripDeletes.map((row) => (
          <article key={row.id} className="field-card" style={{ marginBottom: 12 }}>
            <p><b>{row.container}</b> · {row.blNumber}</p>
            <p>Truck <b>{row.truckPlate || "—"}</b> · {row.truckOwner || "No owner recorded"}</p>
            <p className="muted">Loaded {row.loadedOn}{row.baseRate != null ? ` · Base KSh ${row.baseRate.toLocaleString("en-KE")}` : ""}</p>
            {row.fuel.linked ? <p className="warn">Fuel is linked to this trip{row.fuel.fuelTotal > 0 ? ` (KSh ${row.fuel.fuelTotal.toLocaleString("en-KE")})` : ""}{row.fuel.records.length ? ` · ${row.fuel.records.length} fuel record${row.fuel.records.length === 1 ? "" : "s"}` : ""}{row.fuel.fuelPending ? " · waiting for a manager" : ""}. Approving keeps the fuel record on the container so Record trip can fetch it again.</p> : null}
            {row.paid ? <p className="flash bad">This trip now has a payment. Approval is blocked.</p> : null}
            {row.deleted ? <p className="flash bad">This trip is already deleted.</p> : null}
            <p>Requested by {row.requester} · {formatNairobiDateTime(row.requestedAt)}</p>
            <p>Reason: {row.reason}</p>
            {row.paid || row.deleted ? null : (
              <div className="row">
                <form action="/api/admin/trip-delete" method="post">
                  <input type="hidden" name="requestId" value={row.id} />
                  <input type="hidden" name="decision" value="APPROVE" />
                  {row.fuel.linked ? (
                    <label><input type="checkbox" name="confirmFuel" value="yes" required /> Confirm linked fuel stays on the container</label>
                  ) : null}
                  <button className="btn" type="submit">Approve</button>
                </form>
                <form action="/api/admin/trip-delete" method="post">
                  <input type="hidden" name="requestId" value={row.id} />
                  <input type="hidden" name="decision" value="REJECT" />
                  <label className="field">Rejection note<input name="decisionNote" placeholder="Optional" /></label>
                  <button className="btn secondary" type="submit">Reject</button>
                </form>
              </div>
            )}
          </article>
        ))}
        {tripDeletes.length === 0 ? <p className="muted">No trip delete requests are waiting.</p> : null}
      </section>
      <section className="section">
        <h2>Spares delete requests</h2>
        <p className="muted">A Spares manager or admin can ask to delete a spares record. Approving hides it and reverses stock where needed. Nothing is erased.</p>
        {spareDeletes.map((row) => (
          <article key={row.id} className="field-card" style={{ marginBottom: 12 }}>
            <p><b>{row.label || row.entity}</b></p>
            <p className="muted">{row.entity}</p>
            <p>Requested by {row.requester} · {formatNairobiDateTime(row.requestedAt)}</p>
            <p>Reason: {row.reason}</p>
            {superAdmin ? (
              <div className="row">
                <form action="/api/admin/spare-delete" method="post">
                  <input type="hidden" name="requestId" value={row.id} />
                  <input type="hidden" name="decision" value="APPROVE" />
                  <button className="btn" type="submit">Approve</button>
                </form>
                <form action="/api/admin/spare-delete" method="post">
                  <input type="hidden" name="requestId" value={row.id} />
                  <input type="hidden" name="decision" value="REJECT" />
                  <label className="field">Rejection note<input name="decisionNote" placeholder="Optional" /></label>
                  <button className="btn secondary" type="submit">Reject</button>
                </form>
              </div>
            ) : <p className="muted">Only a Super Admin can approve or reject this delete.</p>}
          </article>
        ))}
        {spareDeletes.length === 0 ? <p className="muted">No spares delete requests are waiting.</p> : null}
      </section>
      <section className="section">
        <h2>Job card change requests</h2>
        <p className="muted">A closed job card stays locked until Super Admin approves a change. Approving reopens the card.</p>
        {jobChanges.map((row) => (
          <article key={row.id} className="field-card" style={{ marginBottom: 12 }}>
            <p><b>{row.jobCard.number}</b> · {row.jobCard.plate}</p>
            <p>{row.reason}</p>
            {superAdmin ? (
              <div className="row">
                <form action="/api/spares/jobs" method="post">
                  <input type="hidden" name="action" value="decide-change" />
                  <input type="hidden" name="requestId" value={row.id} />
                  <button className="btn" name="decision" value="approve" type="submit">Approve</button>
                </form>
                <form action="/api/spares/jobs" method="post">
                  <input type="hidden" name="action" value="decide-change" />
                  <input type="hidden" name="requestId" value={row.id} />
                  <button className="btn secondary" name="decision" value="reject" type="submit">Reject</button>
                </form>
              </div>
            ) : <p className="muted">Only Super Admin can approve this change.</p>}
          </article>
        ))}
        {jobChanges.length === 0 ? <p className="muted">No job card change requests are waiting.</p> : null}
      </section>
      <section className="section">
        <h2>Inspection change requests</h2>
        <p className="muted">A saved inspection stays locked until Super Admin approves an edit or delete.</p>
        {inspectionChanges.map((row) => (
          <article key={row.id} className="field-card" style={{ marginBottom: 12 }}>
            <p><b>{row.inspection.plate}</b> · {row.kind}</p>
            <p>{row.reason}</p>
            {superAdmin ? (
              <div className="row">
                <form action="/api/inspection" method="post">
                  <input type="hidden" name="action" value="decide-change" />
                  <input type="hidden" name="requestId" value={row.id} />
                  <button className="btn" name="decision" value="approve" type="submit">Approve</button>
                </form>
                <form action="/api/inspection" method="post">
                  <input type="hidden" name="action" value="decide-change" />
                  <input type="hidden" name="requestId" value={row.id} />
                  <button className="btn secondary" name="decision" value="reject" type="submit">Reject</button>
                </form>
              </div>
            ) : <p className="muted">Only Super Admin can approve this change.</p>}
          </article>
        ))}
        {inspectionChanges.length === 0 ? <p className="muted">No inspection change requests are waiting.</p> : null}
      </section>
      <section className="section">
        <h2>Waiting accounts</h2>
        <div className="spare-desktop-table">
        <table>
          <thead><tr><th>Name</th><th>Email</th><th>Requested role</th><th></th></tr></thead>
          <tbody>
            {waiting.map((person) => (
              <tr key={person.id}>
                <td>{person.name}</td>
                <td>{person.email}</td>
                <td>
                  {displayRoles(person.roles) || "Waiting"}
                  {isOwnerEmail(person.email) ? <span className="owner-badge">Owner</span> : null}
                </td>
                <td>
                  {isOwnerEmail(person.email) || !superAdmin ? <span className="muted">Read only</span> : (
                    <>
                    <form action="/api/admin/users" method="post">
                      <input type="hidden" name="action" value="approve" />
                      <input type="hidden" name="returnTo" value="/admin/approvals" />
                      <input type="hidden" name="userId" value={person.id} />
                      <div className="waiting-role-list">
                        {roleChoices.map((role) => (
                          <label key={role.key}><input type="checkbox" name={`role_${role.key}`} value="yes" defaultChecked={person.roles.includes(role.key)} /> {role.name}</label>
                        ))}
                      </div>
                      <div className="waiting-role-list">
                        <p>Updates clients</p>
                        {[...STATEMENT_CLIENTS, ALL_CLIENTS].map((client) => (
                          <label key={`u-${client}`}><input type="checkbox" name={`updates_${client}`} value="yes" defaultChecked={requested(person.requestedClients).includes(client)} /> {client === ALL_CLIENTS ? "All clients" : client}</label>
                        ))}
                        <p>Delivery Order clients</p>
                        {[...STATEMENT_CLIENTS, ALL_CLIENTS].map((client) => (
                          <label key={`d-${client}`}><input type="checkbox" name={`delivery_${client}`} value="yes" defaultChecked={requested(person.requestedClients).includes(client)} /> {client === ALL_CLIENTS ? "All clients" : client}</label>
                        ))}
                      </div>
                      <button className="btn" type="submit">Approve</button>
                    </form>
                    <div className="row">
                      <ConfirmForm action="/api/admin/users" subject={person.email}>
                        <input type="hidden" name="action" value="reject" />
                        <input type="hidden" name="returnTo" value="/admin/approvals" />
                        <input type="hidden" name="userId" value={person.id} />
                        <button className="btn secondary" type="submit">Reject</button>
                      </ConfirmForm>
                    </div>
                    </>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
        <div className="spare-mobile-cards">
          {waiting.map((person) => (
            <article key={person.id} className="spare-mobile-card">
              <p><b>{person.name}</b></p>
              <p>{person.email}</p>
              <p>{displayRoles(person.roles) || "Waiting"}{isOwnerEmail(person.email) ? <span className="owner-badge">Owner</span> : null}</p>
              {isOwnerEmail(person.email) || !superAdmin ? <span className="muted">Read only</span> : (
                <>
                  <form action="/api/admin/users" method="post">
                    <input type="hidden" name="action" value="approve" />
                    <input type="hidden" name="returnTo" value="/admin/approvals" />
                    <input type="hidden" name="userId" value={person.id} />
                    <div className="waiting-role-list">
                      {roleChoices.map((role) => (
                        <label key={role.key}><input type="checkbox" name={`role_${role.key}`} value="yes" defaultChecked={person.roles.includes(role.key)} /> {role.name}</label>
                      ))}
                    </div>
                    <div className="waiting-role-list">
                      <p>Updates clients</p>
                      {[...STATEMENT_CLIENTS, ALL_CLIENTS].map((client) => (
                        <label key={`u-${client}`}><input type="checkbox" name={`updates_${client}`} value="yes" defaultChecked={requested(person.requestedClients).includes(client)} /> {client === ALL_CLIENTS ? "All clients" : client}</label>
                      ))}
                      <p>Delivery Order clients</p>
                      {[...STATEMENT_CLIENTS, ALL_CLIENTS].map((client) => (
                        <label key={`d-${client}`}><input type="checkbox" name={`delivery_${client}`} value="yes" defaultChecked={requested(person.requestedClients).includes(client)} /> {client === ALL_CLIENTS ? "All clients" : client}</label>
                      ))}
                    </div>
                    <button className="btn" type="submit">Approve</button>
                  </form>
                  <ConfirmForm action="/api/admin/users" subject={person.email}>
                    <input type="hidden" name="action" value="reject" />
                    <input type="hidden" name="returnTo" value="/admin/approvals" />
                    <input type="hidden" name="userId" value={person.id} />
                    <button className="btn secondary" type="submit">Reject</button>
                  </ConfirmForm>
                </>
              )}
            </article>
          ))}
        </div>
        {waiting.length === 0 ? <p className="muted">No accounts are waiting.</p> : null}
      </section>
    </>
  );
}
