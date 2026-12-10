import nodemailer from "nodemailer";

export type OutboundMail = { to: string; subject: string; html: string; text: string; cc?: string[] };

export const DEFAULT_OWNER_ALERT_EMAILS = "fahmoyusuf001@gmail.com,Yusuf.Hajj@cargokingexp.co.ke";

export function ownerAlertEmails(): string[] {
  const raw = process.env.OWNER_ALERT_EMAILS?.trim() || DEFAULT_OWNER_ALERT_EMAILS;
  return [...new Set(raw.split(/[,;]/).map((item) => item.trim().toLowerCase()).filter((item) => item.includes("@")))];
}

export function appUrl(): string {
  return (process.env.APP_URL || "https://erp.cargokingexp.co.ke").trim().replace(/\/$/, "");
}

export function mailFrom(): string {
  return process.env.MAIL_FROM?.trim() || "Cargoking ERP <noreply@cargokingexp.co.ke>";
}

export function smtpConfig(): { host: string; port: number; secure: boolean; user: string; pass: string } | null {
  const host = process.env.SMTP_HOST?.trim() || "";
  const user = process.env.SMTP_USER?.trim() || "";
  const pass = process.env.SMTP_PASS ?? "";
  if (!host || !user || !pass) return null;
  const port = Number(process.env.SMTP_PORT || 465);
  const raw = process.env.SMTP_SECURE;
  const secure = raw == null || raw.trim() === "" ? true : !["false", "0", "no"].includes(raw.trim().toLowerCase());
  return { host, port: Number.isFinite(port) && port > 0 ? port : 465, secure, user, pass };
}

let warned = false;

export async function sendMail(message: OutboundMail): Promise<{ sent: boolean }> {
  const smtp = smtpConfig();
  if (!smtp) {
    if (!warned) {
      console.warn("SMTP is not configured. Set SMTP_HOST, SMTP_USER and SMTP_PASS to send mail. The request was not failed.");
      warned = true;
    }
    return { sent: false };
  }
  const transport = nodemailer.createTransport({
    host: smtp.host,
    port: smtp.port,
    secure: smtp.secure,
    auth: { user: smtp.user, pass: smtp.pass },
  });
  const cc = (message.cc || []).filter((email) => email.toLowerCase() !== message.to.toLowerCase());
  await transport.sendMail({
    from: mailFrom(),
    to: message.to,
    cc: cc.length ? cc : undefined,
    subject: message.subject,
    text: message.text,
    html: message.html,
  });
  return { sent: true };
}
