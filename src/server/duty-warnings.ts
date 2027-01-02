import { createHash } from "node:crypto";
import { prisma } from "@/lib/prisma";
import type { Principal } from "@/lib/permissions";

export type DutyWarningLine = { line: number; desc: string; hs: string; warning: string };

type DutyJobLike = {
  id?: string;
  header?: { bl?: string; consignee?: string };
  lines?: Array<{ desc?: string; hs?: string; duty?: number }>;
  comments?: Array<{ line?: number; level?: string; code?: string; raw?: string; msg?: string; confirmed?: unknown }>;
};

const NAMED: Array<{ hs: string; duty?: number; unless?: RegExp; message: string }> = [
  { hs: "84631000", duty: 0, unless: /wire drawing machine|draw bench|wire-drawing/i, message: "84631000 at 0% is for wire drawing machines; accessories/consumables usually classify elsewhere." },
  { hs: "72171000", unless: /steel wire|iron wire|wire of iron|wire of steel/i, message: "72171000 is for steel wire only." },
  { hs: "73079200", unless: /sleeve/i, message: "73079200 is for sleeves only." },
  { hs: "84229000", message: "84229000 is a catch-all — check. Wire drawing lubricant is 3403 at 25% or 2710.19 at 35%." },
];

function hsFormatWarning(hs: string): string | null {
  const raw = (hs || "").trim();
  if (!raw) return "No HS code entered.";
  if (!/^\d+$/.test(raw)) return `HS code '${raw}' must be digits only (no dots or spaces).`;
  if (raw === "21069090") return "HS 21069090 is invalid. Use 21069091 at 0% for food supplements, or 21069099 at 25% for other.";
  if (raw.length < 8) return `HS code ${raw} is too short: KRA entries use 8 digits (EAC CET).`;
  if (raw.length > 8) return `HS code ${raw} has ${raw.length} digits (looks like a Chinese export code). The template uses 8 digits: check the EAC CET code, e.g. ${raw.slice(0, 8)}.`;
  return null;
}

export function dutyJobWarnings(job: DutyJobLike): DutyWarningLine[] {
  const fromComments = (job.comments || [])
    .filter((comment) => !comment.confirmed && comment.level !== "info" && String(comment.code || "").startsWith("hs"))
    .map((comment) => ({
      line: comment.line || 0,
      desc: "",
      hs: "",
      warning: comment.raw || comment.msg || "",
    }))
    .filter((row) => row.warning);
  if (fromComments.length) return fromComments;
  const rows: DutyWarningLine[] = [];
  (job.lines || []).forEach((line, index) => {
    const hs = String(line.hs || "").replace(/\s/g, "");
    const desc = String(line.desc || "");
    if (!desc && !hs) return;
    const format = hsFormatWarning(hs);
    if (format) rows.push({ line: index + 1, desc, hs, warning: format });
    const code = hs.replace(/\D/g, "").slice(0, 8);
    for (const rule of NAMED) {
      if (code !== rule.hs) continue;
      if (rule.duty != null && Math.abs(Number(line.duty) - rule.duty) > 0.001) continue;
      if (rule.unless && rule.unless.test(desc)) continue;
      rows.push({ line: index + 1, desc, hs, warning: rule.message });
    }
  });
  return rows;
}

export function dutyWarningKey(jobId: string, warnings: DutyWarningLine[]): string {
  const body = warnings.map((row) => `${row.line}|${row.hs}|${row.warning}`).sort().join("\n");
  return createHash("sha1").update(`${jobId}\n${body}`).digest("hex").slice(0, 16);
}

export async function notifyDutyWarnings(user: Principal, job: DutyJobLike, action: "save" | "export" | "estimate") {
  const warnings = dutyJobWarnings(job);
  if (!warnings.length) return null;
  const jobId = String(job.id || job.header?.bl || "unsaved");
  const key = dutyWarningKey(jobId, warnings);
  const existing = await prisma.officeAlert.findFirst({
    where: { module: "CUSTOMS", kind: "DUTY_HS_WARNING", status: "OPEN", message: { contains: key } },
  });
  if (existing) return existing;
  const blNumber = String(job.header?.bl || "").trim();
  const bl = blNumber ? await prisma.billOfLading.findUnique({ where: { blNumber }, select: { id: true } }) : null;
  const lines = warnings.map((row) => `Line ${row.line || "?"} ${row.hs || ""} ${row.desc ? `(${row.desc}) ` : ""}${row.warning}`.replace(/\s+/g, " ").trim()).join(" · ");
  return prisma.officeAlert.create({
    data: {
      module: "CUSTOMS",
      kind: "DUTY_HS_WARNING",
      blId: bl?.id,
      userId: user.id,
      status: "OPEN",
      message: `${user.name} ${action === "save" ? "saved" : action === "export" ? "exported" : "estimated"} duty job ${jobId}${blNumber ? ` for BL ${blNumber}` : ""} with HS warnings. ${lines} [${key}]`,
    },
  });
}

export function dutyJobFromRequest(raw: Buffer | undefined, joined: string): DutyJobLike | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw.toString("utf8")) as DutyJobLike & { job?: DutyJobLike };
    if (joined === "jobs") return parsed;
    if (joined === "export" || joined === "estimate") return parsed.job || null;
    return null;
  } catch {
    return null;
  }
}
