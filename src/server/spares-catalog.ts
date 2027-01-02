import { writeAudit } from "@/lib/audit";
import { isSuperAdmin } from "@/lib/account-guards";
import {
  canProposeSparePrice,
  canReceiveSpares,
  canSeeSpareCost,
  canSeeSpares,
  isAdmin,
  type Principal,
} from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { normalizeSparePlate } from "@/lib/spares";
import {
  SPARE_CATEGORY_SEED,
  SPARE_PART_TYPE_SEED,
  isSpareFits,
  nextSpareFitsCode,
  spareCategoryPrefixFromList,
  spareDisplayName,
  spareExactDisplayName,
  spareNamesSimilar,
  spareOemOverlap,
  sparePartMatchesQuery,
  sparePartSearchRank,
  sparePartTypeAliases,
  splitSpareList,
  type SpareSearchPart,
} from "@/lib/spares-catalog";
import { OfficeError } from "@/server/office-store";
import { ensureSparesStore } from "@/server/spares";

export async function ensureSpareCatalog() {
  const count = await prisma.spareCategory.count();
  if (count > 0) return;
  for (const category of SPARE_CATEGORY_SEED) {
    await prisma.spareCategory.create({
      data: { id: category.id, name: category.name, prefix: category.prefix, defaultFits: category.defaultFits },
    });
    for (const partType of SPARE_PART_TYPE_SEED[category.prefix] || []) {
      await prisma.sparePartType.create({
        data: {
          categoryId: category.id,
          name: partType.name,
          aliases: partType.aliases || [],
        },
      });
    }
  }
}

export async function listSpareCatalog(user?: Principal) {
  if (user && !canSeeSpares(user)) throw new OfficeError("AYG AUTO SPARES is not on your account", 403);
  await ensureSpareCatalog();
  const categories = await prisma.spareCategory.findMany({
    where: { active: true },
    include: { partTypes: { where: { active: true }, orderBy: { name: "asc" } } },
    orderBy: { name: "asc" },
  });
  return categories.map((category) => ({
    id: category.id,
    name: category.name,
    prefix: category.prefix,
    defaultFits: category.defaultFits,
    active: category.active,
    partTypes: category.partTypes.map((item) => ({ id: item.id, name: item.name, aliases: item.aliases })),
  }));
}

export async function listAllSpareCategories(user: Principal) {
  if (!isAdmin(user) && !isSuperAdmin(user)) throw new OfficeError("Only an admin can edit spare categories", 403);
  await ensureSpareCatalog();
  return prisma.spareCategory.findMany({
    include: { partTypes: { orderBy: { name: "asc" } } },
    orderBy: { prefix: "asc" },
  });
}

export async function saveSpareCategory(user: Principal, input: { id?: string; name: string; prefix: string; defaultFits: string; active?: string }) {
  if (!isAdmin(user) && !isSuperAdmin(user)) throw new OfficeError("Only an admin can edit spare categories", 403);
  const name = input.name.trim();
  const prefix = input.prefix.trim().toUpperCase();
  if (!name) throw new OfficeError("Enter the category name");
  if (!/^[A-Z]{3}$/.test(prefix)) throw new OfficeError("Use a 3-letter category prefix");
  const defaultFits = isSpareFits(input.defaultFits) ? input.defaultFits : "BOTH";
  const active = input.active !== "0" && input.active !== "no";
  if (input.id) {
    const saved = await prisma.spareCategory.update({
      where: { id: input.id },
      data: { name, prefix, defaultFits, active },
    });
    await writeAudit({ userId: user.id, action: "UPDATE", entity: "SpareCategory", entityId: saved.id, summary: `Updated spare category ${saved.prefix} ${saved.name}` });
    return saved;
  }
  const saved = await prisma.spareCategory.create({ data: { name, prefix, defaultFits, active } });
  await writeAudit({ userId: user.id, action: "CREATE", entity: "SpareCategory", entityId: saved.id, summary: `Added spare category ${saved.prefix} ${saved.name}` });
  return saved;
}

export async function addSparePartType(user: Principal, categoryId: string, name: string) {
  if (!canProposeSparePrice(user)) throw new OfficeError("Only a Spares manager or admin can add a part type", 403);
  const clean = name.trim();
  if (!clean) throw new OfficeError("Enter the part type");
  await ensureSpareCatalog();
  const category = await prisma.spareCategory.findUnique({ where: { id: categoryId } });
  if (!category) throw new OfficeError("Choose a category");
  const existing = await prisma.sparePartType.findUnique({ where: { categoryId_name: { categoryId, name: clean } } });
  if (existing) return existing;
  const saved = await prisma.sparePartType.create({ data: { categoryId, name: clean } });
  await writeAudit({ userId: user.id, action: "CREATE", entity: "SparePartType", entityId: saved.id, summary: `Added part type ${clean} under ${category.prefix}` });
  return saved;
}

async function loadSearchParts(): Promise<SpareSearchPart[]> {
  const store = await ensureSparesStore();
  const parts = await prisma.sparePart.findMany({
    where: { active: true, deletedAt: null },
    include: { stock: { where: { storeId: store.id } } },
    orderBy: { code: "asc" },
  });
  const types = await prisma.sparePartType.findMany({ where: { active: true } });
  return parts.map((part) => {
    const type = types.find((item) => item.name.toLowerCase() === part.partType.toLowerCase());
    return {
      id: part.id,
      code: part.code,
      name: part.name,
      category: part.category,
      partType: part.partType,
      fits: part.fits,
      brand: part.brand,
      shelfLocation: part.shelfLocation,
      oemNumbers: part.oemNumbers,
      aliases: [...part.aliases, ...(type?.aliases || [])],
      compatibleModels: part.compatibleModels,
      makeModel: part.makeModel,
      qty: part.stock[0]?.qty ?? 0,
      sellPriceKes: part.sellPriceKes,
      hasApprovedPrice: part.sellPriceKes > 0,
      unit: part.unit,
      costKes: part.costKes,
    } as SpareSearchPart & { sellPriceKes: number; unit: string; costKes: number };
  });
}

async function truckMakeModelForQuery(query: string): Promise<string> {
  const plate = normalizeSparePlate(query);
  if (plate.length < 5) return "";
  const trucks = await prisma.truck.findMany({ select: { registration: true, makeModel: true }, take: 400 });
  const match = trucks.find((truck) => normalizeSparePlate(truck.registration) === plate);
  return match?.makeModel || "";
}

export async function searchSpareParts(user: Principal, query: string) {
  if (!canSeeSpares(user)) throw new OfficeError("AYG AUTO SPARES is not on your account", 403);
  await ensureSpareCatalog();
  const seeCost = canSeeSpareCost(user);
  const parts = await loadSearchParts() as Array<SpareSearchPart & { sellPriceKes: number; unit: string; costKes: number }>;
  const truckMakeModel = await truckMakeModelForQuery(query);
  const matched = parts
    .filter((part) => sparePartMatchesQuery(part, query, truckMakeModel))
    .sort((left, right) => sparePartSearchRank(right, query, truckMakeModel) - sparePartSearchRank(left, query, truckMakeModel) || left.name.localeCompare(right.name));
  const results = matched.map((part) => {
    const similar = part.qty > 0 ? [] : parts.filter((other) => other.id !== part.id && other.qty > 0 && (
      (part.partType && other.partType.toLowerCase() === part.partType.toLowerCase())
      || other.category.toLowerCase() === part.category.toLowerCase()
    )).slice(0, 6).map((other) => ({
      id: other.id,
      code: other.code,
      name: other.name,
      qty: other.qty,
      unit: other.unit,
      sellPriceKes: other.sellPriceKes,
      hasApprovedPrice: other.sellPriceKes > 0,
      shelfLocation: other.shelfLocation,
      fits: other.fits,
    }));
    return {
      id: part.id,
      code: part.code,
      name: part.name,
      partType: part.partType,
      category: part.category,
      qty: part.qty,
      unit: part.unit,
      sellPriceKes: part.sellPriceKes,
      hasApprovedPrice: part.sellPriceKes > 0,
      shelfLocation: part.shelfLocation,
      fits: part.fits,
      inStock: part.qty > 0,
      similar,
      ...(seeCost ? { costKes: part.costKes } : {}),
    };
  });
  return { query, truckMakeModel, results };
}

export async function findSparePartDuplicates(input: { name: string; oemNumbers: string[]; excludeId?: string }) {
  const parts = await prisma.sparePart.findMany({
    where: { deletedAt: null, ...(input.excludeId ? { id: { not: input.excludeId } } : {}) },
    select: { id: true, code: true, name: true, oemNumbers: true },
  });
  return parts.filter((part) => spareExactDisplayName(part.name, input.name) || spareNamesSimilar(part.name, input.name) || spareOemOverlap(part.oemNumbers, input.oemNumbers)).map((part) => ({
    id: part.id,
    code: part.code,
    name: part.name,
    exact: spareExactDisplayName(part.name, input.name),
    reason: spareExactDisplayName(part.name, input.name) ? "Same display name" : spareOemOverlap(part.oemNumbers, input.oemNumbers) ? "Same OEM number" : "Similar display name",
  }));
}

export async function sparePartDetail(user: Principal, id: string) {
  if (!canSeeSpares(user)) throw new OfficeError("AYG AUTO SPARES is not on your account", 403);
  const store = await ensureSparesStore();
  const part = await prisma.sparePart.findUnique({
    where: { id },
    include: { stock: { where: { storeId: store.id } } },
  });
  if (!part || part.deletedAt) throw new OfficeError("Part not found", 404);
  return {
    id: part.id,
    code: part.code,
    name: part.name,
    partType: part.partType,
    fits: part.fits,
    shelfLocation: part.shelfLocation,
    aliases: part.aliases,
    qty: part.stock[0]?.qty ?? 0,
    unit: part.unit,
    costKes: part.costKes,
    sellPriceKes: part.sellPriceKes,
  };
}

export async function updateSparePartMoney(user: Principal, input: { partId: string; costKes: string; unit: string }) {
  const { canApproveSparePrice } = await import("@/lib/permissions");
  if (!canApproveSparePrice(user)) throw new OfficeError("Only the Spares manager or an admin can edit buying cost or unit", 403);
  const part = await prisma.sparePart.findUnique({ where: { id: input.partId } });
  if (!part || part.deletedAt) throw new OfficeError("Part not found", 404);
  const costKes = Math.round(Number(String(input.costKes).replace(/,/g, "")));
  const unit = input.unit.trim();
  if (!Number.isFinite(costKes) || costKes < 0) throw new OfficeError("Enter a buying cost of zero or more");
  if (!unit) throw new OfficeError("Enter the unit");
  if (part.sellPriceKes > 0 && costKes >= part.sellPriceKes) throw new OfficeError("Buying cost must stay below the selling price");
  await prisma.sparePart.update({ where: { id: part.id }, data: { costKes, unit } });
  await writeAudit({
    userId: user.id,
    action: "UPDATE",
    entity: "SparePart",
    entityId: part.id,
    summary: `${user.name} changed ${part.code}: cost ${part.costKes} to ${costKes}, unit ${part.unit} to ${unit}`,
    before: { costKes: part.costKes, unit: part.unit },
    after: { costKes, unit },
    moneyRecord: true,
  });
}

export async function sparePartAudit(partId: string) {
  return prisma.auditLog.findMany({
    where: { entity: "SparePart", entityId: partId },
    include: { user: { select: { name: true } } },
    orderBy: { at: "desc" },
    take: 12,
  });
}

export async function addSparePartAlias(user: Principal, partId: string, aliasInput: string) {
  if (!canReceiveSpares(user)) throw new OfficeError("Only a Spares clerk or manager can add an alias", 403);
  const alias = aliasInput.trim();
  if (!alias) throw new OfficeError("Enter the alias");
  const part = await prisma.sparePart.findUnique({ where: { id: partId } });
  if (!part || part.deletedAt) throw new OfficeError("Part not found", 404);
  if (part.aliases.some((item) => item.toLowerCase() === alias.toLowerCase())) return part;
  const saved = await prisma.sparePart.update({
    where: { id: part.id },
    data: { aliases: [...part.aliases, alias] },
  });
  await writeAudit({ userId: user.id, action: "UPDATE", entity: "SparePart", entityId: part.id, summary: `Added alias ${alias} on ${part.code}` });
  return saved;
}

export async function suggestCatalogSpareCode(categoryName: string, fits: string) {
  await ensureSpareCatalog();
  const categories = await prisma.spareCategory.findMany();
  const prefix = spareCategoryPrefixFromList(categoryName, categories);
  const codes = (await prisma.sparePart.findMany({ select: { code: true } })).map((row) => row.code);
  return nextSpareFitsCode(prefix, fits, codes);
}

export async function saveCatalogSparePart(user: Principal, input: {
  category: string;
  fits: string;
  partType: string;
  position?: string;
  makeModel?: string;
  sizeSpec?: string;
  oemNumbers?: string;
  brand?: string;
  compatibleModels?: string;
  aliases?: string;
  shelfLocation?: string;
  unit: string;
  reorderLevel: string;
  barcode?: string;
}) {
  if (!canProposeSparePrice(user)) throw new OfficeError("Only a spares clerk, manager or admin can add a part", 403);
  await ensureSpareCatalog();
  const categories = await prisma.spareCategory.findMany({ where: { active: true } });
  const category = categories.find((item) => item.name === input.category.trim() || item.prefix === input.category.trim().toUpperCase());
  if (!category) throw new OfficeError("Choose a category");
  const fits = isSpareFits(input.fits) ? input.fits : "BOTH";
  const partType = input.partType.trim();
  if (!partType) throw new OfficeError("Choose a part type");
  const name = spareDisplayName({ partType, position: input.position, makeModel: input.makeModel, sizeSpec: input.sizeSpec });
  if (!name) throw new OfficeError("Enter the part type");
  const oemNumbers = splitSpareList(input.oemNumbers || "");
  const aliases = [...new Set([...splitSpareList(input.aliases || ""), ...sparePartTypeAliases(category.prefix, partType)])];
  const duplicates = await findSparePartDuplicates({ name, oemNumbers });
  const exact = duplicates.find((row) => row.exact);
  if (exact) throw new OfficeError(`This part is already saved: ${exact.code} ${exact.name}`);
  const codes = (await prisma.sparePart.findMany({ select: { code: true } })).map((row) => row.code);
  const code = nextSpareFitsCode(category.prefix, fits, codes);
  if (await prisma.sparePart.findUnique({ where: { code } })) throw new OfficeError("That part code is already used");
  const part = await prisma.sparePart.create({
    data: {
      code,
      name,
      category: category.name,
      categoryId: category.id,
      fits,
      partType,
      position: (input.position || "").trim(),
      makeModel: (input.makeModel || "").trim(),
      sizeSpec: (input.sizeSpec || "").trim(),
      oemNumbers,
      brand: (input.brand || "").trim(),
      compatibleModels: splitSpareList(input.compatibleModels || ""),
      aliases,
      shelfLocation: (input.shelfLocation || "").trim(),
      unit: input.unit.trim() || "pcs",
      reorderLevel: Math.max(0, Math.round(Number(input.reorderLevel) || 0)),
      barcode: (input.barcode || "").trim() || null,
    },
  });
  const store = await ensureSparesStore();
  await prisma.spareStock.create({ data: { storeId: store.id, partId: part.id, qty: 0 } });
  await writeAudit({ userId: user.id, action: "CREATE", entity: "SparePart", entityId: part.id, summary: `Added part ${part.code} ${part.name}`, after: { code: part.code, name: part.name, fits: part.fits } });
  return part;
}
