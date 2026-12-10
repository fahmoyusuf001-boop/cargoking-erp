import { beforeEach, describe, expect, it, vi } from "vitest";
import { Readable } from "stream";
import { makePrincipal } from "../src/lib/permissions";

vi.mock("@/lib/session", () => ({ getCurrentUser: vi.fn() }));
vi.mock("@/lib/audit", () => ({ writeAudit: vi.fn() }));
vi.mock("@/lib/storage", () => ({ openStored: vi.fn(), storageMode: vi.fn() }));
vi.mock("@/lib/prisma", () => ({
  prisma: { attachment: { findUnique: vi.fn() } },
}));

import { getCurrentUser } from "@/lib/session";
import { openStored } from "@/lib/storage";
import { prisma } from "@/lib/prisma";
import { GET } from "@/app/api/attachments/[id]/route";

const ctx = { params: Promise.resolve({ id: "inv1" }) };

describe("charge invoices", () => {
  beforeEach(() => {
    vi.mocked(prisma.attachment.findUnique).mockResolvedValue({
      id: "inv1",
      slotKey: "invoice:shipping",
      financial: true,
      fileName: "shipping.pdf",
      mimeType: "application/pdf",
      storagePath: "local/shipping.pdf",
    } as never);
    vi.mocked(openStored).mockResolvedValue(Readable.from(["pdf"]) as never);
  });

  it("returns 403 to the updates team and does not open the file", async () => {
    vi.mocked(getCurrentUser).mockResolvedValue(makePrincipal(["UPDATES"]));
    const response = await GET(new Request("http://localhost/api/attachments/inv1"), ctx);
    expect(response.status).toBe(403);
    expect(openStored).not.toHaveBeenCalled();
  });

  it("lets accounts download the invoice", async () => {
    vi.mocked(getCurrentUser).mockResolvedValue(makePrincipal(["ACCOUNTANT"]));
    const response = await GET(new Request("http://localhost/api/attachments/inv1"), ctx);
    expect(response.status).toBe(200);
    expect(openStored).toHaveBeenCalledWith("local/shipping.pdf");
  });
});
