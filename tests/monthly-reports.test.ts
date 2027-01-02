import { describe, expect, it, vi } from "vitest";
import ExcelJS from "exceljs";
import { clientBalanceRows, currencyTotals, monthlyReportDue, monthlyReportFileName, monthlyReportPreview, MONTHLY_REPORT_RECIPIENTS } from "@/lib/monthly-reports";
import { monthlyReportWorkbook } from "@/lib/monthly-report-xlsx";

vi.mock("@/lib/prisma", () => ({
  prisma: {
    $transaction: vi.fn(),
    monthlyReportSend: { findUnique: vi.fn(), create: vi.fn(), update: vi.fn() },
  },
}));
vi.mock("@/lib/mail", () => ({ sendMail: vi.fn() }));
vi.mock("@/server/monthly-report-data", () => ({ collectMonthlyReports: vi.fn() }));

import { prisma } from "@/lib/prisma";
import { sendMail } from "@/lib/mail";
import { collectMonthlyReports } from "@/server/monthly-report-data";
import { runMonthlyReports } from "@/server/monthly-reports";

describe("monthly report schedule", () => {
  it("waits until 7:00 AM EAT on the 1st and does not backfill months before December 2026", () => {
    expect(monthlyReportDue(new Date("2026-12-01T03:59:00.000Z"))).toBeNull();
    expect(monthlyReportDue(new Date("2026-12-01T04:00:00.000Z"))).toBeNull();
    expect(monthlyReportDue(new Date("2027-01-01T03:59:00.000Z"))).toBeNull();
    expect(monthlyReportDue(new Date("2027-01-01T04:00:00.000Z"))).toBe("2026-12");
    expect(monthlyReportDue(new Date("2027-01-02T06:00:00.000Z"))).toBe("2026-12");
    expect(MONTHLY_REPORT_RECIPIENTS).toEqual([
      "cargokingken@gmail.com",
      "fahmoyusuf001@gmail.com",
      "info@cargokingexp.co.ke",
    ]);
  });

  it("builds a workbook with a summary and one sheet per report", async () => {
    const sheets = [
      { name: "Monthly trips", title: "Monthly trips", headers: ["Net owed"], rows: [[100]], total: 100, notes: "unpaid" },
      { name: "Paid trips", title: "Paid trips", headers: ["Amount paid"], rows: [], total: 0, notes: "paid" },
      { name: "Fuel records", title: "Fuel", headers: ["Total Spend"], rows: [], total: 0, notes: "fuel" },
      { name: "Unpaid carried over", title: "Unpaid", headers: ["Net owed"], rows: [], total: 0, notes: "carry" },
      { name: "Client balances", title: "Balances", headers: ["Balance"], rows: [], total: 0, notes: "clients" },
      { name: "Deposits guarantees", title: "Deposits", headers: ["Amount"], rows: [], total: 0, notes: "deposits" },
      { name: "Empty returns", title: "Empty", headers: ["Detention USD"], rows: [], total: 0, notes: "empty" },
    ];
    const summary = sheets.map((sheet) => ({ name: sheet.name, rows: sheet.rows.length, total: String(sheet.total), notes: sheet.notes }));
    const buffer = await monthlyReportWorkbook("2026-12", sheets, summary);
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(buffer);
    expect(book.worksheets.map((sheet) => sheet.name)).toEqual([
      "Summary",
      "Monthly trips",
      "Paid trips",
      "Fuel records",
      "Unpaid carried over",
      "Client balances",
      "Deposits guarantees",
      "Empty returns",
    ]);
    expect(monthlyReportFileName("2026-12")).toBe("Cargoking_Monthly_Reports_2026-12.xlsx");
    expect(monthlyReportPreview("2026-12", summary).subject).toContain("December 2026");
    expect(monthlyReportPreview("2026-12", summary, ["Fuel records"]).subject).toContain("INCOMPLETE: Fuel records");
    expect(currencyTotals([{ amount: 50000, currency: "KES" }, { amount: 200, currency: "USD" }, { amount: 100, currency: "KES" }])).toBe("KES 50,100.00 · USD 200.00");
    expect(clientBalanceRows({
      statements: [{ id: "bl1", client: "KAISH", blNumber: "280409351", entryNumber: "26NBO1", total: 1000, received: 200, balance: 800 }],
      invoices: [
        { blId: "bl1", client: "KAISH", blNumber: "280409351", number: "INV-1", status: "ISSUED", total: 1000, received: 200, balance: 800 },
        { blId: "bl2", client: "MILKY", blNumber: "280409862", number: "INV-2", status: "ISSUED", total: 500, received: 100, balance: 400 },
      ],
    })).toEqual([
      ["KAISH", "280409351", "26NBO1", 1000, 200, 800],
      ["MILKY", "280409862", "INV-2", 500, 100, 400],
    ]);
  });

  it("sends once, skips a completed month, and retries a failed send", async () => {
    vi.mocked(prisma.$transaction).mockImplementation(async (fn) => fn({
      $queryRaw: vi.fn().mockResolvedValue([{ locked: true }]),
      monthlyReportSend: {
        findUnique: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockResolvedValue({}),
        update: vi.fn(),
      },
    } as never));
    vi.mocked(collectMonthlyReports).mockResolvedValue({
      sheets: [],
      summary: [{ name: "Monthly trips", rows: 0, total: "KES 0.00", notes: "" }],
      failed: [],
    });
    vi.mocked(sendMail).mockResolvedValue({ sent: true });
    vi.mocked(prisma.monthlyReportSend.update).mockResolvedValue({} as never);
    const first = await runMonthlyReports(new Date("2027-01-01T04:05:00.000Z"));
    expect(first).toEqual({ ran: true, monthKey: "2026-12", sent: true });
    expect(sendMail).toHaveBeenCalledWith(expect.objectContaining({
      to: "cargokingken@gmail.com",
      attachments: [expect.objectContaining({ filename: "Cargoking_Monthly_Reports_2026-12.xlsx" })],
    }));

    vi.mocked(prisma.$transaction).mockImplementation(async (fn) => fn({
      $queryRaw: vi.fn().mockResolvedValue([{ locked: true }]),
      monthlyReportSend: {
        findUnique: vi.fn().mockResolvedValue({ status: "SENT", attempts: 1, updatedAt: new Date() }),
        create: vi.fn(),
        update: vi.fn(),
      },
    } as never));
    vi.mocked(sendMail).mockClear();
    const again = await runMonthlyReports(new Date("2027-01-01T05:00:00.000Z"));
    expect(again.sent).toBe(false);
    expect(sendMail).not.toHaveBeenCalled();

    vi.mocked(prisma.$transaction).mockImplementation(async (fn) => fn({
      $queryRaw: vi.fn().mockResolvedValue([{ locked: true }]),
      monthlyReportSend: {
        findUnique: vi.fn().mockResolvedValue({ status: "FAILED", attempts: 1, updatedAt: new Date() }),
        create: vi.fn(),
        update: vi.fn().mockResolvedValue({}),
      },
    } as never));
    vi.mocked(sendMail).mockResolvedValue({ sent: false });
    const retry = await runMonthlyReports(new Date("2027-01-02T06:00:00.000Z"));
    expect(retry.sent).toBe(false);
    expect(prisma.monthlyReportSend.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: "FAILED" }) }));
  });

  it("retries a failed report and flags the email if it is still incomplete", async () => {
    vi.mocked(collectMonthlyReports).mockClear();
    vi.mocked(sendMail).mockClear();
    vi.mocked(prisma.$transaction).mockImplementation(async (fn) => fn({
      $queryRaw: vi.fn().mockResolvedValue([{ locked: true }]),
      monthlyReportSend: {
        findUnique: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockResolvedValue({}),
        update: vi.fn(),
      },
    } as never));
    vi.mocked(collectMonthlyReports).mockResolvedValue({
      sheets: [{ name: "Fuel records", title: "Fuel", headers: ["Error"], rows: [["failed"]], failed: true, notes: "failed" }],
      summary: [{ name: "Fuel records", rows: 0, total: "", notes: "failed" }],
      failed: ["Fuel records"],
    });
    vi.mocked(sendMail).mockResolvedValue({ sent: true });
    vi.mocked(prisma.monthlyReportSend.update).mockResolvedValue({} as never);
    const result = await runMonthlyReports(new Date("2027-01-01T04:05:00.000Z"));
    expect(result.sent).toBe(true);
    expect(collectMonthlyReports).toHaveBeenCalledTimes(3);
    expect(sendMail).toHaveBeenCalledWith(expect.objectContaining({ subject: expect.stringContaining("INCOMPLETE: Fuel records") }));
  });
});
