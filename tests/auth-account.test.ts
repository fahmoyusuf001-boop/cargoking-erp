import { createHash } from "crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SignJWT, decodeJwt } from "jose";

vi.mock("@/lib/audit", () => ({ writeAudit: vi.fn() }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    user: { findUnique: vi.fn(), findFirst: vi.fn(), update: vi.fn(), delete: vi.fn() },
    userRole: { findMany: vi.fn(), deleteMany: vi.fn(), create: vi.fn() },
    role: { upsert: vi.fn() },
    rolePermission: { upsert: vi.fn() },
    auditLog: { updateMany: vi.fn() },
    billOfLading: { updateMany: vi.fn() },
    passwordResetAttempt: { count: vi.fn(), createMany: vi.fn() },
    passwordResetToken: { create: vi.fn(), findUnique: vi.fn(), updateMany: vi.fn() },
    $transaction: vi.fn(async (ops: Promise<unknown>[]) => Promise.all(ops)),
  },
}));

import { prisma } from "@/lib/prisma";
import {
  LAST_ADMIN_MESSAGE,
  OWNER_LOCK_MESSAGE,
  deactivateRefusal,
  ownerMutationRefusal,
  roleChangeRefusal,
} from "../src/lib/account-guards";
import { companyEmailIssue } from "../src/lib/email-policy";
import { appUrl, mailFrom, sendMail, smtpConfig } from "../src/lib/mail";
import { displayRoles } from "../src/lib/office";
import { makePrincipal } from "../src/lib/permissions";
import {
  RESET_NOTICE,
  hashResetToken,
  requestPasswordReset,
  resetPassword,
} from "../src/lib/password-reset";
import {
  SESSION_COOKIE_SECONDS,
  SESSION_EXPIRED_NOTICE,
  SESSION_EXPIRED_PATH,
  SESSION_SECONDS,
  classifyToken,
  sessionCookie,
  signSession,
} from "../src/lib/session-token";
import { NextRequest } from "next/server";
import { relativeRedirect } from "../src/lib/http";
import { middleware } from "../src/middleware";
import { SUPER_ADMIN_USER_MESSAGE } from "../src/lib/account-guards";
import { changeAccountEmail, changeRole, deactivateAccount, rejectAccount } from "../src/server/flow-store";

const OWNER = "fahmoyusuf001@gmail.com";

describe("role labels", () => {
  it("shows the assigned role and does not append a requested note", () => {
    expect(displayRoles(["OTHER"])).toBe("Other");
    expect(displayRoles(["OTHER"])).not.toMatch(/Admin/);
    expect(displayRoles(["OWNER"])).toBe("Admin");
    expect(displayRoles(["UPDATES", "DELIVERY"])).toBe("Updates Team, Delivery Order");
  });
});

describe("admin and owner guards", () => {
  const owner = OWNER;

  it("lets another admin change roles, and blocks demoting the owner or the last admin", () => {
    process.env.OWNER_EMAIL = owner;
    expect(
      roleChangeRefusal({
        targetEmail: "staff@cargokingexp.co.ke",
        targetRoleKeys: ["UPDATES"],
        nextRole: "DELIVERY",
        adminCount: 2,
        ownerEmail: owner,
      }),
    ).toBeNull();
    expect(
      roleChangeRefusal({
        targetEmail: "FahmoYusuf001@gmail.com",
        targetRoleKeys: ["OWNER"],
        nextRole: "UPDATES",
        adminCount: 3,
        ownerEmail: owner,
      }),
    ).toBe(OWNER_LOCK_MESSAGE);
    expect(
      roleChangeRefusal({
        targetEmail: "admin@cargokingexp.co.ke",
        targetRoleKeys: ["OWNER"],
        nextRole: "EMPTY",
        adminCount: 1,
        ownerEmail: owner,
      }),
    ).toBe(LAST_ADMIN_MESSAGE);
    expect(ownerMutationRefusal(owner, owner)).toBe(OWNER_LOCK_MESSAGE);
    expect(deactivateRefusal({ targetEmail: owner, targetRoleKeys: ["OWNER"], adminCount: 2, ownerEmail: owner })).toBe(OWNER_LOCK_MESSAGE);
    expect(companyEmailIssue(owner)).toBeNull();
  });

  beforeEach(() => {
    process.env.OWNER_EMAIL = owner;
    vi.mocked(prisma.user.findUnique).mockReset();
    vi.mocked(prisma.user.update).mockReset();
    vi.mocked(prisma.user.delete).mockReset();
    vi.mocked(prisma.userRole.findMany).mockReset();
    vi.mocked(prisma.userRole.deleteMany).mockReset();
    vi.mocked(prisma.userRole.create).mockReset();
    vi.mocked(prisma.role.upsert).mockReset();
    vi.mocked(prisma.rolePermission.upsert).mockReset();
  });

  it("enforces the rules in the account mutations, including for a non-owner admin", async () => {
    const admin = makePrincipal(["OWNER"], { id: "admin-2", email: "admin@cargokingexp.co.ke" });
    const superAdmin = makePrincipal(["SUPER_ADMIN"], { id: "super", email: "lead@cargokingexp.co.ke" });
    const staffActor = makePrincipal(["UPDATES"], { id: "updates" });
    await expect(changeRole(staffActor, "someone", "DELIVERY")).rejects.toThrow(SUPER_ADMIN_USER_MESSAGE);
    await expect(rejectAccount(staffActor, "someone")).rejects.toThrow(SUPER_ADMIN_USER_MESSAGE);
    await expect(changeRole(admin, "someone", "DELIVERY")).rejects.toThrow(SUPER_ADMIN_USER_MESSAGE);
    await expect(rejectAccount(admin, "staff", "Not on this team")).rejects.toThrow(SUPER_ADMIN_USER_MESSAGE);

    vi.mocked(prisma.user.findUnique).mockResolvedValue({
      id: "owner-id",
      email: OWNER,
      active: true,
      roles: [{ role: { key: "OWNER" } }],
    } as never);
    vi.mocked(prisma.userRole.findMany).mockResolvedValue([{ userId: "owner-id" }, { userId: "admin-2" }] as never);
    await expect(changeRole(superAdmin, "owner-id", "UPDATES")).rejects.toThrow(OWNER_LOCK_MESSAGE);
    await expect(deactivateAccount(superAdmin, "owner-id")).rejects.toThrow(OWNER_LOCK_MESSAGE);
    await expect(changeAccountEmail(superAdmin, "owner-id", "new@cargokingexp.co.ke")).rejects.toThrow(OWNER_LOCK_MESSAGE);
    await expect(rejectAccount(superAdmin, "owner-id")).rejects.toThrow(OWNER_LOCK_MESSAGE);
    expect(prisma.userRole.deleteMany).not.toHaveBeenCalled();
    expect(prisma.user.update).not.toHaveBeenCalled();
    expect(prisma.user.delete).not.toHaveBeenCalled();

    vi.mocked(prisma.user.findUnique).mockResolvedValue({
      id: "staff",
      email: "staff@cargokingexp.co.ke",
      active: false,
      roles: [{ role: { key: "OTHER" } }],
    } as never);
    await expect(rejectAccount(superAdmin, "staff")).rejects.toThrow(/reason/);
    await rejectAccount(superAdmin, "staff", "Not on this team");
    expect(prisma.user.delete).not.toHaveBeenCalled();
    expect(prisma.user.update).toHaveBeenCalledWith({
      where: { id: "staff" },
      data: { signupRejectReason: "Not on this team", active: false },
    });

    vi.mocked(prisma.user.findUnique).mockResolvedValue({
      id: "staff",
      email: "staff@cargokingexp.co.ke",
      active: true,
      roles: [{ role: { key: "UPDATES" } }],
    } as never);
    vi.mocked(prisma.role.upsert).mockResolvedValue({ id: "role-delivery" } as never);
    vi.mocked(prisma.rolePermission.upsert).mockResolvedValue({} as never);
    await changeRole(superAdmin, "staff", "DELIVERY");
    expect(prisma.userRole.create).toHaveBeenCalled();
  });
});

describe("sessions", () => {
  it("expires absolutely after two hours and redirects with a relative notice", async () => {
    const token = await signSession("user-1", 3);
    const claims = decodeJwt(token);
    expect(claims.exp! - claims.iat!).toBe(SESSION_SECONDS);
    expect(SESSION_SECONDS).toBe(7200);
    expect(claims.sv).toBe(3);
    expect(sessionCookie(token).options.maxAge).toBe(SESSION_COOKIE_SECONDS);
    expect(await classifyToken(token)).toBe("ok");

    const secret = new TextEncoder().encode(process.env.SESSION_SECRET);
    const now = Math.floor(Date.now() / 1000);
    const expired = await new SignJWT({ uid: "user-1", sv: 0 })
      .setProtectedHeader({ alg: "HS256" })
      .setIssuedAt(now - 9000)
      .setExpirationTime(now - 30)
      .sign(secret);
    expect(await classifyToken(expired)).toBe("expired");

    const response = relativeRedirect(SESSION_EXPIRED_PATH);
    expect(response.headers.get("Location")).toBe("/login?expired=1");
    expect(response.headers.get("Location")).not.toMatch(/https?:|localhost/);
    expect(SESSION_EXPIRED_NOTICE).toBe("Your session expired, please sign in again");

    const req = new NextRequest("http://localhost:10000/updates", { headers: { cookie: `ck_session=${expired}` } });
    const guarded = await middleware(req);
    const location = guarded.headers.get("location") || "";
    const parsed = new URL(location);
    expect(`${parsed.pathname}${parsed.search}`).toBe("/login?expired=1");
    expect(guarded.headers.get("set-cookie") || "").toMatch(/ck_session=/);
    expect(guarded.status).toBe(303);
  });
});

describe("password reset", () => {
  beforeEach(() => {
    delete process.env.SMTP_HOST;
    delete process.env.SMTP_USER;
    delete process.env.SMTP_PASS;
    delete process.env.SMTP_PORT;
    delete process.env.SMTP_SECURE;
    delete process.env.MAIL_FROM;
    delete process.env.APP_URL;
    delete process.env.OWNER_EMAIL;
    vi.mocked(prisma.passwordResetAttempt.count).mockReset();
    vi.mocked(prisma.passwordResetAttempt.createMany).mockReset();
    vi.mocked(prisma.passwordResetToken.create).mockReset();
    vi.mocked(prisma.passwordResetToken.findUnique).mockReset();
    vi.mocked(prisma.passwordResetToken.updateMany).mockReset();
    vi.mocked(prisma.user.findFirst).mockReset();
    vi.mocked(prisma.user.update).mockReset();
    vi.mocked(prisma.passwordResetAttempt.count).mockResolvedValue(0);
    vi.mocked(prisma.passwordResetAttempt.createMany).mockResolvedValue({ count: 2 });
    vi.mocked(prisma.passwordResetToken.create).mockResolvedValue({} as never);
    vi.mocked(prisma.user.update).mockResolvedValue({} as never);
    vi.mocked(prisma.passwordResetToken.updateMany).mockResolvedValue({ count: 1 });
  });

  it("always returns the same notice, stores a hash, and builds a branded link", async () => {
    vi.mocked(prisma.user.findFirst).mockResolvedValue(null);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const missing = await requestPasswordReset("missing@cargokingexp.co.ke", "203.0.113.5", vi.fn());
    expect(missing).toBe(RESET_NOTICE);
    expect(warn.mock.calls.map((call) => String(call[0])).join("\n")).toContain("password_reset m***@cargokingexp.co.ke reset requested for unknown email");
    expect(warn.mock.calls.map((call) => String(call[0])).join("\n")).not.toContain("missing@");
    warn.mockRestore();
    expect(prisma.passwordResetToken.create).not.toHaveBeenCalled();

    vi.mocked(prisma.user.findFirst).mockResolvedValue({ id: "staff", email: "staff@cargokingexp.co.ke", name: "Amina" } as never);
    let captured = "";
    const sent = vi.fn(async (message: { to: string; html: string; text: string }) => {
      captured = message.html + message.text;
      expect(message.to).toBe("staff@cargokingexp.co.ke");
      return { sent: true };
    });
    const found = await requestPasswordReset(" Staff@CargoKingExp.co.ke ", "203.0.113.5", sent);
    expect(found).toBe(RESET_NOTICE);
    expect(found).toBe(missing);
    const created = vi.mocked(prisma.passwordResetToken.create).mock.calls[0][0].data;
    expect(created.tokenHash).toMatch(/^[a-f0-9]{64}$/);
    expect(captured).toContain("https://erp.cargokingexp.co.ke/brand/logo.png");
    expect(captured).toContain("https://erp.cargokingexp.co.ke/reset-password?token=");
    const raw = decodeURIComponent(captured.split("token=")[1].split('"')[0].split("\n")[0]);
    expect(raw).not.toBe(created.tokenHash);
    expect(hashResetToken(raw)).toBe(created.tokenHash);
    expect(created.tokenHash).toBe(createHash("sha256").update(raw).digest("hex"));
    const expires = created.expiresAt as Date;
    expect(expires.getTime() - Date.now()).toBeGreaterThan(29 * 60 * 1000);
    expect(expires.getTime() - Date.now()).toBeLessThanOrEqual(30 * 60 * 1000);
  });

  it("rate-limits without changing the notice", async () => {
    vi.mocked(prisma.passwordResetAttempt.count).mockResolvedValue(5);
    const send = vi.fn();
    const message = await requestPasswordReset("staff@cargokingexp.co.ke", "203.0.113.5", send);
    expect(message).toBe(RESET_NOTICE);
    expect(send).not.toHaveBeenCalled();
    expect(prisma.passwordResetToken.create).not.toHaveBeenCalled();
  });

  it("rejects a short, used or expired token, then invalidates the token and sessions", async () => {
    expect((await resetPassword("token", "short")).error).toMatch(/8 characters/);
    vi.mocked(prisma.passwordResetToken.findUnique).mockResolvedValue({
      id: "row",
      userId: "staff",
      usedAt: new Date(),
      expiresAt: new Date(Date.now() + 1000),
    } as never);
    expect((await resetPassword("used-token", "long-password")).error).toMatch(/invalid or has expired/);

    vi.mocked(prisma.passwordResetToken.findUnique).mockResolvedValue({
      id: "row",
      userId: "staff",
      usedAt: null,
      expiresAt: new Date(Date.now() - 1000),
    } as never);
    expect((await resetPassword("old-token", "long-password")).error).toMatch(/invalid or has expired/);

    vi.mocked(prisma.passwordResetToken.findUnique).mockResolvedValue({
      id: "row",
      userId: "staff",
      usedAt: null,
      expiresAt: new Date(Date.now() + 60_000),
    } as never);
    expect(await resetPassword("fresh-token", "long-password")).toEqual({ error: "" });
    expect(prisma.user.update).toHaveBeenCalledWith({
      where: { id: "staff" },
      data: { passwordHash: expect.any(String), sessionVersion: { increment: 1 } },
    });
    expect(prisma.passwordResetToken.updateMany).toHaveBeenCalled();
  });

  it("skips SMTP without throwing when it is not configured", async () => {
    expect(smtpConfig()).toBeNull();
    await expect(sendMail({ to: "a@cargokingexp.co.ke", subject: "Hi", html: "<p>Hi</p>", text: "Hi" })).resolves.toEqual({ sent: false });
    process.env.SMTP_HOST = "smtp.example.com";
    process.env.SMTP_USER = "mailer";
    process.env.SMTP_PASS = "secret";
    expect(smtpConfig()).toMatchObject({ host: "smtp.example.com", port: 465, secure: true, user: "mailer" });
    expect(mailFrom()).toBe("Cargoking ERP <noreply@cargokingexp.co.ke>");
    expect(appUrl()).toBe("https://erp.cargokingexp.co.ke");
  });
});
