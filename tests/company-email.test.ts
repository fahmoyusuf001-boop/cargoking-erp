import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import bcrypt from "bcryptjs";

vi.mock("next/navigation", () => ({
  redirect: vi.fn((path: string) => {
    throw new Error(`redirect:${path}`);
  }),
}));
vi.mock("next/headers", () => ({ cookies: vi.fn(async () => ({ set: vi.fn() })) }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    user: { findFirst: vi.fn(), create: vi.fn() },
    userRole: { findMany: vi.fn(async () => []) },
    role: { upsert: vi.fn() },
    rolePermission: { upsert: vi.fn() },
  },
}));
vi.mock("@/lib/audit", () => ({ writeAudit: vi.fn() }));
vi.mock("@/lib/session", () => ({
  getCurrentUser: vi.fn(),
  signSession: vi.fn(async () => "token"),
  sessionCookie: vi.fn(() => ({ name: "ck_session", value: "token", options: {} })),
}));

import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { loginAction } from "../src/app/login/actions";
import { signupAction } from "../src/app/signup/actions";
import { PENDING_LOGIN_MESSAGE, REJECTED_LOGIN_MESSAGE, companyEmailIssue, isWaitingSignup, normalizeEmail } from "../src/lib/email-policy";
import { makePrincipal, officeLinks } from "../src/lib/permissions";
import { signupAccount } from "../src/server/flow-store";

const COMPANY = "Please use your @cargokingexp.co.ke company email.";

describe("company email", () => {
  const previous = process.env.ALLOWED_EMAIL_DOMAIN;

  beforeEach(() => {
    delete process.env.ALLOWED_EMAIL_DOMAIN;
    delete process.env.OWNER_EMAIL;
    vi.mocked(prisma.user.findFirst).mockReset();
    vi.mocked(prisma.user.create).mockReset();
    vi.mocked(prisma.role.upsert).mockReset();
    vi.mocked(prisma.rolePermission.upsert).mockReset();
    vi.mocked(redirect).mockClear();
  });

  afterEach(() => {
    if (previous === undefined) delete process.env.ALLOWED_EMAIL_DOMAIN;
    else process.env.ALLOWED_EMAIL_DOMAIN = previous;
  });

  it("accepts the company domain after trim and lowercasing", () => {
    expect(normalizeEmail("  Staff@CARGOKINGEXP.CO.KE ")).toBe("staff@cargokingexp.co.ke");
    expect(companyEmailIssue("  Staff@CARGOKINGEXP.CO.KE ")).toBeNull();
    expect(companyEmailIssue("staff@gmail.com")).toBe(COMPANY);
    expect(companyEmailIssue("staff@evilcargokingexp.co.ke")).toBe(COMPANY);
    expect(companyEmailIssue("staff@cargokingexp.co.ke.evil")).toBe(COMPANY);
    expect(companyEmailIssue("staff@staff.cargokingexp.co.ke")).toBe(COMPANY);
  });

  it("uses ALLOWED_EMAIL_DOMAIN when it is set", () => {
    process.env.ALLOWED_EMAIL_DOMAIN = "@Example.COM";
    expect(companyEmailIssue("person@example.com")).toBeNull();
    expect(companyEmailIssue("person@cargokingexp.co.ke")).toBe("Please use your @example.com company email.");
  });

  it("shows the company-email error under the field and does not create the account", async () => {
    const form = new FormData();
    form.set("name", "Amina");
    form.set("email", " amina@gmail.com ");
    form.set("password", "long-password");
    form.set("role", "UPDATES");
    const result = await signupAction(
      { error: "", emailError: "", notice: "", name: "", email: "", role: "UPDATES", specify: "" },
      form,
    );
    expect(result.emailError).toBe(COMPANY);
    expect(result.error).toBe("");
    expect(result.email).toBe("amina@gmail.com");
    expect(prisma.user.create).not.toHaveBeenCalled();
  });

  it("stores a company signup in lowercase and leaves it inactive", async () => {
    vi.mocked(prisma.user.findFirst).mockResolvedValue(null);
    vi.mocked(prisma.role.upsert).mockResolvedValue({ id: "role-1" } as never);
    vi.mocked(prisma.rolePermission.upsert).mockResolvedValue({} as never);
    vi.mocked(prisma.user.create).mockResolvedValue({} as never);
    await signupAccount({
      name: "Amina",
      email: "  Amina@CargoKingExp.co.ke ",
      password: "long-password",
      role: "UPDATES",
      specify: "",
    });
    expect(prisma.user.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ email: "amina@cargokingexp.co.ke", active: false }),
      }),
    );
  });

  it("rejects a non-company address inside signupAccount", async () => {
    await expect(
      signupAccount({ name: "Owner", email: "owner@gmail.com", password: "long-password", role: "UPDATES", specify: "" }),
    ).rejects.toThrow(COMPANY);
    expect(prisma.user.create).not.toHaveBeenCalled();
  });

  it("lets a Gmail owner sign in and blocks a pending company account", async () => {
    const hash = await bcrypt.hash("secret-pass", 4);
    vi.mocked(prisma.user.findFirst).mockResolvedValue({
      id: "owner",
      email: "Owner@Gmail.com",
      active: true,
      passwordHash: hash,
    } as never);
    const owner = new FormData();
    owner.set("email", "  OWNER@gmail.com ");
    owner.set("password", "secret-pass");
    await expect(loginAction({ error: "", email: "" }, owner)).rejects.toThrow("redirect:/");
    expect(prisma.user.findFirst).toHaveBeenCalledWith({
      where: { email: { equals: "owner@gmail.com", mode: "insensitive" }, deletedAt: null },
    });
    vi.mocked(redirect).mockClear();

    vi.mocked(prisma.user.findFirst).mockResolvedValue({
      id: "pending",
      email: "staff@cargokingexp.co.ke",
      active: false,
      passwordHash: hash,
    } as never);
    const pending = new FormData();
    pending.set("email", "Staff@CargoKingExp.co.ke");
    pending.set("password", "secret-pass");
    const result = await loginAction({ error: "", email: "" }, pending);
    expect(result).toEqual({ error: PENDING_LOGIN_MESSAGE, email: "staff@cargokingexp.co.ke" });
    expect(result.error).toMatch(/waiting for admin approval/i);
    expect(redirect).not.toHaveBeenCalled();
  });

  it("drops a rejected signup off the waiting list and blocks sign-in", async () => {
    expect(isWaitingSignup({ active: false, signupRejectReason: "" })).toBe(true);
    expect(isWaitingSignup({ active: false, signupRejectReason: "Not on this team" })).toBe(false);
    expect(isWaitingSignup({ active: true, signupRejectReason: "" })).toBe(false);
    const hash = await bcrypt.hash("secret-pass", 4);
    vi.mocked(prisma.user.findFirst).mockResolvedValue({
      id: "rejected",
      email: "firstname.secondname@cargokingexp.co.ke",
      active: false,
      signupRejectReason: "Not on this team",
      passwordHash: hash,
    } as never);
    const form = new FormData();
    form.set("email", "firstname.secondname@cargokingexp.co.ke");
    form.set("password", "secret-pass");
    const result = await loginAction({ error: "", email: "" }, form);
    expect(result).toEqual({ error: REJECTED_LOGIN_MESSAGE, email: "firstname.secondname@cargokingexp.co.ke" });
    expect(redirect).not.toHaveBeenCalled();
  });

  it("puts Approvals in the admin sidebar", () => {
    const admin = officeLinks(makePrincipal(["OWNER"]));
    expect(admin.find((link) => link.label === "Approvals")).toEqual({
      href: "/admin/approvals",
      label: "Approvals",
      exact: true,
    });
    expect(officeLinks(makePrincipal(["UPDATES"])).some((link) => link.href === "/admin/approvals")).toBe(false);
  });
});
