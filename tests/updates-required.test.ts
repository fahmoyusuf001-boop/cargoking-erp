import { beforeEach, describe, expect, it, vi } from "vitest";
import { CONTAINER_WEIGHT_REQUIRED, DESTINATION_REQUIRED } from "../src/lib/office";
import { containerSummary } from "../src/lib/field-loading";
import { makePrincipal } from "../src/lib/permissions";

vi.mock("@/lib/prisma", () => ({
  prisma: {
    user: { findUnique: vi.fn() },
    billOfLading: { findMany: vi.fn(async () => []), findUnique: vi.fn(), create: vi.fn(), update: vi.fn() },
    tripRate: { findMany: vi.fn(async () => [{ name: "Nairobi" }, { name: "Eldoret" }]) },
    container: { findMany: vi.fn(async () => []) },
    client: { findFirst: vi.fn(), create: vi.fn() },
    consignee: { findFirst: vi.fn(), create: vi.fn() },
    shippingLine: { findFirst: vi.fn() },
  },
}));

vi.mock("@/lib/session", () => ({ getCurrentUser: vi.fn() }));

import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/session";
import { saveUpdateFile } from "../src/server/office-store";
import { POST } from "../src/app/api/updates/route";

const editor = {
  id: "updates-1",
  name: "Updates",
  email: "updates@demo.cargoking.test",
  updatesEditor: true,
  roles: [{ role: { key: "UPDATES" } }],
};

const base = {
  blNumber: "TESTBL12345",
  consigneeName: "DEMO Consignee",
  client: "KAISH",
  cargoType: "CONTAINERIZED" as const,
  dateReceived: "2026-12-20",
  eta: "2026-12-22",
  goodsDescription: "DEMO GOODS",
  dangerousCargo: "no",
  containers: [{ size: "40FT", number: "DMOU1234567", kind: "GENERAL", weightKg: "26800" }],
  weightKg: null,
  cbm: null,
  finalDestinationTown: "NAIROBI",
};

describe("Updates required destination and container weight", () => {
  beforeEach(() => {
    vi.mocked(prisma.user.findUnique).mockResolvedValue(editor as never);
    vi.mocked(getCurrentUser).mockResolvedValue(makePrincipal(["UPDATES"], { id: "updates-1", updatesEditor: true }));
  });

  it("rejects a new Updates file with no Final Destination Town", async () => {
    await expect(saveUpdateFile({ ...base, finalDestinationTown: "" }, undefined, "updates-1")).rejects.toMatchObject({
      message: DESTINATION_REQUIRED,
      status: 400,
    });
    const response = await POST(new Request("http://local/api/updates", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...base, finalDestinationTown: "" }),
    }));
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: DESTINATION_REQUIRED });
  });

  it("rejects a containerized Updates file when a container has no Weight (KG)", async () => {
    await expect(saveUpdateFile({
      ...base,
      containers: [{ size: "40FT", number: "DMOU1234567", kind: "GENERAL", weightKg: "" }],
    }, undefined, "updates-1")).rejects.toMatchObject({
      message: CONTAINER_WEIGHT_REQUIRED,
      status: 400,
    });
    const response = await POST(new Request("http://local/api/updates", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...base, containers: [{ size: "40FT", number: "DMOU1234567", kind: "GENERAL", weightKg: "0" }] }),
    }));
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "Container weight must be a positive number of kg" });
  });

  it("keeps a saved weight beside the container number for Field Loading", () => {
    expect(containerSummary([{ number: "DMOU7000001", weightKg: 26800 }, { number: "DMOU7000002", weightKg: 30500 }])).toBe("2 · DMOU7000001(W-26.8t), DMOU7000002(W-30.5t)");
  });
});
