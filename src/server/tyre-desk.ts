import { writeAudit } from "@/lib/audit";
import { appUrl, ownerAlertEmails, sendMail } from "@/lib/mail";
import { canUseTyresTab, type Principal } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { normalizeTyreSerial, tyrePositionLabel } from "@/lib/tyres";
import {
  tyreCheckMismatch,
  tyreCostPerKm,
  tyreFitIssue,
  tyreKindOk,
  tyreKmRun,
  tyreOdometerBackwards,
  tyreReceiveSerialIssue,
  tyreRemoveReason,
  tyreStatusLabel,
} from "@/lib/tyre-desk";
import { OfficeError } from "@/server/office-store";

const PHOTO_LIMIT = 2_000_000;

function assertTyres(user: Principal) {
  if (!canUseTyresTab(user)) throw new OfficeError("Tyres is not on your account", 403);
}

async function lastTruckKm(truckId: string): Promise<number | null> {
  const [fit, check, job, inspection] = await Promise.all([
    prisma.tyreFitment.findFirst({ where: { truckId }, orderBy: { fittedAt: "desc" }, select: { odometerKm: true, removedOdometerKm: true } }),
    prisma.tyreCheck.findFirst({ where: { truckId }, orderBy: { checkedAt: "desc" }, select: { odometerKm: true } }),
    prisma.spareJobCard.findFirst({ where: { truckId, deletedAt: null }, orderBy: { openedAt: "desc" }, select: { odometerKm: true } }),
    prisma.truckInspection.findFirst({ where: { truckId, deletedAt: null }, orderBy: { inspectedAt: "desc" }, select: { odometerKm: true } }),
  ]);
  const values = [fit?.removedOdometerKm, fit?.odometerKm, check?.odometerKm, job?.odometerKm, inspection?.odometerKm].filter((value): value is number => value != null);
  return values.length ? Math.max(...values) : null;
}

async function photoFrom(form: FormData, name: string, required: boolean) {
  const photo = form.get(name);
  if (!(photo instanceof File) || photo.size <= 0) {
    if (required) throw new OfficeError("Add a photo");
    return null;
  }
  if (photo.size > PHOTO_LIMIT) throw new OfficeError("Photo must be under 2 MB");
  return { bytes: Buffer.from(await photo.arrayBuffer()), mime: photo.type || "image/jpeg" };
}

async function raiseTyreAlert(input: {
  user: Principal;
  truckId: string;
  plate: string;
  driverName: string;
  odometerKm: number;
  message: string;
  photo: { bytes: Buffer; mime: string } | null;
}) {
  const inspection = await prisma.truckInspection.create({
    data: {
      truckId: input.truckId,
      plate: input.plate,
      driverName: input.driverName || "Tyres tab",
      odometerKm: input.odometerKm,
      inspectedById: input.user.id,
      hasDamage: true,
      items: {
        create: [{
          itemKey: "tyres-tab",
          label: "Tyres: checked in the Tyres tab",
          status: "DAMAGED",
          note: input.message,
          photoMime: input.photo?.mime || null,
          photoBytes: input.photo ? Uint8Array.from(input.photo.bytes) : null,
        }],
      },
    },
    include: { items: true },
  });
  const item = inspection.items[0];
  await prisma.truckInspectionAlert.create({ data: { inspectionId: inspection.id, itemId: item.id, message: input.message } });
  await prisma.officeAlert.create({ data: { module: "INSPECTION", kind: "TRUCK_DAMAGE", message: `${input.message}. /inspection/${inspection.id}`, status: "OPEN" } });
  const to = ownerAlertEmails().join(", ");
  if (to) {
    await sendMail({
      to,
      subject: `${input.plate} tyre alert`,
      text: `${input.message}\n${appUrl()}/inspection/${inspection.id}`,
      html: `<p>${input.message}</p><p><a href="${appUrl()}/inspection/${inspection.id}">Open inspection</a></p>`,
      kind: "inspection_damage",
    });
  }
  return inspection.id;
}

export async function tyreDeskLookups(user: Principal) {
  assertTyres(user);
  const [trucks, drivers, units, openCards] = await Promise.all([
    prisma.truck.findMany({ select: { id: true, registration: true, ownerName: true }, orderBy: { registration: "asc" }, take: 400 }),
    prisma.driver.findMany({ where: { active: true }, select: { id: true, name: true, phone: true }, orderBy: { name: "asc" }, take: 300 }),
    prisma.tyreUnit.findMany({ where: { status: { in: ["IN_STORE", "REMOVED"] } }, orderBy: { serial: "asc" }, take: 400 }),
    prisma.spareJobCard.findMany({ where: { status: "OPEN", deletedAt: null }, select: { id: true, number: true, truckId: true }, orderBy: { openedAt: "desc" } }),
  ]);
  return { trucks, drivers, units, openCards };
}

export async function registerTyreUnits(input: {
  serials: string[];
  brand: string;
  size: string;
  kind: string;
  supplier: string;
  costKes: number;
  partId?: string | null;
  receiptId?: string | null;
}) {
  const issue = tyreReceiveSerialIssue(input.serials.length, input.serials);
  if (issue) throw new OfficeError(issue);
  if (!input.brand.trim() || !input.size.trim()) throw new OfficeError("Enter the tyre brand and size");
  if (!tyreKindOk(input.kind)) throw new OfficeError("Choose NEW or RE-TREAD");
  for (const serial of input.serials.map((value) => normalizeTyreSerial(value))) {
    const existing = await prisma.tyreUnit.findUnique({ where: { serial } });
    if (existing) throw new OfficeError(`Serial ${serial} is already in the tyre register`);
    await prisma.tyreUnit.create({
      data: {
        serial,
        brand: input.brand.trim(),
        size: input.size.trim(),
        kind: input.kind,
        supplier: input.supplier.trim() || "Store",
        costKes: Math.max(0, Math.round(input.costKes) || 0),
        receivedAt: new Date(),
        status: "IN_STORE",
        partId: input.partId || null,
        receiptId: input.receiptId || null,
      },
    });
  }
}

export async function receiveTyreSerials(user: Principal, form: FormData, lines: { lineId: string; qty: number; partId: string; unitCostKes: number; supplier: string }[]) {
  for (const line of lines) {
    const part = await prisma.sparePart.findUnique({ where: { id: line.partId } });
    if (!part) continue;
    const { spareNeedsTyreSerial } = await import("@/lib/tyres");
    if (!spareNeedsTyreSerial(part)) continue;
    const serials = String(form.get(`serials_${line.lineId}`) || "").split(/[\n,]+/).map((value) => normalizeTyreSerial(value)).filter(Boolean);
    const issue = tyreReceiveSerialIssue(line.qty, serials);
    if (issue) throw new OfficeError(`${part.code}: ${issue}`);
    await registerTyreUnits({
      serials,
      brand: String(form.get(`brand_${line.lineId}`) || ""),
      size: String(form.get(`size_${line.lineId}`) || ""),
      kind: String(form.get(`kind_${line.lineId}`) || "NEW").toUpperCase(),
      supplier: line.supplier,
      costKes: line.unitCostKes,
      partId: part.id,
    });
  }
  await writeAudit({ userId: user.id, action: "CREATE", entity: "TyreUnit", entityId: "receive", summary: "Registered tyre serials from a PO receipt" });
}

export async function fitTyre(user: Principal, form: FormData) {
  assertTyres(user);
  const truck = await prisma.truck.findUnique({ where: { id: String(form.get("truckId") || "") } });
  if (!truck) throw new OfficeError("Choose a truck");
  const serial = normalizeTyreSerial(String(form.get("serial") || ""));
  const position = String(form.get("position") || "");
  const odometerKm = Math.round(Number(String(form.get("odometerKm") || "")) || 0);
  const driverName = String(form.get("driverName") || "").trim();
  if (!driverName) throw new OfficeError("Choose the driver");
  const odoIssue = tyreOdometerBackwards(odometerKm, await lastTruckKm(truck.id));
  if (odoIssue) throw new OfficeError(odoIssue);
  const unit = await prisma.tyreUnit.findUnique({ where: { serial } });
  if (!unit) throw new OfficeError("That serial is not in the tyre register");
  const active = await prisma.tyreFitment.findFirst({ where: { serial, removedAt: null } });
  if (active) throw new OfficeError(`Serial ${serial} is already fitted on ${active.plate}`);
  const taken = await prisma.tyreFitment.findFirst({ where: { truckId: truck.id, position, removedAt: null } });
  const fitIssue = tyreFitIssue({ serial, position, status: unit.status, positionTaken: Boolean(taken) });
  if (fitIssue) throw new OfficeError(fitIssue);
  const open = await prisma.spareJobCard.findFirst({ where: { truckId: truck.id, status: "OPEN", deletedAt: null }, orderBy: { openedAt: "desc" } });
  const fitment = await prisma.tyreFitment.create({
    data: {
      truckId: truck.id,
      plate: truck.registration,
      position,
      serial,
      condition: unit.kind,
      odometerKm,
      jobCardId: open?.id || null,
      fittedById: user.id,
      tyreUnitId: unit.id,
      driverName,
      driverPhone: String(form.get("driverPhone") || "").trim(),
    },
  });
  await prisma.tyreUnit.update({ where: { id: unit.id }, data: { status: "FITTED" } });
  await writeAudit({ userId: user.id, action: "CREATE", entity: "TyreFitment", entityId: fitment.id, summary: `Fitted ${serial} on ${truck.registration} ${tyrePositionLabel(position)}` });
  return fitment;
}

export async function removeTyre(user: Principal, form: FormData) {
  assertTyres(user);
  const truck = await prisma.truck.findUnique({ where: { id: String(form.get("truckId") || "") } });
  if (!truck) throw new OfficeError("Choose a truck");
  const position = String(form.get("position") || "");
  const reason = tyreRemoveReason(String(form.get("reason") || ""));
  if (!reason) throw new OfficeError("Choose why the tyre came off");
  const odometerKm = Math.round(Number(String(form.get("odometerKm") || "")) || 0);
  const odoIssue = tyreOdometerBackwards(odometerKm, await lastTruckKm(truck.id));
  if (odoIssue) throw new OfficeError(odoIssue);
  const fitment = await prisma.tyreFitment.findFirst({ where: { truckId: truck.id, position, removedAt: null } });
  if (!fitment) throw new OfficeError("No tyre is fitted in that position");
  const photo = await photoFrom(form, "photo", reason.key !== "missing");
  await prisma.tyreFitment.update({
    where: { id: fitment.id },
    data: {
      removedAt: new Date(),
      removedReason: reason.label,
      removedById: user.id,
      removedOdometerKm: odometerKm,
      returnPhotoMime: photo?.mime || null,
      returnPhotoBytes: photo ? Uint8Array.from(photo.bytes) : null,
    },
  });
  if (fitment.tyreUnitId) await prisma.tyreUnit.update({ where: { id: fitment.tyreUnitId }, data: { status: reason.status } });
  else {
    const unit = await prisma.tyreUnit.findUnique({ where: { serial: fitment.serial } });
    if (unit) await prisma.tyreUnit.update({ where: { id: unit.id }, data: { status: reason.status } });
  }
  if (reason.key === "missing") {
    await raiseTyreAlert({
      user,
      truckId: truck.id,
      plate: truck.registration,
      driverName: String(form.get("driverName") || fitment.driverName || ""),
      odometerKm,
      message: `${truck.registration}: tyre ${fitment.serial} missing from ${tyrePositionLabel(position)}`,
      photo,
    });
  }
  await writeAudit({ userId: user.id, action: "UPDATE", entity: "TyreFitment", entityId: fitment.id, summary: `Removed ${fitment.serial} from ${truck.registration}: ${reason.label}` });
}

export async function saveTyreCheck(user: Principal, form: FormData) {
  assertTyres(user);
  const truck = await prisma.truck.findUnique({ where: { id: String(form.get("truckId") || "") } });
  if (!truck) throw new OfficeError("Choose a truck");
  const driverName = String(form.get("driverName") || "").trim();
  if (!driverName) throw new OfficeError("Choose the driver");
  const odometerKm = Math.round(Number(String(form.get("odometerKm") || "")) || 0);
  const odoIssue = tyreOdometerBackwards(odometerKm, await lastTruckKm(truck.id));
  if (odoIssue) throw new OfficeError(odoIssue);
  const fitted = await prisma.tyreFitment.findMany({ where: { truckId: truck.id, removedAt: null } });
  if (!fitted.length) throw new OfficeError("No tyres are recorded on this truck yet");
  const lines = [];
  for (const row of fitted) {
    const serialMatches = String(form.get(`match_${row.position}`) || "") === "1";
    const foundSerial = serialMatches ? row.serial : normalizeTyreSerial(String(form.get(`serial_${row.position}`) || ""));
    const foundKind = String(form.get(`kind_${row.position}`) || row.condition).toUpperCase();
    const treadMm = Math.round(Number(String(form.get(`tread_${row.position}`) || "")) || 0);
    const pressure = Math.round(Number(String(form.get(`pressure_${row.position}`) || "")) || 0);
    if (!serialMatches && !foundSerial) throw new OfficeError(`Confirm ${tyrePositionLabel(row.position)}, or type the serial found`);
    if (treadMm <= 0 || pressure <= 0) throw new OfficeError(`Enter tread and pressure for ${tyrePositionLabel(row.position)}`);
    const mismatch = tyreCheckMismatch({ expectedSerial: row.serial, expectedKind: row.condition, foundSerial, serialMatches, foundKind });
    const photo = mismatch ? await photoFrom(form, `photo_${row.position}`, true) : null;
    lines.push({ row, serialMatches, foundSerial, foundKind, treadMm, pressure, mismatch, photo });
  }
  const check = await prisma.tyreCheck.create({
    data: {
      truckId: truck.id,
      plate: truck.registration,
      driverName,
      driverPhone: String(form.get("driverPhone") || "").trim(),
      odometerKm,
      checkedById: user.id,
    },
  });
  for (const line of lines) {
    let inspectionId: string | null = null;
    if (line.mismatch) {
      inspectionId = await raiseTyreAlert({
        user,
        truckId: truck.id,
        plate: truck.registration,
        driverName,
        odometerKm,
        message: `${truck.registration}: ${tyrePositionLabel(line.row.position)} expected ${line.row.condition} ${line.row.serial}, found ${line.foundSerial} ${line.foundKind}`,
        photo: line.photo,
      });
    }
    await prisma.tyreCheckLine.create({
      data: {
        checkId: check.id,
        tyreUnitId: line.row.tyreUnitId,
        position: line.row.position,
        expectedSerial: line.row.serial,
        expectedKind: line.row.condition,
        foundSerial: line.foundSerial,
        serialMatches: line.serialMatches,
        treadMm: line.treadMm,
        pressure: line.pressure,
        mismatch: line.mismatch,
        photoMime: line.photo?.mime || null,
        photoBytes: line.photo ? Uint8Array.from(line.photo.bytes) : null,
        inspectionId,
      },
    });
  }
  await writeAudit({ userId: user.id, action: "CREATE", entity: "TyreCheck", entityId: check.id, summary: `Tyre check on ${truck.registration}` });
  return { check, mismatch: lines.some((line) => line.mismatch) };
}

export async function tyreTruckPage(user: Principal, truckId: string) {
  assertTyres(user);
  const truck = await prisma.truck.findUnique({ where: { id: truckId }, select: { id: true, registration: true, ownerName: true } });
  if (!truck) throw new OfficeError("Truck not found", 404);
  const [current, history] = await Promise.all([
    prisma.tyreFitment.findMany({ where: { truckId, removedAt: null }, orderBy: { position: "asc" } }),
    prisma.tyreFitment.findMany({ where: { truckId }, orderBy: { fittedAt: "desc" }, take: 80 }),
  ]);
  return { truck, current, history };
}

export async function tyreSerialLife(user: Principal, serialInput: string) {
  assertTyres(user);
  const serial = normalizeTyreSerial(serialInput);
  if (!serial) throw new OfficeError("Enter a serial");
  const unit = await prisma.tyreUnit.findUnique({ where: { serial } });
  const fitments = await prisma.tyreFitment.findMany({ where: { serial }, orderBy: { fittedAt: "asc" } });
  const checks = await prisma.tyreCheckLine.findMany({ where: { OR: [{ expectedSerial: serial }, { foundSerial: serial }] }, include: { check: true }, orderBy: { check: { checkedAt: "asc" } } });
  return { serial, unit, fitments, checks };
}

export async function tyreReports(user: Principal) {
  assertTyres(user);
  const [units, fitments, checks] = await Promise.all([
    prisma.tyreUnit.findMany({ orderBy: { serial: "asc" } }),
    prisma.tyreFitment.findMany({ orderBy: { fittedAt: "asc" } }),
    prisma.tyreCheckLine.findMany({ where: { mismatch: true }, include: { check: true }, orderBy: { check: { checkedAt: "desc" } }, take: 80 }),
  ]);
  const latestKm = new Map<string, number>();
  for (const fit of fitments) {
    if (!fit.truckId) continue;
    const km = fit.removedOdometerKm ?? fit.odometerKm;
    if (km != null) latestKm.set(fit.truckId, Math.max(latestKm.get(fit.truckId) || 0, km));
  }
  const perTyre = units.map((unit) => {
    const runs = fitments.filter((fit) => fit.serial === unit.serial);
    const km = runs.reduce((sum, fit) => sum + tyreKmRun(fit.odometerKm, fit.removedOdometerKm, fit.truckId ? latestKm.get(fit.truckId) || null : null), 0);
    return { serial: unit.serial, brand: unit.brand, kind: unit.kind, status: tyreStatusLabel(unit.status), km, costKes: unit.costKes, costPerKm: tyreCostPerKm(unit.costKes, km) };
  });
  const monthKey = (value: Date) => value.toISOString().slice(0, 7);
  const perTruck = new Map<string, number>();
  const perDriver = new Map<string, number>();
  for (const fit of fitments) {
    const month = monthKey(fit.fittedAt);
    perTruck.set(`${month} · ${fit.plate}`, (perTruck.get(`${month} · ${fit.plate}`) || 0) + 1);
    const driver = fit.driverName || "No driver";
    perDriver.set(`${month} · ${driver}`, (perDriver.get(`${month} · ${driver}`) || 0) + 1);
  }
  return {
    perTyre,
    perTruck: [...perTruck.entries()].map(([label, count]) => ({ label, count })),
    perDriver: [...perDriver.entries()].map(([label, count]) => ({ label, count })),
    suspected: [
      ...checks.map((row) => ({ label: `${row.check.plate} · ${tyrePositionLabel(row.position)} · expected ${row.expectedSerial} · found ${row.foundSerial}` })),
      ...units.filter((unit) => unit.status === "MISSING").map((unit) => ({ label: `${unit.serial} missing` })),
    ],
    retread: units.filter((unit) => unit.kind === "RE-TREAD" || unit.status === "RETREAD").map((unit) => ({ serial: unit.serial, status: tyreStatusLabel(unit.status), brand: unit.brand })),
  };
}

export async function listTyreRegister(user: Principal) {
  assertTyres(user);
  return prisma.tyreUnit.findMany({ orderBy: { serial: "asc" }, take: 200 });
}
