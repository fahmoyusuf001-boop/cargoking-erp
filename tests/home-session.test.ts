import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("@/lib/session", () => ({ getCurrentUser: vi.fn() }));
vi.mock("@/server/flow-store", () => ({ dashboardFor: vi.fn() }));

import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/session";
import { dashboardFor } from "@/server/flow-store";
import DashboardPage from "../src/app/(app)/page";

describe("signed-out home", () => {
  beforeEach(() => {
    vi.mocked(redirect).mockReset();
    vi.mocked(getCurrentUser).mockReset();
    vi.mocked(dashboardFor).mockReset();
  });

  it("sends a visitor with no session to login before reading roles", async () => {
    vi.mocked(getCurrentUser).mockResolvedValue(null);
    vi.mocked(redirect).mockImplementation(((url: string) => {
      throw new Error(`redirect:${url}`);
    }) as never);
    await expect(DashboardPage({ searchParams: Promise.resolve({}) })).rejects.toThrow("redirect:/login");
    expect(dashboardFor).not.toHaveBeenCalled();
  });
});
