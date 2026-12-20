import { redirect } from "next/navigation";
import { ConfirmForm } from "@/components/confirm-form";
import { CopyPortalLink } from "@/components/copy-portal-link";
import { formatNairobiDateTime } from "@/lib/dates";
import { isAdmin } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { listClientPortalUsers, portalScopeChoices } from "@/server/client-portal";

function ScopeFields({ mainClients, selected }: { mainClients: string[]; selected: string[] }) {
  return (
    <div className="portal-scope">
      <p>Main clients</p>
      <div className="portal-checks">
        {mainClients.map((name) => (
          <label key={name}><input type="checkbox" name={`main_${encodeURIComponent(name)}`} value="yes" defaultChecked={selected.includes(name)} /> {name}</label>
        ))}
      </div>
    </div>
  );
}

export default async function ClientPortalAdminPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const user = (await getCurrentUser())!;
  if (!isAdmin(user)) redirect("/");
  const query = await searchParams;
  const [people, choices] = await Promise.all([listClientPortalUsers(), portalScopeChoices()]);
  const pending = people.filter((person) => !person.active && !person.portalSuspended && !(person.signupRejectReason || "").trim());
  const approved = people.filter((person) => person.roles.some((row) => row.role.key === "CLIENT"));
  const rejected = people.filter((person) => Boolean((person.signupRejectReason || "").trim()) && !person.roles.some((row) => row.role.key === "CLIENT"));
  return (
    <>
      {query.ok ? <p className="flash good">{query.ok}</p> : null}
      {query.error ? <p className="flash bad">{query.error}</p> : null}
      <div className="page-head">
        <div>
          <p className="label">Users</p>
          <h1>Client Portal Requests & Users</h1>
          <p>Approve a request, then bind that login to the exact clients or consignees they may follow. They only see release status.</p>
        </div>
        <CopyPortalLink />
      </div>
      <section className="section">
        <h2>Add main client</h2>
        <form className="search-line" action="/api/admin/client-portal" method="post">
          <input type="hidden" name="action" value="add-main-client" />
          <label className="field">Main client name<input name="mainClient" required placeholder="e.g. KAISH" /></label>
          <button className="btn" type="submit">Add main client</button>
        </form>
      </section>
      <section className="section">
        <h2>Pending requests {pending.length ? <span className="count alert">{pending.length}</span> : null}</h2>
        {pending.length === 0 ? <p className="muted">No client portal requests are waiting.</p> : null}
        {pending.map((person) => (
          <article key={person.id} className="section">
            <h3>{person.name}</h3>
            <p>{person.email}{person.phone ? ` · ${person.phone}` : ""}</p>
            <p><b>Client / Company name:</b> {person.requestedClients || person.clientRequestNote || "Not given"}</p>
            <p className="muted">Requested {formatNairobiDateTime(person.createdAt)}</p>
            <form action="/api/admin/client-portal" method="post">
              <input type="hidden" name="action" value="approve" />
              <input type="hidden" name="userId" value={person.id} />
              <ScopeFields mainClients={choices} selected={[]} />
              <button className="btn" type="submit">Approve</button>
            </form>
            <form action="/api/admin/client-portal" method="post">
              <input type="hidden" name="action" value="reject" />
              <input type="hidden" name="userId" value={person.id} />
              <button className="btn secondary" type="submit">Reject</button>
            </form>
            <ConfirmForm action="/api/admin/client-portal" subject={person.email}>
              <input type="hidden" name="action" value="delete" />
              <input type="hidden" name="userId" value={person.id} />
              <button className="btn danger" type="submit" value="Delete">Delete</button>
            </ConfirmForm>
          </article>
        ))}
      </section>
      <section className="section">
        <h2>Client portal users</h2>
        {approved.length === 0 ? <p className="muted">No approved client portal users yet.</p> : null}
        {approved.map((person) => {
          const selected = person.portalAccess.map((row) => (row.mainClientKey || "").trim().toUpperCase()).filter(Boolean);
          return (
            <article key={person.id} className="section">
              <h3>{person.name} {person.portalSuspended ? <span className="pill red">Suspended</span> : <span className="pill green">Active</span>}</h3>
              <p>{person.email}</p>
              <p><b>Client / Company name:</b> {person.requestedClients || person.clientRequestNote || "Not given"}</p>
              <p className="muted">Current access: {selected.join(", ") || "No scope"}</p>
              <form action="/api/admin/client-portal" method="post">
                <input type="hidden" name="action" value="scope" />
                <input type="hidden" name="userId" value={person.id} />
                <ScopeFields mainClients={choices} selected={selected} />
                <button className="btn" type="submit">Save access</button>
              </form>
              <form action="/api/admin/client-portal" method="post">
                <input type="hidden" name="action" value={person.portalSuspended ? "restore" : "suspend"} />
                <input type="hidden" name="userId" value={person.id} />
                <button className="btn secondary" type="submit">{person.portalSuspended ? "Restore access" : "Suspend access"}</button>
              </form>
              <ConfirmForm action="/api/admin/client-portal" subject={person.email}>
                <input type="hidden" name="action" value="delete" />
                <input type="hidden" name="userId" value={person.id} />
                <button className="btn danger" type="submit" value="Delete">Delete</button>
              </ConfirmForm>
            </article>
          );
        })}
      </section>
      <section className="section">
        <h2>Rejected requests</h2>
        {rejected.length === 0 ? <p className="muted">No rejected client portal requests.</p> : null}
        {rejected.map((person) => (
          <article key={person.id} className="section">
            <h3>{person.name} <span className="pill red">Rejected</span></h3>
            <p>{person.email}</p>
            <ConfirmForm action="/api/admin/client-portal" subject={person.email}>
              <input type="hidden" name="action" value="delete" />
              <input type="hidden" name="userId" value={person.id} />
              <button className="btn danger" type="submit" value="Delete">Delete</button>
            </ConfirmForm>
          </article>
        ))}
      </section>
    </>
  );
}
