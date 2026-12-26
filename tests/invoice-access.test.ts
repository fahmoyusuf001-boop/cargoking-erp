import { beforeEach, describe, expect, it, vi } from "vitest";
import { makePrincipal } from "../src/lib/permissions";

vi.mock("@/lib/session", () => ({ getCurrentUser: vi.fn() }));
vi.mock("@/lib/audit", () => ({ writeAudit: vi.fn() }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    attachment: { findUnique: vi.fn() },
    billOfLading: { findFirst: vi.fn() },
    clientAssignment: { findMany: vi.fn() },
  },
}));
vi.mock("@/server/client-access", () => ({
  visibleFileId: vi.fn(async () => "bl1"),
}));

import { getCurrentUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { GET } from "@/app/api/attachments/[id]/route";

const ctx = { params: Promise.resolve({ id: "inv1" }) };

describe("charge invoices", () => {
  beforeEach(() => {
    vi.mocked(prisma.attachment.findUnique).mockResolvedValue({
      id: "inv1",
      blId: "bl1",
      slotKey: "invoice:shipping",
      module: "ACCOUNTS",
      financial: true,
      fileName: "shipping.pdf",
      mimeType: "application/pdf",
      missingNote: null,
      storedFile: { bytes: Buffer.from("pdf"), mimeType: "application/pdf" },
    } as never);
  });

  it("returns 403 to the updates team and does not open the file", async () => {
    vi.mocked(getCurrentUser).mockResolvedValue(makePrincipal(["UPDATES"]));
    const response = await GET(new Request("http://localhost/api/attachments/inv1"), ctx);
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ error: expect.stringMatching(/access/i) });
  });

  it("lets accounts download the invoice from the database", async () => {
    vi.mocked(getCurrentUser).mockResolvedValue(makePrincipal(["ACCOUNTANT"]));
    const response = await GET(new Request("http://localhost/api/attachments/inv1"), ctx);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/pdf");
    expect(response.headers.get("content-disposition")).toContain("shipping.pdf");
    expect(await response.text()).toBe("pdf");
  });

  it("tells the reader when the file was lost", async () => {
    vi.mocked(getCurrentUser).mockResolvedValue(makePrincipal(["ACCOUNTANT"]));
    vi.mocked(prisma.attachment.findUnique).mockResolvedValue({
      id: "inv1",
      blId: "bl1",
      slotKey: "invoice:shipping",
      module: "ACCOUNTS",
      financial: true,
      fileName: "shipping.pdf",
      mimeType: "application/pdf",
      missingNote: "File lost in server restart - please re-upload",
      storedFile: null,
    } as never);
    const response = await GET(new Request("http://localhost/api/attachments/inv1"), ctx);
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "File lost in server restart - please re-upload" });
  });
});
