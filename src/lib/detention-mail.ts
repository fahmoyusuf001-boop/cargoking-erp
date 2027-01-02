import { daysBetween, nairobiDateTimeLocal } from "@/lib/dates";
import { containerReturned, eirSlot } from "@/lib/office";
import { detentionDailyUsd } from "@/lib/transport";

export const DETENTION_EMAIL_KEY = "detentionAlertEmail";
export const DEFAULT_DETENTION_EMAIL = "cargokingken@gmail.com";
export const DETENTION_SLOTS = ["08", "15"] as const;
export type DetentionSlot = (typeof DETENTION_SLOTS)[number];

export type DigestSource = {
  id: string;
  number: string;
  size: string;
  client: string;
  blNumber: string;
  blId: string;
  depot: string;
  truck: string;
  driver: string;
  loadingDate: string | null;
  guaranteeExpiry: string | null;
  dateReturned: string | null;
  confirmedBy: string | null;
  dropConfirmed: boolean;
  hasEir: boolean;
};

export type DetentionRow = {
  client: string;
  blNumber: string;
  blId: string;
  number: string;
  size: string;
  depot: string;
  days: number;
  rate: number;
  total: number;
  truck: string;
  driver: string;
  href: string;
};

export type GuaranteeNote = { client: string; blNumber: string; number: string; expiry: string; daysLeft: number; href: string };

export function detentionSlot(now: Date): DetentionSlot | null {
  const hour = Number(nairobiDateTimeLocal(now).slice(11, 13));
  if (hour === 8) return "08";
  if (hour === 15) return "15";
  return null;
}

export function detentionSubject(count: number, totalUsd: number): string {
  return `CARGOKING HQ ALERTS: ${count} containers in detention – USD ${totalUsd} and growing`;
}

function returned(row: DigestSource): boolean {
  return containerReturned({
    dateReturned: row.dateReturned,
    confirmedBy: row.confirmedBy,
    hasEir: row.hasEir,
    depot: row.depot,
    dropConfirmed: row.dropConfirmed,
  });
}

export function buildDetentionDigest(rows: DigestSource[], today: string, freeDays: number, baseUrl: string): {
  send: boolean;
  subject: string;
  totalUsd: number;
  detention: DetentionRow[];
  guarantees: GuaranteeNote[];
} {
  const root = baseUrl.replace(/\/$/, "");
  const detention: DetentionRow[] = [];
  const guarantees: GuaranteeNote[] = [];
  for (const row of rows) {
    if (returned(row)) continue;
    const href = `${root}/bls/${row.blId}`;
    const freeOver = row.loadingDate ? daysBetween(row.loadingDate, today) - freeDays : 0;
    const guaranteeOver = row.guaranteeExpiry && row.guaranteeExpiry < today ? daysBetween(row.guaranteeExpiry, today) : 0;
    const days = Math.max(freeOver, guaranteeOver, 0);
    if (days > 0) {
      const rate = detentionDailyUsd(row.size);
      detention.push({
        client: row.client,
        blNumber: row.blNumber,
        blId: row.blId,
        number: row.number,
        size: row.size,
        depot: row.depot || "—",
        days,
        rate,
        total: days * rate,
        truck: row.truck || "—",
        driver: row.driver || "—",
        href,
      });
    }
    if (row.guaranteeExpiry) {
      const daysLeft = daysBetween(today, row.guaranteeExpiry);
      if (daysLeft >= 0 && daysLeft <= 3) {
        guarantees.push({ client: row.client, blNumber: row.blNumber, number: row.number, expiry: row.guaranteeExpiry, daysLeft, href });
      }
    }
  }
  detention.sort((a, b) => b.days - a.days || a.blNumber.localeCompare(b.blNumber));
  const totalUsd = detention.reduce((sum, row) => sum + row.total, 0);
  return { send: detention.length > 0, subject: detentionSubject(detention.length, totalUsd), totalUsd, detention, guarantees };
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export function detentionMailBody(digest: ReturnType<typeof buildDetentionDigest>): { text: string; html: string } {
  const lines = digest.detention.map((row) =>
    `${row.client} | ${row.blNumber} | ${row.number} | ${row.size} | ${row.depot} | ${row.days} days | USD ${row.rate}/day | USD ${row.total} | ${row.truck} / ${row.driver} | ${row.href}`,
  );
  const notes = digest.guarantees.map((row) =>
    `${row.client} BL ${row.blNumber} container ${row.number}: guarantee ${row.daysLeft === 0 ? "expires today" : `expires in ${row.daysLeft} days`} (${row.expiry}) ${row.href}`,
  );
  const text = [digest.subject, "", ...lines, "", notes.length ? "Guarantee expiring within 3 days or today" : "", ...notes].filter((line, index, all) => line !== "" || all[index - 1] !== "").join("\n");
  const table = digest.detention.map((row) => `<tr>
<td>${escapeHtml(row.client)}</td><td><a href="${escapeHtml(row.href)}">${escapeHtml(row.blNumber)}</a></td>
<td>${escapeHtml(row.number)}</td><td>${escapeHtml(row.size)}</td><td>${escapeHtml(row.depot)}</td>
<td>${row.days}</td><td>USD ${row.rate}</td><td>USD ${row.total}</td><td>${escapeHtml(row.truck)} / ${escapeHtml(row.driver)}</td></tr>`).join("");
  const extra = digest.guarantees.map((row) => `<li>${escapeHtml(row.client)} <a href="${escapeHtml(row.href)}">${escapeHtml(row.blNumber)}</a> ${escapeHtml(row.number)}: ${row.daysLeft === 0 ? "expires today" : `expires in ${row.daysLeft} days`}</li>`).join("");
  const html = `<p>${escapeHtml(digest.subject)}</p>
<table border="1" cellpadding="4" cellspacing="0"><thead><tr><th>Client</th><th>BL</th><th>Container</th><th>Size</th><th>Depot</th><th>Days overdue</th><th>USD/day</th><th>Running total</th><th>Truck / driver</th></tr></thead><tbody>${table}</tbody></table>
${extra ? `<p>Guarantee expiring within 3 days or today</p><ul>${extra}</ul>` : ""}`;
  return { text, html };
}

export function slotHasEir(attachments: { slotKey: string; superseded: boolean; missingNote: string | null }[], containerId: string): boolean {
  return attachments.some((file) => file.slotKey === eirSlot(containerId) && !file.superseded && !file.missingNote);
}
