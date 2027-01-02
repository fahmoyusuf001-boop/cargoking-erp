import { describe, expect, it } from "vitest";
import { readFileSync } from "fs";
import { adminApprovalsBadgeCount } from "../src/lib/approvals-badge";

describe("Approvals sidebar badge", () => {
  it("counts one pending spares delete request for Super Admin", () => {
    expect(adminApprovalsBadgeCount({
      superAdmin: true,
      pendingAccounts: 0,
      tripTruckChanges: 0,
      tripDeletes: 0,
      underRates: 0,
      spareDeletes: 1,
    })).toBe(1);
  });

  it("leaves the same pending spares delete out of a regular admin badge", () => {
    expect(adminApprovalsBadgeCount({
      superAdmin: false,
      pendingAccounts: 0,
      tripTruckChanges: 0,
      tripDeletes: 0,
      underRates: 0,
      spareDeletes: 1,
    })).toBe(0);
  });

  it("loads pending spares delete requests into the Super Admin Approvals badge", () => {
    const layout = readFileSync("src/app/(app)/layout.tsx", "utf8");
    expect(layout).toContain("countPendingSpareDeletes");
    expect(layout).toContain("adminApprovalsBadgeCount");
    expect(layout).toContain("isSuperAdmin(user) ? countPendingSpareDeletes()");
  });
});
