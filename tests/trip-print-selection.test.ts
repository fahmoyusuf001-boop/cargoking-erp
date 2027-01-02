import { beforeEach, describe, expect, it, vi } from "vitest";
import { makePrincipal } from "../src/lib/permissions";
import { rowsForTripPrint, tripIdsFromQuery, tripPrintHref, tripPrintLabel, tripPrintTotals } from "../src/lib/transport-print";

vi.mock("@/lib/session", () => ({ getCurrentUser: vi.fn() }));
vi.mock("@/server/transport-store", () => ({ monthlyTrips: vi.fn() }));
vi.mock("@/lib/transport-pdf", () => ({
  tripStatementPdf: vi.fn(async () => Buffer.from("pdf")),
  paidTripsPdf: vi.fn(async () => Buffer.from("paid")),
}));

import { getCurrentUser } from "@/lib/session";
import { tripStatementPdf } from "@/lib/transport-pdf";
import { monthlyTrips } from "@/server/transport-store";
import { GET } from "../src/app/api/transport/statement/route";

const clerk = makePrincipal(["TRANSPORT_CLERK"], { id: "clerk", name: "Clerk" });

function trip(id: string, net: number, fuel = 1000) {
  return {
    id,
    date: "2026-12-10",
    due: "2026-12-24",
    truckLabel: `KAA${id}`,
    container: `CONT${id}`,
    emptyReturn: "EIR attached",
    blNumber: `BL${id}`,
    client: "KAISH",
    owner: "AMEY",
    destination: "Nairobi",
    base: net + fuel,
    extra: 0,
    fuel,
    net,
    paidAmount: 0,
    paidOn: null,
    mode: "",
    reference: "",
    paidBy: "",
  };
}

const ameyTrips = Array.from({ length: 10 }, (_, index) => trip(`t${index + 1}`, 10000 + index * 100, 500 + index));

describe("Monthly Trips print selection", () => {
  beforeEach(() => {
    vi.mocked(getCurrentUser).mockResolvedValue(clerk);
    vi.mocked(monthlyTrips).mockResolvedValue({
      month: "2026-12",
      from: "2026-12-01",
      to: "2026-12-31",
      groups: [],
      rows: ameyTrips,
      all: ameyTrips,
      alertBl: new Set(),
    } as never);
    vi.mocked(tripStatementPdf).mockClear();
  });

  it("prints only the selected AMEY trips and sums their totals", async () => {
    const selected = rowsForTripPrint(ameyTrips, ["t2", "t5", "t9"]);
    expect(selected.map((row) => row.id)).toEqual(["t2", "t5", "t9"]);
    expect(tripPrintTotals(selected)).toEqual({
      trips: 3,
      base: selected.reduce((sum, row) => sum + row.base, 0),
      extra: 0,
      fuel: selected.reduce((sum, row) => sum + row.fuel, 0),
      mileage: 0,
      net: selected.reduce((sum, row) => sum + row.net, 0),
    });
    expect(tripPrintLabel(3)).toBe("Print Selected (3)");
    expect(tripPrintHref("/api/transport/statement?month=2026-12&owner=AMEY", ["t2", "t5", "t9"])).toContain("ids=t2%2Ct5%2Ct9");

    const response = await GET(new Request("http://local/api/transport/statement?month=2026-12&owner=AMEY&status=unpaid&ids=t2,t5,t9"));
    expect(response.status).toBe(200);
    expect(tripStatementPdf).toHaveBeenCalledWith(expect.objectContaining({
      owner: "AMEY",
      rows: [
        expect.objectContaining({ truck: "KAAt2", net: ameyTrips[1].net, fuel: ameyTrips[1].fuel }),
        expect.objectContaining({ truck: "KAAt5", net: ameyTrips[4].net, fuel: ameyTrips[4].fuel }),
        expect.objectContaining({ truck: "KAAt9", net: ameyTrips[8].net, fuel: ameyTrips[8].fuel }),
      ],
    }));
    const printed = vi.mocked(tripStatementPdf).mock.calls[0][0].rows;
    expect(printed).toHaveLength(3);
    expect(tripPrintTotals(printed).net).toBe(ameyTrips[1].net + ameyTrips[4].net + ameyTrips[8].net);
    expect(tripPrintTotals(printed).fuel).toBe(ameyTrips[1].fuel + ameyTrips[4].fuel + ameyTrips[8].fuel);
  });

  it("prints every filtered trip when none are selected", async () => {
    expect(tripIdsFromQuery("")).toEqual([]);
    expect(rowsForTripPrint(ameyTrips, [])).toHaveLength(10);
    expect(tripPrintLabel(0)).toBe("Print PDF");
    expect(tripPrintHref("/api/transport/statement?month=2026-12&owner=AMEY", [])).toBe("/api/transport/statement?month=2026-12&owner=AMEY");

    const response = await GET(new Request("http://local/api/transport/statement?month=2026-12&owner=AMEY&status=unpaid"));
    expect(response.status).toBe(200);
    const printed = vi.mocked(tripStatementPdf).mock.calls[0][0].rows;
    expect(printed).toHaveLength(10);
    expect(printed.map((row) => row.truck)).toEqual(ameyTrips.map((row) => row.truckLabel));
    expect(tripPrintTotals(printed).net).toBe(ameyTrips.reduce((sum, row) => sum + row.net, 0));
  });
});
