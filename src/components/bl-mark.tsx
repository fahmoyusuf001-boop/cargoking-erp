import { containerSummary } from "@/lib/office";

export function BlMark({
  blNumber,
  containers,
  badge,
}: {
  blNumber: string;
  containers?: { size?: string | null; kind?: string | null; containerType?: string | null }[] | null;
  badge?: string | null;
}) {
  const text = (badge ?? containerSummary(containers || [])).trim();
  return (
    <span className="bl-mark">
      {blNumber}
      {text ? <span className="cntr-badge"> {text}</span> : null}
    </span>
  );
}
