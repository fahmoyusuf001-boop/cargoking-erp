import { formatDisplayDate } from "@/lib/dates";

export function EstDate({ value, estimated }: { value?: string | null; estimated?: boolean }) {
  const text = formatDisplayDate(value);
  if (!value) return <>—</>;
  return <span>{text}{estimated ? <> <span className="pill amber">Est.</span></> : null}</span>;
}
