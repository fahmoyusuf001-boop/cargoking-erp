import { beforeEach, describe, expect, it, vi } from "vitest";
import { DESTINATION_NOT_LISTED } from "../src/lib/office";
import { makePrincipal } from "../src/lib/permissions";

vi.mock("@/lib/session", () => ({ getCurrentUser: vi.fn() }));
vi.mock("@/server/office-store", async () => {
  const actual = await vi.importActual<typeof import("../src/server/office-store")>("../src/server/office-store");
  return { ...actual, saveFinalDestinationTown: vi.fn() };
});

import { getCurrentUser } from "@/lib/session";
import { OfficeError, saveFinalDestinationTown } from "@/server/office-store";
import { POST } from "../src/app/api/updates/destination/route";

describe("Updates destination API", () => {
  beforeEach(() => {
    vi.mocked(getCurrentUser).mockResolvedValue(makePrincipal(["UPDATES"], { id: "updates-1", updatesEditor: true }));
  });

  it("returns the saved Transport destination", async () => {
    vi.mocked(saveFinalDestinationTown).mockResolvedValue({ finalDestinationTown: "ELDORET", previous: "" });
    const response = await POST(new Request("http://local/api/updates/destination", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ blId: "bl-1", finalDestinationTown: "Eldoret" }),
    }));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ ok: true, finalDestinationTown: "ELDORET" });
  });

  it("returns HTTP 400 when the destination is not on the Transport list", async () => {
    vi.mocked(saveFinalDestinationTown).mockRejectedValue(new OfficeError(DESTINATION_NOT_LISTED, 400));
    const response = await POST(new Request("http://local/api/updates/destination", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ blId: "bl-1", finalDestinationTown: "Kisumu" }),
    }));
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "Ask Admin to add Destination City/Town to the Transport Module" });
  });
});
