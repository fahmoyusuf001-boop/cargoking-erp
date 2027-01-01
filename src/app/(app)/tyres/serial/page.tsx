import { redirect } from "next/navigation";
import { canUseTyresTab } from "@/lib/permissions";
import { formatNairobiDateTime } from "@/lib/dates";
import { getCurrentUser } from "@/lib/session";
import { tyreSerialLife } from "@/server/tyre-desk";
import { tyrePositionLabel } from "@/lib/tyres";
import { tyreStatusLabel } from "@/lib/tyre-desk";

export default async function TyreSerialPage({ searchParams }: { searchParams: Promise<{ serial?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!canUseTyresTab(user)) redirect("/");
  const query = await searchParams;
  const serial = (query.serial || "").trim();
  const life = serial ? await tyreSerialLife(user, serial).catch(() => null) : null;
  return (
    <>
      <div className="page-head"><div><p className="label">Fleet</p><h1>Serial {serial || ""}</h1></div></div>
      <p><a href="/tyres">Tyres home</a></p>
      {!life ? <p className="muted">No tyre with that serial.</p> : (
        <>
          {life.unit ? <p>{life.unit.brand} · {life.unit.size} · {life.unit.kind} · {tyreStatusLabel(life.unit.status)} · KES {life.unit.costKes.toLocaleString("en-KE")}</p> : <p>Earlier fitment record. Not yet in the new register.</p>}
          <section className="section">
            <h2>Life</h2>
            {life.fitments.map((row) => (
              <p key={row.id}>{row.plate} · {tyrePositionLabel(row.position)} · fitted {formatNairobiDateTime(row.fittedAt)}{row.odometerKm != null ? ` · ${row.odometerKm} km` : ""}{row.removedAt ? ` · removed ${formatNairobiDateTime(row.removedAt)} · ${row.removedReason || ""}` : " · still fitted"}</p>
            ))}
            {life.checks.map((row) => (
              <p key={row.id}>Check {row.check.plate} · expected {row.expectedSerial} · found {row.foundSerial}{row.mismatch ? " · mismatch" : " · match"}</p>
            ))}
          </section>
        </>
      )}
    </>
  );
}
