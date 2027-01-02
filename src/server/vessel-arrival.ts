import type { Principal } from "@/lib/permissions";
import { canConfirmVesselArrival } from "@/lib/permissions";
import { writeAudit } from "@/lib/audit";
import { isoDate } from "@/lib/dates";
import { prisma } from "@/lib/prisma";
import { onDeliveryBoard, settlePortDate, vesselKey } from "@/lib/vessel-arrival";
import { OfficeError } from "@/server/office-store";

function noon(day: string | null): Date | null {
  return day ? new Date(`${day}T12:00:00.000Z`) : null;
}

type Slot = { value: string | null; estimated: boolean; confirmed: boolean };

function boardOf(slots: Slot[]): boolean {
  return onDeliveryBoard({
    discharge: slots.some((slot) => slot.value) ? "yes" : null,
    gate: null,
  }) || slots.some((slot) => slot.value);
}

async function siblingArrival(vessel: string | null, voyage: string | null, exceptId: string) {
  const key = vesselKey(vessel, voyage);
  if (key === "|") return null;
  const rows = await prisma.billOfLading.findMany({
    where: { closedAt: null, id: { not: exceptId }, vessel: { not: null } },
    select: { id: true, vessel: true, voyage: true, vesselArrivedAt: true, vesselArrivalSource: true, vesselArrivedById: true, vesselArrivalHold: true },
  });
  return rows.find((row) => vesselKey(row.vessel, row.voyage) === key && row.vesselArrivedAt && !row.vesselArrivalHold) || null;
}

/** Fill or clear estimated discharge and gate-in dates. Confirmed dates are never rewritten. */
export async function applyEstimatedPortDates(blId: string, staff?: {
  eta?: string | null;
  containers?: { number: string; dischargeDate?: string | null; gatedInDate?: string | null }[];
}): Promise<void> {
  const bl = await prisma.billOfLading.findUnique({
    where: { id: blId },
    include: { containers: true },
  });
  if (!bl) return;
  let arrivedAt = bl.vesselArrivedAt;
  let source = bl.vesselArrivalSource;
  let byId = bl.vesselArrivedById;
  const hold = bl.vesselArrivalHold;
  if (!hold && !arrivedAt) {
    const sibling = await siblingArrival(bl.vessel, bl.voyage, bl.id);
    if (sibling?.vesselArrivedAt) {
      arrivedAt = sibling.vesselArrivedAt;
      source = sibling.vesselArrivalSource;
      byId = sibling.vesselArrivedById;
      await prisma.billOfLading.update({
        where: { id: bl.id },
        data: { vesselArrivedAt: arrivedAt, vesselArrivalSource: source, vesselArrivedById: byId, vesselArrivalHold: false },
      });
    }
  }
  const arrived = Boolean(arrivedAt) && !hold;
  const eta = staff?.eta ?? isoDate(bl.eta);
  const before = boardOf([
    { value: isoDate(bl.dischargeDate), estimated: bl.dischargeEstimated, confirmed: bl.dischargeConfirmed },
    { value: isoDate(bl.gateInDate), estimated: bl.gateEstimated, confirmed: bl.gateConfirmed },
    ...bl.containers.flatMap((container) => [
      { value: isoDate(container.dischargeDate), estimated: container.dischargeEstimated, confirmed: container.dischargeConfirmed },
      { value: isoDate(container.gatedInDate), estimated: container.gateEstimated, confirmed: container.gateConfirmed },
    ]),
  ]);
  const loose = bl.containers.length === 0;
  if (!loose) {
    for (const container of bl.containers) {
      const posted = staff?.containers?.find((line) => line.number.trim().toUpperCase() === container.number.trim().toUpperCase());
      const discharge = settlePortDate({
        arrived,
        eta,
        current: isoDate(container.dischargeDate),
        estimated: container.dischargeEstimated,
        confirmed: container.dischargeConfirmed,
        submitted: posted ? posted.dischargeDate : isoDate(container.dischargeDate),
        fromStaff: Boolean(posted),
      });
      const gate = settlePortDate({
        arrived,
        eta,
        current: isoDate(container.gatedInDate),
        estimated: container.gateEstimated,
        confirmed: container.gateConfirmed,
        submitted: posted ? posted.gatedInDate : isoDate(container.gatedInDate),
        fromStaff: Boolean(posted),
      });
      if (
        isoDate(container.dischargeDate) !== discharge.value
        || container.dischargeEstimated !== discharge.estimated
        || container.dischargeConfirmed !== discharge.confirmed
        || isoDate(container.gatedInDate) !== gate.value
        || container.gateEstimated !== gate.estimated
        || container.gateConfirmed !== gate.confirmed
      ) {
        await prisma.container.update({
          where: { id: container.id },
          data: {
            dischargeDate: noon(discharge.value),
            dischargeEstimated: discharge.estimated,
            dischargeConfirmed: discharge.confirmed,
            gatedInDate: noon(gate.value),
            gateEstimated: gate.estimated,
            gateConfirmed: gate.confirmed,
          },
        });
      }
      container.dischargeDate = noon(discharge.value);
      container.dischargeEstimated = discharge.estimated;
      container.dischargeConfirmed = discharge.confirmed;
      container.gatedInDate = noon(gate.value);
      container.gateEstimated = gate.estimated;
      container.gateConfirmed = gate.confirmed;
    }
  }
  const fileDischarge = loose
    ? settlePortDate({
      arrived,
      eta,
      current: isoDate(bl.dischargeDate),
      estimated: bl.dischargeEstimated,
      confirmed: bl.dischargeConfirmed,
      submitted: staff ? staff.containers?.[0]?.dischargeDate : isoDate(bl.dischargeDate),
      fromStaff: false,
    })
    : rollup(bl.containers.map((container) => ({ value: isoDate(container.dischargeDate), estimated: container.dischargeEstimated, confirmed: container.dischargeConfirmed })));
  const fileGate = loose
    ? settlePortDate({
      arrived,
      eta,
      current: isoDate(bl.gateInDate),
      estimated: bl.gateEstimated,
      confirmed: bl.gateConfirmed,
      fromStaff: false,
    })
    : rollup(bl.containers.map((container) => ({ value: isoDate(container.gatedInDate), estimated: container.gateEstimated, confirmed: container.gateConfirmed })));
  const discharge = bl.dischargeConfirmed && !loose
    ? { value: isoDate(bl.dischargeDate), estimated: false, confirmed: true }
    : fileDischarge;
  const gate = bl.gateConfirmed && !loose
    ? { value: isoDate(bl.gateInDate), estimated: false, confirmed: true }
    : fileGate;
  await prisma.billOfLading.update({
    where: { id: bl.id },
    data: {
      dischargeDate: noon(discharge.value),
      dischargeEstimated: discharge.estimated,
      dischargeConfirmed: discharge.confirmed,
      gateInDate: noon(gate.value),
      gateEstimated: gate.estimated,
      gateConfirmed: gate.confirmed,
      ...(gate.value && !bl.arrivalDate ? { arrivalDate: noon(gate.value) } : {}),
    },
  });
  const after = boardOf([discharge, gate]);
  if (!before && after) {
    const when = discharge.value || gate.value;
    const existing = await prisma.officeAlert.findFirst({ where: { blId: bl.id, kind: "ESTIMATED_ARRIVAL", status: "OPEN" }, select: { id: true } });
    if (!existing) {
      await prisma.officeAlert.create({
        data: {
          module: "DELIVERY",
          kind: "ESTIMATED_ARRIVAL",
          blId: bl.id,
          status: "OPEN",
          message: `${bl.blNumber} arrived at Mombasa. Discharge / Gate in estimated ${when?.split("-").reverse().join("/") || ""}. The D.O. team can start on the file.`,
        },
      });
    }
  }
}

function rollup(slots: Slot[]): Slot {
  const dated = slots.filter((slot) => slot.value);
  if (!dated.length) return { value: null, estimated: false, confirmed: false };
  const earliest = [...dated].sort((a, b) => (a.value || "").localeCompare(b.value || ""))[0];
  return { value: earliest.value, estimated: earliest.estimated, confirmed: earliest.confirmed };
}

export async function setVesselArrival(actor: Principal, blId: string, arrived: boolean) {
  if (!canConfirmVesselArrival(actor)) throw new OfficeError("Confirming vessel arrival needs Updates, Operations, Admin, or Super Admin.", 403);
  const bl = await prisma.billOfLading.findUnique({ where: { id: blId }, select: { id: true, blNumber: true, vessel: true, voyage: true } });
  if (!bl) throw new OfficeError("BL not found", 404);
  const key = vesselKey(bl.vessel, bl.voyage);
  const open = key === "|"
    ? [bl]
    : (await prisma.billOfLading.findMany({ where: { closedAt: null, vessel: { not: null } }, select: { id: true, blNumber: true, vessel: true, voyage: true } }))
      .filter((row) => vesselKey(row.vessel, row.voyage) === key);
  const targets = open.length ? open : [bl];
  const now = new Date();
  for (const target of targets) {
    await prisma.billOfLading.update({
      where: { id: target.id },
      data: arrived
        ? { vesselArrivedAt: now, vesselArrivalSource: "MANUAL", vesselArrivedById: actor.id, vesselArrivalHold: false }
        : { vesselArrivedAt: null, vesselArrivalSource: "MANUAL", vesselArrivedById: actor.id, vesselArrivalHold: true },
    });
    await applyEstimatedPortDates(target.id);
    await writeAudit({
      userId: actor.id,
      action: "UPDATE",
      entity: "BillOfLading",
      entityId: target.id,
      blId: target.id,
      module: "CLEARING",
      summary: arrived
        ? `Vessel arrived at Mombasa confirmed manually for ${target.blNumber}.`
        : `Vessel arrival hold set manually for ${target.blNumber}. Estimated discharge dates were cleared.`,
    });
  }
}

/** Drop confirmed flags that have no date, then fill ETA + 1 on arrived files that are still blank. */
export async function healBlankConfirmedPortDates() {
  await prisma.container.updateMany({ where: { dischargeConfirmed: true, dischargeDate: null }, data: { dischargeConfirmed: false } });
  await prisma.container.updateMany({ where: { gateConfirmed: true, gatedInDate: null }, data: { gateConfirmed: false } });
  await prisma.billOfLading.updateMany({ where: { dischargeConfirmed: true, dischargeDate: null }, data: { dischargeConfirmed: false } });
  await prisma.billOfLading.updateMany({ where: { gateConfirmed: true, gateInDate: null }, data: { gateConfirmed: false } });
  const arrived = await prisma.billOfLading.findMany({
    where: {
      closedAt: null,
      vesselArrivedAt: { not: null },
      vesselArrivalHold: false,
      OR: [
        { dischargeDate: null, dischargeConfirmed: false },
        { gateInDate: null, gateConfirmed: false },
        { containers: { some: { OR: [{ dischargeDate: null, dischargeConfirmed: false }, { gatedInDate: null, gateConfirmed: false }] } } },
      ],
    },
    select: { id: true },
  });
  for (const bl of arrived) {
    await applyEstimatedPortDates(bl.id).catch((error) => {
      console.warn(`port date repair failed ${bl.id} ${error instanceof Error ? error.message : error}`);
    });
  }
}

export async function noteAutomaticArrival(blId: string) {
  const bl = await prisma.billOfLading.findUnique({
    where: { id: blId },
    select: { vesselArrivedAt: true, vesselArrivalHold: true },
  });
  if (!bl || bl.vesselArrivalHold || bl.vesselArrivedAt) return false;
  await prisma.billOfLading.update({
    where: { id: blId },
    data: { vesselArrivedAt: new Date(), vesselArrivalSource: "AUTO", vesselArrivedById: null, vesselArrivalHold: false },
  });
  return true;
}
