import { DoPerformanceMark } from "@/components/do-performance-mark";
import { DocLink } from "@/components/file-link";
import { formatDisplayDate, formatNairobiStamp } from "@/lib/dates";
import { containerSummary } from "@/lib/office";
import type { DoScore } from "@/lib/do-performance";

export type IssuedFile = { id: string; fileName: string };

export type IssuedDoView = {
  id: string;
  blNumber: string;
  client: string;
  consignee: string;
  destination: string;
  station?: string;
  containers: { size: string; number: string; specialTag?: string | null }[];
  shippingLine: string;
  gateIn: string | null;
  discharge: string | null;
  received: string | null;
  eta: string | null;
  paidAt: Date | string | null;
  paidBy: string;
  lodgedAt: Date | string | null;
  lodgedBy: string;
  telexAt: Date | string | null;
  telexBy: string;
  issuedAt: Date | string | null;
  issuedBy: string;
  doExpiry: string | null;
  guaranteeExpiry: string | null;
  guaranteeNumber: string;
  guaranteeDepot: string;
  currency: string;
  amount: number;
  approvedAmount: number | null;
  status: string;
  reviewedBy: string;
  reviewedAt: Date | string | null;
  shippingFiles: IssuedFile[];
  pops: IssuedFile[];
  guaranteeFiles: IssuedFile[];
  extras: { id: string; label: string; currency: string; amount: number; status: string; files: IssuedFile[] }[];
};

function when(at: Date | string | null | undefined, who?: string): string {
  let stamp = "";
  try {
    stamp = at ? formatNairobiStamp(at) : "";
  } catch {
    stamp = "";
  }
  if (stamp === "—") stamp = "";
  if (who && stamp) return `${who} · ${stamp}`;
  return who || stamp || "—";
}

export function IssuedDoRecord({ record, mark }: { record: IssuedDoView; mark?: DoScore | null }) {
  const containers = record.containers.length
    ? record.containers.map((container) => `${container.size} ${container.number}${container.specialTag ? ` ${container.specialTag}` : ""}`).join(", ")
    : "—";
  return (
    <article className="section" id={`do-card-${record.blNumber}`}>
      <h2>{record.blNumber}{record.containers.length ? ` ${containerSummary(record.containers)}` : ""}</h2>
      {mark ? <DoPerformanceMark score={mark} /> : null}
      <div className="kvs">
        <span>Client</span><b>{record.client || "—"}</b>
        <span>Consignee</span><b>{record.consignee}</b>
        <span>Destination</span><b>{record.destination || "—"}</b>
        <span>Station of Clearance</span><b>{record.station || "—"}</b>
        <span>Containers</span><b>{containers}</b>
        <span>Shipping line</span><b>{record.shippingLine || "—"}</b>
        <span>Received</span><b>{formatDisplayDate(record.received) || "—"}</b>
        <span>ETA</span><b>{formatDisplayDate(record.eta) || "—"}</b>
        <span>Discharge</span><b>{formatDisplayDate(record.discharge) || "—"}</b>
        <span>Gate in</span><b>{formatDisplayDate(record.gateIn) || "—"}</b>
        <span>DO paid</span><b>{when(record.paidAt, record.paidBy)}</b>
        <span>DO lodged</span><b>{when(record.lodgedAt, record.lodgedBy)}</b>
        <span>Telex released</span><b>{when(record.telexAt, record.telexBy)}</b>
        <span>DO issued</span><b>{when(record.issuedAt, record.issuedBy)}</b>
        <span>DO expiry</span><b>{formatDisplayDate(record.doExpiry) || "—"}</b>
        <span>Guarantee number</span><b>{record.guaranteeNumber || "—"}</b>
        <span>Guarantee depot</span><b>{record.guaranteeDepot || "—"}</b>
        <span>Guarantee expiry</span><b>{formatDisplayDate(record.guaranteeExpiry) || "—"}</b>
      </div>
      <h3>Shipping-line charges</h3>
      <p>{record.currency} {record.amount.toLocaleString("en-KE")} · {record.status}{record.approvedAmount != null ? ` · approved ${record.currency} ${record.approvedAmount.toLocaleString("en-KE")}` : ""}{record.reviewedBy || record.reviewedAt ? ` · ${when(record.reviewedAt, record.reviewedBy)}` : ""}</p>
      {record.shippingFiles.map((file) => <p key={file.id}><DocLink href={`/api/attachments/${file.id}`}>{file.fileName}</DocLink></p>)}
      <h3>Proof of payment</h3>
      {record.pops.length ? record.pops.map((file) => <p key={file.id}><DocLink href={`/api/attachments/${file.id}`}>{file.fileName}</DocLink></p>) : <p>—</p>}
      <h3>Guarantee copy</h3>
      {record.guaranteeFiles.length ? record.guaranteeFiles.map((file) => <p key={file.id}><DocLink href={`/api/attachments/${file.id}`}>{file.fileName}</DocLink></p>) : <p>—</p>}
      <h3>Extra charges</h3>
      {record.extras.length ? record.extras.map((extra) => (
        <div key={extra.id}>
          <p>{extra.label} · {extra.currency} {extra.amount.toLocaleString("en-KE")} · {extra.status}</p>
          {extra.files.map((file) => <p key={file.id}><DocLink href={`/api/attachments/${file.id}`}>{file.fileName}</DocLink></p>)}
        </div>
      )) : <p>—</p>}
    </article>
  );
}
