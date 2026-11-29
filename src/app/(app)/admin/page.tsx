import { redirect } from "next/navigation";
import { ROLE_PRESETS, can, canSeeAuditRow } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { getSettings } from "@/server/queries";

export default async function AdminPage({ searchParams }: { searchParams: Promise<{ error?: string; ok?: string }> }) {
  const user = (await getCurrentUser())!;
  if (!can(user, "ADMIN", "view") && !can(user, "ACCOUNTS", "view")) redirect("/");
  const query = await searchParams;
  const [users, settings, audit] = await Promise.all([
    prisma.user.findMany({ include: { roles: { include: { role: true } } }, orderBy: { name: "asc" } }),
    getSettings(),
    prisma.auditLog.findMany({ include: { user: true }, orderBy: { at: "desc" }, take: 40 }),
  ]);
  const visibleAudit = audit.filter((row) => canSeeAuditRow(user, row));
  return (
    <>
      {query.error ? <p className="flash bad">{query.error}</p> : null}
      {query.ok ? <p className="flash good">{query.ok}</p> : null}
      <div className="page-head"><div><p className="label">Owner</p><h1>Access and settings</h1></div></div>
      {can(user, "ADMIN", "edit") ? (
        <section className="section">
          <h2>People and modules</h2>
          <table>
            <thead><tr><th>Person</th><th>Email</th><th>Roles</th><th></th></tr></thead>
            <tbody>
              {users.map((person) => (
                <tr key={person.id}>
                  <td>{person.name}</td>
                  <td>{person.email}</td>
                  <td>
                    <form action="/api/forms" method="post" className="row">
                      <input type="hidden" name="_action" value="save-roles" />
                      <input type="hidden" name="userId" value={person.id} />
                      <input type="hidden" name="_back" value="/admin" />
                      {ROLE_PRESETS.map((role) => (
                        <label key={role.key} style={{ fontSize: 12 }}>
                          <input type="checkbox" name="role" value={role.key} defaultChecked={person.roles.some((link) => link.role.key === role.key)} /> {role.name}
                        </label>
                      ))}
                      <button className="btn tiny" type="submit">Save roles</button>
                    </form>
                  </td>
                  <td></td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="muted">Tick the roles, then save. A person can hold more than one. The last owner cannot be removed.</p>
        </section>
      ) : null}
      {can(user, "ADMIN", "edit") ? (
        <section className="section">
          <h2>Rates the office can change</h2>
          <form action="/api/forms" method="post" className="form-grid">
            <input type="hidden" name="_action" value="save-settings" />
            <input type="hidden" name="_back" value="/admin" />
            <label className="field">Free days default<input name="freeDaysDefault" defaultValue={settings.freeDaysDefault} /></label>
            <label className="field">VAT rate<input name="vatRate" defaultValue={settings.tax.vatRate} /></label>
            <label className="field">IDF rate<input name="idfRate" defaultValue={settings.tax.idfRate} /></label>
            <label className="field">RDL rate<input name="rdlRate" defaultValue={settings.tax.rdlRate} /></label>
            <label className="field">USD rate (manual)<input name="fxRate" defaultValue={settings.fxRate} /></label>
            <label className="field">VAT base
              <select name="vatBase" defaultValue={settings.tax.vatBase}>
                <option value="CIF_DUTY_EXCISE">CIF + duty + excise</option>
                <option value="CIF_ONLY">CIF only</option>
              </select>
            </label>
            <button className="btn" type="submit">Save settings</button>
          </form>
        </section>
      ) : null}
      <section className="section">
        <h2>Audit</h2>
        <table>
          <thead><tr><th>When</th><th>Who</th><th>Action</th><th>Money</th></tr></thead>
          <tbody>
            {visibleAudit.map((row) => (
              <tr key={row.id}>
                <td>{row.at.toISOString().slice(0, 16).replace("T", " ")}</td>
                <td>{row.user?.name || "—"}</td>
                <td>{row.summary}</td>
                <td>{row.moneyRecord ? "Yes" : ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </>
  );
}

