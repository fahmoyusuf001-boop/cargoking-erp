import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { FileForm } from "@/components/file-form";
import { HistoryPanel } from "@/components/history-panel";
import { ConfirmForm } from "@/components/confirm-form";
import { EntryRegistrationForm } from "@/components/entry-registration-form";
import { isSuperAdmin } from "@/lib/account-guards";
import { can } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { auditTrail } from "@/server/flow-store";
import { getUpdate } from "@/server/office-store";

export default async function EditUpdatePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string }> }) {
  const user = (await getCurrentUser())!;
  if (!can(user, "CLEARING", "edit")) redirect("/");
  const { id } = await params;
  const query = await searchParams;
  const row = await getUpdate(id);
  if (!row) notFound();
  const editable = can(user, "CLEARING", "edit");
  const history = await auditTrail(row.id, user);
  return (
    <>
      <div className="page-head">
        <div>
          <p className="label">{row.discharged ? "Discharged" : row.priority ? "Priority — awaiting discharge" : "Awaiting discharge"}</p>
          <h1>{row.blNumber}</h1>
          <p>{row.consigneeName} · {row.summary}</p>
        </div>
        <Link className="btn secondary" href="/updates">Back to the list</Link>
      </div>
      {editable ? (
        <FileForm
          mode="edit"
          id={row.id}
          initial={{
            blNumber: row.blNumber,
            consigneeName: row.consigneeName,
            cargoType: row.cargoType,
            dateReceived: row.dateReceived,
            eta: row.eta,
            gateInDate: row.gateInDate,
            containers: row.containers,
            weightKg: row.weightKg,
            cbm: row.cbm,
            client: row.clientKey,
            clientOther: row.clientOther,
          }}
        />
      ) : (
        <section className="section">
          <p>Received {row.dateReceived || "—"} · ETA {row.eta || "—"} · Gate in {row.gateInDate || "—"}</p>
          <p>This login can view the file. The updates team records changes.</p>
        </section>
      )}
      {row.discharged ? (
        <section className="section">
          <h2>Entry registration</h2>
          {editable ? (
            <EntryRegistrationForm
              blId={row.id}
              blNumber={row.blNumber}
              registered={row.entryRegistered}
              entryNumber={row.entryNumber}
              station={row.entryStation || ""}
              gateInDate={row.gateInDate}
              containers={row.containers.map((container) => ({
                id: container.id,
                number: container.number,
                gatedInDate: container.gatedInDate || row.gateInDate,
              }))}
              serverError={query.error || ""}
            />
          ) : <p>{row.entryRegistered ? `${row.entryNumber} · ${row.entryStation}` : "Not registered"}</p>}
        </section>
      ) : null}
      {isSuperAdmin(user) ? (
        <ConfirmForm action="/api/files/erase" subject={`BL ${row.blNumber}`}>
          <input type="hidden" name="blId" value={row.id} />
          <button className="btn secondary" type="submit">Delete file</button>
        </ConfirmForm>
      ) : null}
      <HistoryPanel rows={history} />
    </>
  );
}
