import { prisma } from "@/lib/prisma";
import { sendMail } from "@/lib/mail";
import { monthlyReportFileName, monthlyReportPreview, MONTHLY_REPORT_BUILD_TRIES, MONTHLY_REPORT_LOCK_KEY, MONTHLY_REPORT_RECIPIENTS, monthlyReportDue } from "@/lib/monthly-reports";
import { monthlyReportWorkbook } from "@/lib/monthly-report-xlsx";
import { collectMonthlyReports } from "@/server/monthly-report-data";

const STALE_MS = 30 * 60 * 1000;

async function claimMonth(monthKey: string): Promise<boolean> {
  const claimed = await prisma.$transaction(async (tx) => {
    const lock = await tx.$queryRaw<{ locked: boolean }[]>`SELECT pg_try_advisory_xact_lock(${MONTHLY_REPORT_LOCK_KEY}) AS locked`;
    if (!lock[0]?.locked) return false;
    const existing = await tx.monthlyReportSend.findUnique({ where: { monthKey } });
    if (existing?.status === "SENT") return false;
    if (existing?.status === "SENDING" && Date.now() - existing.updatedAt.getTime() < STALE_MS) return false;
    if (!existing) {
      await tx.monthlyReportSend.create({
        data: { monthKey, status: "SENDING", attempts: 1, recipients: MONTHLY_REPORT_RECIPIENTS.join(", ") },
      });
      return true;
    }
    await tx.monthlyReportSend.update({
      where: { monthKey },
      data: { status: "SENDING", attempts: existing.attempts + 1, lastError: "" },
    });
    return true;
  });
  return claimed;
}

/** Build and email the previous month. Failures stay in the send log and can be retried. */
export async function runMonthlyReports(now = new Date()): Promise<{ ran: boolean; monthKey: string | null; sent: boolean }> {
  const monthKey = monthlyReportDue(now);
  if (!monthKey) return { ran: false, monthKey: null, sent: false };
  const claimed = await claimMonth(monthKey);
  if (!claimed) return { ran: false, monthKey, sent: false };
  try {
    let report = await collectMonthlyReports(monthKey);
    for (let attempt = 1; report.failed.length && attempt < MONTHLY_REPORT_BUILD_TRIES; attempt += 1) {
      report = await collectMonthlyReports(monthKey);
    }
    const preview = monthlyReportPreview(monthKey, report.summary, report.failed);
    const workbook = await monthlyReportWorkbook(monthKey, report.sheets, report.summary);
    const [to, ...cc] = MONTHLY_REPORT_RECIPIENTS;
    const result = await sendMail({
      to,
      cc,
      kind: "monthly_report",
      subject: preview.subject,
      text: preview.text,
      html: preview.html,
      attachments: [{
        filename: monthlyReportFileName(monthKey),
        content: workbook,
        contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      }],
    });
    if (!result.sent) throw new Error("Monthly report email was not sent");
    await prisma.monthlyReportSend.update({
      where: { monthKey },
      data: { status: "SENT", sentAt: new Date(), lastError: report.failed.length ? `Incomplete: ${report.failed.join(", ")}` : "" },
    });
    console.info(`monthly report ${monthKey} sent`);
    return { ran: true, monthKey, sent: true };
  } catch (error) {
    const detail = error instanceof Error ? error.message : "Monthly report failed";
    await prisma.monthlyReportSend.update({
      where: { monthKey },
      data: { status: "FAILED", lastError: detail.slice(0, 300) },
    }).catch(() => undefined);
    console.warn(`monthly report ${monthKey} failed. ${detail}`);
    return { ran: true, monthKey, sent: false };
  }
}
