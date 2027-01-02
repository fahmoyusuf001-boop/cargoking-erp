import { redirect } from "next/navigation";
import { ConfirmForm } from "@/components/confirm-form";
import { isOwnerEmail, isSuperAdmin } from "@/lib/account-guards";
import { ALL_CLIENTS } from "@/lib/client-access";
import { ROLE_PRESETS, isAdmin } from "@/lib/permissions";
import { isWaitingSignup } from "@/lib/email-policy";
import { STATEMENT_CLIENTS, displayRoles } from "@/lib/office";
import { getCurrentUser } from "@/lib/session";
import { listDepositGrantRoles } from "@/server/deposits";
import { listTransportPayRoles } from "@/server/transport-store";
import { ensureOfficeRoles, listPeople } from "@/server/flow-store";
import { readDailyLimit } from "@/server/ai-chat";
import { readOwnFleetSettings } from "@/server/own-fleet-loads";
import { readSpareRepeatSettings } from "@/server/spares";
import { SpecialCargoBanner } from "@/components/special-cargo-banner";

export default async function UsersPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const user = (await getCurrentUser())!;
  if (!isAdmin(user)) redirect("/");
  const superAdmin = isSuperAdmin(user);
  const query = await searchParams;
  if (superAdmin) await ensureOfficeRoles();
  const [people, depositRoles, payRoles, dailyLimit, ownFleet, spareRepeat] = await Promise.all([
    listPeople(),
    superAdmin ? listDepositGrantRoles() : Promise.resolve([]),
    superAdmin ? listTransportPayRoles() : Promise.resolve([]),
    readDailyLimit(),
    readOwnFleetSettings(),
    readSpareRepeatSettings(),
  ]);
  const choices = ROLE_PRESETS.filter((role) => ["OWNER", "UPDATES", "DELIVERY", "ACCOUNTANT", "EMPTY", "TRANSPORT_CLERK", "SPARES_CLERK", "JOB_CARD_CLERK", "CUSTOMS", "PUMP_ATTENDANT", "OTHER"].includes(role.key));
  return (
    <>
      <SpecialCargoBanner />
      {query.ok ? <p className="flash good">{query.ok}</p> : null}
      {query.error ? <p className="flash bad">{query.error}</p> : null}
      <div className="page-head">
        <div>
          <p className="label">Users</p>
          <h1>Accounts and roles</h1>
          <p>{superAdmin ? "You can approve accounts and change roles and client access." : "You can view accounts. Only a Super Admin can approve, reject, or change a role or client access."}</p>
        </div>
      </div>
      <section className="section">
        <h2>AYG AUTO SPARES</h2>
        <p>Same part code to the same truck plate inside the block window is held until a Spares manager or admin approves the repeat. Default block is 14 days. Between the block window and the warning window, the request is allowed and highlighted in amber. Default warning is 60 days.</p>
        <form className="row" action="/api/spares" method="post">
          <input type="hidden" name="action" value="duplicate-days" />
          <input type="hidden" name="back" value="/admin" />
          <label className="field">Block window (days)
            <input name="duplicateDays" inputMode="numeric" defaultValue={spareRepeat.duplicateDays} required />
          </label>
          <label className="field">Warning window (days)
            <input name="warningDays" inputMode="numeric" defaultValue={spareRepeat.warningDays} required />
          </label>
          <button className="btn" type="submit">Save windows</button>
        </form>
      </section>
      <section className="section">
        <h2>Own-fleet light loads</h2>
        <p>Destinations for CARGOKING EXPRESS LTD trucks. Athi River defaults to any weight. Nairobi defaults to under 25,000 kg. ICD Nairobi, Embakasi, and Athi River ICD spellings still match. Assign Own-fleet allocator on a user below so they see the dashboard panel and receive the emails.</p>
        <form action="/api/admin/own-fleet" method="post">
          <input type="hidden" name="action" value="settings" />
          <table>
            <thead><tr><th>Destination</th><th>Any weight</th><th>Under (kg)</th></tr></thead>
            <tbody>
              {ownFleet.destinations.map((rule, index) => (
                <tr key={rule.name}>
                  <td>
                    <input type="hidden" name="destName" value={rule.name} />
                    {rule.name}
                  </td>
                  <td><label><input type="checkbox" name={`destAny_${index}`} value="1" defaultChecked={rule.anyWeight} /> Any weight</label></td>
                  <td>
                    {rule.anyWeight ? <span className="own-fleet-any">Any</span> : null}
                    <input name={`destKg_${index}`} type="number" min={1} max={100000} defaultValue={rule.weightThresholdKg ?? 25000} hidden={rule.anyWeight} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="row" style={{ marginTop: 12 }}>
            <label className="field">Add destination<input name="newDestination" placeholder="THIKA" /></label>
            <label><input type="checkbox" name="newAnyWeight" value="1" /> Any weight</label>
            <label className="field">Under (kg)<input name="newWeightKg" type="number" min={1} max={100000} defaultValue={25000} /></label>
            <button className="btn" type="submit">Save destinations</button>
          </div>
        </form>
        <form action="/api/admin/own-fleet" method="post" style={{ marginTop: 16 }}>
          <input type="hidden" name="action" value="truck-owners" />
          <label className="field">Allowed truck owners for reserved containers
            <textarea name="allowedTruckOwners" rows={6} defaultValue={ownFleet.allowedTruckOwners.join("\n")} />
          </label>
          <p className="muted">One Truck.ownerName per line. Matching is exact after trim and case. A reserved container can only be assigned a registered truck with one of these owner names. Release the reservation first to use any other truck.</p>
          <button className="btn" type="submit">Save truck owners</button>
        </form>
      </section>
      <section className="section">
        <h2>AI Assistant daily limit</h2>
        <p>Each staff member can send this many assistant messages per Nairobi day. The count resets at midnight East Africa Time. The default is 30, or `AI_CHAT_DAILY_LIMIT` when this setting is empty.</p>
        <form className="row" action="/api/admin/ai-chat" method="post">
          <label className="field">Messages per user per day<input name="dailyLimit" type="number" min={1} max={500} defaultValue={dailyLimit} required /></label>
          <button className="btn" type="submit">Save limit</button>
        </form>
      </section>
      {superAdmin ? (
        <section className="section">
          <h2>Deposit refunds</h2>
          <p>Grant deposit_refunds on a role so those people can mark a container deposit refunded and edit the deposit. Delivery Order and Accounts can already view the list.</p>
          <div className="row">
            {depositRoles.map((role) => (
              <form key={role.key} action="/api/admin/users" method="post">
                <input type="hidden" name="action" value="deposit-refunds" />
                <input type="hidden" name="role" value={role.key} />
                <input type="hidden" name="enabled" value={role.on ? "0" : "1"} />
                <button className="btn secondary" type="submit">{role.name}: {role.on ? "Remove deposit refunds" : "Grant deposit refunds"}</button>
              </form>
            ))}
          </div>
        </section>
      ) : null}
      {superAdmin ? (
        <section className="section">
          <h2>Transport payments</h2>
          <p>Grant transport.pay on a role so those people can record a payment on Monthly trips. Super Admin can always record one. This only writes the payment; it does not move money.</p>
          <div className="row">
            {payRoles.map((role) => (
              <form key={role.key} action="/api/admin/users" method="post">
                <input type="hidden" name="action" value="transport-pay" />
                <input type="hidden" name="role" value={role.key} />
                <input type="hidden" name="enabled" value={role.on ? "0" : "1"} />
                <button className="btn secondary" type="submit">{role.name}: {role.on ? "Remove transport.pay" : "Grant transport.pay"}</button>
              </form>
            ))}
          </div>
        </section>
      ) : null}
      <section className="section admin-users-table">
        <table>
          <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Status</th><th></th></tr></thead>
          <tbody>
            {people.map((person) => (
              <tr key={person.id}>
                <td>{person.name}</td>
                <td>{person.email}</td>
                <td>
                  {displayRoles(person.roles) || "No role"}
                  {isOwnerEmail(person.email) ? <span className="owner-badge">Owner</span> : null}
                  {person.updatesEditor ? <span className="pill ink">Updates editor</span> : null}
                  {person.ownFleetAllocator ? <span className="pill ink">Own-fleet allocator</span> : null}
                  {person.sparesManager ? <span className="pill ink">Spares manager</span> : null}
                  {person.jobCardClerk ? <span className="pill ink">Job card clerk</span> : null}
                </td>
                <td>{person.active ? <span className="pill green">Active</span> : person.signupRejectReason ? <span className="pill red">Rejected</span> : <span className="pill amber">Waiting</span>}</td>
                <td>
                  {person.active ? (
                    <form action="/api/admin/own-fleet" method="post">
                      <input type="hidden" name="action" value="allocator" />
                      <input type="hidden" name="userId" value={person.id} />
                      <input type="hidden" name="enabled" value={person.ownFleetAllocator ? "0" : "1"} />
                      <button className="btn secondary tiny" type="submit">{person.ownFleetAllocator ? "Remove Own-fleet allocator" : "Make Own-fleet allocator"}</button>
                    </form>
                  ) : null}
                  {person.active ? (
                    <form action="/api/spares" method="post">
                      <input type="hidden" name="action" value="manager" />
                      <input type="hidden" name="userId" value={person.id} />
                      <input type="hidden" name="enabled" value={person.sparesManager ? "0" : "1"} />
                      <button className="btn secondary tiny" type="submit">{person.sparesManager ? "Remove Spares manager" : "Make Spares manager"}</button>
                    </form>
                  ) : null}
                  {person.active ? (
                    <form action="/api/spares" method="post">
                      <input type="hidden" name="action" value="job-clerk" />
                      <input type="hidden" name="userId" value={person.id} />
                      <input type="hidden" name="enabled" value={person.jobCardClerk ? "0" : "1"} />
                      <button className="btn secondary tiny" type="submit">{person.jobCardClerk ? "Remove Job card clerk" : "Make Job card clerk"}</button>
                    </form>
                  ) : null}
                  {person.active && person.ownFleetAllocator ? (
                    <form className="own-fleet-alert-email" action="/api/admin/own-fleet" method="post">
                      <input type="hidden" name="action" value="alert-email" />
                      <input type="hidden" name="userId" value={person.id} />
                      <label className="field">Extra alert email
                        <input name="alertEmail" type="email" defaultValue={person.alertEmail || ""} placeholder="Optional extra inbox" />
                      </label>
                      <button className="btn secondary tiny" type="submit">Save extra alert email</button>
                    </form>
                  ) : null}
                  {isOwnerEmail(person.email) || !superAdmin ? null : (
                    <>
                      {isWaitingSignup(person) ? (
                        <div className="row">
                          <form action="/api/admin/users" method="post">
                            <input type="hidden" name="action" value="approve" />
                            <input type="hidden" name="userId" value={person.id} />
                            <button className="btn" type="submit">Approve</button>
                          </form>
                          <ConfirmForm action="/api/admin/users" subject={person.email}>
                            <input type="hidden" name="action" value="reject" />
                            <input type="hidden" name="userId" value={person.id} />
                            <button className="btn secondary" type="submit">Reject</button>
                          </ConfirmForm>
                        </div>
                      ) : null}
                      <div className="row">
                        {person.roles.map((role) => (
                          <ConfirmForm key={role} action="/api/admin/users" subject={`${choices.find((item) => item.key === role)?.name || role} for ${person.name}`}>
                            <input type="hidden" name="action" value="remove-role" />
                            <input type="hidden" name="userId" value={person.id} />
                            <input type="hidden" name="role" value={role} />
                            <button className="btn secondary tiny" type="submit">Remove role</button>
                          </ConfirmForm>
                        ))}
                      </div>
                      <ConfirmForm action="/api/admin/users" className="row" subject={person.name}>
                        <input type="hidden" name="action" value="add-role" />
                        <input type="hidden" name="userId" value={person.id} />
                        <select name="role" defaultValue="UPDATES">
                          {choices.map((role) => <option key={role.key} value={role.key}>{role.name}</option>)}
                        </select>
                        <button className="btn secondary" type="submit">Add role</button>
                      </ConfirmForm>
                      <ConfirmForm action="/api/admin/users" subject={person.name}>
                        <input type="hidden" name="action" value="clients" />
                        <input type="hidden" name="userId" value={person.id} />
                        <p>Updates clients</p>
                        {[...STATEMENT_CLIENTS, ALL_CLIENTS].map((client) => (
                          <label key={`u-${client}`}><input type="checkbox" name={`updates_${client}`} value="yes" defaultChecked={person.clients.some((row) => row.module === "UPDATES" && row.clientKey === client)} /> {client === ALL_CLIENTS ? "All clients" : client}</label>
                        ))}
                        <p>Customs Desk clients</p>
                        {[...STATEMENT_CLIENTS, ALL_CLIENTS].map((client) => (
                          <label key={`c-${client}`}><input type="checkbox" name={`customs_${client}`} value="yes" defaultChecked={person.clients.some((row) => row.module === "CUSTOMS" && row.clientKey === client)} /> {client === ALL_CLIENTS ? "All clients" : client}</label>
                        ))}
                        <p>Delivery Order clients</p>
                        {[...STATEMENT_CLIENTS, ALL_CLIENTS].map((client) => (
                          <label key={`d-${client}`}><input type="checkbox" name={`delivery_${client}`} value="yes" defaultChecked={person.clients.some((row) => row.module === "DELIVERY" && row.clientKey === client)} /> {client === ALL_CLIENTS ? "All clients" : client}</label>
                        ))}
                        <button className="btn secondary" type="submit">Save clients</button>
                      </ConfirmForm>
                      <form action="/api/admin/users" method="post">
                        <input type="hidden" name="action" value="updates-editor" />
                        <input type="hidden" name="userId" value={person.id} />
                        <input type="hidden" name="enabled" value={person.updatesEditor ? "0" : "1"} />
                        <button className="btn secondary tiny" type="submit">{person.updatesEditor ? "Remove Updates editor" : "Make Updates editor"}</button>
                      </form>
                      <ConfirmForm action="/api/admin/users" className="row" subject={person.name}>
                        <input type="hidden" name="action" value="reassign" />
                        <input type="hidden" name="userId" value={person.id} />
                        <select name="toUserId" required>
                          <option value="">Choose a person</option>
                          {people.filter((other) => other.id !== person.id && other.active).map((other) => <option key={other.id} value={other.id}>{other.name}</option>)}
                        </select>
                        <button className="btn secondary" type="submit">Reassign clients</button>
                      </ConfirmForm>
                    </>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </>
  );
}
