import { afterEach, describe, expect, it } from "vitest";
import { isSuperAdmin } from "../src/lib/account-guards";
import { makePrincipal, officeLinks } from "../src/lib/permissions";
import { ownerAlertEmails } from "../src/lib/mail";
import { doIssuedComplete, entryIssues, statementClientTabs, storageClock, storageDue, storageWatchRole } from "../src/lib/office";

describe("money watch rules", () => {
  const previous = process.env.OWNER_ALERT_EMAILS;
  afterEach(() => {
    if (previous === undefined) delete process.env.OWNER_ALERT_EMAILS;
    else process.env.OWNER_ALERT_EMAILS = previous;
  });

  it("counts five free storage days and colours the countdown", () => {
    expect(storageClock("2026-12-10", "2026-12-10")).toMatchObject({ daysLeft: 5, tone: "green", overdue: false });
    expect(storageClock("2026-12-08", "2026-12-10")).toMatchObject({ daysLeft: 3, tone: "green" });
    expect(storageClock("2026-12-07", "2026-12-10")).toMatchObject({ daysLeft: 2, tone: "amber" });
    expect(storageClock("2026-12-06", "2026-12-10")).toMatchObject({ daysLeft: 1, tone: "amber" });
    expect(storageClock("2026-12-05", "2026-12-10")).toMatchObject({ daysLeft: 0, tone: "red", overdue: false });
    expect(storageClock("2026-12-04", "2026-12-10").overdue).toBe(true);
    expect(storageDue(2)).toBe(true);
    expect(storageDue(1)).toBe(true);
    expect(storageDue(0)).toBe(true);
    expect(storageDue(-3)).toBe(true);
    expect(storageDue(3)).toBe(false);
  });

  it("sends storage alerts to the team that is blocking the file", () => {
    expect(storageWatchRole({ entryRegistered: false, issued: false, emptyStillOpen: true })).toBe("UPDATES");
    expect(storageWatchRole({ entryRegistered: true, issued: false, emptyStillOpen: true })).toBe("DELIVERY");
    expect(storageWatchRole({ entryRegistered: true, issued: true, emptyStillOpen: true })).toBe("EMPTY");
    expect(storageWatchRole({ entryRegistered: true, issued: true, emptyStillOpen: false })).toBeNull();
  });

  it("requires entry number and station only when entry is registered", () => {
    const today = "2027-01-01";
    const invalid = ["Entered value is not valid entry number, if no entry registered, leave blank"];
    expect(entryIssues({ status: "NOT_REGISTERED" })).toEqual([]);
    expect(entryIssues({ status: "REGISTERED", entryNumber: "", station: "", today }).join(" ")).toMatch(/Entry Number and Station of registration are required/);
    expect(entryIssues({ status: "REGISTERED", entryNumber: "27MBAIM0001", station: "", today })[0]).toMatch(/Station of registration is required/);
    expect(entryIssues({ status: "REGISTERED", entryNumber: "27MBAIM0001", station: "FOCUS", today })).toEqual([]);
    expect(entryIssues({ status: "REGISTERED", entryNumber: "26MBAIM0001", station: "FOCUS", today })).toEqual([]);
    expect(entryIssues({ status: "REGISTERED", entryNumber: "25MBAIM0001", station: "FOCUS", today })).toEqual(invalid);
    expect(entryIssues({ status: "REGISTERED", entryNumber: "28MBAIM0001", station: "FOCUS", today })).toEqual(invalid);
    expect(entryIssues({ status: "REGISTERED", entryNumber: "27MBAIM0001", station: "FOCUS", today: "2026-12-11" })).toEqual(invalid);
    expect(entryIssues({ status: "REGISTERED", entryNumber: "25MBAIM0001", station: "FOCUS", today: "2026-12-11" })).toEqual([]);
    expect(entryIssues({ status: "REGISTERED", entryNumber: "letters", station: "FOCUS", today })).toEqual(invalid);
    expect(entryIssues({ status: "REGISTERED", entryNumber: "  26MBAIM0001  ", station: "FOCUS", today })).toEqual([]);
    expect(entryIssues({ status: "REGISTERED", entryNumber: "26OLD", station: "FOCUS", previousEntryNumber: "26OLD", today })).toEqual([]);
    expect(entryIssues({ status: "REGISTERED", entryNumber: "27NEW", station: "FOCUS", today })).toEqual([]);
    expect(doIssuedComplete({ issued: true, doExpiry: "2026-12-20", guaranteeExpiry: "2026-12-28" })).toBe(true);
    expect(doIssuedComplete({ issued: true, doExpiry: "", guaranteeExpiry: "2026-12-28" })).toBe(false);
  });

  it("opens one statement tab per named client and any extra client", () => {
    expect(statementClientTabs(["KAISH", "HIGHPOINT LTD"])).toContain("ROBERT");
    expect(statementClientTabs(["KAISH", "HIGHPOINT LTD"])).toContain("HIGHPOINT LTD");
  });

  it("copies reminders to the owner addresses and treats that login as Super Admin", () => {
    delete process.env.OWNER_ALERT_EMAILS;
    expect(ownerAlertEmails()).toEqual(["fahmoyusuf001@gmail.com", "yusuf.hajj@cargokingexp.co.ke"]);
    process.env.OWNER_ALERT_EMAILS = "ops@cargokingexp.co.ke, ops@cargokingexp.co.ke";
    expect(ownerAlertEmails()).toEqual(["ops@cargokingexp.co.ke"]);
    process.env.OWNER_EMAIL = "fahmoyusuf001@gmail.com";
    expect(isSuperAdmin({ email: "FahmoYusuf001@gmail.com", roleKeys: ["OWNER"] })).toBe(true);
    expect(isSuperAdmin({ email: "admin@cargokingexp.co.ke", roleKeys: ["OWNER"] })).toBe(false);
    expect(isSuperAdmin({ email: "admin@cargokingexp.co.ke", roleKeys: ["SUPER_ADMIN"] })).toBe(true);
    expect(officeLinks(makePrincipal(["SUPER_ADMIN"], { email: "lead@cargokingexp.co.ke" })).some((link) => link.href === "/admin/deleted" && link.label === "Deleted files")).toBe(true);
    expect(officeLinks(makePrincipal(["SUPER_ADMIN"], { email: "lead@cargokingexp.co.ke" })).some((link) => link.href === "/admin/mail" && link.label === "Mail log")).toBe(true);
    expect(officeLinks(makePrincipal(["OWNER"], { email: "admin@cargokingexp.co.ke" })).some((link) => link.href === "/admin/deleted")).toBe(false);
    expect(officeLinks(makePrincipal(["OWNER"], { email: "admin@cargokingexp.co.ke" })).some((link) => link.href === "/admin/mail")).toBe(false);
    const superLinks = officeLinks(makePrincipal(["SUPER_ADMIN"], { email: "lead@cargokingexp.co.ke" }));
    expect(superLinks.some((link) => link.href === "/profit" && link.label === "Profit & Loss")).toBe(true);
    expect(superLinks.find((link) => link.href !== "/" && !link.href.startsWith("/admin"))?.href).not.toBe("/profit");
    expect(officeLinks(makePrincipal(["OWNER"], { email: "admin@cargokingexp.co.ke" })).some((link) => link.href === "/profit")).toBe(false);
  });
});
