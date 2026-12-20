import { redirect } from "next/navigation";
import { ConfirmForm } from "@/components/confirm-form";
import { CopyPortalLink } from "@/components/copy-portal-link";
import { isAdmin } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { listClientPortalUsers, portalScopeChoices } from "@/server/client-portal";

function ScopeFields({
  clients,
  consignees,
  selectedClients,
  selectedConsignees,
}: {
  clients: { id: string; name: string }[];
  consignees: { id: string; name: string }[];
  selectedClients: string[];
  selectedConsignees: string[];
}) {
  return (
    <div className="portal-scope">
      <p>Clients</p>
      <div className="portal-checks">
        {clients.map((client) => (
          <label key={client.id}><input type="checkbox" name={`client_${client.id}`} value="yes" defaultChecked={selectedClients.includes(client.id)} /> {client.name}</label>
        ))}
      </div>
      <p>Consignees</p>
      <div className="portal-checks">
        {consignees.map((consignee) => (
          <label key={consignee.id}><input type="checkbox" name={`consignee_${consignee.id}`} value="yes" defaultChecked={selectedConsignees.includes(consignee.id)} /> {consignee.name}</label>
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
        <h2>Pending requests {pending.length ? <span className="count alert">{pending.length}</span> : null}</h2>
        {pending.length === 0 ? <p className="muted">No client portal requests are waiting.</p> : null}
        {pending.map((person) => (
          <article key={person.id} className="section">
            <h3>{person.name}</h3>
            <p>{person.email}{person.phone ? ` · ${person.phone}` : ""}</p>
            <p><b>Client / Company name:</b> {person.requestedClients || person.clientRequestNote || "Not given"}</p>
            <p className="muted">Requested {person.createdAt.toISOString().slice(0, 16).replace("T", " ")}</p>
            <form action="/api/admin/client-portal" method="post">
              <input type="hidden" name="action" value="approve" />
              <input type="hidden" name="userId" value={person.id} />
              <ScopeFields clients={choices.clients} consignees={choices.consignees} selectedClients={[]} selectedConsignees={[]} />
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
          const selectedClients = person.portalAccess.map((row) => row.clientId).filter((id): id is string => Boolean(id));
          const selectedConsignees = person.portalAccess.map((row) => row.consigneeId).filter((id): id is string => Boolean(id));
          return (
            <article key={person.id} className="section">
              <h3>{person.name} {person.portalSuspended ? <span className="pill red">Suspended</span> : <span className="pill green">Active</span>}</h3>
              <p>{person.email}</p>
              <p><b>Client / Company name:</b> {person.requestedClients || person.clientRequestNote || "Not given"}</p>
              <p className="muted">Current access: {person.portalAccess.map((row) => row.client?.name || row.consignee?.name).filter(Boolean).join(", ") || "No scope"}</p>
              <form action="/api/admin/client-portal" method="post">
                <input type="hidden" name="action" value="scope" />
                <input type="hidden" name="userId" value={person.id} />
                <ScopeFields clients={choices.clients} consignees={choices.consignees} selectedClients={selectedClients} selectedConsignees={selectedConsignees} />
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
