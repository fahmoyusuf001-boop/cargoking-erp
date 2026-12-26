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

export default async function ApprovalsPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const user = (await getCurrentUser())!;
  if (!isAdmin(user)) redirect("/");
  const superAdmin = isSuperAdmin(user);
  const query = await searchParams;
  const waiting = (await listPeople()).filter((person) => isWaitingSignup(person) && person.requestedRoleKey !== "CLIENT");
  const roleChoices = ROLE_PRESETS.filter((role) => ["OWNER", "UPDATES", "DELIVERY", "ACCOUNTANT", "EMPTY", "TRANSPORT_CLERK", "CUSTOMS", "PUMP_ATTENDANT", "OTHER"].includes(role.key));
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
                      <div>
                        {roleChoices.map((role) => (
                          <label key={role.key}><input type="checkbox" name={`role_${role.key}`} value="yes" defaultChecked={person.roles.includes(role.key)} /> {role.name}</label>
                        ))}
                      </div>
                      <div>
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
        {waiting.length === 0 ? <p className="muted">No accounts are waiting.</p> : null}
      </section>
    </>
  );
}
