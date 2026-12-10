import { createHash, randomBytes } from "crypto";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { normalizeEmail } from "@/lib/email-policy";
import { appUrl, recordMailAttempt, sendMail, type OutboundMail } from "@/lib/mail";
import { findUserByEmail } from "@/lib/users";

export const RESET_NOTICE = "If that account exists, a reset link has been sent";
export const RESET_TTL_MS = 30 * 60 * 1000;
export const RESET_WINDOW_MS = 15 * 60 * 1000;
export const RESET_EMAIL_LIMIT = 5;
export const RESET_IP_LIMIT = 20;
export const PASSWORD_MIN_LENGTH = 8;

export function hashResetToken(raw: string): string {
  return createHash("sha256").update(raw).digest("hex");
}

export function newResetToken(): { raw: string; tokenHash: string } {
  const raw = randomBytes(32).toString("base64url");
  return { raw, tokenHash: hashResetToken(raw) };
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[char] || char);
}

export function resetEmail(input: { name: string; link: string }): OutboundMail {
  const logo = `${appUrl()}/brand/logo.png`;
  const safeName = escapeHtml(input.name || "there");
  const safeLink = escapeHtml(input.link);
  return {
    to: "",
    subject: "Reset your Cargoking password",
    text: `Hello ${input.name},\n\nA password reset was requested for your Cargoking account. Open this link within 30 minutes:\n${input.link}\n\nIf you did not ask for this, ignore this email.\n`,
    html: `<!DOCTYPE html><html><body style="margin:0;background:#f4f7fb;font-family:Segoe UI,sans-serif;color:#102033;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f7fb;padding:24px 12px;"><tr><td align="center">
        <table role="presentation" width="520" cellpadding="0" cellspacing="0" style="background:#ffffff;border:1px solid #d5e1ee;border-radius:16px;padding:28px;">
          <tr><td><img src="${logo}" alt="CargoKing Express" width="220" style="display:block;max-width:220px;height:auto;" /></td></tr>
          <tr><td style="padding-top:20px;font-size:16px;line-height:1.5;">Hello ${safeName},</td></tr>
          <tr><td style="padding-top:8px;font-size:16px;line-height:1.5;">A password reset was requested. This link works once and expires in 30 minutes.</td></tr>
          <tr><td style="padding-top:20px;"><a href="${safeLink}" style="display:inline-block;background:#12315c;color:#ffffff;text-decoration:none;padding:10px 16px;border-radius:10px;font-weight:700;">Set a new password</a></td></tr>
          <tr><td style="padding-top:16px;font-size:13px;color:#5c6d80;word-break:break-all;">${safeLink}</td></tr>
          <tr><td style="padding-top:16px;font-size:13px;color:#5c6d80;">If you did not ask for this, ignore this email.</td></tr>
        </table>
      </td></tr></table>
    </body></html>`,
  };
}

async function recentAttempts(bucket: string): Promise<number> {
  return prisma.passwordResetAttempt.count({
    where: { bucket, createdAt: { gte: new Date(Date.now() - RESET_WINDOW_MS) } },
  });
}

export function clientIp(forwardedFor: string | null): string {
  return (forwardedFor || "").split(",")[0]?.trim() || "local";
}

export async function requestPasswordReset(
  email: string,
  ip: string,
  send: (message: OutboundMail) => Promise<{ sent: boolean }> = sendMail,
): Promise<string> {
  const normalized = normalizeEmail(email);
  if (!normalized || !normalized.includes("@")) return RESET_NOTICE;
  const emailBucket = `email:${normalized}`;
  const ipBucket = `ip:${ip || "local"}`;
  const [byEmail, byIp] = await Promise.all([recentAttempts(emailBucket), recentAttempts(ipBucket)]);
  if (byEmail >= RESET_EMAIL_LIMIT || byIp >= RESET_IP_LIMIT) return RESET_NOTICE;
  await prisma.passwordResetAttempt.createMany({ data: [{ bucket: emailBucket }, { bucket: ipBucket }] });
  const user = await findUserByEmail(normalized);
  if (!user) {
    await recordMailAttempt({ kind: "password_reset", recipient: normalized, result: "unknown" });
    return RESET_NOTICE;
  }
  const token = newResetToken();
  await prisma.passwordResetToken.create({
    data: { userId: user.id, tokenHash: token.tokenHash, expiresAt: new Date(Date.now() + RESET_TTL_MS) },
  });
  const link = `${appUrl()}/reset-password?token=${encodeURIComponent(token.raw)}`;
  const message = resetEmail({ name: user.name, link });
  try {
    await send({ ...message, to: user.email, kind: "password_reset" });
  } catch (error) {
    console.warn("Password reset email failed.", error instanceof Error ? error.message : error);
  }
  return RESET_NOTICE;
}

export async function resetPassword(rawToken: string, password: string): Promise<{ error: string }> {
  if (password.length < PASSWORD_MIN_LENGTH) return { error: "Password must be at least 8 characters" };
  const tokenHash = hashResetToken(rawToken.trim());
  const row = await prisma.passwordResetToken.findUnique({ where: { tokenHash } });
  if (!row || row.usedAt || row.expiresAt.getTime() <= Date.now()) {
    return { error: "This reset link is invalid or has expired." };
  }
  const passwordHash = await bcrypt.hash(password, 10);
  const now = new Date();
  await prisma.$transaction([
    prisma.user.update({ where: { id: row.userId }, data: { passwordHash, sessionVersion: { increment: 1 } } }),
    prisma.passwordResetToken.updateMany({ where: { userId: row.userId, usedAt: null }, data: { usedAt: now } }),
  ]);
  return { error: "" };
}
