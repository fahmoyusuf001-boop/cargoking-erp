import { isSuperAdmin } from "@/lib/account-guards";

export const MODULES = [
  "CLEARING",
  "PORT",
  "TRANSPORT",
  "GUARANTEES",
  "ACCOUNTS",
  "DOCUMENTS",
  "ADMIN",
  "DELIVERY",
  "EMPTY",
] as const;

export type ModuleKey = (typeof MODULES)[number];
export type AccessLevel = "view" | "edit";

export type ModulePermission = { view: boolean; edit: boolean };

export type Principal = {
  id: string;
  name: string;
  email: string;
  roleKeys: string[];
  permissions: Record<ModuleKey, ModulePermission>;
  updatesEditor?: boolean;
  ownFleetAllocator?: boolean;
  sparesManager?: boolean;
  jobCardClerk?: boolean;
  grants?: string[];
};

export type RolePreset = {
  key: string;
  name: string;
  description: string;
  grants: Partial<Record<ModuleKey, AccessLevel>>;
};

const ALL_EDIT = Object.fromEntries(MODULES.map((m) => [m, "edit"])) as Record<ModuleKey, AccessLevel>;

export const ROLE_PRESETS: RolePreset[] = [
  {
    key: "OWNER",
    name: "Admin",
    description: "Super user. Every module, account approval, role changes and locked months.",
    grants: ALL_EDIT,
  },
  {
    key: "SUPER_ADMIN",
    name: "Super Admin",
    description: "Admin plus the only role that can delete or erase records.",
    grants: ALL_EDIT,
  },
  {
    key: "UPDATES",
    name: "Updates Team",
    description: "Records new files: consignee, client, BL, cargo, ETA and gate in. No money.",
    grants: { CLEARING: "edit" },
  },
  {
    key: "CLEARING_OFFICER",
    name: "Clearing Officer",
    description: "Clearing, release, port clocks and operational documents. No amounts.",
    grants: { CLEARING: "edit", PORT: "edit", DOCUMENTS: "edit" },
  },
  {
    key: "FIELD",
    name: "Field / Release",
    description: "Own allocated files only. Status updates and photos. No amounts, no facilitation.",
    grants: { CLEARING: "edit", PORT: "view", TRANSPORT: "edit", DOCUMENTS: "edit" },
  },
  {
    key: "TRANSPORT",
    name: "Transport",
    description: "Fleet, load plans, trips and empty-drop status. No amounts.",
    grants: { TRANSPORT: "edit", PORT: "view", GUARANTEES: "edit", DOCUMENTS: "edit" },
  },
  {
    key: "TRANSPORT_CLERK",
    name: "Transport Clerk",
    description: "Transport tabs: trucks, trips, monthly trips and alerts.",
    grants: { TRANSPORT: "edit" },
  },
  {
    key: "GUARANTEES",
    name: "Guarantees",
    description: "Empty return, depot, expiry and guarantee letters. Amounts stay with Accounts.",
    grants: { GUARANTEES: "edit", PORT: "view", DOCUMENTS: "edit" },
  },
  {
    key: "ACCOUNTANT",
    name: "Accounts Team",
    description: "Approves payments and writes statements. No other office module.",
    grants: {
      ACCOUNTS: "edit",
      DOCUMENTS: "edit",
      CLEARING: "view",
      PORT: "view",
      TRANSPORT: "view",
      GUARANTEES: "view",
    },
  },
  {
    key: "READ_ONLY",
    name: "Read-only",
    description: "View operational modules only. No money and no edits.",
    grants: {
      CLEARING: "view",
      PORT: "view",
      TRANSPORT: "view",
      GUARANTEES: "view",
      DOCUMENTS: "view",
    },
  },
  {
    key: "DELIVERY",
    name: "Delivery Order",
    description: "Shipping payment, DO status and extra charges on gated-in files.",
    grants: { DELIVERY: "edit" },
  },
  {
    key: "EMPTY",
    name: "Empty Return Team",
    description: "Container return clock, interchange and depot. No money.",
    grants: { EMPTY: "edit" },
  },
  {
    key: "OTHER",
    name: "Other",
    description: "No module until an admin assigns one.",
    grants: {},
  },
  {
    key: "CUSTOMS",
    name: "Customs Desk",
    description: "Duty calculator, loose cargo and customs checks. No other office module.",
    grants: {},
  },
  {
    key: "CLIENT",
    name: "Client",
    description: "Read-only release status for the approved clients and consignees only.",
    grants: {},
  },
  {
    key: "PUMP_ATTENDANT",
    name: "Pump Attendant",
    description: "Fuel Records only. Can view and add fuel records. Cannot edit, delete, or open any other module.",
    grants: {},
  },
  {
    key: "SPARES_CLERK",
    name: "Spares Clerk",
    description: "AYG AUTO SPARES. Receive stock, raise issue or sale requests, and count stock. No cost or margin.",
    grants: {},
  },
  {
    key: "JOB_CARD_CLERK",
    name: "Job card clerk",
    description: "AYG AUTO SPARES job cards. Open cards, capture photos, and collect signatures. Cannot approve parts, close cards, or see cost.",
    grants: {},
  },
];

export function emptyPermissions(): Record<ModuleKey, ModulePermission> {
  return {
    CLEARING: { view: false, edit: false },
    PORT: { view: false, edit: false },
    TRANSPORT: { view: false, edit: false },
    GUARANTEES: { view: false, edit: false },
    ACCOUNTS: { view: false, edit: false },
    DOCUMENTS: { view: false, edit: false },
    ADMIN: { view: false, edit: false },
    DELIVERY: { view: false, edit: false },
    EMPTY: { view: false, edit: false },
  };
}

export function permissionsFor(roleKeys: string[]): Record<ModuleKey, ModulePermission> {
  const out = emptyPermissions();
  for (const key of roleKeys) {
    const preset = ROLE_PRESETS.find((role) => role.key === key);
    if (!preset) continue;
    for (const [moduleKey, level] of Object.entries(preset.grants) as [ModuleKey, AccessLevel][]) {
      out[moduleKey].view = true;
      if (level === "edit") out[moduleKey].edit = true;
    }
  }
  return out;
}

export function makePrincipal(roleKeys: string[], extras: Partial<Principal> = {}): Principal {
  return {
    id: extras.id ?? `user-${roleKeys.join("-").toLowerCase()}`,
    name: extras.name ?? roleKeys.join(" + "),
    email: extras.email ?? `${roleKeys.join(".").toLowerCase()}@demo.cargoking.test`,
    roleKeys,
    permissions: permissionsFor(roleKeys),
    updatesEditor: extras.updatesEditor ?? false,
    ownFleetAllocator: extras.ownFleetAllocator ?? false,
    sparesManager: extras.sparesManager ?? false,
    jobCardClerk: extras.jobCardClerk ?? false,
    grants: extras.grants ?? [],
  };
}

export function can(user: Principal | null | undefined, moduleKey: ModuleKey, level: AccessLevel): boolean {
  if (!user) return false;
  const permission = user.permissions[moduleKey];
  if (!permission) return false;
  return level === "view" ? permission.view : permission.edit;
}

export function canOverrideReady(user: Principal | null | undefined): boolean {
  return !!user?.roleKeys.includes("OWNER");
}

export function isAdmin(user: Principal | null | undefined): boolean {
  return !!user && (user.roleKeys.includes("OWNER") || can(user, "ADMIN", "edit"));
}

export function canOpenUpdates(user: Principal | null | undefined): boolean {
  return can(user, "CLEARING", "edit") || can(user, "CLEARING", "view");
}

/** Admins, the Super Admin, and people an admin has marked as Updates editors. */
export function canEditUpdates(user: Principal | null | undefined): boolean {
  if (!user) return false;
  if (isSuperAdmin(user) || isAdmin(user)) return true;
  return user.updatesEditor === true;
}

/** Dashboard panel and reserve action for Cargoking own-fleet light loads. Admins always see it. */
export function canSeeOwnFleetLoads(user: Principal | null | undefined): boolean {
  if (!user) return false;
  if (isSuperAdmin(user) || isAdmin(user)) return true;
  return user.ownFleetAllocator === true;
}

/** The allocator who reserved a load, or an admin, can release it. */
export function canReleaseOwnFleetReservation(user: Principal | null | undefined, reservedById: string | null | undefined): boolean {
  if (!user || !canSeeOwnFleetLoads(user)) return false;
  if (isSuperAdmin(user) || isAdmin(user)) return true;
  return Boolean(reservedById) && reservedById === user.id;
}

/** Admin, the Updates team, and Accounts can correct Final Destination Town. */
export function canCorrectFinalDestination(user: Principal | null | undefined): boolean {
  if (!user) return false;
  if (canEditUpdates(user)) return true;
  return user.roleKeys.includes("UPDATES") || user.roleKeys.includes("ACCOUNTANT");
}

export function seesDoEntryAlert(user: Principal | null | undefined): boolean {
  if (!user) return false;
  return isSuperAdmin(user) || isAdmin(user) || user.roleKeys.includes("DELIVERY");
}

export function canUseCustoms(user: { email?: string | null; roleKeys?: string[] } | null | undefined): boolean {
  if (!user) return false;
  if (isSuperAdmin(user) || isAdmin(user as Principal)) return true;
  return Boolean(user.roleKeys?.includes("CUSTOMS"));
}

/** Customs Desk, admins, Accounts and the DO desk can look up past values. Only an admin can import. */
export function canSeePreviousValues(user: { email?: string | null; roleKeys?: string[] } | null | undefined): boolean {
  if (!user) return false;
  if (canUseCustoms(user)) return true;
  const keys = user.roleKeys || [];
  return keys.includes("ACCOUNTANT") || keys.includes("DELIVERY") || keys.includes("OWNER") || keys.includes("SUPER_ADMIN");
}

export function canImportPreviousValues(user: { email?: string | null; roleKeys?: string[] } | null | undefined): boolean {
  if (!user) return false;
  return isSuperAdmin(user) || isAdmin(user as Principal);
}

/** Delivery Order and Accounts can see container deposits. Admins can too. */
export function canSeeDeposits(user: { email?: string | null; roleKeys?: string[]; permissions?: Principal["permissions"] } | null | undefined): boolean {
  if (!user) return false;
  if (isSuperAdmin(user) || isAdmin(user as Principal)) return true;
  const keys = user.roleKeys || [];
  if (keys.includes("DELIVERY") || keys.includes("ACCOUNTANT")) return true;
  return can(user as Principal, "DELIVERY", "view") || can(user as Principal, "ACCOUNTS", "view");
}

/** Super Admin grants this on a role. Admins can always mark a refund. */
export function canRefundDeposits(user: { email?: string | null; roleKeys?: string[]; grants?: string[] } | null | undefined): boolean {
  if (!user) return false;
  if (isSuperAdmin(user) || isAdmin(user as Principal)) return true;
  return (user.grants || []).includes("deposit_refunds");
}

export const TRANSPORT_PAY = "transport.pay";

/** Super Admin can record a transporter payment. Everyone else needs the transport.pay grant on their role. */
export function canPayTransport(user: { email?: string | null; roleKeys?: string[]; grants?: string[] } | null | undefined): boolean {
  if (!user) return false;
  if (isSuperAdmin(user)) return true;
  return (user.grants || []).includes(TRANSPORT_PAY);
}

/** Current Rates can be changed by Admin, Super Admin, or anyone who can record a transport payment. */
export function canEditTripRates(user: { email?: string | null; roleKeys?: string[]; grants?: string[]; permissions?: Principal["permissions"] } | null | undefined): boolean {
  if (!user) return false;
  if (isSuperAdmin(user) || isAdmin(user as Principal)) return true;
  return canPayTransport(user);
}

/** Every signed-in staff person can open Field Loading. Client portal accounts cannot. */
export function canSeeFieldLoading(user: { email?: string | null; roleKeys?: string[]; permissions?: Principal["permissions"] } | null | undefined): boolean {
  if (!user || user.roleKeys?.includes("CLIENT")) return false;
  if (isFuelOnlyUser(user)) return false;
  return true;
}

/** Pump Attendant with no other office role. They may open Fuel Records only. */
export function isFuelOnlyUser(user: { roleKeys?: string[]; permissions?: Principal["permissions"]; email?: string | null } | null | undefined): boolean {
  if (!user?.roleKeys?.includes("PUMP_ATTENDANT")) return false;
  if (user.roleKeys.includes("OWNER") || user.roleKeys.includes("SUPER_ADMIN")) return false;
  const permissions = user.permissions ?? permissionsFor(user.roleKeys);
  return !MODULES.some((moduleKey) => permissions[moduleKey]?.view);
}

export function canSeeFuelRecords(user: Principal | null | undefined): boolean {
  if (!user) return false;
  if (isAdmin(user) || isSuperAdmin(user) || isFuelOnlyUser(user)) return true;
  return can(user, "TRANSPORT", "view");
}

export function canCreateFuelRecord(user: Principal | null | undefined): boolean {
  if (!user) return false;
  if (isAdmin(user) || isSuperAdmin(user) || isFuelOnlyUser(user)) return true;
  return can(user, "TRANSPORT", "edit");
}

export function canManageFuelRecords(user: Principal | null | undefined): boolean {
  if (!user) return false;
  return isAdmin(user) || isSuperAdmin(user);
}

/** Fuel buying price, profit and margin. Ordinary Admin (OWNER) does not qualify. */
export function canSeeFuelProfit(user: Principal | null | undefined): boolean {
  return isSuperAdmin(user);
}

export function isSparesClerk(user: { roleKeys?: string[] } | null | undefined): boolean {
  return Boolean(user?.roleKeys?.includes("SPARES_CLERK"));
}

export function isJobCardClerk(user: { roleKeys?: string[]; jobCardClerk?: boolean } | null | undefined): boolean {
  if (!user) return false;
  return user.jobCardClerk === true || Boolean(user.roleKeys?.includes("JOB_CARD_CLERK"));
}

export function isSparesManager(user: Principal | null | undefined): boolean {
  if (!user) return false;
  if (isSuperAdmin(user) || isAdmin(user)) return true;
  return user.sparesManager === true;
}

/** Tyres tab: job card clerks, the Spares manager flag, Admin, and Super Admin. */
export function canUseTyresTab(user: Principal | null | undefined): boolean {
  if (!user) return false;
  if (isAdmin(user) || isSuperAdmin(user) || user.sparesManager === true) return true;
  return isJobCardClerk(user);
}

export function canSeeTruckInspection(user: Principal | null | undefined): boolean {
  if (!user) return false;
  if (isAdmin(user) || isSuperAdmin(user) || isSparesManager(user) || isJobCardClerk(user)) return true;
  if (user.ownFleetAllocator) return true;
  return can(user, "TRANSPORT", "view");
}

export function canSaveTruckInspection(user: Principal | null | undefined): boolean {
  return canSeeTruckInspection(user);
}

export function canSeeSpares(user: Principal | null | undefined): boolean {
  if (!user) return false;
  if (isSparesManager(user) || isSparesClerk(user) || isJobCardClerk(user)) return true;
  return can(user, "ACCOUNTS", "view");
}

export function canOpenSpareJobCard(user: Principal | null | undefined): boolean {
  if (!user) return false;
  return isJobCardClerk(user) || isSparesManager(user);
}

export function canWorkSpareJobCard(user: Principal | null | undefined): boolean {
  if (!user) return false;
  return isJobCardClerk(user) || isSparesClerk(user) || isSparesManager(user);
}

/** Finish job is for job card clerks, the supervisor who signed, and admins. The Spares manager does not own this step. */
export function canCloseSpareJobCard(user: Principal | null | undefined, supervisorName?: string | null): boolean {
  if (!user) return false;
  if (isAdmin(user) || isSuperAdmin(user) || isJobCardClerk(user)) return true;
  const signed = (supervisorName || "").trim().toLowerCase();
  return Boolean(signed) && user.name.trim().toLowerCase() === signed;
}

export function canReceiveSpares(user: Principal | null | undefined): boolean {
  return canSeeSpares(user) && (isSparesClerk(user) || isSparesManager(user));
}

export function canSeeSpareJobCardRequests(user: Principal | null | undefined): boolean {
  if (!user) return false;
  return isSparesClerk(user) || isSparesManager(user) || isAdmin(user) || isSuperAdmin(user);
}

export function canHandOverSpareJobPart(user: Principal | null | undefined): boolean {
  return canSeeSpareJobCardRequests(user);
}

export function canApproveSpares(user: Principal | null | undefined): boolean {
  return isSparesManager(user);
}

export function canProposeSparePrice(user: Principal | null | undefined): boolean {
  if (!user) return false;
  return isSparesClerk(user) || isJobCardClerk(user) || isSparesManager(user);
}

export function canApproveSparePrice(user: Principal | null | undefined): boolean {
  if (!user) return false;
  return isSparesManager(user);
}

export function canSeeSpareCost(user: Principal | null | undefined): boolean {
  return isSparesManager(user);
}

/** Stock value is for Admin and Super Admin. Profit stays with Super Admin only. */
export function canSeeSpareStockValue(user: Principal | null | undefined): boolean {
  if (!user) return false;
  return isSuperAdmin(user) || isAdmin(user);
}

/** Profit per part, margin totals, and profit reports. Regular Admin cannot see these. */
export function canSeeSpareProfit(user: Principal | null | undefined): boolean {
  return isSuperAdmin(user);
}

export function canUseSparesAccounts(user: Principal | null | undefined): boolean {
  if (!user) return false;
  return isSparesManager(user) || can(user, "ACCOUNTS", "view");
}

/** Pending unpaid letterhead PDFs. Spares manager, Admin, and Super Admin. */
export function canShareSparePendingInvoice(user: Principal | null | undefined): boolean {
  return canApproveSpares(user);
}

/** Home title for AYG AUTO SPARES. Admin beats the manager flag, then clerk, then accounts. */
export function sparesHomeTitle(user: Principal | null | undefined): string {
  if (!user) return "Clerk home";
  if (isSuperAdmin(user) || isAdmin(user)) return "Admin home";
  if (user.sparesManager === true) return "Manager home";
  if (isJobCardClerk(user) && !isSparesClerk(user)) return "Job card home";
  if (isSparesClerk(user)) return "Clerk home";
  if (canUseSparesAccounts(user)) return "Accounts home";
  return "Clerk home";
}

/** Spares manager flag, Admin, or Super Admin. Clerks cannot request a delete. */
export function canRequestSpareDelete(user: Principal | null | undefined): boolean {
  if (!user) return false;
  if (isSuperAdmin(user) || isAdmin(user)) return true;
  return user.sparesManager === true;
}

/** Summary dashboard. Clerks cannot open it. Managers see sales. Admins also see cost and stock value. */
export function canSeeSparesSummary(user: Principal | null | undefined): boolean {
  if (!user) return false;
  if (isSparesClerk(user) && !isSparesManager(user) && !canUseSparesAccounts(user)) return false;
  return isSparesManager(user) || canUseSparesAccounts(user);
}

/** Dashboard cost and purchases. Managers see sales only. */
export function canSeeSpareSummaryCost(user: Principal | null | undefined): boolean {
  if (!user) return false;
  return isSuperAdmin(user) || isAdmin(user) || can(user, "ACCOUNTS", "view");
}

/** Empty Return team with no other office module. */
export function isEmptyOnlyUser(user: { roleKeys?: string[]; permissions?: Principal["permissions"]; email?: string | null } | null | undefined): boolean {
  if (!user) return false;
  if (user.roleKeys?.includes("OWNER") || user.roleKeys?.includes("SUPER_ADMIN") || user.roleKeys?.includes("CLIENT")) return false;
  const permissions = user.permissions ?? permissionsFor(user.roleKeys || []);
  if (!permissions.EMPTY?.view) return false;
  return !MODULES.some((moduleKey) => moduleKey !== "EMPTY" && permissions[moduleKey]?.view);
}

/** Fuel, spares, job-card and empty-return only logins do not see the special cargo card. */
export function hidesSpecialCargoCard(user: { roleKeys?: string[]; permissions?: Principal["permissions"]; sparesManager?: boolean; jobCardClerk?: boolean; email?: string | null } | null | undefined): boolean {
  return isFuelOnlyUser(user) || isSparesOnlyUser(user) || isEmptyOnlyUser(user);
}

/** Spares clerk or manager with no other office module. */
export function isSparesOnlyUser(user: { roleKeys?: string[]; permissions?: Principal["permissions"]; sparesManager?: boolean; jobCardClerk?: boolean; email?: string | null } | null | undefined): boolean {
  if (!user) return false;
  if (user.roleKeys?.includes("OWNER") || user.roleKeys?.includes("SUPER_ADMIN") || user.roleKeys?.includes("CLIENT") || user.roleKeys?.includes("PUMP_ATTENDANT")) return false;
  const permissions = user.permissions ?? permissionsFor(user.roleKeys || []);
  if (MODULES.some((moduleKey) => permissions[moduleKey]?.view)) return false;
  return Boolean(user.roleKeys?.includes("SPARES_CLERK") || user.roleKeys?.includes("JOB_CARD_CLERK") || user.sparesManager || user.jobCardClerk);
}

export function sparesOnlyPathAllowed(path: string): boolean {
  return path === "/spares" || path.startsWith("/spares/") || path.startsWith("/api/spares") || path === "/inspection" || path.startsWith("/inspection/") || path.startsWith("/api/inspection") || path === "/tyres" || path.startsWith("/tyres/") || path.startsWith("/api/tyres") || path.startsWith("/api/auth/") || path === "/login" || path === "/view" || path.startsWith("/brand/");
}

/** Admin and Transport office staff can register trucks. Pump Attendants cannot. */
export function canRegisterFuelTruck(user: Principal | null | undefined): boolean {
  if (!user || isFuelOnlyUser(user)) return false;
  if (isAdmin(user) || isSuperAdmin(user)) return true;
  return can(user, "TRANSPORT", "edit");
}

export function fuelOnlyPathAllowed(path: string): boolean {
  return path === "/transport/fuel" || path.startsWith("/transport/fuel/") || path === "/api/fuel" || path.startsWith("/api/fuel/") || path.startsWith("/api/auth/") || path === "/login" || path === "/ayg-energy-logo.png";
}

/** Same gate as the Delivery Order page, plus Admin and Super Admin. */
export function canConfirmFieldLoading(user: { email?: string | null; roleKeys?: string[]; permissions?: Principal["permissions"] } | null | undefined): boolean {
  if (!user) return false;
  if (isSuperAdmin(user) || isAdmin(user as Principal)) return true;
  return can(user as Principal, "DELIVERY", "view");
}

/** Transport clerks and admins can mark a field load as recorded. Viewers of Transport can look. */
export function canSeeTransportFieldCheck(user: { email?: string | null; roleKeys?: string[]; permissions?: Principal["permissions"] } | null | undefined): boolean {
  if (!user) return false;
  if (isSuperAdmin(user) || isAdmin(user as Principal)) return true;
  return can(user as Principal, "TRANSPORT", "view");
}

export function canRecordTransportFieldCheck(user: { email?: string | null; roleKeys?: string[]; permissions?: Principal["permissions"] } | null | undefined): boolean {
  if (!user) return false;
  if (isSuperAdmin(user) || isAdmin(user as Principal)) return true;
  return can(user as Principal, "TRANSPORT", "edit");
}

/** Only Admin and Super Admin can send a confirmed load back to the queue. */
export function canUndoFieldLoading(user: { email?: string | null; roleKeys?: string[]; permissions?: Principal["permissions"] } | null | undefined): boolean {
  if (!user) return false;
  return isSuperAdmin(user) || isAdmin(user as Principal);
}

/** Only Admin and Super Admin can approve or reject a gate-pass truck change. */
export function canDecideGateTruckChange(user: { email?: string | null; roleKeys?: string[]; permissions?: Principal["permissions"] } | null | undefined): boolean {
  return canUndoFieldLoading(user);
}

/** Admin, Super Admin and Owner can reassign an unpaid trip immediately. */
export function canChangeTripTruck(user: { email?: string | null; roleKeys?: string[]; permissions?: Principal["permissions"] } | null | undefined): boolean {
  if (!user) return false;
  return isSuperAdmin(user) || isAdmin(user as Principal);
}

/** Transport staff who can record trips may request a truck change. Admins change the truck directly. */
export function canRequestTripTruckChange(user: { email?: string | null; roleKeys?: string[]; permissions?: Principal["permissions"] } | null | undefined): boolean {
  if (!user || canChangeTripTruck(user)) return false;
  return can(user as Principal, "TRANSPORT", "edit");
}

/** Only Admin, Super Admin and Owner can approve or reject a trip truck-change request. */
export function canDecideTripTruckChange(user: { email?: string | null; roleKeys?: string[]; permissions?: Principal["permissions"] } | null | undefined): boolean {
  return canChangeTripTruck(user);
}

/** Admin, Super Admin and Owner can delete an unpaid trip immediately. */
export function canDeleteTrip(user: { email?: string | null; roleKeys?: string[]; permissions?: Principal["permissions"] } | null | undefined): boolean {
  return canChangeTripTruck(user);
}

/** Transport staff who can record trips may request a trip delete. Admins delete directly. */
export function canRequestTripDelete(user: { email?: string | null; roleKeys?: string[]; permissions?: Principal["permissions"] } | null | undefined): boolean {
  if (!user || canDeleteTrip(user)) return false;
  return can(user as Principal, "TRANSPORT", "edit");
}

/** Only Admin, Super Admin and Owner can approve or reject a trip delete request. */
export function canDecideTripDelete(user: { email?: string | null; roleKeys?: string[]; permissions?: Principal["permissions"] } | null | undefined): boolean {
  return canDeleteTrip(user);
}

/** Only Admin and Super Admin can edit a saved Field Loading record, including truck owner details and driver numbers. */
export function canEditFieldLoading(user: { email?: string | null; roleKeys?: string[]; permissions?: Principal["permissions"] } | null | undefined): boolean {
  return canUndoFieldLoading(user);
}

/** Updates team, clearing officers (operations), Admin, and Super Admin can confirm a Mombasa arrival. */
export function canConfirmVesselArrival(user: { email?: string | null; roleKeys?: string[]; permissions?: Principal["permissions"] } | null | undefined): boolean {
  if (!user) return false;
  if (isSuperAdmin(user) || isAdmin(user as Principal)) return true;
  const keys = user.roleKeys || [];
  return keys.includes("UPDATES") || keys.includes("CLEARING_OFFICER");
}

export type OfficeLink = { href: string; label: string; exact?: boolean; count?: number; heading?: string; icon?: string };

export function officeLinks(user: Principal): OfficeLink[] {
  if (user.roleKeys.includes("CLIENT")) {
    return [
      { href: "/client", label: "Release Status", exact: true },
      { href: "/client/password", label: "Password", exact: true },
    ];
  }
  if (isFuelOnlyUser(user)) {
    return [{ href: "/transport/fuel", label: "FUEL RECORDS", exact: true }];
  }
  if (isSparesOnlyUser(user)) {
    const links: OfficeLink[] = [{ href: "/spares", label: "AYG AUTO SPARES", exact: true, icon: "/ayg-auto-spares-logo.png" }];
    if (canSeeTruckInspection(user as Principal)) links.push({ href: "/inspection", label: "Inspection", exact: true });
    if (canUseTyresTab(user as Principal)) links.push({ href: "/tyres", label: "Tyres", exact: true });
    return links;
  }
  const links: OfficeLink[] = [{ href: "/", label: "Dashboard", exact: true }];
  if (can(user, "CLEARING", "edit")) links.push({ href: "/updates", label: "Updates" });
  if (can(user, "DELIVERY", "view")) links.push({ href: "/delivery", label: "Delivery Order" });
  if (can(user, "TRANSPORT", "view") || canSeeFuelRecords(user)) links.push({ href: "/transport", label: "Transport" });
  if (can(user, "EMPTY", "view")) links.push({ href: "/empty", label: "Empty Return" });
  links.push({ href: "/field-loading", label: "Field Loading" });
  if (canSeeSpares(user)) links.push({ href: "/spares", label: "AYG AUTO SPARES", icon: "/ayg-auto-spares-logo.png" });
  if (canSeeTruckInspection(user)) links.push({ href: "/inspection", label: "Inspection" });
  if (canUseTyresTab(user)) links.push({ href: "/tyres", label: "Tyres" });
  if (can(user, "ACCOUNTS", "view")) links.push({ href: "/accounting", label: "Accounting" });
  if (canUseCustoms(user)) links.push({ href: "/customs", label: "Duty Calculator", heading: "Customs Desk" });
  if (canSeePreviousValues(user)) links.push({ href: "/customs/previous-values", label: "Previous Values", heading: canUseCustoms(user) ? undefined : "Customs Desk" });
  if (isAdmin(user)) {
    links.push({ href: "/admin/approvals", label: "Approvals", exact: true });
    links.push({ href: "/admin/transport-rates", label: "Transport rates", exact: true });
    links.push({ href: "/admin/missing", label: "Missing attachments", exact: true });
    links.push({ href: "/admin", label: "Users", exact: true });
    links.push({ href: "/admin/client-portal", label: "Client Portal", exact: true });
    links.push({ href: "/admin/depots", label: "Depots", exact: true });
    links.push({ href: "/admin/sms", label: "SMS outbox", exact: true });
    links.push({ href: "/admin/alerts", label: "Alert emails", exact: true });
  }
  if (isSuperAdmin(user)) {
    links.push({ href: "/profit", label: "Profit & Loss", heading: "Private" });
    links.push({ href: "/admin/deleted", label: "Deleted files", exact: true });
    links.push({ href: "/admin/mail", label: "Mail log", exact: true });
  }
  return links;
}

export function canSeeBl(user: Principal | null | undefined): boolean {
  if (!user) return false;
  return (["CLEARING", "PORT", "TRANSPORT", "GUARANTEES", "ACCOUNTS", "DOCUMENTS", "DELIVERY", "EMPTY"] as ModuleKey[]).some(
    (moduleKey) => can(user, moduleKey, "view"),
  );
}

const BROAD_ROLES = ["OWNER", "CLEARING_OFFICER", "ACCOUNTANT", "TRANSPORT", "GUARANTEES", "READ_ONLY"];

export function fieldRestricted(user: Principal): boolean {
  return user.roleKeys.includes("FIELD") && !user.roleKeys.some((key) => BROAD_ROLES.includes(key));
}

export const MONEY_FIELDS = [
  "amount",
  "customsValue",
  "dutyRate",
  "exciseRate",
  "fxRate",
  "refundAmount",
  "debit",
  "credit",
  "balance",
  "paidAmount",
] as const;

export function bodyTouchesMoney(body: Record<string, unknown>): boolean {
  return Object.keys(body).some((key) => {
    if (!MONEY_FIELDS.includes(key as (typeof MONEY_FIELDS)[number])) return false;
    const value = body[key];
    return value !== "" && value != null;
  });
}

const UPDATE_MODULES: Record<string, ModuleKey> = {
  eta: "CLEARING",
  vessel: "CLEARING",
  voyage: "CLEARING",
  portOfLoading: "CLEARING",
  goodsDescription: "CLEARING",
  commodityGroup: "CLEARING",
  hsCode: "CLEARING",
  stage: "CLEARING",
  allocatedToId: "CLEARING",
  cargoType: "CLEARING",
  shippingLineId: "CLEARING",
  fileType: "CLEARING",
  cfsOrPort: "PORT",
  freeDays: "PORT",
  arrivalDate: "PORT",
  pickupOrderDate: "PORT",
  doDate: "CLEARING",
  customsValue: "ACCOUNTS",
  dutyRate: "ACCOUNTS",
  exciseRate: "ACCOUNTS",
  facilitationDecision: "ACCOUNTS",
  noFacilitationRelease: "ACCOUNTS",
  noFacilitationLoading: "ACCOUNTS",
  profitReviewed: "ACCOUNTS",
};

export function modulesTouchedByUpdate(body: Record<string, unknown>): ModuleKey[] {
  const modules = new Set<ModuleKey>();
  for (const key of Object.keys(body)) {
    if (body[key] === undefined) continue;
    const moduleKey = UPDATE_MODULES[key];
    if (moduleKey) modules.add(moduleKey);
    if (MONEY_FIELDS.includes(key as (typeof MONEY_FIELDS)[number]) && body[key] !== "" && body[key] != null) {
      modules.add("ACCOUNTS");
    }
  }
  return [...modules];
}

export function denyUnless(
  user: Principal | null | undefined,
  moduleKey: ModuleKey,
  level: AccessLevel,
): { status: 401 | 403; body: { error: string; module?: ModuleKey } } | null {
  if (!user) return { status: 401, body: { error: "Sign in required" } };
  if (!can(user, moduleKey, level)) {
    return { status: 403, body: { error: "You do not have access to this module", module: moduleKey } };
  }
  return null;
}

export function canSeeAuditRow(user: Principal, row: { moneyRecord: boolean }): boolean {
  if (user.roleKeys.includes("OWNER") || can(user, "ADMIN", "view")) return true;
  return row.moneyRecord && can(user, "ACCOUNTS", "view");
}

export function assertImport(
  user: Principal | null,
  kind: "bls" | "statement",
): { status: 401 | 403; body: { error: string; module?: ModuleKey } } | null {
  if (kind === "statement") return denyUnless(user, "ACCOUNTS", "edit");
  if (!user) return { status: 401, body: { error: "Sign in required" } };
  if (!canEditUpdates(user)) return { status: 403, body: { error: "Updates is read only for this account", module: "CLEARING" } };
  return null;
}
