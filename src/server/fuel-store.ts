import { prisma } from "@/lib/prisma";
import { ACTIVE_TRIP } from "@/lib/active-trip";
import { nairobiToday } from "@/lib/dates";
import {
  DISCOUNT_REVIEW_LOCK,
  EPRA_PRICE_EXPIRED,
  FUEL_COMPANY_DEFAULTS,
  discountReviewLocksFuel,
  epraCycleStart,
  epraPriceActive,
  discountedPumpPrice,
  fuelContainerKey,
  fuelTotal,
  fuelAnalyticsForViewer,
  fuelConsumptionAnalytics,
  fuelDailyTotals,
  fuelDailyTotalsForViewer,
  fuelingInCycle,
  pumpFuelSummary,
  type PumpFuelSummary,
  CONTAINER_ALREADY_FUELED,
  LOOSE_ALREADY_FUELED,
  fuelCargoType,
  looseBlKey,
  priorFuelWarning,
  CONTAINER_NOT_IN_RECORDS,
  BL_NOT_IN_RECORDS,
  PENDING_CONTAINER_ONLY,
  allowsPendingContainerFuel,
  pendingTruckLockMessage,
  parseAdditionalLitres,
  truckFuelDetails,
  truckPlateKey,
  validateFuelRecord,
  type EpraPriceRow,
  type FuelRecordView,
} from "@/lib/fuel-records";
import { companyVisibleInDropdown } from "@/lib/truck-owner-lock";
import { canonicalOwnerCompanyName, discountNameKey, ownerKey, storeOwnerName } from "@/lib/transport";
import { uniqueCompanyChoices } from "@/lib/owner-name";
import { isSuperAdmin } from "@/lib/account-guards";
import { canCreateFuelRecord, canManageFuelRecords, canSeeFuelProfit, canSeeFuelRecords } from "@/lib/permissions";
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
  cargoType?: string | null;
  loadNote?: string | null;
  blNumber: string;
  consignee: string;
  litres: { toString(): string };
  pricePerLitre: { toString(): string };
  basePumpPricePerLitre?: { toString(): string } | null;
  discountPerLitre?: { toString(): string } | number | null;
  buyingPricePerLitre?: { toString(): string } | null;
  totalCost: { toString(): string };
  givenBy: string;
  approvedBy: string;
  createdAt?: Date | string | null;
  createdByName?: string | null;
  containerPending?: boolean | null;
  initialLitres?: { toString(): string } | number | null;
  additionalLitres?: { toString(): string } | number | null;
  additionalPricePerLitre?: { toString(): string } | number | null;
  additionalTotalCost?: { toString(): string } | number | null;
  additionalGivenByName?: string | null;
  additionalApprovedBy?: string | null;
  additionalIssuedAt?: Date | string | null;
}, seeProfit = false): FuelRecordView {
  return {
    id: row.id,
    fuelingDate: row.fuelingDate,
    truckNumber: row.truckNumber,
    truckOwner: row.truckOwner,
    truckCompany: row.truckCompany,
    containerNumber: row.containerNumber,
    containerKey: row.containerKey,
    cargoType: fuelCargoType(row.cargoType),
    loadNote: row.loadNote || "",
    blNumber: row.blNumber,
    consignee: row.consignee,
    litres: num(row.litres),
    pricePerLitre: num(row.pricePerLitre),
    basePumpPricePerLitre: num(row.basePumpPricePerLitre || row.pricePerLitre),
    discountPerLitre: num(row.discountPerLitre),
    ...(seeProfit ? { buyingPricePerLitre: row.buyingPricePerLitre == null ? null : num(row.buyingPricePerLitre) } : {}),
    totalCost: num(row.totalCost),
    givenBy: row.givenBy,
    approvedBy: row.approvedBy,
    createdAt: row.createdAt ? new Date(row.createdAt).toISOString() : "",
    createdByName: row.createdByName || row.givenBy,
    containerPending: Boolean(row.containerPending),
    initialLitres: row.initialLitres == null ? null : num(row.initialLitres),
    additionalLitres: num(row.additionalLitres),
    additionalPricePerLitre: row.additionalPricePerLitre == null ? null : num(row.additionalPricePerLitre),
    additionalTotalCost: num(row.additionalTotalCost),
    additionalGivenByName: row.additionalGivenByName || "",
    additionalApprovedBy: row.additionalApprovedBy || "",
    additionalIssuedAt: row.additionalIssuedAt ? new Date(row.additionalIssuedAt).toISOString() : "",
  };
}

const fuelCompanyState = globalThis as { __ckFuelCompaniesReady?: Promise<void> | null };

async function seedFuelCompanies() {
  const count = await prisma.fuelCompany.count();
  if (!count) await prisma.fuelCompany.createMany({ data: FUEL_COMPANY_DEFAULTS.map((name) => ({ name })), skipDuplicates: true });
  const [trucks, existing] = await Promise.all([
    prisma.truck.findMany({ select: { ownerName: true, truckCompany: true, transporterName: true, ownerOther: true } }),
    prisma.fuelCompany.findMany({ select: { name: true } }),
  ]);
  const have = new Set(existing.map((row) => ownerKey(row.name)));
  const names = new Set<string>();
  for (const truck of trucks) {
    const details = truckFuelDetails(truck);
    if (details?.company) names.add(canonicalOwnerCompanyName(details.company));
    if (details?.owner) names.add(canonicalOwnerCompanyName(details.owner));
  }
  const { twoNameIssue } = await import("@/lib/truck-registry");
  const allowed = (name: string) => !twoNameIssue(name, { allowBuiltIn: true, required: true });
  const missing = [...names].filter((name) => !have.has(ownerKey(name)) && allowed(name));
  if (missing.length) await prisma.fuelCompany.createMany({ data: missing.map((name) => ({ name })), skipDuplicates: true });
}

export async function rememberFuelCompany(name: string): Promise<string> {
  const stored = canonicalOwnerCompanyName(name);
  if (!stored) return "";
  const existing = await prisma.fuelCompany.findMany({ select: { id: true, name: true } });
  const hit = existing.find((row) => ownerKey(row.name) === ownerKey(stored));
  if (hit) return hit.name;
  await prisma.fuelCompany.create({ data: { name: stored } });
  return stored;
}

export function resetFuelCompaniesMemo() {
  fuelCompanyState.__ckFuelCompaniesReady = null;
}

export async function ensureFuelCompanies() {
  if (!fuelCompanyState.__ckFuelCompaniesReady) {
    fuelCompanyState.__ckFuelCompaniesReady = seedFuelCompanies().catch((error) => {
      fuelCompanyState.__ckFuelCompaniesReady = null;
      throw error;
    });
  }
  return fuelCompanyState.__ckFuelCompaniesReady;
}

export async function latestEpraPrice(): Promise<EpraPriceRow | null> {
  const row = await prisma.epraFuelPrice.findFirst({ orderBy: { confirmedAt: "desc" } });
  if (!row) return null;
  return {
    pricePerLitre: num(row.pricePerLitre),
    buyingPricePerLitre: row.buyingPricePerLitre == null ? null : num(row.buyingPricePerLitre),
    cycleStart: row.cycleStart,
    confirmedAt: row.confirmedAt.toISOString(),
    updatedByName: row.updatedByName,
  };
}

async function latestDiscount(companyName: string, cycleStart: string) {
  const rows = await prisma.fuelCompanyDiscount.findMany({
    where: { cycleStart },
    orderBy: { approvedAt: "desc" },
  });
  return rows.find((row) => discountNameKey(row.companyName) === discountNameKey(companyName)) || null;
}

export async function approvedDiscount(companyName: string, cycleStart = epraCycleStart()): Promise<number> {
  const row = await latestDiscount(companyName, cycleStart);
  if (!row || row.reviewStatus !== "APPROVED" || !(row.discountPerLitre > 0)) return 0;
  return row.discountPerLitre;
}

async function withTripStatus(records: FuelRecordView[]): Promise<FuelRecordView[]> {
  const trips = await prisma.trip.findMany({
    where: ACTIVE_TRIP,
    select: {
      cargoType: true,
      container: { select: { number: true } },
      truck: { select: { registration: true } },
      bl: { select: { blNumber: true } },
      payments: { select: { id: true } },
    },
  });
  return records.map((row) => {
    if (row.containerPending) return { ...row, tripStatus: "Pending container" };
    const match = trips.find((trip) => {
      if (row.cargoType === "LOOSE") {
        return fuelCargoType(trip.cargoType) === "LOOSE"
          && looseBlKey(trip.bl.blNumber) === looseBlKey(row.blNumber)
          && truckPlateKey(trip.truck?.registration || "") === truckPlateKey(row.truckNumber);
      }
      const key = fuelContainerKey(row.containerNumber);
      return Boolean(key) && fuelContainerKey(trip.container?.number || "") === key;
    });
    const tripStatus = !match ? "No trip yet" : match.payments.length ? "Trip paid" : "Trip recorded";
    return { ...row, tripStatus };
  });
}

export async function fuelDeskData(user?: Principal) {
  await ensureFuelCompanies();
  const admin = Boolean(user && canManageFuelRecords(user));
  const seeProfit = Boolean(user && canSeeFuelProfit(user));
  const cycleStart = epraCycleStart();
  const [records, companies, price, trucks, approvers, discounts] = await Promise.all([
    prisma.fuelRecord.findMany({ orderBy: [{ fuelingDate: "desc" }, { createdAt: "desc" }] }),
    prisma.fuelCompany.findMany({ orderBy: { name: "asc" } }),
    latestEpraPrice(),
    prisma.truck.findMany({ orderBy: { registration: "asc" } }),
    prisma.fuelRecord.findMany({ distinct: ["approvedBy"], select: { approvedBy: true }, orderBy: { approvedBy: "asc" } }),
    prisma.fuelCompanyDiscount.findMany({ orderBy: { approvedAt: "desc" } }),
  ]);
  const latestByCompany = new Map<string, (typeof discounts)[number]>();
  for (const row of discounts) {
    const key = `${row.cycleStart}|${discountNameKey(row.companyName)}`;
    if (!latestByCompany.has(key)) latestByCompany.set(key, row);
  }
  const currentDiscounts = [...latestByCompany.values()].filter((row) => row.cycleStart === cycleStart);
  const needsReview = discountReviewLocksFuel(discounts, cycleStart);
  const publicPrice = price ? { pricePerLitre: price.pricePerLitre, cycleStart: price.cycleStart, confirmedAt: price.confirmedAt, updatedByName: price.updatedByName } : null;
  return {
    records: await withTripStatus(records.map((row) => view(row, seeProfit))),
    companies: uniqueCompanyChoices(companies)
      .filter((row) => companyVisibleInDropdown(row.name, trucks.flatMap((truck) => [truck.ownerName || "", truck.truckCompany || "", truck.transporterName || "", truck.ownerOther || ""])))
      .map((row) => row.name),
    price: seeProfit ? price : publicPrice,
    priceActive: epraPriceActive(price),
    cycleStart,
    companyRates: companies.map((row) => row.name).map((name) => {
      const current = currentDiscounts.find((row) => discountNameKey(row.companyName) === discountNameKey(name) && row.reviewStatus === "APPROVED");
      return { companyName: name, discountPerLitre: current?.discountPerLitre || 0 };
    }),
    discounts: admin ? [...latestByCompany.values()].map((row) => ({
      companyName: row.companyName,
      discountPerLitre: row.discountPerLitre,
      approvedBy: row.approvedBy,
      cycleStart: row.cycleStart,
      reviewStatus: row.reviewStatus === "REMOVED" || !(row.discountPerLitre > 0)
        ? "REMOVED"
        : row.cycleStart === cycleStart
          ? row.reviewStatus
          : "NEEDS_REVIEW",
    })) : [],
    discountReviewNeeded: admin && needsReview,
    discountReviewLocked: needsReview,
    trucks: trucks.flatMap((truck) => {
      const status = (truck.status || "").toUpperCase();
      if (status === "INACTIVE" || status === "RETIRED") return [];
      const details = truckFuelDetails(truck);
      return [{
        id: truck.id,
        registration: truck.registration,
        owner: details?.owner || truck.ownerName || "",
        company: details?.company || truck.truckCompany || "",
        active: true,
        ready: Boolean(details),
        allowPending: allowsPendingContainerFuel(truck),
      }];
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

export async function saveEpraPrice(user: Principal, input: { pricePerLitre?: string; buyingPricePerLitre?: string; confirmSame?: boolean }) {
  if (!canManageFuelRecords(user)) throw Object.assign(new Error("Only Admin can update the EPRA pump price."), { status: 403 });
  const current = await latestEpraPrice();
  const price = input.confirmSame ? current?.pricePerLitre : Number(input.pricePerLitre);
  if (!price || !Number.isFinite(price) || price <= 0) throw Object.assign(new Error("Enter the EPRA price per litre."), { status: 400 });
  let buying: number | null;
  if (!isSuperAdmin(user)) {
    buying = current?.buyingPricePerLitre ?? null;
  } else {
    const buyingRaw = input.buyingPricePerLitre == null || input.buyingPricePerLitre === "" ? current?.buyingPricePerLitre : Number(input.buyingPricePerLitre);
    buying = buyingRaw == null || buyingRaw === undefined ? null : Number(buyingRaw);
    if (buying != null && (!Number.isFinite(buying) || buying <= 0)) throw Object.assign(new Error("Enter a buying price greater than zero, or leave it blank."), { status: 400 });
  }
  const cycleStart = epraCycleStart();
  const newCycle = !current || current.cycleStart !== cycleStart;
  await prisma.epraFuelPrice.create({
    data: { pricePerLitre: price, buyingPricePerLitre: buying, cycleStart, confirmedAt: new Date(), updatedById: user.id, updatedByName: user.name },
  });
  if (newCycle) {
    await prisma.fuelCompanyDiscount.updateMany({
      where: { cycleStart: { not: cycleStart }, reviewStatus: "APPROVED" },
      data: { reviewStatus: "NEEDS_REVIEW" },
    });
  }
  const discounts = await prisma.fuelCompanyDiscount.findMany({ orderBy: { approvedAt: "desc" } });
  return { pricePerLitre: price, cycleStart, discountReviewNeeded: discountReviewLocksFuel(discounts, cycleStart) };
}

async function assertCanIssueNewFuel(now = new Date()) {
  const price = await latestEpraPrice();
  if (!epraPriceActive(price, now)) throw Object.assign(new Error(EPRA_PRICE_EXPIRED), { status: 400 });
  const cycleStart = epraCycleStart();
  const discounts = await prisma.fuelCompanyDiscount.findMany({ orderBy: { approvedAt: "desc" } });
  if (discountReviewLocksFuel(discounts, cycleStart)) throw Object.assign(new Error(DISCOUNT_REVIEW_LOCK), { status: 400 });
  return price!;
}

export async function approveCompanyDiscount(user: Principal, input: { companyName?: string; discountPerLitre?: string; approvedBy?: string }) {
  if (!canManageFuelRecords(user)) throw Object.assign(new Error("Only Admin can approve company fuel discounts."), { status: 403 });
  const companyName = canonicalOwnerCompanyName(input.companyName || "");
  const approvedBy = String(input.approvedBy || "").trim();
  const discount = Number(input.discountPerLitre);
  if (!companyName) throw Object.assign(new Error("Choose the truck company."), { status: 400 });
  if (!approvedBy) throw Object.assign(new Error("Approver Name is required."), { status: 400 });
  if (!Number.isInteger(discount) || discount < 0 || discount > 6) throw Object.assign(new Error("Discount must be 0, 1, 2, 3, 4, 5, or 6 KES per litre."), { status: 400 });
  const companies = await prisma.fuelCompany.findMany({ select: { id: true, name: true } });
  const company = companies.find((row) => discountNameKey(row.name) === discountNameKey(companyName));
  if (!company) throw Object.assign(new Error("Choose a truck company from the list."), { status: 400 });
  const price = await latestEpraPrice();
  if (!price || !epraPriceActive(price)) throw Object.assign(new Error(EPRA_PRICE_EXPIRED), { status: 400 });
  const cycleStart = epraCycleStart();
  const saved = await prisma.fuelCompanyDiscount.create({
    data: {
      companyId: company.id,
      companyName: storeOwnerName(company.name) === company.name ? company.name : companyName,
      discountPerLitre: discount,
      approvedBy,
      approvedAt: new Date(),
      cycleStart,
      reviewStatus: discount > 0 ? "APPROVED" : "REMOVED",
    },
  });
  await repriceCurrentCycle(companyName, price.pricePerLitre, discount, price.buyingPricePerLitre ?? null, cycleStart);
  return saved;
}

async function repriceCurrentCycle(companyName: string, basePrice: number, discount: number, buyingPrice: number | null, cycleStart: string) {
  const rows = (await prisma.fuelRecord.findMany()).filter((row) => discountNameKey(row.truckCompany) === discountNameKey(companyName));
  const touched = new Set<string>();
  for (const row of rows) {
    const additionalLitres = num(row.additionalLitres);
    const additionalDate = row.additionalIssuedAt ? nairobiToday(new Date(row.additionalIssuedAt)) : "";
    const initialInCycle = fuelingInCycle(row.fuelingDate, cycleStart);
    const additionalInCycle = additionalLitres > 0 && additionalDate ? fuelingInCycle(additionalDate, cycleStart) : false;
    if (!initialInCycle && !additionalInCycle) continue;
    const base = num(row.basePumpPricePerLitre || basePrice);
    const pricePerLitre = discountedPumpPrice(base, discount);
    const initialLitres = row.initialLitres == null ? Math.round((num(row.litres) - additionalLitres) * 100) / 100 : num(row.initialLitres);
    const initialCost = initialInCycle ? fuelTotal(initialLitres, pricePerLitre) : Math.round((num(row.totalCost) - num(row.additionalTotalCost)) * 100) / 100;
    const additionalPrice = additionalInCycle ? pricePerLitre : num(row.additionalPricePerLitre);
    const additionalCost = additionalLitres > 0 ? (additionalInCycle ? fuelTotal(additionalLitres, additionalPrice) : num(row.additionalTotalCost)) : 0;
    await prisma.fuelRecord.update({
      where: { id: row.id },
      data: {
        basePumpPricePerLitre: initialInCycle ? base : row.basePumpPricePerLitre,
        discountPerLitre: initialInCycle ? discount : row.discountPerLitre,
        pricePerLitre: initialInCycle ? pricePerLitre : row.pricePerLitre,
        buyingPricePerLitre: row.buyingPricePerLitre ?? buyingPrice,
        additionalPricePerLitre: additionalLitres > 0 ? additionalPrice : row.additionalPricePerLitre,
        additionalTotalCost: additionalCost,
        totalCost: Math.round((initialCost + additionalCost) * 100) / 100,
      },
    });
    touched.add(row.containerKey);
  }
  await syncTripPumpFuel([...touched]);
}

async function syncTripPumpFuel(containerKeys: string[]) {
  if (!containerKeys.length) return;
  const trips = await prisma.trip.findMany({
    where: { fuelPaid: true, container: { number: { not: "" } }, ...ACTIVE_TRIP },
    include: { container: true, payments: true },
  });
  for (const trip of trips) {
    if (trip.payments.length) continue;
    const key = fuelContainerKey(trip.container?.number || "");
    if (!containerKeys.includes(key)) continue;
    const pump = await pumpFuelForContainer(trip.container?.number || "");
    if (!pump) continue;
    const fuel = fuelTotal(pump.litres, pump.pricePerLitre);
    await prisma.trip.update({
      where: { id: trip.id },
      data: {
        fuelLitres: pump.litres,
        fuelPrice: pump.pricePerLitre,
        fuelTotal: fuel,
        netOwed: Math.max(0, Math.round((num(trip.baseRate) + num(trip.extraTransport) - fuel - num(trip.driverMileageAmount)) * 100) / 100),
      },
    });
  }
}

export async function addFuelCompany(user: Principal, name: string, confirmSimilar = false) {
  if (!canManageFuelRecords(user)) throw Object.assign(new Error("Only Admin can manage truck companies."), { status: 403 });
  const clean = canonicalOwnerCompanyName(name);
  if (!clean) throw Object.assign(new Error("Enter the truck company name."), { status: 400 });
  const { twoNameIssue } = await import("@/lib/truck-registry");
  const namesIssue = twoNameIssue(clean, { allowBuiltIn: true, required: true });
  if (namesIssue) throw Object.assign(new Error(namesIssue), { status: 400 });
  const { guardSimilarOwnerNames } = await import("@/server/similar-owner-name");
  try {
    await guardSimilarOwnerNames(user, [clean], confirmSimilar);
  } catch (error) {
    const message = error instanceof Error ? error.message : "A similar name already exists.";
    throw Object.assign(new Error(message), { status: 400 });
  }
  return rememberFuelCompany(clean);
}

function likeContains(value: string): string {
  return `%${value.replace(/\\/g, "\\\\").replace(/%/g, "\\%").replace(/_/g, "\\_")}%`;
}

function rowsInIdOrder<T extends { id: string }>(ids: string[], rows: T[]): T[] {
  const byId = new Map(rows.map((row) => [row.id, row]));
  return ids.map((id) => byId.get(id)).filter((row): row is T => Boolean(row));
}

async function containerIdsByCompact(key: string, mode: "exact" | "contains"): Promise<string[]> {
  if (mode === "exact") {
    const rows = await prisma.$queryRaw<{ id: string }[]>`
      SELECT id FROM "Container"
      WHERE regexp_replace(upper(number), '[\\s-]+', '', 'g') = ${key}
      ORDER BY number ASC
      LIMIT 1
    `;
    return rows.map((row) => row.id);
  }
  const like = likeContains(key);
  const rows = await prisma.$queryRaw<{ id: string }[]>`
    SELECT id FROM "Container"
    WHERE regexp_replace(upper(number), '[\\s-]+', '', 'g') LIKE ${like} ESCAPE '\\'
    ORDER BY number ASC
    LIMIT 8
  `;
  return rows.map((row) => row.id);
}

async function looseBlIdsByCompact(key: string, mode: "exact" | "contains"): Promise<string[]> {
  if (mode === "exact") {
    const rows = await prisma.$queryRaw<{ id: string }[]>`
      SELECT id FROM "BillOfLading"
      WHERE "cargoType" = 'LOOSE'
        AND regexp_replace(upper("blNumber"), '\\s+', '', 'g') = ${key}
      ORDER BY "blNumber" ASC
      LIMIT 1
    `;
    return rows.map((row) => row.id);
  }
  const like = likeContains(key);
  const rows = await prisma.$queryRaw<{ id: string }[]>`
    SELECT id FROM "BillOfLading"
    WHERE "cargoType" = 'LOOSE'
      AND regexp_replace(upper("blNumber"), '\\s+', '', 'g') LIKE ${like} ESCAPE '\\'
    ORDER BY "blNumber" ASC
    LIMIT 8
  `;
  return rows.map((row) => row.id);
}

async function linkedContainer(containerNumber: string) {
  const key = fuelContainerKey(containerNumber);
  if (!key) return null;
  const ids = await containerIdsByCompact(key, "exact");
  if (!ids.length) return null;
  const rows = await prisma.container.findMany({
    where: { id: { in: ids } },
    include: { bl: { include: { consignee: true } } },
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
  const found = Boolean(container);
  return {
    found,
    blNumber: container?.bl.blNumber || "",
    consignee: container?.bl.consignee?.name || "",
    missing: containerNumber.trim() && !found ? CONTAINER_NOT_IN_RECORDS : "",
    warning: priorFuelWarning(prior.map((row) => ({ fuelingDate: row.fuelingDate, litres: num(row.litres), truckNumber: row.truckNumber }))),
    truckOwner: (truck ? truckFuelDetails(truck)?.owner : "") || lastTruck?.truckOwner || truck?.ownerName || "",
    truckCompany: (truck ? truckFuelDetails(truck)?.company : "") || lastTruck?.truckCompany || truck?.truckCompany || "",
  };
}

function adminFuelOverride(user: Principal, fields: Record<string, string>) {
  return canManageFuelRecords(user) && (fields.adminOverride === "1" || fields.adminOverride === "true");
}

async function assertFuelErpRecord(cargoType: "CONTAINERIZED" | "LOOSE", fields: Record<string, string>, adminOverride: boolean) {
  if (cargoType === "LOOSE") {
    const linked = await looseFuelLink(fields.blNumber);
    if (!linked && !adminOverride) throw Object.assign(new Error(BL_NOT_IN_RECORDS), { status: 400 });
    return linked;
  }
  const linked = await linkedContainer(fields.containerNumber);
  if (!linked && !adminOverride) throw Object.assign(new Error(CONTAINER_NOT_IN_RECORDS), { status: 400 });
  return linked;
}

export async function createFuelRecord(user: Principal, fields: Record<string, string>, now = new Date()) {
  if (!canCreateFuelRecord(user)) throw Object.assign(new Error("You cannot record fuel."), { status: 403 });
  const price = await assertCanIssueNewFuel(now);
  const { truck: registered, details } = await fuelTruck(fields);
  const givenBy = canManageFuelRecords(user) ? (fields.givenBy || user.name) : user.name;
  const discountPerLitre = await approvedDiscount(details.company, price!.cycleStart);
  const basePumpPricePerLitre = price!.pricePerLitre;
  const pricePerLitre = discountedPumpPrice(basePumpPricePerLitre, discountPerLitre);
  const snapshot = { ...fields, truckNumber: registered.registration, truckOwner: details.owner, truckCompany: details.company, givenBy, pricePerLitre };
  const problem = validateFuelRecord(snapshot);
  if (problem) throw Object.assign(new Error(problem), { status: 400 });
  const litres = Number(fields.litres);
  const cargoType = fuelCargoType(fields.cargoType);
  const fuelingDate = fields.fuelingDate || nairobiToday(now);
  const adminOverride = adminFuelOverride(user, fields);
  const pending = fields.containerPending === "1" || fields.containerPending === "true";
  await assertTruckNotPending(registered.id, registered.registration);
  if (pending && !allowsPendingContainerFuel(registered)) throw Object.assign(new Error(PENDING_CONTAINER_ONLY), { status: 400 });
  if (pending) {
    const row = await prisma.fuelRecord.create({
      data: {
        truckId: registered.id,
        fuelingDate,
        truckNumber: registered.registration,
        truckOwner: details.owner,
        truckCompany: details.company,
        cargoType: "CONTAINERIZED",
        loadNote: "",
        containerNumber: "",
        containerKey: "",
        blNumber: "",
        consignee: "",
        containerPending: true,
        litres,
        basePumpPricePerLitre,
        discountPerLitre,
        pricePerLitre,
        buyingPricePerLitre: price!.buyingPricePerLitre ?? null,
        totalCost: fuelTotal(litres, pricePerLitre),
        givenBy: givenBy.trim(),
        approvedBy: fields.approvedBy.trim(),
        createdById: user.id,
        createdByName: user.name,
      },
    });
    return view(row, canSeeFuelProfit(user));
  }
  const erpLink = await assertFuelErpRecord(cargoType, fields, adminOverride);
  const loose = cargoType === "LOOSE" ? erpLink as { blNumber: string; consignee: string } | null : null;
  if (cargoType === "LOOSE") {
    const prior = await looseFuelOnDate(registered.registration, fields.blNumber, fuelingDate);
    if (prior.length && !adminOverride) throw Object.assign(new Error(LOOSE_ALREADY_FUELED), { status: 400 });
  } else {
    const containerKey = fuelContainerKey(fields.containerNumber);
    const prior = containerKey ? await prisma.fuelRecord.findMany({ where: { containerKey, containerPending: false }, take: 1 }) : [];
    if (prior.length && !adminOverride) throw Object.assign(new Error(CONTAINER_ALREADY_FUELED), { status: 400 });
  }
  const linked = cargoType === "LOOSE" ? null : erpLink as Awaited<ReturnType<typeof linkedContainer>>;
  const row = await prisma.fuelRecord.create({
    data: {
      truckId: registered.id,
      fuelingDate,
      truckNumber: registered.registration,
      truckOwner: details.owner,
      truckCompany: details.company,
      cargoType,
      loadNote: cargoType === "LOOSE" ? (fields.loadNote || "").trim().slice(0, 80) : "",
      containerNumber: cargoType === "LOOSE" ? "" : fields.containerNumber.trim().toUpperCase(),
      containerKey: cargoType === "LOOSE" ? "" : fuelContainerKey(fields.containerNumber),
      blNumber: cargoType === "LOOSE" ? (loose?.blNumber || fields.blNumber.trim().toUpperCase()) : (linked?.bl.blNumber || ""),
      consignee: cargoType === "LOOSE" ? (loose?.consignee || "") : (linked?.bl.consignee?.name || ""),
      litres,
      basePumpPricePerLitre,
      discountPerLitre,
      pricePerLitre,
      buyingPricePerLitre: price!.buyingPricePerLitre ?? null,
      totalCost: fuelTotal(litres, pricePerLitre),
      givenBy: givenBy.trim(),
      approvedBy: fields.approvedBy.trim(),
      createdById: user.id,
      createdByName: user.name,
    },
  });
  return view(row, canSeeFuelProfit(user));
}

export async function updateFuelRecord(user: Principal, id: string, fields: Record<string, string>) {
  if (!canManageFuelRecords(user)) throw Object.assign(new Error("Only Admin can edit a fuel record."), { status: 403 });
  const existing = await prisma.fuelRecord.findUnique({ where: { id } });
  if (!existing) throw Object.assign(new Error("Fuel record not found."), { status: 404 });
  if (existing.containerPending) throw Object.assign(new Error("Confirm the container/BL in Fuel Records before editing this pending fuel record."), { status: 400 });
  const pricePerLitre = Number(existing.pricePerLitre);
  const { truck: registered, details } = await fuelTruck({ ...fields, truckId: fields.truckId || fields.registeredTruckId || existing.truckId || "" });
  const problem = validateFuelRecord({ ...fields, truckNumber: registered.registration, truckOwner: details.owner, truckCompany: details.company, pricePerLitre, givenBy: fields.givenBy || existing.givenBy });
  if (problem) throw Object.assign(new Error(problem), { status: 400 });
  const litres = Number(fields.litres);
  const cargoType = fuelCargoType(fields.cargoType || existing.cargoType);
  const erpLink = await assertFuelErpRecord(cargoType, fields, adminFuelOverride(user, fields));
  const loose = cargoType === "LOOSE" ? erpLink as { blNumber: string; consignee: string } | null : null;
  const linked = cargoType === "LOOSE" ? null : erpLink as Awaited<ReturnType<typeof linkedContainer>>;
  const row = await prisma.fuelRecord.update({
    where: { id },
    data: {
      truckId: registered.id,
      fuelingDate: fields.fuelingDate,
      truckNumber: registered.registration,
      truckOwner: details.owner,
      truckCompany: details.company,
      cargoType,
      loadNote: cargoType === "LOOSE" ? (fields.loadNote || "").trim().slice(0, 80) : "",
      containerNumber: cargoType === "LOOSE" ? "" : fields.containerNumber.trim().toUpperCase(),
      containerKey: cargoType === "LOOSE" ? "" : fuelContainerKey(fields.containerNumber),
      blNumber: cargoType === "LOOSE" ? (loose?.blNumber || fields.blNumber.trim().toUpperCase()) : (linked?.bl.blNumber || ""),
      consignee: cargoType === "LOOSE" ? (loose?.consignee || "") : (linked?.bl.consignee?.name || ""),
      litres,
      pricePerLitre,
      totalCost: fuelTotal(litres, pricePerLitre),
      givenBy: (fields.givenBy || existing.givenBy).trim(),
      approvedBy: fields.approvedBy.trim(),
      updatedByName: user.name,
    },
  });
  return view(row, canSeeFuelProfit(user));
}

async function assertTruckNotPending(truckId: string, plate: string) {
  const rows = await prisma.fuelRecord.findMany({
    where: { containerPending: true },
    select: { truckId: true, truckNumber: true, fuelingDate: true, litres: true, containerPending: true },
    orderBy: { fuelingDate: "asc" },
  });
  const open = rows.find((row) => row.containerPending === true && (row.truckId === truckId || (row.truckNumber && truckPlateKey(row.truckNumber) === truckPlateKey(plate))));
  if (open) throw Object.assign(new Error(pendingTruckLockMessage(plate, open.fuelingDate, num(open.litres))), { status: 400 });
}

export async function confirmPendingFuel(user: Principal, id: string, fields: Record<string, string>) {
  if (!canCreateFuelRecord(user)) throw Object.assign(new Error("You cannot confirm a fuel record."), { status: 403 });
  const existing = await prisma.fuelRecord.findUnique({ where: { id } });
  if (!existing) throw Object.assign(new Error("Fuel record not found."), { status: 404 });
  if (!existing.containerPending) throw Object.assign(new Error("This fuel record is already confirmed."), { status: 400 });
  const cargoType = fuelCargoType(fields.cargoType);
  if (cargoType === "LOOSE" && !String(fields.blNumber || "").trim()) throw Object.assign(new Error("BL Number is required."), { status: 400 });
  if (cargoType !== "LOOSE" && !String(fields.containerNumber || "").trim()) throw Object.assign(new Error("Container Number is required."), { status: 400 });
  const adminOverride = adminFuelOverride(user, fields);
  const erpLink = await assertFuelErpRecord(cargoType, fields, adminOverride);
  if (cargoType === "LOOSE") {
    const prior = await looseFuelOnDate(existing.truckNumber, fields.blNumber, existing.fuelingDate, existing.id);
    if (prior.length && !adminOverride) throw Object.assign(new Error(LOOSE_ALREADY_FUELED), { status: 400 });
  } else {
    const containerKey = fuelContainerKey(fields.containerNumber);
    const prior = containerKey ? await prisma.fuelRecord.findMany({ where: { containerKey, containerPending: false }, take: 1 }) : [];
    if (prior.length && !adminOverride) throw Object.assign(new Error(CONTAINER_ALREADY_FUELED), { status: 400 });
  }
  const additionalLitres = parseAdditionalLitres(fields.additionalLitres);
  if (additionalLitres == null) throw Object.assign(new Error("Enter Additional Fuel (Litres) as 0 or a positive number."), { status: 400 });
  const additionalApprovedBy = String(fields.additionalApprovedBy || fields.approvedBy || "").trim();
  if (additionalLitres > 0 && !additionalApprovedBy) throw Object.assign(new Error("Approved By is required when additional fuel is added."), { status: 400 });
  let additionalPricePerLitre: number | null = null;
  let additionalTotalCost = 0;
  if (additionalLitres > 0) {
    const price = await assertCanIssueNewFuel();
    const discountPerLitre = await approvedDiscount(existing.truckCompany, price.cycleStart);
    additionalPricePerLitre = discountedPumpPrice(price.pricePerLitre, discountPerLitre);
    additionalTotalCost = fuelTotal(additionalLitres, additionalPricePerLitre);
  }
  const initialLitres = num(existing.litres);
  const initialCost = num(existing.totalCost);
  const loose = cargoType === "LOOSE" ? erpLink as { blNumber: string; consignee: string } | null : null;
  const linked = cargoType === "LOOSE" ? null : erpLink as Awaited<ReturnType<typeof linkedContainer>>;
  const row = await prisma.fuelRecord.update({
    where: { id },
    data: {
      cargoType,
      loadNote: cargoType === "LOOSE" ? (fields.loadNote || "").trim().slice(0, 80) : "",
      containerNumber: cargoType === "LOOSE" ? "" : fields.containerNumber.trim().toUpperCase(),
      containerKey: cargoType === "LOOSE" ? "" : fuelContainerKey(fields.containerNumber),
      blNumber: cargoType === "LOOSE" ? (loose?.blNumber || fields.blNumber.trim().toUpperCase()) : (linked?.bl.blNumber || ""),
      consignee: cargoType === "LOOSE" ? (loose?.consignee || "") : (linked?.bl.consignee?.name || ""),
      containerPending: false,
      initialLitres,
      additionalLitres,
      additionalPricePerLitre,
      additionalTotalCost,
      additionalGivenByName: additionalLitres > 0 ? user.name : "",
      additionalApprovedBy: additionalLitres > 0 ? additionalApprovedBy : "",
      additionalIssuedAt: additionalLitres > 0 ? new Date() : null,
      litres: Math.round((initialLitres + additionalLitres) * 100) / 100,
      totalCost: Math.round((initialCost + additionalTotalCost) * 100) / 100,
      updatedByName: user.name,
    },
  });
  if (cargoType !== "LOOSE") await syncTripPumpFuel([fuelContainerKey(fields.containerNumber)]);
  return view(row, canSeeFuelProfit(user));
}

export async function deleteFuelRecord(user: Principal, id: string) {
  if (!canManageFuelRecords(user)) throw Object.assign(new Error("Only Admin can delete a fuel record."), { status: 403 });
  await prisma.fuelRecord.delete({ where: { id } });
}

export async function pumpFuelForContainer(containerNumber: string): Promise<PumpFuelSummary | null> {
  const key = fuelContainerKey(containerNumber);
  if (!key) return null;
  const rows = await prisma.fuelRecord.findMany({ where: { containerKey: key, cargoType: "CONTAINERIZED", containerPending: false }, orderBy: { fuelingDate: "asc" } });
  return pumpFuelSummary(rows.map((row) => ({
    litres: num(row.litres),
    pricePerLitre: num(row.pricePerLitre),
    totalCost: num(row.totalCost),
    truckNumber: row.truckNumber,
    fuelingDate: row.fuelingDate,
  })));
}

export async function pumpFuelMap(): Promise<Record<string, PumpFuelSummary>> {
  const rows = await prisma.fuelRecord.findMany({ where: { cargoType: "CONTAINERIZED", containerPending: false }, orderBy: { fuelingDate: "asc" } });
  const grouped = new Map<string, typeof rows>();
  for (const row of rows) {
    if (!row.containerKey) continue;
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
  const seeProfit = canSeeFuelProfit(user);
  const rows = await prisma.fuelRecord.findMany({ orderBy: { fuelingDate: "asc" } });
  return fuelAnalyticsForViewer(fuelConsumptionAnalytics(rows.map((row) => view(row, seeProfit)), key), seeProfit);
}

export async function fuelDailyReport(user: Principal, from: string, to: string) {
  if (!canManageFuelRecords(user)) throw Object.assign(new Error("Only Admin can view daily fuel totals."), { status: 403 });
  const seeProfit = canSeeFuelProfit(user);
  const rows = await prisma.fuelRecord.findMany({ orderBy: { fuelingDate: "asc" } });
  return fuelDailyTotalsForViewer(fuelDailyTotals(rows.map((row) => view(row, seeProfit)), from, to, seeProfit), seeProfit);
}

async function looseFuelLink(blNumber: string) {
  const key = looseBlKey(blNumber);
  if (!key) return null;
  const ids = await looseBlIdsByCompact(key, "exact");
  if (!ids.length) return null;
  const rows = await prisma.billOfLading.findMany({
    where: { id: { in: ids }, cargoType: "LOOSE" },
    include: { consignee: true },
  });
  const match = rows.find((row) => looseBlKey(row.blNumber) === key);
  return match ? { blNumber: match.blNumber, consignee: match.consignee?.name || "" } : null;
}

async function looseFuelOnDate(truckNumber: string, blNumber: string, fuelingDate: string, ignoreId?: string) {
  const rows = await prisma.fuelRecord.findMany({
    where: { cargoType: "LOOSE", fuelingDate, containerPending: false },
    select: { id: true, truckNumber: true, blNumber: true },
  });
  return rows.filter((row) => row.id !== ignoreId && truckPlateKey(row.truckNumber) === truckPlateKey(truckNumber) && looseBlKey(row.blNumber) === looseBlKey(blNumber));
}

export async function suggestLooseBls(query: string) {
  const needle = looseBlKey(query);
  if (needle.length < 2) return [];
  const ids = await looseBlIdsByCompact(needle, "contains");
  if (!ids.length) return [];
  const rows = rowsInIdOrder(ids, await prisma.billOfLading.findMany({
    where: { id: { in: ids }, cargoType: "LOOSE" },
    include: { consignee: true },
  }));
  return rows
    .filter((row) => looseBlKey(row.blNumber).includes(needle))
    .slice(0, 8)
    .map((row) => ({ blNumber: row.blNumber, consignee: row.consignee?.name || "" }));
}

export async function lookupLooseFuel(input: { blNumber: string; truckNumber: string; fuelingDate: string }) {
  const linked = await looseFuelLink(input.blNumber);
  const prior = input.truckNumber && input.blNumber && input.fuelingDate
    ? await looseFuelOnDate(input.truckNumber, input.blNumber, input.fuelingDate)
    : [];
  return {
    found: Boolean(linked),
    blNumber: linked?.blNumber || "",
    consignee: linked?.consignee || "",
    missing: input.blNumber.trim() && !linked ? BL_NOT_IN_RECORDS : "",
    warning: prior.length ? LOOSE_ALREADY_FUELED : "",
  };
}

export async function pumpFuelForLoose(truckNumber: string, blNumber: string): Promise<PumpFuelSummary | null> {
  const plate = truckPlateKey(truckNumber);
  const bl = looseBlKey(blNumber);
  if (!plate || !bl) return null;
  const rows = await prisma.fuelRecord.findMany({ where: { cargoType: "LOOSE", containerPending: false }, orderBy: { fuelingDate: "asc" } });
  const matched = rows.filter((row) => truckPlateKey(row.truckNumber) === plate && looseBlKey(row.blNumber) === bl);
  return pumpFuelSummary(matched.map((row) => ({
    litres: num(row.litres),
    pricePerLitre: num(row.pricePerLitre),
    totalCost: num(row.totalCost),
    truckNumber: row.truckNumber,
    fuelingDate: row.fuelingDate,
  })));
}

export async function suggestFuelContainers(query: string) {
  const needle = fuelContainerKey(query);
  if (needle.length < 2) return [];
  const ids = await containerIdsByCompact(needle, "contains");
  if (!ids.length) return [];
  const rows = rowsInIdOrder(ids, await prisma.container.findMany({
    where: { id: { in: ids } },
    include: { bl: { include: { consignee: true } } },
  }));
  return rows
    .filter((row) => fuelContainerKey(row.number).includes(needle))
    .slice(0, 8)
    .map((row) => ({
      number: fuelContainerKey(row.number),
      blNumber: row.bl.blNumber,
      consignee: row.bl.consignee?.name || "",
    }));
}

export async function fuelPaidMap() {
  const rows = await prisma.fuelRecord.findMany({ where: { containerPending: false }, select: { containerKey: true, litres: true } });
  const totals: Record<string, number> = {};
  for (const row of rows) {
    if (!row.containerKey) continue;
    totals[row.containerKey] = Math.round(((totals[row.containerKey] || 0) + num(row.litres)) * 100) / 100;
  }
  return totals;
}

export function assertFuelViewer(user: Principal | null) {
  if (!user || !canSeeFuelRecords(user)) throw Object.assign(new Error("Fuel Records is not on your account."), { status: 403 });
}
