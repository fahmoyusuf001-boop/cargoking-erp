import { OWN_FLEET_SETTINGS_KEY, parseOwnFleetSettings, reservedTruckIssue } from "@/lib/own-fleet-loads";
import { prisma } from "@/lib/prisma";
import { OfficeError } from "@/server/office-store";

async function allowedTruckOwners() {
  const row = await prisma.setting.findUnique({ where: { key: OWN_FLEET_SETTINGS_KEY } });
  return parseOwnFleetSettings(row?.value ?? null).allowedTruckOwners;
}

function containerKey(value: string | null | undefined): string {
  return (value || "").replace(/\s+/g, "").toUpperCase();
}

export async function reservationForContainer(input: { containerId?: string | null; blId?: string | null; containerNumber?: string | null }) {
  if (input.containerId) {
    if (!prisma.ownFleetReservation?.findUnique) return null;
    return prisma.ownFleetReservation.findUnique({
      where: { containerId: input.containerId },
      include: { reservedBy: { select: { name: true } }, container: { select: { id: true, number: true } } },
    });
  }
  const number = containerKey(input.containerNumber);
  if (!number) return null;
  if (!prisma.container?.findMany) return null;
  const containers = await prisma.container.findMany({
    where: input.blId ? { blId: input.blId } : undefined,
    select: { id: true, number: true, ownFleetReservation: { include: { reservedBy: { select: { name: true } } } } },
  });
  const match = containers.find((row) => containerKey(row.number) === number);
  if (!match?.ownFleetReservation) return null;
  return { ...match.ownFleetReservation, container: { id: match.id, number: match.number } };
}

/** Reserved containers may only take a registered truck whose Truck.ownerName is on the allowed list. Admins cannot bypass this. */
export async function assertReservedContainerTruck(input: {
  containerId?: string | null;
  blId?: string | null;
  containerNumber?: string | null;
  truckId?: string | null;
  otherTruck?: boolean;
}) {
  const reservation = await reservationForContainer(input);
  if (!reservation) return;
  const truck = input.truckId ? await prisma.truck.findUnique({ where: { id: input.truckId }, select: { ownerName: true } }) : null;
  const issue = reservedTruckIssue({
    containerNumber: reservation.container?.number || input.containerNumber,
    reservedByName: reservation.reservedBy.name,
    ownerName: truck?.ownerName,
    otherTruck: Boolean(input.otherTruck) || !input.truckId,
    allowedOwners: await allowedTruckOwners(),
  });
  if (issue) throw new OfficeError(issue);
}

export async function assertReservedContainerOwner(input: {
  containerId?: string | null;
  ownerName?: string | null;
}) {
  const reservation = await reservationForContainer({ containerId: input.containerId });
  if (!reservation) return;
  const issue = reservedTruckIssue({
    containerNumber: reservation.container?.number,
    reservedByName: reservation.reservedBy.name,
    ownerName: input.ownerName,
    otherTruck: false,
    allowedOwners: await allowedTruckOwners(),
  });
  if (issue) throw new OfficeError(issue);
}
