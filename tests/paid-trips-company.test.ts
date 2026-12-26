import { beforeEach, describe, expect, it, vi } from "vitest";
import { makePrincipal } from "../src/lib/permissions";
import { paidTripGroups } from "../src/lib/transport";

vi.mock("@/lib/session", () => ({ getCurrentUser: vi.fn() }));
vi.mock("@/server/transport-store", () => ({ monthlyTrips: vi.fn() }));
vi.mock("@/lib/transport-pdf", () => ({
  tripStatementPdf: vi.fn(async () => Buffer.from("pdf")),
  paidTripsPdf: vi.fn(async () => Buffer.from("paid")),
}));

import { getCurrentUser } from "@/lib/session";
import { paidTripsPdf } from "@/lib/transport-pdf";
import { monthlyTrips } from "@/server/transport-store";
import { GET } from "../src/app/api/transport/statement/route";

const clerk = makePrincipal(["TRANSPORT_CLERK"], { id: "clerk", name: "Clerk" });

const paidRows = [
  { id: "p1", owner: "AMEY", ownerKey: "amey", container: "MSKU1111111", paidAmount: 100000, date: "2026-12-02", truckLabel: "KAA1", emptyReturn: "EIR attached", blNumber: "BL1", client: "KAISH", destination: "Nairobi", paidOn: "2026-12-10", mode: "ONLINE", reference: "MPESA1", paidBy: "Accounts" },
  { id: "p2", owner: "AMEY", ownerKey: "amey", container: "MSKU2222222", paidAmount: 80000, date: "2026-12-03", truckLabel: "KAA2", emptyReturn: "EIR attached", blNumber: "BL2", client: "KAISH", destination: "Nairobi", paidOn: "2026-12-11", mode: "CASH", reference: "", paidBy: "Accounts" },
  { id: "p3", owner: "BSH Logistics", ownerKey: "bsh logistics", container: "Loose Cargo", paidAmount: 111610, date: "2026-12-04", truckLabel: "KCA904L", emptyReturn: "N/A (Loose Cargo)", blNumber: "BL3", client: "OTHER", destination: "Nairobi", paidOn: "2026-12-12", mode: "ONLINE", reference: "BANK1", paidBy: "Accounts" },
  { id: "p4", owner: "amey", ownerKey: "amey", container: "—", paidAmount: 5000, date: "2026-12-05", truckLabel: "KAA3", emptyReturn: "—", blNumber: "BL4", client: "KAISH", destination: "Nakuru", paidOn: "2026-12-13", mode: "CHEQUE", reference: "CHQ1", paidBy: "Accounts" },
];

describe("Paid trips by company", () => {
  beforeEach(() => {
    vi.mocked(getCurrentUser).mockResolvedValue(clerk);
    vi.mocked(paidTripsPdf).mockClear();
    vi.mocked(monthlyTrips).mockImplementation(async (_month, filters) => {
      const rows = paidRows.filter((row) => !filters?.owner || row.ownerKey === filters.owner.trim().toLowerCase() || row.owner === filters.owner);
      return { month: "2026-12", from: "2026-12-01", to: "2026-12-31", groups: [], rows, all: paidRows, alertBl: new Set() } as never;
    });
  });

  it("groups paid trips by transporter with trip, container, and amount paid totals", () => {
    expect(paidTripGroups(paidRows)).toEqual([
      { key: "amey", owner: "amey", trips: 3, containers: 2, paid: 185000 },
      { key: "bsh logistics", owner: "BSH Logistics", trips: 1, containers: 1, paid: 111610 },
    ]);
  });

  it("prints only one company's paid trips and that company's total", async () => {
    const response = await GET(new Request("http://local/api/transport/statement?month=2026-12&status=paid&owner=AMEY"));
    expect(response.status).toBe(200);
    expect(monthlyTrips).toHaveBeenCalledWith("2026-12", expect.objectContaining({ owner: "AMEY", status: "paid" }));
    const printed = vi.mocked(paidTripsPdf).mock.calls[0][0].rows;
    expect(printed.map((row) => row.blNumber)).toEqual(["BL1", "BL2", "BL4"]);
    expect(printed.reduce((sum, row) => sum + row.paidAmount, 0)).toBe(185000);
  });

  it("prints every filtered paid trip when no company is selected", async () => {
    const response = await GET(new Request("http://local/api/transport/statement?month=2026-12&status=paid"));
    expect(response.status).toBe(200);
    const printed = vi.mocked(paidTripsPdf).mock.calls[0][0].rows;
    expect(printed).toHaveLength(4);
    expect(printed.reduce((sum, row) => sum + row.paidAmount, 0)).toBe(296610);
  });
});
