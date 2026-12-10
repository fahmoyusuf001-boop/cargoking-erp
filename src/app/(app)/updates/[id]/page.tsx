import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { FileForm } from "@/components/file-form";
import { can } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { getUpdate } from "@/server/office-store";

export default async function EditUpdatePage({ params }: { params: Promise<{ id: string }> }) {
  const user = (await getCurrentUser())!;
  if (!can(user, "CLEARING", "edit")) redirect("/");
  const { id } = await params;
  const row = await getUpdate(id);
  if (!row) notFound();
  const editable = can(user, "CLEARING", "edit");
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
    </>
  );
}
