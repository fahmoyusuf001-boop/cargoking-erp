import { readFileSync } from "fs";
import { describe, expect, it } from "vitest";
import {
  CLIENT_PENDING_MESSAGE,
  clientPortalPathAllowed,
  clientSignupIssues,
  releaseView,
  mainClientAllows,
} from "@/lib/client-portal";
import { makePrincipal, officeLinks } from "@/lib/permissions";

describe("client portal", () => {
  it("keeps signup free of a public client list and requires the identifying fields", () => {
    expect(clientSignupIssues({ name: "", email: "bad", password: "short", company: "" })).toEqual([
      "Full name is required",
      "Enter a valid email",
      "Password must be at least 8 characters",
      "Company or client name is required",
    ]);
    expect(clientSignupIssues({ name: "Amina", email: "amina@example.com", password: "longenough", company: "Northline" })).toEqual([]);
    expect(CLIENT_PENDING_MESSAGE).toContain("awaiting approval from Cargoking Express Limited");
    const page = readFileSync("src/app/client-signup/page.tsx", "utf8");
    expect(page).toContain("Client / Company name");
    expect(page).toContain("e.g. Kaish, Orient, Summer");
    expect(page).toContain("Submit your details below. Cargoking Express Limited will review and approve your account.");
    expect(page).not.toContain("Consignees or shipments to follow");
    expect(page).not.toContain("We do not show the client list");
    expect(page).toContain("Request submitted");
    expect(page).toContain("Thank you — your access request has been submitted.");
    expect(page).toContain("in a short while");
    const admin = readFileSync("src/app/(app)/admin/client-portal/page.tsx", "utf8");
    expect(admin).toContain("Main clients");
    expect(admin).toContain("Add main client");
    expect(admin).not.toContain("CARGOKING FILES");
    expect(admin).not.toContain("Consignees");
    expect(admin).toContain("formatNairobiDateTime");
    expect(admin).toContain("main clients they may follow");
    const release = readFileSync("src/app/(app)/client/page.tsx", "utf8");
    expect(release).toContain("BL, container, or consignee");
    expect(page).toContain("Back to sign in");
    const route = readFileSync("src/app/api/client-signup/route.ts", "utf8");
    expect(route).toContain("/client-signup?submitted=1");
  });

  it("binds a file only to the approved main client", () => {
    expect(mainClientAllows("kaish", ["KAISH"])).toBe(true);
    expect(mainClientAllows("SMART", ["KAISH"])).toBe(false);
    expect(mainClientAllows("OTHER: Northline", ["OTHER: NORTHLINE"])).toBe(true);
  });

  it("blocks a client from staff pages and APIs", () => {
    expect(clientPortalPathAllowed("/client")).toBe(true);
    expect(clientPortalPathAllowed("/client/password")).toBe(true);
    expect(clientPortalPathAllowed("/api/client/release-status")).toBe(true);
    expect(clientPortalPathAllowed("/api/auth/logout")).toBe(true);
    for (const path of ["/updates", "/delivery", "/accounting", "/transport", "/empty", "/field-loading", "/admin", "/api/updates", "/api/delivery/pay", "/api/export/updates"]) {
      expect(clientPortalPathAllowed(path)).toBe(false);
    }
    const links = officeLinks(makePrincipal(["CLIENT"])).map((link) => link.href);
    expect(links).toEqual(["/client", "/client/password"]);
  });

  it("maps each release stage without amounts or internal notes", () => {
    expect(releaseView({}).badge).toBe("D.O. not requested");
    expect(releaseView({}).dischargeLabel).toBe("Not discharged yet");
    expect(releaseView({ dischargeDate: "2026-12-09" }).dischargeLabel).toBe("Discharged 2026-12-09");
    expect(releaseView({ dischargeDate: "2026-12-09" }).entryLabel).toBe("Entry not registered");
    expect(releaseView({ paymentStatus: "PENDING" }).badge).toBe("D.O. requested");
    expect(releaseView({ paymentStatus: "APPROVED", popAttached: false }).badge).toBe("No POP attached");
    expect(releaseView({ paymentStatus: "APPROVED", popAttached: true }).badge).toBe("Payment due");
    expect(releaseView({ doPaid: true, popAttached: true }).badge).toBe("D.O. paid");
    expect(releaseView({ doPaid: true, doIssued: true }).badge).toBe("D.O. issued");
    expect(releaseView({ doIssued: true, entryStatus: "REGISTERED", officeEntryNumber: "ENT-1" }).badge).toBe("Ready for loading");
    expect(releaseView({ doIssued: true, entryStatus: "REGISTERED", officeEntryNumber: "ENT-1", loaded: true }).badge).toBe("Loaded");
    expect(releaseView({ delivered: true }).badge).toBe("Delivered");
    const view = releaseView({ paymentStatus: "APPROVED", popAttached: true, dischargeDate: "2026-12-09", entryStatus: "REGISTERED", officeEntryNumber: "ENT-1" });
    expect(JSON.stringify(view)).not.toMatch(/amount|margin|rate|note|pop file|4242/i);
  });
});
