import { redirect } from "next/navigation";
import { isOwnerEmail } from "@/lib/account-guards";
import { ROLE_PRESETS, isAdmin } from "@/lib/permissions";
import { displayRoles } from "@/lib/office";
import { getCurrentUser } from "@/lib/session";
import { listPeople } from "@/server/flow-store";

export default async function UsersPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const user = (await getCurrentUser())!;
  if (!isAdmin(user)) redirect("/");
  const query = await searchParams;
  const people = await listPeople();
  const choices = ROLE_PRESETS.filter((role) => ["OWNER", "UPDATES", "DELIVERY", "ACCOUNTANT", "EMPTY", "OTHER"].includes(role.key));
  return (
    <>
      {query.ok ? <p className="flash good">{query.ok}</p> : null}
      {query.error ? <p className="flash bad">{query.error}</p> : null}
      <div className="page-head">
        <div>
          <p className="label">Users</p>
          <h1>Accounts and roles</h1>
          <p>New sign-ups stay inactive until an admin approves them. Admins are super users. There can be five or more.</p>
        </div>
      </div>
      <section className="section">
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
                </td>
                <td>{person.active ? <span className="pill green">Active</span> : <span className="pill amber">Waiting</span>}</td>
                <td>
                  {isOwnerEmail(person.email) ? null : (
                    <>
                      {!person.active ? (
                        <div className="row">
                          <form action="/api/admin/users" method="post">
                            <input type="hidden" name="action" value="approve" />
                            <input type="hidden" name="userId" value={person.id} />
                            <button className="btn" type="submit">Approve</button>
                          </form>
                          <form action="/api/admin/users" method="post">
                            <input type="hidden" name="action" value="reject" />
                            <input type="hidden" name="userId" value={person.id} />
                            <button className="btn secondary" type="submit">Reject</button>
                          </form>
                        </div>
                      ) : null}
                      <form action="/api/admin/users" method="post" className="row">
                        <input type="hidden" name="action" value="role" />
                        <input type="hidden" name="userId" value={person.id} />
                        <select name="role" defaultValue={person.roles.includes("OWNER") ? "OWNER" : person.roles[0] || "OTHER"}>
                          {choices.map((role) => <option key={role.key} value={role.key}>{role.name}</option>)}
                        </select>
                        <button className="btn secondary" type="submit">Change role</button>
                      </form>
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
