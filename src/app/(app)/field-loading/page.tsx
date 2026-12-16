import { redirect } from "next/navigation";
import { ConfirmForm } from "@/components/confirm-form";
import { Tabs } from "@/components/tabs";
import { formatDisplayDate, formatNairobiDateTime, nairobiDateTimeLocal, nairobiToday } from "@/lib/dates";
import { loadingLate } from "@/lib/field-loading";
import { canConfirmFieldLoading, canSeeFieldLoading, canUndoFieldLoading } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { fieldStaff, listFieldLoading, type FieldQueueRow } from "@/server/field-loading";

function matches(row: FieldQueueRow, q: string, client: string): boolean {
  if (client && row.client !== client) return false;
  if (!q) return true;
  const hay = [row.blNumber, row.client, row.entryNumber, row.containerText, row.shippingLine, row.loadedByName, row.trucks, row.confirmedByName, row.notes, ...row.followUps.map((item) => `${item.chasedByName} ${item.note}`)].join(" ").toLowerCase();
  return q.toLowerCase().split(/\s+/).filter(Boolean).every((part) => hay.includes(part));
}

export default async function FieldLoadingPage({ searchParams }: { searchParams: Promise<{ tab?: string; q?: string; client?: string; ok?: string; error?: string }> }) {
  const user = await getCurrentUser();
  if (!user || !canSeeFieldLoading(user)) redirect("/");
  const query = await searchParams;
  const tab = query.tab === "pending" || query.tab === "delivered" ? query.tab : "awaiting";
  const q = (query.q || "").trim();
  const client = (query.client || "").trim();
  const [{ awaiting, pending, delivered }, staff] = await Promise.all([
    listFieldLoading(),
    canConfirmFieldLoading(user) ? fieldStaff() : Promise.resolve([]),
  ]);
  const source = tab === "delivered" ? delivered : tab === "pending" ? pending : awaiting;
  const clients = [...new Set(source.map((row) => row.client))].filter((name) => name && name !== "—").sort();
  const shown = source.filter((row) => matches(row, q, client));
  const today = nairobiToday();
  const canConfirm = canConfirmFieldLoading(user);
  const canUndo = canUndoFieldLoading(user);
  const back = (() => {
    const params = new URLSearchParams();
    if (tab !== "awaiting") params.set("tab", tab);
    if (q) params.set("q", q);
    if (client) params.set("client", client);
    const text = params.toString();
    return text ? `/field-loading?${text}` : "/field-loading";
  })();
  const tabHref = (next: "awaiting" | "pending" | "delivered") => {
    const params = new URLSearchParams();
    if (next !== "awaiting") params.set("tab", next);
    if (q) params.set("q", q);
    if (client) params.set("client", client);
    const text = params.toString();
    return text ? `/field-loading?${text}` : "/field-loading";
  };
  const chasedAtDefault = nairobiDateTimeLocal();
  return (
    <>
      {query.ok ? <p className="flash good">{query.ok}</p> : null}
      {query.error ? <p className="flash bad">{query.error}</p> : null}
      <div className="page-head">
        <div>
          <p className="label">Operations</p>
          <h1>Field Loading</h1>
          <p>Awaiting D.O. is every registered entry that is not issued yet. Pending Loading is every issued D.O. that is not marked loaded, including files registered before this screen existed. Confirming a load moves it to Delivered.</p>
        </div>
      </div>
      <Tabs tabs={[
        { href: tabHref("awaiting"), label: "Awaiting D.O.", count: awaiting.length, active: tab === "awaiting" },
        { href: tabHref("pending"), label: "Pending Loading", count: pending.length, active: tab === "pending" },
        { href: tabHref("delivered"), label: "Delivered", count: delivered.length, active: tab === "delivered" },
      ]} />
      <form className="search-line" action="/field-loading" method="get">
        {tab !== "awaiting" ? <input type="hidden" name="tab" value={tab} /> : null}
        <label className="field" style={{ flex: 1 }}>Search
          <input name="q" defaultValue={q} placeholder="BL, container, entry number" />
        </label>
        <label className="field">Client
          <select name="client" defaultValue={client}>
            <option value="">All clients</option>
            {clients.map((name) => <option key={name}>{name}</option>)}
          </select>
        </label>
        <button className="btn" type="submit">Search</button>
      </form>
      {!canConfirm ? <p className="muted">You can look. Logging a follow-up and confirming a load are for the field team, Transport, Admin and Super Admin.</p> : null}
      <div className="table-scroll">
        {tab === "awaiting" ? (
          <table>
            <thead>
              <tr>
                <th>BL</th>
                <th>Client</th>
                <th>Containers</th>
                <th>Entry no</th>
                <th>Entry registered</th>
                <th>Days since registration</th>
                <th>Shipping line</th>
                <th>Last follow-up</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {shown.map((row) => {
                const latest = row.followUps[0];
                return (
                  <tr key={row.id} className={loadingLate(row.daysSinceEntry) ? "priority" : undefined}>
                    <td>{row.blNumber}</td>
                    <td>{row.client}</td>
                    <td>{row.containerText}</td>
                    <td>{row.entryNumber || "—"}</td>
                    <td>{formatDisplayDate(row.entryRegisteredOn)}</td>
                    <td>{row.daysSinceEntry == null ? "—" : row.daysSinceEntry}</td>
                    <td>{row.shippingLine || "—"}</td>
                    <td>
                      {latest ? (
                        <>
                          <div>{latest.chasedByName} · {formatNairobiDateTime(latest.chasedAt)}</div>
                          <div>{latest.note}</div>
                        </>
                      ) : "—"}
                      {row.followUps.length > 1 ? (
                        <details>
                          <summary className="muted">History ({row.followUps.length})</summary>
                          <ul>
                            {row.followUps.map((item) => (
                              <li key={item.id}>{item.chasedByName} · {formatNairobiDateTime(item.chasedAt)} · {item.note}</li>
                            ))}
                          </ul>
                        </details>
                      ) : null}
                    </td>
                    <td>
                      {canConfirm ? (
                        <details>
                          <summary className="btn secondary tiny">Log follow-up</summary>
                          <form className="form-grid" action="/api/field-loading" method="post" style={{ marginTop: 8, minWidth: 280 }}>
                            <input type="hidden" name="action" value="follow-up" />
                            <input type="hidden" name="blId" value={row.id} />
                            <input type="hidden" name="back" value={back} />
                            <label className="field">When
                              <input type="datetime-local" name="chasedAt" required defaultValue={chasedAtDefault} />
                            </label>
                            <label className="field">Who chased
                              <input name="chasedByName" required defaultValue={user.name} />
                            </label>
                            <label className="field">Note
                              <input name="note" required minLength={3} maxLength={240} placeholder="What was said" />
                            </label>
                            <button className="btn" type="submit">Save follow-up</button>
                          </form>
                        </details>
                      ) : <span className="muted">View only</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : tab === "delivered" ? (
          <table>
            <thead>
              <tr>
                <th>BL no</th>
                <th>Client</th>
                <th>Containers</th>
                <th>Loading date</th>
                <th>Loaded by</th>
                <th>Trucks</th>
                <th>Notes</th>
                <th>Confirmed by</th>
                <th>Confirmed at</th>
                {canUndo ? <th></th> : null}
              </tr>
            </thead>
            <tbody>
              {shown.map((row) => (
                <tr key={row.id}>
                  <td>{row.blNumber}</td>
                  <td>{row.client}</td>
                  <td>{row.containerText}</td>
                  <td>{formatDisplayDate(row.loadedOn)}</td>
                  <td>{row.loadedByName || "—"}</td>
                  <td>{row.trucks || "—"}</td>
                  <td>{row.notes || "—"}</td>
                  <td>{row.confirmedByName || "—"}</td>
                  <td>{row.confirmedAt ? formatNairobiDateTime(row.confirmedAt) : "—"}</td>
                  {canUndo ? (
                    <td>
                      <ConfirmForm action="/api/field-loading" subject={row.blNumber}>
                        <input type="hidden" name="action" value="undo" />
                        <input type="hidden" name="blId" value={row.id} />
                        <input type="hidden" name="back" value={back} />
                        <button className="btn secondary tiny" type="submit" value="Undo loading">Undo</button>
                      </ConfirmForm>
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <table>
            <thead>
              <tr>
                <th>BL no</th>
                <th>Client</th>
                <th>Containers</th>
                <th>Entry no</th>
                <th>D.O. date</th>
                <th>Days waiting</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {shown.map((row) => (
                <tr key={row.id} className={row.late ? "entry-alert" : undefined}>
                  <td>{row.blNumber}</td>
                  <td>{row.client}</td>
                  <td>{row.containerText}</td>
                  <td>{row.entryNumber || "—"}</td>
                  <td>{formatDisplayDate(row.doDate)}</td>
                  <td>{row.daysWaiting == null ? "—" : row.daysWaiting}</td>
                  <td>
                    {canConfirm ? (
                      <details>
                        <summary className="btn secondary tiny">Confirm loaded</summary>
                        <form className="form-grid" action="/api/field-loading" method="post" style={{ marginTop: 8, minWidth: 280 }}>
                          <input type="hidden" name="action" value="confirm" />
                          <input type="hidden" name="blId" value={row.id} />
                          <input type="hidden" name="back" value={back} />
                          <label className="field">Loading date
                            <input type="date" name="loadedOn" required defaultValue={today} max={today} />
                          </label>
                          <label className="field">Who loaded
                            <select name="loadedById" defaultValue="">
                              <option value="">Choose a staff member</option>
                              {staff.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}
                            </select>
                          </label>
                          <label className="field">Or type a name if they are not a user
                            <input name="loadedByName" placeholder="Name" />
                          </label>
                          {row.containers.length ? row.containers.map((number, index) => (
                            <label key={number} className="field">Truck for {number}
                              <input name={`truck_${index}`} placeholder="Truck number" />
                              <input type="hidden" name={`container_${index}`} value={number} />
                            </label>
                          )) : (
                            <label className="field">Truck numbers
                              <input name="trucks" placeholder="Optional" />
                            </label>
                          )}
                          {row.containers.length ? (
                            <label className="field">Other trucks
                              <input name="trucks" placeholder="Optional" />
                            </label>
                          ) : null}
                          <label className="field">Notes
                            <input name="notes" placeholder="Optional" />
                          </label>
                          <button className="btn" type="submit">Save</button>
                        </form>
                      </details>
                    ) : <span className="muted">View only</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      {!shown.length ? <p className="muted">{tab === "delivered" ? "No delivered loads match." : tab === "pending" ? "No files are waiting to load." : "No registered files are waiting for a D.O."}</p> : null}
      {tab === "awaiting" ? <p className="muted">A row is red when the entry was registered more than 2 days ago. Ticking D.O. Issued on Delivery Order moves the file to Pending Loading.</p> : null}
      {tab === "pending" ? <p className="muted">A row older than 2 days since the D.O. is highlighted. The number on Field Loading in the menu is how many are waiting to load. Files already issued before this screen existed are included.</p> : null}
    </>
  );
}
