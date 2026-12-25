import { prisma } from "@/lib/prisma";
import { nairobiToday } from "@/lib/dates";
import {
  EPRA_PRICE_EXPIRED,
  FUEL_COMPANY_DEFAULTS,
  epraCycleStart,
  epraPriceActive,
  fuelContainerKey,
  fuelTotal,
  fuelConsumptionAnalytics,
  pumpFuelSummary,
  type PumpFuelSummary,
  priorFuelWarning,
  truckFuelDetails,
  truckPlateKey,
  validateFuelRecord,
  type EpraPriceRow,
  type FuelRecordView,
} from "@/lib/fuel-records";
import { canCreateFuelRecord, canManageFuelRecords, canSeeFuelRecords } from "@/lib/permissions";
import { TRUCK_NOT_REGISTERED } from "@/lib/fuel-records";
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
    prisma.truck.findMany({ orderBy: { registration: "asc" } }),
    prisma.fuelRecord.findMany({ distinct: ["approvedBy"], select: { approvedBy: true }, orderBy: { approvedBy: "asc" } }),
  ]);
  return {
    records: records.map(view),
    companies: companies.map((row) => row.name),
    price,
    priceActive: epraPriceActive(price),
    cycleStart: epraCycleStart(),
    trucks: trucks.flatMap((truck) => {
      const details = truckFuelDetails(truck);
      if (!details) return [];
      return [{ id: truck.id, registration: truck.registration, owner: details.owner, company: details.company, active: true }];
    }),
    approvers: approvers.map((row) => row.approvedBy).filter(Boolean),
  };
}

async function fuelTruck(fields: Record<string, string>) {
  const id = fields.truckId || fields.registeredTruckId || "";
  const truck = id
    ? await prisma.truck.findUnique({ where: { id } })
    : await prisma.truck.findUnique({ where: { registration: truckPlateKey(fields.truckNumber || "") } });
  const details = truck ? truckFuelDetails(truck) : null;
  if (!truck || !details) throw Object.assign(new Error(TRUCK_NOT_REGISTERED), { status: 400 });
  return { truck, details };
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
  const { truck: registered, details } = await fuelTruck(fields);
  const givenBy = canManageFuelRecords(user) ? (fields.givenBy || user.name) : user.name;
  const pricePerLitre = price!.pricePerLitre;
  const snapshot = { ...fields, truckNumber: registered.registration, truckOwner: details.owner, truckCompany: details.company, givenBy, pricePerLitre };
  const problem = validateFuelRecord(snapshot);
  if (problem) throw Object.assign(new Error(problem), { status: 400 });
  const litres = Number(fields.litres);
  const linked = await linkedContainer(fields.containerNumber);
  const row = await prisma.fuelRecord.create({
    data: {
      truckId: registered.id,
      fuelingDate: fields.fuelingDate || nairobiToday(now),
      truckNumber: registered.registration,
      truckOwner: details.owner,
      truckCompany: details.company,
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
  const { truck: registered, details } = await fuelTruck({ ...fields, truckId: fields.truckId || fields.registeredTruckId || existing.truckId || "" });
  const problem = validateFuelRecord({ ...fields, truckNumber: registered.registration, truckOwner: details.owner, truckCompany: details.company, pricePerLitre, givenBy: fields.givenBy || existing.givenBy });
  if (problem) throw Object.assign(new Error(problem), { status: 400 });
  const litres = Number(fields.litres);
  const linked = await linkedContainer(fields.containerNumber);
  const row = await prisma.fuelRecord.update({
    where: { id },
    data: {
      truckId: registered.id,
      fuelingDate: fields.fuelingDate,
      truckNumber: registered.registration,
      truckOwner: details.owner,
      truckCompany: details.company,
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

export async function pumpFuelForContainer(containerNumber: string): Promise<PumpFuelSummary | null> {
  const key = fuelContainerKey(containerNumber);
  if (!key) return null;
  const rows = await prisma.fuelRecord.findMany({ where: { containerKey: key }, orderBy: { fuelingDate: "asc" } });
  return pumpFuelSummary(rows.map((row) => ({
    litres: num(row.litres),
    pricePerLitre: num(row.pricePerLitre),
    totalCost: num(row.totalCost),
    truckNumber: row.truckNumber,
    fuelingDate: row.fuelingDate,
  })));
}

export async function pumpFuelMap(): Promise<Record<string, PumpFuelSummary>> {
  const rows = await prisma.fuelRecord.findMany({ orderBy: { fuelingDate: "asc" } });
  const grouped = new Map<string, typeof rows>();
  for (const row of rows) {
    const list = grouped.get(row.containerKey) || [];
    list.push(row);
    grouped.set(row.containerKey, list);
  }
  const map: Record<string, PumpFuelSummary> = {};
  for (const [key, list] of grouped) {
    const summary = pumpFuelSummary(list.map((row) => ({
      litres: num(row.litres),
      pricePerLitre: num(row.pricePerLitre),
      totalCost: num(row.totalCost),
      truckNumber: row.truckNumber,
      fuelingDate: row.fuelingDate,
    })));
    if (summary) map[key] = summary;
  }
  return map;
}

export async function fuelAnalytics(user: Principal, month: string) {
  if (!canManageFuelRecords(user)) throw Object.assign(new Error("Only Admin can view fuel consumption analytics."), { status: 403 });
  const key = /^\d{4}-\d{2}$/.test(month) ? month : nairobiToday().slice(0, 7);
  const rows = await prisma.fuelRecord.findMany({ orderBy: { fuelingDate: "asc" } });
  return fuelConsumptionAnalytics(rows.map(view), key);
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
