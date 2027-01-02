import { isoDate, nairobiToday } from "@/lib/dates";
import { clientLabel, containerSummary } from "@/lib/office";
import type { Principal } from "@/lib/permissions";
import {
  delayDays,
  delayReasonIssue,
  fleetCompany,
  fleetCompanyLabel,
  isDelayedDays,
  tripClosedDay,
  tripRecordedDay,
  truckPlateMatches,
  tripsInRange,
  weekEnd,
  weekStart,
  worstPerformers,
  type DelayKind,
  type FleetCompany,
} from "@/lib/truck-performance";
import { prisma } from "@/lib/prisma";
import { ACTIVE_TRIP } from "@/lib/active-trip";
import { OfficeError } from "@/server/office-store";
import { writeAudit } from "@/lib/audit";

function assertTransport(user: Principal) {
  if (!user.permissions.TRANSPORT.view) throw new OfficeError("You do not have access to this module", 403);
}

export async function openTripsForPlate(query: string) {
  const needle = query.trim();
  if (!needle) return [];
  const trips = await prisma.trip.findMany({
    where: { open: true, truckId: { not: null }, ...ACTIVE_TRIP },
    include: { truck: true, container: true, bl: { include: { containers: { select: { size: true, containerType: true } } } } },
    orderBy: { loadingDate: "desc" },
  });
  return trips
    .filter((trip) => truckPlateMatches(trip.truck?.registration, needle))
    .map((trip) => ({
      id: trip.id,
      plate: trip.truck?.registration || "—",
      container: trip.container?.number || "—",
      client: clientLabel(trip.bl.officeClient, trip.bl.officeClientOther),
      blNumber: trip.bl.blNumber,
      containerBadge: containerSummary(trip.bl.containers || []),
      loaded: isoDate(trip.loadingDate) || "—",
      destination: trip.destinationName,
      owner: trip.truck?.transporterName || trip.truck?.ownerCompany || "—",
    }));
}

async function fleetTrucks() {
  const trucks = await prisma.truck.findMany({ orderBy: { registration: "asc" } });
  return trucks.flatMap((truck) => {
    const company = fleetCompany(truck);
    if (!company || truck.status === "INACTIVE" || truck.status === "RETIRED") return [];
    return [{ truck, company }];
  });
}

export async function delayedTruckCount(): Promise<number> {
  const report = await truckPerformance({ tab: "delayed" });
  return report.delayed.length;
}

export async function truckPerformance(input: { tab?: string; week?: string; month?: string; today?: string }) {
  const today = input.today || nairobiToday();
  const month = /^\d{4}-\d{2}$/.test(input.month || "") ? input.month! : today.slice(0, 7);
  const weekDay = /^\d{4}-\d{2}-\d{2}$/.test(input.week || "") ? input.week! : today;
  const fromWeek = weekStart(weekDay);
  const toWeek = weekEnd(weekDay);
  const monthFrom = `${month}-01`;
  const monthTo = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).toISOString().slice(0, 10);
  const fleet = await fleetTrucks();
  const truckIds = fleet.map((row) => row.truck.id);
  const trips = truckIds.length
    ? await prisma.trip.findMany({
      where: { truckId: { in: truckIds }, ...ACTIVE_TRIP },
      include: { container: true, bl: true },
      orderBy: { loadingDate: "desc" },
    })
    : [];
  const delays = truckIds.length
    ? await prisma.truckDelay.findMany({
      where: { truckId: { in: truckIds } },
      include: { recordedBy: { select: { name: true } } },
      orderBy: { recordedAt: "desc" },
    })
    : [];
  const tripRows = trips.map((trip) => ({
    id: trip.id,
    truckId: trip.truckId,
    loadingDate: isoDate(trip.loadingDate),
    container: trip.container?.number || "—",
    client: clientLabel(trip.bl.officeClient, trip.bl.officeClientOther),
    open: trip.open,
    recordedAt: trip.recordedAt,
    closedAt: trip.closedAt,
  }));

  const delayed = fleet.flatMap(({ truck, company }) => {
    const own = trips.filter((trip) => trip.truckId === truck.id).sort((a, b) => b.recordedAt.getTime() - a.recordedAt.getTime());
    const open = own.find((trip) => trip.open);
    if (open) {
      const days = delayDays(tripRecordedDay(open), today);
      if (!isDelayedDays(days)) return [];
      return [{
        truckId: truck.id,
        plate: truck.registration,
        company,
        companyLabel: fleetCompanyLabel(company),
        kind: "OPEN_TRIP" as DelayKind,
        kindLabel: "Open trip >2 days",
        days,
        tripId: open.id,
        container: open.container?.number || "—",
        client: clientLabel(open.bl.officeClient, open.bl.officeClientOther),
        history: delays.filter((delay) => delay.truckId === truck.id),
      }];
    }
    const last = own[0];
    if (!last || last.open) return [];
    const days = delayDays(tripClosedDay(last), today);
    if (!isDelayedDays(days)) return [];
    return [{
      truckId: truck.id,
      plate: truck.registration,
      company,
      companyLabel: fleetCompanyLabel(company),
      kind: "IDLE" as DelayKind,
      kindLabel: "Idle >2 days",
      days,
      tripId: last.id,
      container: last.container?.number || "—",
      client: clientLabel(last.bl.officeClient, last.bl.officeClientOther),
      history: delays.filter((delay) => delay.truckId === truck.id),
    }];
  }).sort((a, b) => b.days - a.days || a.plate.localeCompare(b.plate));

  const companies: FleetCompany[] = ["CARGOKING", "NEXUS"];
  const weekly = companies.map((company) => ({
    company,
    label: fleetCompanyLabel(company),
    trucks: fleet.filter((row) => row.company === company).map(({ truck }) => ({
      id: truck.id,
      plate: truck.registration,
      trips: tripsInRange(tripRows, fromWeek, toWeek).filter((trip) => trip.truckId === truck.id).length,
    })),
  }));
  const monthly = companies.map((company) => {
    const trucks = fleet.filter((row) => row.company === company).map(({ truck }) => {
      const own = tripsInRange(tripRows, monthFrom, monthTo).filter((trip) => trip.truckId === truck.id);
      return { id: truck.id, plate: truck.registration, trips: own.length, containers: own.map((trip) => trip.container) };
    });
    return { company, label: fleetCompanyLabel(company), trips: trucks.reduce((sum, truck) => sum + truck.trips, 0), trucks };
  });
  const worst = companies.map((company) => ({
    company,
    label: fleetCompanyLabel(company),
    trucks: worstPerformers(
      fleet.filter((row) => row.company === company).map((row) => row.truck),
      tripRows,
      monthFrom,
      monthTo,
    ).map((row) => ({ id: row.truck.id, plate: row.truck.registration, trips: row.trips })),
  }));

  return { today, month, week: weekDay, fromWeek, toWeek, delayed, weekly, monthly, worst };
}

export async function saveTruckDelay(actor: Principal, input: Record<string, string>) {
  assertTransport(actor);
  if (!actor.permissions.TRANSPORT.edit) throw new OfficeError("You do not have access to this module", 403);
  const issue = delayReasonIssue(input);
  if (issue) throw new OfficeError(issue);
  const truck = await prisma.truck.findUnique({ where: { id: input.truckId || "" } });
  if (!truck || !fleetCompany(truck)) throw new OfficeError("Choose a Cargoking or Nexus truck");
  const kind = input.kind === "IDLE" ? "IDLE" : "OPEN_TRIP";
  const days = Number(input.daysElapsed);
  const charged = kind && input.reasonType === "CLIENT_OFFLOAD" ? input.clientCharged === "yes" : null;
  const amountText = (input.clientChargeAmount || "").trim();
  const saved = await prisma.truckDelay.create({
    data: {
      truckId: truck.id,
      tripId: input.tripId || null,
      kind,
      reasonType: input.reasonType,
      mechanicalDuration: input.reasonType === "MECHANICAL" ? input.mechanicalDuration.trim() : "",
      clientCharged: charged,
      clientChargeAmount: charged && amountText ? Number(amountText) : null,
      notes: (input.notes || "").trim(),
      daysElapsed: Number.isFinite(days) ? days : 0,
      recordedById: actor.id,
    },
  });
  await writeAudit({
    userId: actor.id,
    action: "CREATE",
    entity: "TruckDelay",
    entityId: saved.id,
    module: "TRANSPORT",
    summary: `Delay reason saved for ${truck.registration}: ${input.reasonType}`,
  });
  return saved;
}
