import Link from "next/link";
import { specialCargoCounts } from "@/lib/transport-rates";
import { listActiveSpecialCargo } from "@/server/special-cargo";

export async function SpecialCargoBanner() {
  const rows = await listActiveSpecialCargo();
  if (!rows.length) return null;
  const counts = specialCargoCounts(rows);
  return (
    <details className="special-cargo-banner" open>
      <summary>{counts.text}</summary>
      <ul>
        {rows.map((row) => (
          <li key={row.id}>
            <Link href={`/bls/${row.blId}`}>{row.number}</Link>
            {" · "}{row.label}
            {" · "}{row.blNumber}
            {" · "}{row.client}
            {" · "}{row.destination}
            {" · "}{row.status}
            {row.dgDetail ? ` · ${row.dgDetail}` : ""}
          </li>
        ))}
      </ul>
    </details>
  );
}
