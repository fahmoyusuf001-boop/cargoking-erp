import { describe, expect, it } from "vitest";
import { readFileSync } from "fs";
import { spareOrderEditIssue, spareOrderLineLocked, spareOrderStillOpen } from "../src/lib/spare-order-edit";

const open = { id: "l1", qtyOrdered: 6, qtyReceived: 2, unitCostKes: 1800 };
const done = { id: "l2", qtyOrdered: 2, qtyReceived: 2, unitCostKes: 850 };

describe("spare purchase order edit", () => {
  it("allows an edit only while a balance remains", () => {
    expect(spareOrderStillOpen("ORDERED", [{ qtyOrdered: 2, qtyReceived: 0 }])).toBe(true);
    expect(spareOrderStillOpen("PARTIAL", [{ qtyOrdered: 6, qtyReceived: 1 }])).toBe(true);
    expect(spareOrderStillOpen("RECEIVED", [{ qtyOrdered: 2, qtyReceived: 2 }])).toBe(false);
    expect(spareOrderLineLocked(done)).toBe(true);
    expect(spareOrderLineLocked(open)).toBe(false);
  });

  it("rejects a quantity below what was already received", () => {
    expect(spareOrderEditIssue({
      supplier: "ADNAN",
      lines: [open, done],
      next: [{ id: "l1", qtyOrdered: "1", unitCostKes: "1900" }],
    })).toMatch(/cannot go below/);
    expect(spareOrderEditIssue({
      supplier: "ADNAN",
      lines: [open, done],
      next: [{ id: "l1", qtyOrdered: "6", unitCostKes: "1900" }],
    })).toBeNull();
  });

  it("keeps the edit behind Super Admin and leaves past receipt costs alone", () => {
    const server = readFileSync("src/server/spares.ts", "utf8");
    const edit = server.slice(server.indexOf("export async function editSpareOrder"), server.indexOf("export async function listOpenSpareOrders"));
    expect(edit).toContain("isSuperAdmin");
    expect(edit).toContain("sparePurchaseLine.update");
    expect(edit).not.toContain("spareReceiptLine.update");
    expect(edit).toContain("before:");
    expect(edit).toContain("after:");
    const receive = readFileSync("src/app/(app)/spares/receive/page.tsx", "utf8");
    const orders = readFileSync("src/app/(app)/spares/orders/page.tsx", "utf8");
    const records = readFileSync("src/components/spare-records-board.tsx", "utf8");
    expect(receive).toContain("Edit order");
    expect(orders).toContain("Edit order");
    expect(records).toContain("Edit order");
  });
});
