import { beforeEach, describe, expect, it, vi } from "vitest";
import { relativeLocation, respond } from "../src/lib/http";

vi.mock("next/navigation", () => ({
  redirect: vi.fn((path: string) => {
    throw new Error(`redirect:${path}`);
  }),
}));
vi.mock("next/headers", () => ({ cookies: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: { user: { findUnique: vi.fn(), findFirst: vi.fn() } } }));
vi.mock("@/lib/audit", () => ({ writeAudit: vi.fn() }));
vi.mock("@/lib/session", () => ({
  getCurrentUser: vi.fn(),
  signSession: vi.fn(),
  sessionCookie: vi.fn(),
}));
vi.mock("@/server/flow-store", () => ({ signupAccount: vi.fn() }));

import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { loginAction } from "../src/app/login/actions";
import { signupAction } from "../src/app/signup/actions";
import { signupAccount } from "@/server/flow-store";
import { OfficeError } from "../src/server/office-store";

describe("relative redirects", () => {
  it("keeps the location relative when the request host is Render's internal port", () => {
    const req = new Request("http://localhost:10000/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", host: "localhost:10000" },
    });
    const res = respond(req, 401, "Email or password is wrong", "/login");
    const location = res.headers.get("Location") || "";
    expect(location.startsWith("/login?")).toBe(true);
    expect(location).not.toMatch(/localhost|10000|https?:/);
    expect(relativeLocation("/delivery/abc?tab=status", { key: "ok", value: "Saved" })).toBe("/delivery/abc?tab=status&ok=Saved");
  });

  it("refuses an absolute redirect target", () => {
    expect(() => relativeLocation("http://localhost:10000/login")).toThrow(/relative path/);
    expect(() => relativeLocation("//cargoking-erp-app.onrender.com/login")).toThrow(/relative path/);
  });
});

describe("inline auth errors", () => {
  beforeEach(() => {
    vi.mocked(redirect).mockClear();
    vi.mocked(prisma.user.findUnique).mockReset();
    vi.mocked(prisma.user.findFirst).mockReset();
    vi.mocked(signupAccount).mockReset();
  });

  it("returns a wrong password under the form and keeps the typed email", async () => {
    vi.mocked(prisma.user.findFirst).mockResolvedValue(null);
    const form = new FormData();
    form.set("email", "owner@cargoking.test");
    form.set("password", "not-the-password");
    const result = await loginAction({ error: "", email: "" }, form);
    expect(result).toEqual({ error: "Email or password is wrong", email: "owner@cargoking.test" });
    expect(redirect).not.toHaveBeenCalled();
  });

  it("returns a register error without a redirect", async () => {
    vi.mocked(signupAccount).mockRejectedValue(new OfficeError("Specify the role when Other is picked"));
    const form = new FormData();
    form.set("name", "Amina");
    form.set("email", "Amina@CargoKingExp.co.ke");
    form.set("password", "long-password");
    form.set("role", "OTHER");
    form.set("specify", "");
    const result = await signupAction({ error: "", emailError: "", notice: "", name: "", email: "", role: "UPDATES", specify: "" }, form);
    expect(result.error).toMatch(/Specify the role/);
    expect(result.emailError).toBe("");
    expect(result.email).toBe("amina@cargokingexp.co.ke");
    expect(result.notice).toBe("");
    expect(redirect).not.toHaveBeenCalled();
  });
});
