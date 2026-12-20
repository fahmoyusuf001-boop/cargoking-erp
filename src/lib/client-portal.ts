import { entryRegistered } from "@/lib/field-loading";

export const CLIENT_PENDING_MESSAGE = "Your account is awaiting approval from Cargoking Express Limited.";
export const CLIENT_SUSPENDED_MESSAGE = "This client portal account is suspended. Contact Cargoking Express Limited.";
export const CLIENT_SIGNUP_ROLE = "CLIENT";

export const RELEASE_STEPS = [
  "D.O. not requested",
  "D.O. requested",
  "Payment due",
  "Payment approved",
  "No POP attached",
  "D.O. paid",
  "D.O. issued",
  "Ready for loading",
  "Loaded",
  "Delivered",
] as const;

export type ReleaseStep = (typeof RELEASE_STEPS)[number];

export type ReleaseFacts = {
  dischargeDate?: string | null;
  discharged?: boolean;
  entryStatus?: string | null;
  officeEntryNumber?: string | null;
  paymentStatus?: string | null;
  doPaid?: boolean;
  popAttached?: boolean;
  doIssued?: boolean;
  loaded?: boolean;
  delivered?: boolean;
};

export type ReleaseView = {
  dischargeLabel: string;
  entryLabel: string;
  badge: ReleaseStep;
  steps: { label: ReleaseStep; state: "done" | "current" | "todo" }[];
  filter: "not-discharged" | "entry-open" | "do-progress" | "ready" | "delivered";
};

export function isClientUser(user: { roleKeys?: string[] } | null | undefined): boolean {
  return Boolean(user?.roleKeys?.includes("CLIENT"));
}

export function clientPortalPathAllowed(path: string): boolean {
  if (path === "/client" || path.startsWith("/client/")) return true;
  if (path === "/api/client" || path.startsWith("/api/client/")) return true;
  if (path === "/api/auth/logout") return true;
  return false;
}

export function clientSignupIssues(input: { name: string; email: string; password: string; company: string }): string[] {
  const issues: string[] = [];
  if (!input.name.trim()) issues.push("Full name is required");
  const email = input.email.trim().toLowerCase();
  if (!email || !email.includes("@") || email.startsWith("@") || email.endsWith("@")) issues.push("Enter a valid email");
  if (input.password.length < 8) issues.push("Password must be at least 8 characters");
  if (!input.company.trim()) issues.push("Company or client name is required");
  return issues;
}

export function normalizeMainClient(value: string): string {
  return value.trim().toUpperCase().replace(/\s+/g, " ");
}

export function mainClientAllows(label: string, keys: string[]): boolean {
  const key = normalizeMainClient(label);
  return Boolean(key) && keys.map(normalizeMainClient).includes(key);
}

export function scopeAllows(
  file: { clientId: string; consigneeId: string },
  scope: { clientIds: string[]; consigneeIds: string[] },
): boolean {
  return scope.clientIds.includes(file.clientId) || scope.consigneeIds.includes(file.consigneeId);
}

function discharged(facts: ReleaseFacts): boolean {
  return Boolean(facts.discharged || facts.dischargeDate);
}

export function releaseView(facts: ReleaseFacts): ReleaseView {
  const entryDone = entryRegistered(facts);
  const paid = Boolean(facts.doPaid);
  const issued = Boolean(facts.doIssued);
  const loaded = Boolean(facts.loaded || facts.delivered);
  const delivered = Boolean(facts.delivered);
  const payment = (facts.paymentStatus || "").toUpperCase();
  let badge: ReleaseStep = "D.O. not requested";
  if (payment === "PENDING" || payment === "REJECTED") badge = "D.O. requested";
  if (payment === "APPROVED") badge = facts.popAttached ? "Payment due" : "No POP attached";
  if (paid) badge = "D.O. paid";
  if (issued) badge = entryDone ? "Ready for loading" : "D.O. issued";
  if (loaded && !delivered) badge = "Loaded";
  if (delivered) badge = "Delivered";

  const reached = RELEASE_STEPS.indexOf(badge === "Payment due" ? "Payment approved" : badge === "No POP attached" ? "Payment approved" : badge);
  const steps = RELEASE_STEPS.filter((step) => step !== "Payment due" && step !== "No POP attached" && step !== "Loaded").map((label) => {
    const index = RELEASE_STEPS.indexOf(label);
    const current = label === badge || (badge === "Payment due" && label === "Payment approved") || (badge === "No POP attached" && label === "Payment approved") || (badge === "Loaded" && label === "Delivered");
    return { label, state: current ? "current" as const : index < reached || (loaded && label !== "Delivered") ? "done" as const : "todo" as const };
  });

  const filter: ReleaseView["filter"] = !discharged(facts)
    ? "not-discharged"
    : !entryDone
      ? "entry-open"
      : delivered || loaded
        ? "delivered"
        : badge === "Ready for loading"
          ? "ready"
          : "do-progress";

  return {
    dischargeLabel: discharged(facts) ? (facts.dischargeDate ? `Discharged ${facts.dischargeDate}` : "Discharged") : "Not discharged yet",
    entryLabel: entryDone ? "Entry registered" : "Entry not registered",
    badge,
    steps,
    filter,
  };
}

export const CLIENT_RELEASE_KEYS = [
  "id",
  "blNumber",
  "client",
  "consignee",
  "container",
  "dischargeLabel",
  "entryLabel",
  "badge",
  "steps",
  "filter",
] as const;
