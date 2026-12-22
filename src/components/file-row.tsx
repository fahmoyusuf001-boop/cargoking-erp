import Link from "next/link";
import type { FullBl } from "@/lib/bl-view";
import { formatDisplayDate } from "@/lib/dates";
import { containerSummary } from "@/lib/office";

export function FileRow({
  item,
}: {
  item: {
    summary: {
      id: string;
      blNumber: string;
      consigneeName: string;
      clientName: string;
      stageLabel: string;
      eta: string | null;
      cargoType: string;
      missingCount: number;
      urgency: { colour: "red" | "amber" | "green" };
    };
    full: FullBl;
  };
}) {
  const colour = item.summary.urgency.colour;
  return (
    <Link className={`file ${colour}`} href={`/bls/${item.summary.id}`}>
      <span className="stripe" />
      <span>
        <strong>{item.summary.blNumber}{item.full.containers.length ? ` ${containerSummary(item.full.containers)}` : ""}</strong>
        <span className="muted"> · {item.summary.consigneeName}</span>
        <br />
        <small>
          {item.summary.clientName} · {(item.full.goodsDescription || "Not set").slice(0, 80)} · {item.summary.cargoType} · {item.summary.stageLabel} · ETA {formatDisplayDate(item.summary.eta)}
          {item.full.freeDaysLeft != null ? ` · free days ${item.full.freeDaysLeft}d` : ""}
        </small>
      </span>
      <span style={{ textAlign: "right" }}>
        <span className={`pill ${colour}`}>{colour}</span>
        <div className="miss">{item.summary.missingCount}</div>
        <small>missing</small>
      </span>
    </Link>
  );
}
