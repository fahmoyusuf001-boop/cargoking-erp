import { execFileSync } from "child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PDFDocument } from "pdf-lib";
import {
  doStatusContainerCount,
  doStatusFilterSummary,
  doStatusPdfHref,
  doStatusSourceRows,
  doStatusViewTitle,
  filterDoStatusRows,
  parseDoStatusFilters,
  toDoStatusPdfRow,
  type DoStatusListRow,
} from "../src/lib/do-status-report";
import { doStatusPdf } from "../src/lib/do-status-pdf";
import { entryRegisteredAwaitingDo } from "../src/lib/office";
import { makePrincipal } from "../src/lib/permissions";

vi.mock("@/lib/session", () => ({ getCurrentUser: vi.fn() }));
vi.mock("@/server/flow-store", () => ({ listDelivery: vi.fn() }));

import { getCurrentUser } from "@/lib/session";
import { listDelivery } from "@/server/flow-store";
import { GET as doStatusPdfGet } from "@/app/api/export/do-status/route";

const today = "2026-12-27";

function row(over: Partial<DoStatusListRow> = {}): DoStatusListRow {
  return {
    id: "bl-open",
    blNumber: "DEMOBL-OPEN",
    containerBadge: "2X40FT",
    consigneeName: "DEMO Coastline Mills",
    destination: "NAIROBI",
    clientLabel: "KAISH",
    clearanceLabel: "CNT/PORT CLEARANCE",
    cargoType: "CONTAINERIZED",
    gateInDate: "2026-12-10",
    dischargeDate: "2026-12-09",
    shippingLine: "EVERGREEN",
    shippingDerived: null,
    doPaid: true,
    doPaidAt: "2026-12-20",
    entryNumber: "",
    storage: { daysLeft: -12, tone: "red" },
    summary: "2 containers",
    containers: [{ number: "DMOU7000001" }, { number: "DMOU7000002" }],
    lodged: false,
    issued: false,
    telexConfirmed: true,
    amount: 100,
    currency: "USD",
    ...over,
  };
}

function pdfText(buffer: Buffer): string {
  const dir = mkdtempSync(join(tmpdir(), "do-status-"));
  const file = join(dir, "report.pdf");
  writeFileSync(file, buffer);
  return execFileSync("pdftotext", ["-layout", file, "-"], { encoding: "utf8" });
}

describe("D.O Status views, filters and PDF", () => {
  it("lists entry-registered files whose D.O is not issued, including unpaid files", () => {
    expect(entryRegisteredAwaitingDo({ entryNumber: "26MBAIM408599579", issued: false })).toBe(true);
    expect(entryRegisteredAwaitingDo({ entryNumber: "26MBAIM408599579", issued: true })).toBe(false);
    expect(entryRegisteredAwaitingDo({ entryNumber: "  ", issued: false })).toBe(false);
    const statusRows = [row({ entryNumber: "26MBAIM1" })];
    const openRows = [
      row({ id: "paid", entryNumber: "26MBAIM1" }),
      row({ id: "unpaid", blNumber: "DEMOBL-FRESH", doPaid: false, lodged: false, entryNumber: "26MBAIM2", clientLabel: "BASHIR" }),
      row({ id: "issued", issued: true, entryNumber: "26MBAIM3" }),
      row({ id: "none", entryNumber: "" }),
    ];
    expect(doStatusSourceRows("entry-registered", statusRows, openRows).map((item) => item.id)).toEqual(["paid", "unpaid"]);
    expect(doStatusViewTitle("entry-registered")).toBe("Entry Registered - D.O Not Issued");
    expect(doStatusViewTitle("not-lodged")).toBe("Paid & Not Lodged");
  });

  it("keeps search, client, shipping line and delayed filters on every view", () => {
    const rows = [
      row({ id: "a", clientLabel: "KAISH", shippingLine: "MAERSK", dischargeDate: "2026-12-18", lodged: false }),
      row({ id: "b", blNumber: "DEMOBL-LATE", clientLabel: "ORIENT", shippingLine: "MSC", dischargeDate: "2026-12-24", lodged: true, lodgedAt: "2026-12-20T08:00:00.000Z" }),
      row({ id: "c", blNumber: "DEMOBL-OLD", clientLabel: "KAISH", shippingLine: "MAERSK", dischargeDate: "2026-12-01", lodged: false, containers: [{ number: "DMOU1100001" }] }),
    ];
    const filters = parseDoStatusFilters({ view: "not-lodged", client: "KAISH", line: "Maersk", delayed5d: "1", q: "DEMOBL" });
    expect(filterDoStatusRows(rows, filters, today).map((item) => item.id)).toEqual(["a", "c"]);
    expect(doStatusFilterSummary(filters)).toMatch(/Paid & Not Lodged/);
    expect(doStatusFilterSummary(filters)).toMatch(/Client: KAISH/);
    expect(doStatusFilterSummary(filters)).toMatch(/Shipping line: Maersk/);
    expect(doStatusFilterSummary(filters)).toMatch(/Delayed > 5 days: Yes/);
    expect(doStatusPdfHref(filters)).toContain("view=not-lodged");
    expect(doStatusPdfHref(filters)).toContain("client=KAISH");
    expect(doStatusContainerCount(rows)).toBe(5);
  });

  it("prints a landscape report with Nairobi time, totals, overdue storage and every matching row", async () => {
    const rows = Array.from({ length: 28 }, (_, index) => toDoStatusPdfRow(row({
      id: `r${index}`,
      blNumber: `DEMOBL-${String(index + 1).padStart(3, "0")}`,
      consigneeName: `DEMO Consignee ${index + 1}`,
      storage: { daysLeft: index === 0 ? -72 : 3, tone: index === 0 ? "red" : "green" },
      entryNumber: index % 2 ? "26MBAIM408599579" : "",
      entryRegisteredAt: index % 2 ? "2026-12-22T05:35:00.000Z" : null,
    }), today));
    const pdf = await doStatusPdf({
      title: "Paid & Not Lodged",
      note: "Paid delivery orders that have not been lodged.",
      filters: "View: Paid & Not Lodged  ·  Client: All my clients  ·  Shipping line: All shipping lines  ·  Search: none  ·  Delayed > 5 days: No",
      generatedAt: "27 Dec 2026, 22:10 EAT",
      generatedBy: "Amina Yusuf (DEMO Admin)",
      files: rows.length,
      containers: 56,
      rows,
    });
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
    const doc = await PDFDocument.load(pdf);
    expect(doc.getPageCount()).toBeGreaterThan(1);
    const size = doc.getPages()[0].getSize();
    expect(size.width).toBeGreaterThan(size.height);
    const text = pdfText(pdf);
    expect(text).toMatch(/CARGOKING EXPRESS LIMITED/);
    expect(text).toMatch(/Paid & Not Lodged/);
    expect(text).toMatch(/27 Dec 2026, 22:10 EAT/);
    expect(text).toMatch(/28 files/);
    expect(text).toMatch(/56 containers/);
    expect(text).toMatch(/DEMOBL-001/);
    expect(text).toMatch(/DEMOBL-028/);
    expect(text).toMatch(/72 overdue/);
    expect(text).toMatch(/Page 1 of/);
    expect(text).toMatch(/Gate In/);
    expect(text).toMatch(/D.O Current Status/);
    expect(text).toMatch(/Days since/);
    expect(text).toMatch(/discharge/);
  });

  it("titles the Entry Registered report as registered entry and D.O not issued", async () => {
    const pdf = await doStatusPdf({
      title: doStatusViewTitle("entry-registered"),
      note: "Shipments whose entry is registered and whose D.O has not been issued, for whatever reason.",
      filters: doStatusFilterSummary(parseDoStatusFilters({ view: "entry-registered", client: "KAISH" })),
      generatedAt: "27 Dec 2026, 22:10 EAT",
      generatedBy: "Hassan Ali (DEMO Delivery)",
      files: 1,
      containers: 2,
      rows: [toDoStatusPdfRow(row({ entryNumber: "26MBAIM408599579", entryRegisteredAt: "2026-12-22T05:35:00.000Z" }), today)],
    });
    const text = pdfText(pdf);
    expect(text).toMatch(/Entry Registered/);
    expect(text).toMatch(/D.O Not Issued/);
    expect(text).toMatch(/26MBAIM408599579/);
    expect(text).toMatch(/Client: KAISH/);
  });
});

describe("D.O Status PDF access", () => {
  beforeEach(() => {
    vi.mocked(getCurrentUser).mockReset();
    vi.mocked(listDelivery).mockReset();
  });

  it("requires sign-in and Delivery Order view access", async () => {
    vi.mocked(getCurrentUser).mockResolvedValue(null);
    const signedOut = await doStatusPdfGet(new Request("http://local/api/export/do-status?view=not-lodged"));
    expect(signedOut.status).toBe(401);

    vi.mocked(getCurrentUser).mockResolvedValue(makePrincipal(["UPDATES"]));
    const denied = await doStatusPdfGet(new Request("http://local/api/export/do-status?view=not-lodged"));
    expect(denied.status).toBe(403);
    expect(listDelivery).not.toHaveBeenCalled();
  });

  it("returns a downloadable PDF of every filtered Paid & Not Lodged row", async () => {
    vi.mocked(getCurrentUser).mockResolvedValue(makePrincipal(["DELIVERY"], { name: "Hassan Ali (DEMO Delivery)" }));
    vi.mocked(listDelivery).mockResolvedValue({
      today,
      rows: [
        row({ id: "keep", blNumber: "DEMOBL-OPEN", lodged: false }),
        row({ id: "skip", blNumber: "DEMOBL-LODGED", lodged: true, lodgedAt: "2026-12-26T08:00:00.000Z" }),
      ],
    } as Awaited<ReturnType<typeof listDelivery>>);
    const response = await doStatusPdfGet(new Request("http://local/api/export/do-status?view=not-lodged&download=1"));
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/pdf");
    expect(response.headers.get("content-disposition")).toMatch(/attachment/);
    const bytes = Buffer.from(await response.arrayBuffer());
    expect(bytes.subarray(0, 5).toString()).toBe("%PDF-");
    const text = pdfText(bytes);
    expect(text).toMatch(/DEMOBL-OPEN/);
    expect(text).not.toMatch(/DEMOBL-LODGED/);
    expect(listDelivery).toHaveBeenCalledWith(expect.objectContaining({ roleKeys: ["DELIVERY"] }), "status");
  });

  it("loads open delivery files for the Entry Registered PDF", async () => {
    vi.mocked(getCurrentUser).mockResolvedValue(makePrincipal(["OWNER"], { name: "Amina Yusuf (DEMO Admin)" }));
    vi.mocked(listDelivery).mockImplementation(async (_user, tab) => ({
      today,
      rows: tab === "open"
        ? [row({ id: "fresh", blNumber: "DEMOBL-FRESH", doPaid: false, entryNumber: "26MBAIM2002" })]
        : [row({ id: "paid", blNumber: "DEMOBL-OPEN", entryNumber: "" })],
    }) as Awaited<ReturnType<typeof listDelivery>>);
    const response = await doStatusPdfGet(new Request("http://local/api/export/do-status?view=entry-registered"));
    expect(response.status).toBe(200);
    expect(response.headers.get("content-disposition")).toMatch(/inline/);
    const text = pdfText(Buffer.from(await response.arrayBuffer()));
    expect(text).toMatch(/Entry Registered/);
    expect(text).toMatch(/DEMOBL-FRESH/);
    expect(text).not.toMatch(/DEMOBL-OPEN/);
    expect(listDelivery).toHaveBeenCalledWith(expect.anything(), "open");
  });
});

describe("D.O Status page actions", () => {
  it("shows Print PDF, Download PDF and the Entry Registered view", () => {
    const page = readFileSync("src/app/(app)/delivery/page.tsx", "utf8");
    const actions = readFileSync("src/components/do-status-pdf-actions.tsx", "utf8");
    expect(page).toContain("DoStatusPdfActions");
    expect(page).toContain('label: "Entry Registered"');
    expect(page).toContain('view === "entry-registered"');
    expect(actions).toContain("Print PDF");
    expect(actions).toContain("Download PDF");
  });
});
