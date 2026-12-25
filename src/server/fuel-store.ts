import { prisma } from "@/lib/prisma";
import { nairobiToday } from "@/lib/dates";
import {
  EPRA_PRICE_EXPIRED,
  FUEL_COMPANY_DEFAULTS,
  epraCycleStart,
  epraPriceActive,
  fuelContainerKey,
  fuelTotal,
  priorFuelWarning,
  validateFuelRecord,
  type EpraPriceRow,
  type FuelRecordView,
} from "@/lib/fuel-records";
import { canCreateFuelRecord, canManageFuelRecords, canRegisterFuelTruck, canSeeFuelRecords } from "@/lib/permissions";
import { TRUCK_NOT_REGISTERED, normaliseTruckNumber } from "@/lib/fuel-records";
import type { Principal } from "@/lib/permissions";

function num(value: { toString(): string } | number | null | undefined): number {
  return Number(value || 0);
}

function view(row: {
  id: string;
  fuelingDate: string;
  truckNumber: string;
  truckOwner: string;
  truckCompany: string;
  containerNumber: string;
  containerKey: string;
  blNumber: string;
  consignee: string;
  litres: { toString(): string };
  pricePerLitre: { toString(): string };
  totalCost: { toString(): string };
  givenBy: string;
  approvedBy: string;
}): FuelRecordView {
  return {
    id: row.id,
    fuelingDate: row.fuelingDate,
    truckNumber: row.truckNumber,
    truckOwner: row.truckOwner,
    truckCompany: row.truckCompany,
    containerNumber: row.containerNumber,
    containerKey: row.containerKey,
    blNumber: row.blNumber,
    consignee: row.consignee,
    litres: num(row.litres),
    pricePerLitre: num(row.pricePerLitre),
    totalCost: num(row.totalCost),
    givenBy: row.givenBy,
    approvedBy: row.approvedBy,
  };
}

export async function ensureFuelCompanies() {
  const count = await prisma.fuelCompany.count();
  if (count) return;
  await prisma.fuelCompany.createMany({ data: FUEL_COMPANY_DEFAULTS.map((name) => ({ name })), skipDuplicates: true });
}

export async function latestEpraPrice(): Promise<EpraPriceRow | null> {
  const row = await prisma.epraFuelPrice.findFirst({ orderBy: { confirmedAt: "desc" } });
  if (!row) return null;
  return { pricePerLitre: num(row.pricePerLitre), cycleStart: row.cycleStart, confirmedAt: row.confirmedAt.toISOString(), updatedByName: row.updatedByName };
}

export async function fuelDeskData() {
  await ensureFuelCompanies();
  const [records, companies, price, trucks, approvers] = await Promise.all([
    prisma.fuelRecord.findMany({ orderBy: [{ fuelingDate: "desc" }, { createdAt: "desc" }] }),
    prisma.fuelCompany.findMany({ orderBy: { name: "asc" } }),
    latestEpraPrice(),
    prisma.registeredTruck.findMany({ orderBy: { truckNumber: "asc" } }),
    prisma.fuelRecord.findMany({ distinct: ["approvedBy"], select: { approvedBy: true }, orderBy: { approvedBy: "asc" } }),
  ]);
  return {
    records: records.map(view),
    companies: companies.map((row) => row.name),
    price,
    priceActive: epraPriceActive(price),
    cycleStart: epraCycleStart(),
    trucks: trucks.map((truck) => ({
      id: truck.id,
      registration: truck.truckNumber,
      owner: truck.truckOwner,
      company: truck.truckCompany,
      active: truck.active,
    })),
    approvers: approvers.map((row) => row.approvedBy).filter(Boolean),
  };
}

export async function saveRegisteredTruck(user: Principal, input: { id?: string; truckNumber?: string; truckOwner?: string; truckCompany?: string; active?: boolean }) {
  if (!canRegisterFuelTruck(user)) throw Object.assign(new Error("Only Admin or Transport office staff can register a truck."), { status: 403 });
  if (input.id && !canManageFuelRecords(user)) throw Object.assign(new Error("Only Admin can edit or deactivate a registered truck."), { status: 403 });
  const truckNumber = normaliseTruckNumber(input.truckNumber || "");
  const truckOwner = String(input.truckOwner || "").trim();
  const truckCompany = String(input.truckCompany || "").trim();
  if (!truckNumber) throw Object.assign(new Error("Truck Number is required."), { status: 400 });
  if (!truckOwner) throw Object.assign(new Error("Truck Owner is required."), { status: 400 });
  if (!truckCompany) throw Object.assign(new Error("Truck Company is required."), { status: 400 });
  await prisma.fuelCompany.upsert({ where: { name: truckCompany }, update: {}, create: { name: truckCompany } });
  if (input.id) {
    return prisma.registeredTruck.update({
      where: { id: input.id },
      data: { truckNumber, truckOwner, truckCompany, active: input.active !== false },
    });
  }
  return prisma.registeredTruck.create({ data: { truckNumber, truckOwner, truckCompany, active: true } });
}

export async function saveEpraPrice(user: Principal, input: { pricePerLitre?: string; confirmSame?: boolean }) {
  if (!canManageFuelRecords(user)) throw Object.assign(new Error("Only Admin can update the EPRA pump price."), { status: 403 });
  const current = await latestEpraPrice();
  const price = input.confirmSame ? current?.pricePerLitre : Number(input.pricePerLitre);
  if (!price || !Number.isFinite(price) || price <= 0) throw Object.assign(new Error("Enter the EPRA price per litre."), { status: 400 });
  const cycleStart = epraCycleStart();
  await prisma.epraFuelPrice.create({
    data: { pricePerLitre: price, cycleStart, confirmedAt: new Date(), updatedById: user.id, updatedByName: user.name },
  });
  return { pricePerLitre: price, cycleStart };
}

export async function addFuelCompany(user: Principal, name: string) {
  if (!canManageFuelRecords(user)) throw Object.assign(new Error("Only Admin can manage truck companies."), { status: 403 });
  const clean = name.trim();
  if (!clean) throw Object.assign(new Error("Enter the truck company name."), { status: 400 });
  await prisma.fuelCompany.upsert({ where: { name: clean }, update: {}, create: { name: clean } });
  return clean;
}

async function linkedContainer(containerNumber: string) {
  const key = fuelContainerKey(containerNumber);
  if (!key) return null;
  const rows = await prisma.container.findMany({
    where: { number: { contains: key.slice(0, 4), mode: "insensitive" } },
    include: { bl: { include: { consignee: true } } },
    take: 40,
  });
  return rows.find((row) => fuelContainerKey(row.number) === key) || null;
}

export async function lookupFuelContext(containerNumber: string, truckNumber: string) {
  const key = fuelContainerKey(containerNumber);
  const plate = truckNumber.replace(/\s+/g, "").toUpperCase();
  const [container, prior, lastTruck] = await Promise.all([
    containerNumber.trim() ? linkedContainer(containerNumber) : Promise.resolve(null),
    key ? prisma.fuelRecord.findMany({ where: { containerKey: key }, orderBy: { fuelingDate: "desc" }, take: 5 }) : Promise.resolve([]),
    plate ? prisma.fuelRecord.findFirst({ where: { truckNumber: { equals: truckNumber.trim(), mode: "insensitive" } }, orderBy: { createdAt: "desc" } }) : Promise.resolve(null),
  ]);
  const truck = plate ? await prisma.truck.findFirst({ where: { registration: { equals: truckNumber.trim(), mode: "insensitive" } } }) : null;
  return {
    blNumber: container?.bl.blNumber || "",
    consignee: container?.bl.consignee?.name || "",
    warning: priorFuelWarning(prior.map((row) => ({ fuelingDate: row.fuelingDate, litres: num(row.litres) }))),
    truckOwner: lastTruck?.truckOwner || truck?.ownerName || "",
    truckCompany: lastTruck?.truckCompany || truck?.ownerCompany || truck?.transporterName || "",
  };
}

export async function createFuelRecord(user: Principal, fields: Record<string, string>, now = new Date()) {
  if (!canCreateFuelRecord(user)) throw Object.assign(new Error("You cannot record fuel."), { status: 403 });
  const price = await latestEpraPrice();
  if (!epraPriceActive(price, now)) throw Object.assign(new Error(EPRA_PRICE_EXPIRED), { status: 400 });
  const registered = fields.registeredTruckId
    ? await prisma.registeredTruck.findUnique({ where: { id: fields.registeredTruckId } })
    : await prisma.registeredTruck.findUnique({ where: { truckNumber: normaliseTruckNumber(fields.truckNumber || "") } });
  if (!registered || !registered.active) throw Object.assign(new Error(TRUCK_NOT_REGISTERED), { status: 400 });
  const givenBy = canManageFuelRecords(user) ? (fields.givenBy || user.name) : user.name;
  const pricePerLitre = price!.pricePerLitre;
  const snapshot = { ...fields, truckNumber: registered.truckNumber, truckOwner: registered.truckOwner, truckCompany: registered.truckCompany, givenBy, pricePerLitre };
  const problem = validateFuelRecord(snapshot);
  if (problem) throw Object.assign(new Error(problem), { status: 400 });
  const litres = Number(fields.litres);
  const linked = await linkedContainer(fields.containerNumber);
  const row = await prisma.fuelRecord.create({
    data: {
      registeredTruckId: registered.id,
      fuelingDate: fields.fuelingDate || nairobiToday(now),
      truckNumber: registered.truckNumber,
      truckOwner: registered.truckOwner,
      truckCompany: registered.truckCompany,
      containerNumber: fields.containerNumber.trim().toUpperCase(),
      containerKey: fuelContainerKey(fields.containerNumber),
      blNumber: linked?.bl.blNumber || "",
      consignee: linked?.bl.consignee?.name || "",
      litres,
      pricePerLitre,
      totalCost: fuelTotal(litres, pricePerLitre),
      givenBy: givenBy.trim(),
      approvedBy: fields.approvedBy.trim(),
      createdById: user.id,
      createdByName: user.name,
    },
  });
  return view(row);
}

export async function updateFuelRecord(user: Principal, id: string, fields: Record<string, string>) {
  if (!canManageFuelRecords(user)) throw Object.assign(new Error("Only Admin can edit a fuel record."), { status: 403 });
  const existing = await prisma.fuelRecord.findUnique({ where: { id } });
  if (!existing) throw Object.assign(new Error("Fuel record not found."), { status: 404 });
  const pricePerLitre = Number(existing.pricePerLitre);
  const registered = fields.registeredTruckId
    ? await prisma.registeredTruck.findUnique({ where: { id: fields.registeredTruckId } })
    : existing.registeredTruckId
      ? await prisma.registeredTruck.findUnique({ where: { id: existing.registeredTruckId } })
      : null;
  if (!registered) throw Object.assign(new Error(TRUCK_NOT_REGISTERED), { status: 400 });
  const problem = validateFuelRecord({ ...fields, truckNumber: registered.truckNumber, truckOwner: registered.truckOwner, truckCompany: registered.truckCompany, pricePerLitre, givenBy: fields.givenBy || existing.givenBy });
  if (problem) throw Object.assign(new Error(problem), { status: 400 });
  const litres = Number(fields.litres);
  const linked = await linkedContainer(fields.containerNumber);
  const row = await prisma.fuelRecord.update({
    where: { id },
    data: {
      registeredTruckId: registered.id,
      fuelingDate: fields.fuelingDate,
      truckNumber: registered.truckNumber,
      truckOwner: registered.truckOwner,
      truckCompany: registered.truckCompany,
      containerNumber: fields.containerNumber.trim().toUpperCase(),
      containerKey: fuelContainerKey(fields.containerNumber),
      blNumber: linked?.bl.blNumber || "",
      consignee: linked?.bl.consignee?.name || "",
      litres,
      pricePerLitre,
      totalCost: fuelTotal(litres, pricePerLitre),
      givenBy: (fields.givenBy || existing.givenBy).trim(),
      approvedBy: fields.approvedBy.trim(),
      updatedByName: user.name,
    },
  });
  return view(row);
}

export async function deleteFuelRecord(user: Principal, id: string) {
  if (!canManageFuelRecords(user)) throw Object.assign(new Error("Only Admin can delete a fuel record."), { status: 403 });
  await prisma.fuelRecord.delete({ where: { id } });
}

export async function fuelPaidMap() {
  const rows = await prisma.fuelRecord.findMany({ select: { containerKey: true, litres: true } });
  const totals: Record<string, number> = {};
  for (const row of rows) totals[row.containerKey] = Math.round(((totals[row.containerKey] || 0) + num(row.litres)) * 100) / 100;
  return totals;
}

export function assertFuelViewer(user: Principal | null) {
  if (!user || !canSeeFuelRecords(user)) throw Object.assign(new Error("Fuel Records is not on your account."), { status: 403 });
}
