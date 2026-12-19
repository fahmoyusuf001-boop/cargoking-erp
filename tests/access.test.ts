import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FullBl } from "../src/lib/bl-view";
import { projectBl } from "../src/lib/bl-view";
import { makePrincipal } from "../src/lib/permissions";

vi.mock("@/lib/session", () => ({ getCurrentUser: vi.fn() }));
vi.mock("@/lib/audit", () => ({ writeAudit: vi.fn() }));
vi.mock("@/server/queries", () => ({ loadRecord: vi.fn(), accountsSummary: vi.fn() }));
vi.mock("@/server/mutations", () => ({
  readyAction: vi.fn(),
  addCharge: vi.fn(),
  updateBl: vi.fn(),
  AppError: class AppError extends Error {
    status = 400;
  },
}));

import { getCurrentUser } from "@/lib/session";
import { accountsSummary, loadRecord } from "@/server/queries";
import { readyAction, updateBl } from "@/server/mutations";
import { GET as accountsGet } from "@/app/api/accounts/summary/route";
import { GET as blGet } from "@/app/api/bls/[id]/route";
import { POST as readyPost } from "@/app/api/bls/[id]/ready/route";
import { GET as facilitationGet } from "@/app/api/bls/[id]/facilitation/route";
import { POST as chargePost } from "@/app/api/bls/[id]/charges/route";
import { POST as updatePost } from "@/app/api/bls/[id]/update/route";

const SECRETS = ["424242.42", "313131.13", "515151.51", "616161.61", "717171.71", "818181.81", "919191.91", "121212.12", "141414.14", "151515.15", "129.15", "161616.16"];

function secretBl(): FullBl {
  return {
    id: "bl_1",
    blNumber: "DEMOBL-SECRET",
    fileType: "BL",
    clientName: "DEMO Harbour Traders Ltd",
    consigneeName: "DEMO Northline Commodities",
    cargoType: "CONTAINERISED",
    stage: "TRANSPORT",
    stageLabel: "6. Loading and transport",
    vessel: "DEMO VESSEL",
    voyage: "1",
    shippingLine: "DEMO Ocean Line",
    cfsOrPort: "DEMO Port",
    goodsDescription: "DEMO GOODS",
    commodityGroup: "DEMO GOODS",
    hsCode: "7304",
    eta: "2026-11-12",
    etaMonth: "2026-11",
    arrivalDate: "2026-11-18",
    pickupOrderDate: null,
    doDate: null,
    freeDays: 4,
    freeDaysEnd: "2026-11-24",
    freeDaysLeft: -5,
    allocatedTo: "Omar Said (DEMO Field)",
    allocatedToId: "field-user",
    closed: false,
    ready: false,
    readyViaOverride: false,
    overrideReason: null,
    missing: [
      { key: "pod", stage: "6", stageLabel: "Loading", label: "Proof of delivery is missing", module: "TRANSPORT", anchor: "transport" },
      { key: "charge_agency", stage: "8", stageLabel: "Invoicing", label: "Agency fee is not priced", module: "ACCOUNTS", anchor: "charges" },
      { key: "facilitation_release", stage: "4", stageLabel: "Release", label: "Facilitation at release is not confirmed", module: "ACCOUNTS", anchor: "facilitation" },
    ],
    deadline: "2026-11-24",
    entryOverdue: false,
    guaranteeDaysLeft: 1,
    invoiceOverdue: true,
    remarshallingRisk: true,
    containers: [
      {
        id: "c1",
        number: "DMOU2200001",
        size: "40",
        type: "HC",
        seal: "SEAL",
        weightKg: 18000,
        status: "DISCHARGED",
        station: "DEMO",
        dischargeDate: "2026-11-20",
        location: "DEMO Port",
        dg: false,
        shortLanding: false,
        freeDaysEnd: "2026-11-24",
        daysLeft: -5,
        guarantee: {
          depot: "DEMO Depot",
          type: "BANK_GUARANTEE",
          expiryDate: "2026-11-30",
          expiryVerified: false,
          dropStatus: "PENDING",
          dropDate: null,
          refundStatus: "pending",
          amount: 919191.91,
          refundAmount: 121212.12,
          currency: "KES",
        },
      },
    ],
    looseLines: [],
    trips: [
      {
        id: "t1",
        destination: "Kisumu",
        outsideNairobi: true,
        deliverySite: "DEMO yard",
        status: "PLANNED",
        loadingDate: null,
        deliveryDate: null,
        pod: false,
        truck: "DEMO 001K",
        driver: "DEMO Driver",
        outsideTransporter: null,
        pieces: null,
        tonnes: null,
        extraStatus: "missing",
        extraAmount: 141414.14,
        costs: [{ kind: "FUEL", amount: 151515.15, currency: "KES" }],
      },
    ],
    customs: {
      idfNumber: "IDF-DEMO",
      idfDate: null,
      icmsRef: null,
      entryNumber: "26DEMO0000001",
      entryDate: null,
      releaseDate: null,
      kebsStatus: null,
      dutyPaymentRef: "REF-ONLY",
      scanningBooked: false,
      scanningDone: false,
    },
    holds: [],
    charges: [
      { id: "ch1", kind: "AGENCY", label: "Agency", amount: 424242.42, currency: "KES", fxRate: 129.15, status: "PRICED", chargeClass: "FEE", paidAt: null, paymentRef: null },
    ],
    duty: { customsValue: 1, importDuty: 1, excise: 1, idf: 1, rdl: 1, vatBaseAmount: 1, vat: 1, total: 313131.13 },
    facilitation: [
      { id: "f1", amount: 717171.71, currency: "KES", fxRate: 1, paidAt: "2026-11-01", paidTo: "CFS", paidBy: "Omar", stage: "release", reason: "queue", approvedBy: null, pendingApproval: false, billedToClient: false, billLabel: null },
    ],
    invoices: [{ number: "CK-INV-9", status: "ISSUED", total: 515151.51, currency: "KES", dueAt: "2026-11-01", balance: 515151.51 }],
    deposits: [{ amount: 818181.81, currency: "KES", fxRate: 1, receivedAt: "2026-11-01", method: "BANK", reference: "DEP" }],
    profit: { spent: 1, billed: 2, profit: 616161.61 },
    clientBalance: 161616.16,
    paymentWords: { shipping: "pending", port: "pending", duty: "pending" },
    attachments: [
      { id: "a1", slotKey: "bl_copy", module: "DOCUMENTS", financial: false, fileName: "bl.pdf", version: 1, uploadedBy: "Halima", uploadedAt: "2026-11-01T00:00:00.000Z", superseded: false },
      { id: "a2", slotKey: "charge:ch1", module: "ACCOUNTS", financial: true, fileName: "invoice.pdf", version: 1, uploadedBy: "Wanjiku", uploadedAt: "2026-11-01T00:00:00.000Z", superseded: false },
    ],
    slotFilled: { bl_copy: true },
    notes: [],
    etaChanges: [],
  };
}

const ctx = { params: Promise.resolve({ id: "bl_1" }) };

describe("module projection", () => {
  it("removes every money field from a transport user", () => {
    const view = projectBl(secretBl(), makePrincipal(["TRANSPORT"]));
    const json = JSON.stringify(view);
    for (const secret of SECRETS) expect(json).not.toContain(secret);
    expect(view).not.toHaveProperty("charges");
    expect(view).not.toHaveProperty("facilitation");
    expect(view).not.toHaveProperty("profit");
    expect(view).not.toHaveProperty("invoices");
    expect(view.missingItems.every((item) => item.module !== "ACCOUNTS")).toBe(true);
    expect(view.missingItems.some((item) => item.key === "pod")).toBe(true);
    expect(view.payment.duty).toBe("pending");
    expect(json).toContain("18000");
  });

  it("keeps the amounts for an accountant", () => {
    const view = projectBl(secretBl(), makePrincipal(["ACCOUNTANT"]));
    expect(JSON.stringify(view)).toContain("424242.42");
    expect(view.facilitation?.[0].amount).toBe(717171.71);
    expect(view.missingItems.some((item) => item.module === "ACCOUNTS")).toBe(true);
  });

  it("shows the owner every gap", () => {
    const view = projectBl(secretBl(), makePrincipal(["OWNER"]));
    expect(view.missingCount).toBe(3);
  });
});

describe("API module guards", () => {
  beforeEach(() => {
    vi.mocked(accountsSummary).mockResolvedValue({ ok: true } as never);
    vi.mocked(loadRecord).mockResolvedValue({ full: secretBl(), record: {} } as never);
    vi.mocked(readyAction).mockResolvedValue(undefined as never);
    vi.mocked(updateBl).mockResolvedValue(undefined as never);
  });

  it("returns 403 and no summary for a field user", async () => {
    vi.mocked(getCurrentUser).mockResolvedValue(makePrincipal(["FIELD"], { id: "field-user" }));
    const response = await accountsGet();
    expect(response.status).toBe(403);
    expect(accountsSummary).not.toHaveBeenCalled();
    const body = await response.json();
    expect(JSON.stringify(body)).not.toContain("424242.42");
  });

  it("returns a BL without money fields for clearing", async () => {
    vi.mocked(getCurrentUser).mockResolvedValue(makePrincipal(["CLEARING_OFFICER"]));
    const response = await blGet(new Request("http://localhost/api/bls/bl_1"), ctx);
    expect(response.status).toBe(200);
    const body = await response.json();
    const json = JSON.stringify(body);
    for (const secret of SECRETS) expect(json).not.toContain(secret);
    expect(body.charges).toBeUndefined();
    expect(body.facilitation).toBeUndefined();
  });

  it("returns 403 when a field user opens someone else's file", async () => {
    vi.mocked(getCurrentUser).mockResolvedValue(makePrincipal(["FIELD"], { id: "someone-else" }));
    const response = await blGet(new Request("http://localhost/api/bls/bl_1"), ctx);
    expect(response.status).toBe(403);
  });

  it("returns 403 on the facilitation and charge APIs", async () => {
    vi.mocked(getCurrentUser).mockResolvedValue(makePrincipal(["TRANSPORT"]));
    expect((await facilitationGet(new Request("http://localhost/api/facilitation"), ctx)).status).toBe(403);
    const charge = await chargePost(
      new Request("http://localhost/api/charges", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ amount: "10", kind: "AGENCY" }) }),
      ctx,
    );
    expect(charge.status).toBe(403);
  });

  it("rejects a money update and an override from a non-owner", async () => {
    vi.mocked(getCurrentUser).mockResolvedValue(makePrincipal(["TRANSPORT"]));
    const update = await updatePost(
      new Request("http://localhost/api/bls/bl_1/update", {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ customsValue: "424242.42" }),
      }),
      ctx,
    );
    expect(update.status).toBe(403);
    expect(updateBl).not.toHaveBeenCalled();

    vi.mocked(getCurrentUser).mockResolvedValue(makePrincipal(["ACCOUNTANT"]));
    const ready = await readyPost(
      new Request("http://localhost/api/bls/bl_1/ready", {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ action: "override-ready", reason: "trying to skip the gate" }),
      }),
      ctx,
    );
    expect(ready.status).toBe(403);
    expect(readyAction).not.toHaveBeenCalled();
  });
});
