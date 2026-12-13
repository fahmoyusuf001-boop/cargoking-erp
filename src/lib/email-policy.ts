/** Self-registration domain. The owner created from OWNER_EMAIL is not checked here. */
export function allowedEmailDomain(): string {
  const raw = (process.env.ALLOWED_EMAIL_DOMAIN || "cargokingexp.co.ke").trim().toLowerCase().replace(/^@/, "");
  return raw || "cargokingexp.co.ke";
}

export function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

export function companyEmailIssue(email: string): string | null {
  const owner = normalizeEmail(process.env.OWNER_EMAIL || "");
  if (owner && normalizeEmail(email) === owner) return null;
  const domain = allowedEmailDomain();
  const normalized = normalizeEmail(email);
  const at = normalized.lastIndexOf("@");
  const host = at > 0 ? normalized.slice(at + 1) : "";
  if (!host || host !== domain || /\s/.test(normalized)) {
    return `Please use your @${domain} company email.`;
  }
  return null;
}

export const PENDING_LOGIN_MESSAGE = "Your account is waiting for admin approval.";
export const REJECTED_LOGIN_MESSAGE = "This account was rejected and cannot sign in.";

/** A signup is still waiting only while it is inactive and has not been rejected. */
export function isWaitingSignup(user: { active: boolean; signupRejectReason?: string | null }): boolean {
  return !user.active && !(user.signupRejectReason || "").trim();
}
