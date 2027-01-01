import { execFileSync } from "child_process";
import { mkdtempSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ownFleetPdfFileName, ownFleetStageLabel, type OwnFleetMatchRow } from "../src/lib/own-fleet-loads";
import { ownFleetLoadsPdf, ownFleetPdfCells, ownFleetReservationStatus, selectOwnFleetPdfRows } from "../src/lib/own-fleet-pdf";
import { makePrincipal } from "../src/lib/permissions";

vi.mock("@/lib/session", () => ({ getCurrentUser: vi.fn() }));
vi.mock("@/server/own-fleet-loads", () => ({ listOwnFleetLoads: vi.fn() }));

import { getCurrentUser } from "@/lib/session";
import { listOwnFleetLoads } from "@/server/own-fleet-loads";
import { GET as ownFleetPdfGet } from "@/app/api/own-fleet/pdf/route";

function row(partial: Partial<OwnFleetMatchRow> & Pick<OwnFleetMatchRow, "containerId" | "containerNumber">): OwnFleetMatchRow {
  return {
    blId: "bl1",
    blNumber: "BL-LIGHT-1",
    client: "KAISH",
    consignee: "DEMO Inland Mills",
    partyLabel: "DEMO Inland Mills",
    entryLabel: "26MBAIM406890800 - 31/12/2026",
    weightKg: 18400,
    destination: "NAIROBI",
    stage: "pending",
    stageLabel: ownFleetStageLabel("pending", null),
    missing: null,
    noticeStage: "ready",
    station: "FOCUS",
    stationKey: "foc",
    stationBadge: "FOCUS",
    daysSinceDo: 2,
    reservedByName: null,
    reservedAt: null,
    reservedById: null,
    ...partial,
  };
}

function pdfText(buffer: Buffer): string {
  const dir = mkdtempSync(join(tmpdir(), "own-fleet-pdf-"));
  const file = join(dir, "loads.pdf");
  writeFileSync(file, buffer);
  return execFileSync("pdftotext", ["-layout", file, "-"], { encoding: "utf8" });
}

describe("own-fleet light load PDF", () => {
  it("names the file with the Nairobi date and selected count", () => {
    expect(ownFleetPdfFileName("2027-01-01", 3)).toBe("CK LIGHT LOADS 01-01-2027 (3).pdf");
  });

  it("lists the same columns as the panel and only the selected containers", () => {
    const rows = [
      row({ containerId: "a", containerNumber: "CKLU1000001" }),
      row({ containerId: "b", containerNumber: "CKLU1000002", reservedByName: "Reene", reservedById: "reene" }),
      row({ containerId: "c", containerNumber: "CKLU1000003", stationKey: "mct", stationBadge: "MCT" }),
    ];
    expect(selectOwnFleetPdfRows(rows, ["b", "a"]).map((item) => item.containerId)).toEqual(["a", "b"]);
    expect(ownFleetReservationStatus(rows[1])).toBe("Reserved by Reene");
    expect(ownFleetPdfCells(rows[0])).toEqual([
      "CKLU1000001",
      "BL-LIGHT-1",
      "DEMO Inland Mills",
      "26MBAIM406890800 - 31/12/2026",
      "18,400",
      "NAIROBI",
      "Pending Loading",
      "FOCUS",
      "2",
      "Not reserved",
    ]);
  });

  it("prints the letterhead and the selected container columns", async () => {
    const pdf = await ownFleetLoadsPdf({
      rows: [row({ containerId: "a", containerNumber: "CKLU1000001", reservedByName: "Reene" })],
      printedAt: "01 Jan 2027, 08:20",
      stationLabel: "FOCUS",
    });
    const text = pdfText(pdf);
    expect(text).toMatch(/CARGOKING EXPRESS LIMITED/);
    expect(text).toMatch(/Light loads for CK trucks/);
    expect(text).toMatch(/Container/);
    expect(text).toMatch(/Consignee/);
    expect(text).toMatch(/Weight \(kg\)/);
    expect(text).toMatch(/Days since D\.O\./);
    expect(text).toMatch(/Reservation/);
    expect(text).toMatch(/CKLU1000001/);
    expect(text).toMatch(/26MBAIM406890800/);
    expect(text).toMatch(/31\/12\/2026/);
    expect(text).toMatch(/Reserved by Reene/);
    expect(text).toMatch(/FOCUS/);
  });
});

describe("own-fleet PDF route", () => {
  beforeEach(() => {
    vi.mocked(getCurrentUser).mockReset();
    vi.mocked(listOwnFleetLoads).mockReset();
  });

  it("requires sign-in and own-fleet access, and does not load the board when denied", async () => {
    vi.mocked(getCurrentUser).mockResolvedValue(null);
    const signedOut = await ownFleetPdfGet(new Request("http://local/api/own-fleet/pdf?selected=a"));
    expect(signedOut.status).toBe(401);

    vi.mocked(getCurrentUser).mockResolvedValue(makePrincipal(["TRANSPORT_CLERK"]));
    const denied = await ownFleetPdfGet(new Request("http://local/api/own-fleet/pdf?selected=a"));
    expect(denied.status).toBe(403);
    expect(listOwnFleetLoads).not.toHaveBeenCalled();
  });

  it("returns only selected containers on the current station and does not change reservations", async () => {
    vi.mocked(getCurrentUser).mockResolvedValue(makePrincipal(["TRANSPORT_CLERK"], { ownFleetAllocator: true }));
    vi.mocked(listOwnFleetLoads).mockResolvedValue({
      settings: { destinations: [], allowedTruckOwners: [] },
      unknownWeight: 0,
      rows: [
        row({ containerId: "a", containerNumber: "CKLU1000001" }),
        row({ containerId: "b", containerNumber: "CKLU1000002", stationKey: "mct", stationBadge: "MCT" }),
      ],
    });
    const empty = await ownFleetPdfGet(new Request("http://local/api/own-fleet/pdf"));
    expect(empty.status).toBe(400);

    const response = await ownFleetPdfGet(new Request("http://local/api/own-fleet/pdf?selected=a,b&station=foc&download=1"));
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/pdf");
    expect(response.headers.get("content-disposition")).toContain("CK LIGHT LOADS");
    expect(response.headers.get("content-disposition")).toContain("(1).pdf");
    expect(response.headers.get("content-disposition")).toMatch(/^attachment/);
    const text = pdfText(Buffer.from(await response.arrayBuffer()));
    expect(text).toMatch(/CKLU1000001/);
    expect(text).not.toMatch(/CKLU1000002/);
    expect(listOwnFleetLoads).toHaveBeenCalledTimes(1);
  });
});
