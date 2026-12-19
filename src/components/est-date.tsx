import { formatDisplayDate } from "@/lib/dates";
import { ESTIMATED_DISCHARGE_NOTE } from "@/lib/vessel-arrival";

export function EstDate({ value, estimated }: { value?: string | null; estimated?: boolean }) {
  const text = formatDisplayDate(value);
  if (!value) return <>—</>;
  return <span>{text}{estimated ? <> <span className="pill amber">Est.</span></> : null}</span>;
}

export function EstimatedDischargeNote({ show }: { show: boolean }) {
  if (!show) return null;
  return (
    <p className="warn">
      <span className="pill amber">Est.</span> {ESTIMATED_DISCHARGE_NOTE}
    </p>
  );
}
