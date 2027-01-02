import { redirect } from "next/navigation";
import { TransportTabs } from "@/components/transport-tabs";
import { formatNairobiDateTime } from "@/lib/dates";
import { can, canEditTripRates } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { listTripRates } from "@/server/transport-store";
import { SpecialCargoBanner } from "@/components/special-cargo-banner";
import { listTransportRateCards } from "@/server/transport-rates";
import { TRANSPORT_TYPE_LABEL } from "@/lib/transport-rates";

async function RateCardNotes() {
  const rates = await listTransportRateCards();
  const special = rates.filter((row) => row.containerType !== "NORMAL");
  if (!special.length) return null;
  return (
    <section className="section">
      <h2>Special container rates</h2>
      {special.map((row) => (
        <p key={`${row.containerType}-${row.destinationKey}`}>{TRANSPORT_TYPE_LABEL[row.containerType as keyof typeof TRANSPORT_TYPE_LABEL] || row.containerType} · {row.destination} · KSH {(row.amountKes + row.permitKes).toLocaleString("en-KE")}{row.permitKes ? ` · permit KSH ${row.permitKes.toLocaleString("en-KE")}` : ""}</p>
      ))}
    </section>
  );
}

function ksh(value: number | null) {
  if (value == null || value === 0) return "—";
  return `KSh ${value.toLocaleString("en-KE")}`;
}

export default async function CurrentRatesPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const user = (await getCurrentUser())!;
  if (!can(user, "TRANSPORT", "view")) redirect("/");
  const query = await searchParams;
  const rates = await listTripRates();
  const editor = canEditTripRates(user);
  return (
    <>
      {query.ok ? <p className="flash good">{query.ok}</p> : null}
      {query.error ? <p className="flash bad">{query.error}</p> : null}
      <div className="page-head"><div><p className="label">Transport</p><h1>Current Rates</h1><p>The amount payable per trip. A change applies to new trips only. Updates can only choose a Destination City/Town that is already on this list.</p></div></div>
      <TransportTabs active="rates" />
      <SpecialCargoBanner />
      <RateCardNotes />
      {editor ? (
        <form className="row" action="/api/transport/rates" method="post">
          <input type="hidden" name="action" value="add" />
          <label className="field">City<input name="name" required placeholder="City" /></label>
          <label className="field">Rate (KSh)<input name="amount" inputMode="decimal" required /></label>
          <button className="btn" type="submit">Add destination</button>
        </form>
      ) : null}
      <section className="section">
        <table>
          <thead><tr><th>City</th><th>Rate</th><th>Status</th><th>Effective from</th>{editor ? <th></th> : null}</tr></thead>
          <tbody>
            {rates.map((rate) => {
              const latest = rate.changes[0];
              return (
                <tr key={rate.id}>
                  <td>{rate.name}</td>
                  <td>{ksh(rate.amount)}</td>
                  <td>{rate.active ? <span className="pill green">Active</span> : <span className="pill grey">Inactive</span>}</td>
                  <td>
                    {latest ? `${formatNairobiDateTime(latest.at)} · ${latest.by}` : "—"}
                    {rate.changes.length > 1 ? (
                      <details>
                        <summary>History</summary>
                        {rate.changes.map((change, index) => (
                          <p key={`${rate.id}-${index}`}>{formatNairobiDateTime(change.at)} · {change.by} · {change.active ? ksh(change.amount) : "Deactivated"}</p>
                        ))}
                      </details>
                    ) : null}
                  </td>
                  {editor ? (
                    <td>
                      <form className="row" action="/api/transport/rates" method="post">
                        <input type="hidden" name="action" value="edit" />
                        <input type="hidden" name="id" value={rate.id} />
                        <input name="amount" inputMode="decimal" defaultValue={rate.amount && rate.amount > 0 ? String(rate.amount) : ""} aria-label={`Rate for ${rate.name}`} />
                        <button className="btn secondary tiny" type="submit">Save</button>
                      </form>
                      <form action="/api/transport/rates" method="post">
                        <input type="hidden" name="action" value={rate.active ? "deactivate" : "restore"} />
                        <input type="hidden" name="id" value={rate.id} />
                        <button className="btn secondary tiny" type="submit">{rate.active ? "Deactivate" : "Restore"}</button>
                      </form>
                    </td>
                  ) : null}
                </tr>
              );
            })}
          </tbody>
        </table>
        {rates.length === 0 ? <p className="muted">No destinations yet.</p> : null}
      </section>
    </>
  );
}
