import Link from "next/link";
import { redirect } from "next/navigation";
import { canSeeSpares } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { spareAntiTheftPdfFileName } from "@/lib/spares-jobs";
import { spareJobAntiTheftReport } from "@/server/spares-jobs";
import { SparesNav } from "@/components/spares-nav";
import { DocLink } from "@/components/file-link";

export default async function SpareJobTheftPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!canSeeSpares(user)) redirect("/");
  const report = await spareJobAntiTheftReport(user);
  return (
    <>
      <SparesNav user={user} title="Anti-theft report" />
      <p className="spare-job-links"><DocLink href="/api/spares/jobs/theft/pdf" name={spareAntiTheftPdfFileName()}>Share PDF</DocLink></p>
      <section className="section">
        <h2>Parts per truck per 10,000 km</h2>
        {report.perTruck.map((row) => (
          <p key={row.plate}>{row.plate} · {row.qty} parts · {row.km.toLocaleString("en-KE")} km · {row.perTenThousand == null ? "—" : `${row.perTenThousand} per 10,000 km`}</p>
        ))}
        {report.perTruck.length === 0 ? <p className="muted">No job cards yet.</p> : null}
      </section>
      <section className="section">
        <h2>Repeat parts</h2>
        {report.repeats.map((row, index) => <p key={`${row.number}-${row.code}-${index}`}>{row.plate} · {row.code} · {row.number}</p>)}
        {report.repeats.length === 0 ? <p className="muted">No repeat parts on job cards.</p> : null}
      </section>
      <section className="section">
        <h2>Missing old-part returns</h2>
        {report.missingOld.map((row, index) => <p key={`${row.number}-${row.code}-${index}`}>{row.number} · {row.plate} · {row.name} · {row.code}</p>)}
        {report.missingOld.length === 0 ? <p className="muted">No missing old-part returns.</p> : null}
      </section>
      <section className="section">
        <h2>Job cards per mechanic</h2>
        {report.mechanics.map((row) => <p key={row.name}>{row.name} · {row.count}</p>)}
        {report.mechanics.length === 0 ? <p className="muted">No mechanic recorded yet.</p> : null}
      </section>
      <section className="section">
        <h2>Open and overdue job cards</h2>
        {report.open.map((row) => (
          <p key={row.id} className={row.overdue ? "spares-overdue" : ""}><Link href={`/spares/jobs/${row.id}`}>{row.number}</Link> · {row.plate}{row.overdue ? " · overdue" : ""}</p>
        ))}
        {report.open.length === 0 ? <p className="muted">No open job cards.</p> : null}
      </section>
      <section className="section">
        <h2>Same person opened and closed</h2>
        {report.samePerson.map((row) => <p key={row.id} className="flash bad">{row.number} · {row.plate} · {row.name}</p>)}
        {report.samePerson.length === 0 ? <p className="muted">No job card was opened and closed by the same person.</p> : null}
      </section>
    </>
  );
}
