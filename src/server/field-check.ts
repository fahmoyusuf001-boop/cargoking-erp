import type { Principal } from "@/lib/permissions";
import { canRecordTransportFieldCheck, canUndoFieldLoading } from "@/lib/permissions";
import { isoDate } from "@/lib/dates";
import { writeAudit } from "@/lib/audit";
import { fieldTripMismatch, isOtherTruck, plateKey, undoLoadingIssue, type FieldTripSide } from "@/lib/field-loading";
import { normaliseContainer } from "@/lib/transport";
import { prisma } from "@/lib/prisma";
import { specialCargoLabel } from "@/lib/transport-rates";
import { ACTIVE_TRIP } from "@/lib/active-trip";
import { OfficeError } from "@/server/office-store";

export type FieldCheckLine = {
  key: string;
  fieldLoadingId: string;
  blNumber: string;
  client: string;
  consignee: string;
  container: string;
  specialTag?: string | null;
  loadedOn: string | null;
  loadedByName: string;
  plate: string;
  ownerName: string;
  source: string;
  truckId: string | null;
  other: boolean;
  transportCompany: string;
  notes: string;
  fieldConfirmedBy: string;
  fieldConfirmedAt: Date;
  recordedBy: string;
  recordedAt: Date | null;
  warning: string | null;
};

function containerKey(value: string): string {
  return (value || "").trim();
}

export async function listFieldChecks(): Promise<FieldCheckLine[]> {
  await clearRegisteredTruckAlerts();
  const loads = await prisma.fieldLoading.findMany({
    where: { gateOutAt: { not: null } },
    include: {
      bl: { include: { client: true, consignee: true, containers: { select: { number: true, transportType: true, containerType: true, dg: true } } } },
      confirmedBy: { select: { name: true } },
      lines: true,
      captures: { include: { recordedBy: { select: { name: true } } } },
    },
    orderBy: { confirmedAt: "desc" },
  });
  const trips = await prisma.trip.findMany({
    where: { blId: { in: loads.map((load) => load.blId) }, ...ACTIVE_TRIP },
    include: { container: { select: { number: true } }, truck: { select: { registration: true } } },
  });
  const tripsByBl = new Map<string, FieldTripSide[]>();
  for (const trip of trips) {
    const list = tripsByBl.get(trip.blId) || [];
    list.push({
      container: trip.container?.number || "",
      plate: trip.truck?.registration || "",
      loadingDate: isoDate(trip.loadingDate) || "",
    });
    tripsByBl.set(trip.blId, list);
  }
  const lines: FieldCheckLine[] = [];
  for (const load of loads) {
    const client = load.bl.officeClient || load.bl.client.name || "—";
    const saved = load.lines.length
      ? load.lines.map((line) => ({ container: line.containerNumber, plate: line.plate, ownerName: line.ownerName, source: line.source, truckId: line.truckId }))
      : load.bl.containers.length
        ? load.bl.containers.map((container, index) => ({ container: container.number, plate: index === 0 ? load.trucks : "", ownerName: "", source: "", truckId: null }))
        : [{ container: "", plate: load.trucks, ownerName: "", source: "", truckId: null }];
    for (const line of saved) {
      const capture = load.captures.find((item) => containerKey(item.containerNumber) === containerKey(line.container));
      const warning = fieldTripMismatch(
        { container: line.container, plate: line.plate, loadingDate: isoDate(load.loadedOn) || "" },
        tripsByBl.get(load.blId) || [],
      );
      lines.push({
        key: `${load.id}:${containerKey(line.container)}`,
        fieldLoadingId: load.id,
        blNumber: load.bl.blNumber,
        client,
        consignee: load.bl.consignee.name || "—",
        container: line.container || "—",
        specialTag: (() => {
          const box = load.bl.containers.find((item) => containerKey(item.number) === containerKey(line.container));
          return box ? specialCargoLabel({ transportType: box.transportType, containerType: box.containerType, dg: box.dg }) : null;
        })(),
        loadedOn: isoDate(load.loadedOn),
        loadedByName: load.loadedByName,
        plate: line.plate || "—",
        ownerName: line.ownerName || "",
        source: line.source || "",
        truckId: line.truckId,
        other: isOtherTruck(line),
        transportCompany: load.transportCompany || "—",
        notes: load.notes,
        fieldConfirmedBy: load.confirmedBy.name,
        fieldConfirmedAt: load.confirmedAt,
        recordedBy: capture?.recordedBy.name || "",
        recordedAt: capture?.recordedAt ?? null,
        warning,
      });
    }
  }
  return lines;
}

export async function recordFieldCheck(actor: Principal, fields: Record<string, string>) {
  if (!canRecordTransportFieldCheck(actor)) throw new OfficeError("Recording a field load needs Transport edit access, or Admin or Super Admin.", 403);
  const load = await prisma.fieldLoading.findUnique({ where: { id: fields.fieldLoadingId || "" }, include: { bl: { select: { blNumber: true } } } });
  if (!load) throw new OfficeError("That field load was not found", 404);
  if (!load.gateOutAt) throw new OfficeError("Confirm Gate Out before Transport records this load");
  const containerNumber = fields.container === "—" ? "" : (fields.container || "");
  const existing = await prisma.fieldLoadCapture.findUnique({ where: { fieldLoadingId_containerNumber: { fieldLoadingId: load.id, containerNumber } } });
  if (existing) throw new OfficeError("Transport has already recorded this container");
  await prisma.fieldLoadCapture.create({ data: { fieldLoadingId: load.id, containerNumber, recordedById: actor.id } });
  await writeAudit({
    userId: actor.id,
    action: "CREATE",
    entity: "FieldLoadCapture",
    entityId: load.id,
    blId: load.blId,
    module: "TRANSPORT",
    summary: `Transport recorded the field load for ${load.bl.blNumber}${containerNumber ? ` container ${containerNumber}` : ""}`,
  });
}

export async function undoFieldCheck(actor: Principal, fields: Record<string, string>) {
  if (!canUndoFieldLoading(actor)) throw new OfficeError("Only an Admin or Super Admin can undo a transport recording.", 403);
  const reasonIssue = undoLoadingIssue(fields.reason);
  if (reasonIssue) throw new OfficeError(reasonIssue);
  const containerNumber = fields.container === "—" ? "" : (fields.container || "");
  const existing = await prisma.fieldLoadCapture.findUnique({
    where: { fieldLoadingId_containerNumber: { fieldLoadingId: fields.fieldLoadingId || "", containerNumber } },
    include: { fieldLoading: { select: { blId: true, bl: { select: { blNumber: true } } } } },
  });
  if (!existing) throw new OfficeError("That recording was not found", 404);
  await prisma.fieldLoadCapture.delete({ where: { id: existing.id } });
  await writeAudit({
    userId: actor.id,
    action: "DELETE",
    entity: "FieldLoadCapture",
    entityId: existing.id,
    blId: existing.fieldLoading.blId,
    module: "TRANSPORT",
    summary: `Transport recording undone for ${existing.fieldLoading.bl.blNumber}${containerNumber ? ` container ${containerNumber}` : ""}. Reason: ${fields.reason.trim()}`,
  });
}

export async function warningForTrip(input: { blId: string; container: string; plate: string; loadingDate: string }): Promise<string | null> {
  const loads = await prisma.fieldLoading.findMany({
    where: { blId: input.blId, gateOutAt: { not: null } },
    include: { lines: true },
    orderBy: { confirmedAt: "desc" },
  });
  if (!loads.length) return null;
  const box = normaliseContainer(input.container);
  const line = loads.flatMap((load) => load.lines.map((item) => ({ item, load }))).find((entry) => normaliseContainer(entry.item.containerNumber) === box);
  const legacy = loads.find((load) => load.lines.length === 0);
  if (!line && !legacy) {
    const other = loads.flatMap((load) => load.lines).find((item) => item.containerNumber.trim());
    if (!other) return null;
    return fieldTripMismatch(
      { container: other.containerNumber, plate: other.plate, loadingDate: isoDate(loads[0].loadedOn) || "" },
      [{ container: input.container, plate: input.plate, loadingDate: input.loadingDate }],
    );
  }
  const fieldPlate = line?.item.plate || legacy?.trucks || "";
  const fieldDate = isoDate(line?.load.loadedOn || legacy?.loadedOn) || "";
  return fieldTripMismatch(
    { container: line?.item.containerNumber || input.container, plate: fieldPlate, loadingDate: fieldDate },
    [{ container: input.container, plate: input.plate, loadingDate: input.loadingDate }],
  );
}

export async function trucksToRegister() {
  const lines = await prisma.fieldLoadingTruck.findMany({
    where: { truckId: null, NOT: { plate: "" }, fieldLoading: { gateOutAt: { not: null } } },
    include: { fieldLoading: { include: { bl: { select: { blNumber: true } } } } },
    orderBy: { plate: "asc" },
  });
  const fleet = await prisma.truck.findMany({ select: { registration: true } });
  const known = new Set(fleet.map((truck) => plateKey(truck.registration)));
  const open = lines.filter((line) => !known.has(plateKey(line.plate)));
  return open.map((line) => ({
    plate: line.plate,
    ownerName: line.ownerName,
    ownerPhone: line.ownerPhone,
    company: line.fieldLoading.transportCompany,
    blNumber: line.fieldLoading.bl.blNumber,
  }));
}

export async function clearRegisteredTruckAlerts() {
  const [alerts, fleet] = await Promise.all([
    prisma.officeAlert.findMany({ where: { kind: "NEW_TRUCK", status: "OPEN" } }),
    prisma.truck.findMany({ select: { registration: true } }),
  ]);
  const known = new Set(fleet.map((truck) => plateKey(truck.registration)));
  for (const alert of alerts) {
    const plate = alert.message.match(/^New truck (.+?) \(owner /)?.[1] || "";
    if (plate && known.has(plateKey(plate))) {
      await prisma.officeAlert.update({ where: { id: alert.id }, data: { status: "RESOLVED", resolvedAt: new Date() } });
    }
  }
}
