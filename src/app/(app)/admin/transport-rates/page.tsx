import { redirect } from "next/navigation";
import { isAdmin } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { TRANSPORT_TYPES, TRANSPORT_TYPE_LABEL } from "@/lib/transport-rates";
import { listTransportRateCards } from "@/server/transport-rates";
import { prisma } from "@/lib/prisma";

export default async function TransportRatesPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const user = (await getCurrentUser())!;
  if (!isAdmin(user)) redirect("/");
  const query = await searchParams;
  const [rates, towns] = await Promise.all([
    listTransportRateCards(),
    prisma.tripRate.findMany({ where: { active: true }, orderBy: { name: "asc" }, select: { name: true } }),
  ]);
  return (
    <>
      {query.ok ? <p className="flash good">{query.ok}</p> : null}
      {query.error ? <p className="flash bad">{query.error}</p> : null}
      <div className="page-head">
        <div>
          <p className="label">Admin</p>
          <h1>Transport rate card</h1>
          <p>Rate per container by type and destination. A special type with no rate blocks the statement until a rate is set.</p>
        </div>
      </div>
      <section className="section">
        <table>
          <thead><tr><th>Type</th><th>Destination</th><th>Rate KSH</th><th>Permit KSH</th><th>Billed KSH</th></tr></thead>
          <tbody>
            {rates.map((row) => (
              <tr key={`${row.containerType}-${row.destinationKey}`}>
                <td>{TRANSPORT_TYPE_LABEL[row.containerType as keyof typeof TRANSPORT_TYPE_LABEL] || row.containerType}</td>
                <td>{row.destination}</td>
                <td>{row.amountKes.toLocaleString("en-KE")}</td>
                <td>{row.permitKes ? row.permitKes.toLocaleString("en-KE") : "—"}</td>
                <td>{(row.amountKes + row.permitKes).toLocaleString("en-KE")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <form className="section form-grid" action="/api/admin/transport-rates" method="post">
        <label className="field">Container type
          <select name="containerType" defaultValue="OPEN_TOP">
            {TRANSPORT_TYPES.map((type) => <option key={type} value={type}>{TRANSPORT_TYPE_LABEL[type]}</option>)}
          </select>
        </label>
        <label className="field">Destination
          <input name="destination" list="rate-towns" defaultValue="NAIROBI" required />
          <datalist id="rate-towns">{towns.map((town) => <option key={town.name} value={town.name} />)}</datalist>
        </label>
        <label className="field">Rate per container (KSH)
          <input name="amountKes" inputMode="decimal" required />
        </label>
        <label className="field">Permit amount (KSH, optional)
          <input name="permitKes" inputMode="decimal" defaultValue="0" />
        </label>
        <button className="btn" type="submit">Save rate</button>
      </form>
    </>
  );
}
