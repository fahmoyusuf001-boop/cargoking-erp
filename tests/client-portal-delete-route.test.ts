import { beforeEach, describe, expect, it, vi } from "vitest";
import { makePrincipal } from "@/lib/permissions";

vi.mock("@/lib/session", () => ({ getCurrentUser: vi.fn() }));
vi.mock("@/server/client-portal", () => ({
  approveClientPortal: vi.fn(),
  rejectClientPortal: vi.fn(),
  updateClientPortalScope: vi.fn(),
  setClientPortalSuspended: vi.fn(),
  deleteClientPortalAccount: vi.fn(),
}));

import { getCurrentUser } from "@/lib/session";
import { deleteClientPortalAccount } from "@/server/client-portal";
import { POST } from "@/app/api/admin/client-portal/route";

function request() {
  return new Request("http://local/api/admin/client-portal", {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({ action: "delete", userId: "client-1" }),
  });
}

describe("client portal delete route", () => {
  beforeEach(() => {
    vi.mocked(deleteClientPortalAccount).mockReset();
  });

  it("returns 403 for a non-admin and for a client", async () => {
    vi.mocked(getCurrentUser).mockResolvedValue(makePrincipal(["UPDATES"]));
    expect((await POST(request())).status).toBe(403);
    vi.mocked(getCurrentUser).mockResolvedValue(makePrincipal(["CLIENT"]));
    expect((await POST(request())).status).toBe(403);
    expect(deleteClientPortalAccount).not.toHaveBeenCalled();
  });

  it("lets an admin delete through the endpoint", async () => {
    vi.mocked(getCurrentUser).mockResolvedValue(makePrincipal(["OWNER"]));
    vi.mocked(deleteClientPortalAccount).mockResolvedValue(undefined);
    const response = await POST(request());
    expect(response.status).toBe(200);
    expect(deleteClientPortalAccount).toHaveBeenCalled();
  });
});
