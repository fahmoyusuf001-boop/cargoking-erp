import { readFileSync } from "fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DESTINATION_NOT_LISTED, destinationChoiceIssue, destinationLabel, listedDestination } from "../src/lib/office";
import { makePrincipal } from "../src/lib/permissions";

vi.mock("@/lib/prisma", () => ({
  prisma: {
    user: { findUnique: vi.fn() },
    billOfLading: { findFirst: vi.fn(), findUnique: vi.fn(), update: vi.fn() },
    tripRate: { findMany: vi.fn() },
    accountingSheet: { updateMany: vi.fn() },
  },
}));

vi.mock("@/server/client-access", () => ({
  visibleFileId: vi.fn(async () => "bl-1"),
  officeAccessWhere: vi.fn(async () => ({})),
  viewerPrincipal: vi.fn(),
}));

import { prisma } from "@/lib/prisma";
import { OfficeError, saveFinalDestinationTown } from "../src/server/office-store";

const updatesUser = {
  id: "updates-1",
  name: "Updates",
  email: "updates@demo.cargoking.test",
  updatesEditor: true,
  roles: [{ role: { key: "UPDATES" } }],
};

describe("destination display and Transport list", () => {
  it("shows a dash when the Updates destination is blank and never invents a town", () => {
    expect(destinationLabel("")).toBe("—");
    expect(destinationLabel(null)).toBe("—");
    expect(destinationLabel("  athi   river ")).toBe("ATHI RIVER");
  });

  it("accepts a Transport destination and rejects a town that is not on the list", () => {
    const towns = ["Nairobi", "Eldoret"];
    expect(listedDestination("nairobi", towns)).toBe("Nairobi");
    expect(destinationChoiceIssue("eldoret", towns)).toBeNull();
    expect(destinationChoiceIssue("Kisumu", towns)).toBe(DESTINATION_NOT_LISTED);
    expect(destinationChoiceIssue("OLD TOWN", towns, "OLD TOWN")).toBeNull();
    expect(destinationChoiceIssue("Kisumu", towns, "OLD TOWN")).toBe(DESTINATION_NOT_LISTED);
  });

  it("puts Destination on Delivery Order, every Field Loading tab, and Accounting Statements", () => {
    const delivery = readFileSync("src/app/(app)/delivery/page.tsx", "utf8");
    const field = readFileSync("src/app/(app)/field-loading/page.tsx", "utf8");
    const fieldPdf = readFileSync("src/app/api/field-loading/pdf/route.ts", "utf8");
    const statements = readFileSync("src/app/(app)/accounting/page.tsx", "utf8");
    const statementPdf = readFileSync("src/lib/office-export.ts", "utf8");
    expect(delivery).toContain("<th>Destination</th>");
    expect(delivery).toContain("destination");
    const plan = readFileSync("src/components/field-loading-plan.tsx", "utf8");
    expect(field.match(/<th>Destination<\/th>/g)?.length).toBe(2);
    expect(readFileSync("src/components/gate-out-board.tsx", "utf8")).toContain("<th>Destination</th>");
    expect(plan).toContain("<th>Destination</th>");
    expect(fieldPdf.match(/"Destination"/g)?.length).toBe(4);
    expect(fieldPdf).toContain("Driver Number");
    expect(fieldPdf).toContain("Entry Number");
    expect(readFileSync("src/components/gate-out-board.tsx", "utf8")).toContain("<th>Entry Number</th>");
    expect(readFileSync("src/lib/gate-pass-pdf.ts", "utf8")).toContain("Entry Number");
    expect(statements).toContain("<th>Destination</th>");
    expect(statementPdf).toContain("Destination:");
  });
});

describe("Updates destination save", () => {
  beforeEach(() => {
    vi.mocked(prisma.billOfLading.update).mockClear();
    vi.mocked(prisma.user.findUnique).mockResolvedValue(updatesUser as never);
    vi.mocked(prisma.billOfLading.findFirst).mockResolvedValue({ id: "bl-1", officeClient: "KAISH", officeClientOther: null } as never);
    vi.mocked(prisma.billOfLading.findUnique).mockResolvedValue({ finalDestinationTown: null, closedAt: null } as never);
    vi.mocked(prisma.tripRate.findMany).mockResolvedValue([{ name: "Nairobi" }, { name: "Eldoret" }] as never);
    vi.mocked(prisma.billOfLading.update).mockResolvedValue({} as never);
    vi.mocked(prisma.accountingSheet.updateMany).mockResolvedValue({ count: 0 } as never);
  });

  it("lets the Updates team save a destination that is already on the Transport list", async () => {
    const saved = await saveFinalDestinationTown("updates-1", "bl-1", "eldoret");
    expect(saved.finalDestinationTown).toBe("ELDORET");
    expect(prisma.billOfLading.update).toHaveBeenCalledWith({ where: { id: "bl-1" }, data: { finalDestinationTown: "ELDORET" } });
  });

  it("rejects a destination that is not on the Transport list with the Admin message", async () => {
    await expect(saveFinalDestinationTown("updates-1", "bl-1", "Kisumu")).rejects.toMatchObject({
      message: DESTINATION_NOT_LISTED,
      status: 400,
    });
    expect(prisma.billOfLading.update).not.toHaveBeenCalled();
    expect(OfficeError).toBeTruthy();
    expect(makePrincipal(["UPDATES"]).roleKeys).toContain("UPDATES");
  });
});
