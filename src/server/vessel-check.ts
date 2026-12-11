import ExcelJS from "exceljs";
import { isoDate } from "@/lib/dates";
import { prisma } from "@/lib/prisma";
import { alertRecipients, clientAccessKey } from "@/lib/client-access";
import { ownerAlertEmails, sendMail } from "@/lib/mail";
import {
  KPA_EXPECTED_PAGE,
  KPA_MOVEMENT_PAGE,
  docxParagraphs,
  latestDownload,
  matchVessel,
  parseExpectedSheet,
  portArrival,
  parseKpaDownloadIndex,
  parseMovementText,
  readZipText,
  vesselChangeNotice,
  vesselStatusLabel,
  type VesselSighting,
  type VesselStatus,
} from "@/lib/kpa-vessels";

const USER_AGENT = "CargokingERP/1.0 (public vessel list; https://erp.cargokingexp.co.ke)";

async function fetchBuffer(url: string): Promise<Buffer> {
  const response = await fetch(url, { headers: { "user-agent": USER_AGENT, accept: "*/*" }, signal: AbortSignal.timeout(20_000) });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return Buffer.from(await response.arrayBuffer());
}

function cellText(value: unknown): string {
  if (value == null) return "";
  if (typeof value === "string" || typeof value === "number") return String(value);
  if (value instanceof Date) return isoDate(value) || "";
  if (typeof value === "object" && value && "text" in value) return String((value as { text?: unknown }).text ?? "");
  if (typeof value === "object" && value && "result" in value) return cellText((value as { result?: unknown }).result);
  return "";
}

export async function xlsxRows(buffer: Buffer): Promise<string[][]> {
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(buffer as never);
  const sheet = book.worksheets.find((item) => item.actualRowCount > 3) || book.worksheets[0];
  if (!sheet) throw new Error("14-day list format changed");
  const rows: string[][] = [];
  sheet.eachRow({ includeEmpty: false }, (row) => {
    const values = Array.isArray(row.values) ? row.values.slice(1) : [];
    rows.push(values.map((cell) => cellText(cell).replace(/\s+/g, " ").trim()));
  });
  return rows;
}

export async function loadPublicSightings(fetchPage: (url: string) => Promise<Buffer> = fetchBuffer): Promise<{ sightings: VesselSighting[]; sourceUrl: string }> {
  const [expectedHtml, movementHtml] = await Promise.all([
    fetchPage(KPA_EXPECTED_PAGE).then((buf) => buf.toString("utf8")),
    fetchPage(KPA_MOVEMENT_PAGE).then((buf) => buf.toString("utf8")),
  ]);
  const expectedFile = latestDownload(parseKpaDownloadIndex(expectedHtml), "xlsx");
  const movementFile = latestDownload(parseKpaDownloadIndex(movementHtml), "docx");
  if (!expectedFile || !movementFile) throw new Error("page format changed");
  const [sheet, docx] = await Promise.all([fetchPage(expectedFile.url), fetchPage(movementFile.url)]);
  const sightings = [
    ...parseExpectedSheet(await xlsxRows(sheet)),
    ...parseMovementText(docxParagraphs(readZipText(docx, "word/document.xml"))),
  ];
  return { sightings, sourceUrl: `${KPA_EXPECTED_PAGE} ${expectedFile.url}` };
}

async function notify(blId: string, blNumber: string, consignee: string, clientKey: string, kind: "berth" | "discharge", label: string) {
  const subject = kind === "berth"
    ? `Berth allocated · ${consignee} BL ${blNumber}`
    : `Discharge started · ${consignee} BL ${blNumber}`;
  const text = kind === "berth"
    ? `${consignee} BL ${blNumber} is now ${label} on the KPA list. The file status was not changed.`
    : `${consignee} BL ${blNumber} shows discharge started (${label}) on the KPA list. The file status was not changed.`;
  const users = await prisma.user.findMany({
    where: { active: true, deletedAt: null },
    select: { id: true, email: true, roles: { select: { role: { select: { key: true } } } } },
  });
  const assignments = await prisma.clientAssignment.findMany({ select: { userId: true, module: true, clientKey: true } });
  const owners = ownerAlertEmails();
  const routed = alertRecipients({
    role: "UPDATES",
    clientKey,
    people: users.map((user) => ({ id: user.id, email: user.email, roleKeys: user.roles.map((row) => row.role.key) })),
    assignments: assignments.flatMap((row) => (row.module === "UPDATES" || row.module === "DELIVERY" ? [{ userId: row.userId, module: row.module, clientKey: row.clientKey }] : [])),
  });
  const recipients = routed.length ? routed : owners.slice(0, 1);
  for (const email of recipients) {
    const cc = owners.filter((owner) => owner !== email.toLowerCase());
    await sendMail({ to: email, cc, kind: "reminder", subject, text, html: `<p>${text}</p>` });
  }
  await prisma.auditLog.create({
    data: {
      action: "UPDATE",
      entity: "VesselCheck",
      entityId: blId,
      blId,
      module: "CLEARING",
      summary: kind === "berth" ? `KPA berth allocated: ${label}` : `KPA discharge started: ${label}`,
    },
  });
}

export async function checkOpenVessels(load: typeof loadPublicSightings = loadPublicSightings): Promise<{ checked: number; failed: boolean }> {
  const files = await prisma.billOfLading.findMany({
    where: { closedAt: null, gateInDate: null, vessel: { not: null }, voyage: { not: null } },
    select: { id: true, blNumber: true, vessel: true, voyage: true, officeClient: true, officeClientOther: true, consignee: { select: { name: true } } },
  });
  const open = files.filter((file) => file.vessel?.trim() && file.voyage?.trim());
  if (!open.length) return { checked: 0, failed: false };
  let sightings: VesselSighting[] = [];
  let sourceUrl = KPA_EXPECTED_PAGE;
  try {
    const loaded = await load();
    sightings = loaded.sightings;
    sourceUrl = loaded.sourceUrl;
  } catch (error) {
    const message = error instanceof Error ? error.message : "check failed";
    console.warn(`vessel check failed ${message}`);
    await prisma.vesselCheck.createMany({
      data: open.map((file) => ({
        blId: file.id,
        sourceUrl,
        status: "CHECK_FAILED" satisfies VesselStatus,
        detail: "check failed",
      })),
    });
    return { checked: open.length, failed: true };
  }
  for (const file of open) {
    const hit = matchVessel(sightings, file.vessel || "", file.voyage || "");
    const status: VesselStatus = hit?.status || "NOT_FOUND";
    const detail = hit ? vesselStatusLabel(status, hit.berth) : "Not confirmed online";
    const arrival = portArrival(sightings, file.vessel || "", file.voyage || "");
    const previous = await prisma.vesselCheck.findFirst({ where: { blId: file.id }, orderBy: { checkedAt: "desc" } });
    await prisma.vesselCheck.create({
      data: {
        blId: file.id,
        sourceUrl: hit ? sourceUrl : KPA_EXPECTED_PAGE,
        status,
        berth: hit?.berth || null,
        detail,
        portEta: arrival ? new Date(`${arrival}T12:00:00.000Z`) : null,
        vessel: (file.vessel || "").trim(),
        voyage: (file.voyage || "").trim(),
      },
    });
    const notice = vesselChangeNotice(previous?.status, status);
    if (notice) {
      await notify(file.id, file.blNumber, file.consignee.name, clientAccessKey(file.officeClient, file.officeClientOther), notice, detail).catch((error) => {
        console.warn(`vessel notice failed ${error instanceof Error ? error.message : "send failed"}`);
      });
    }
  }
  return { checked: open.length, failed: false };
}
