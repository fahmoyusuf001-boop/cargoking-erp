import nodemailer from "nodemailer";

export type MailAttachment = { filename: string; content: Buffer; contentType?: string };

export type OutboundMail = { to: string; subject: string; html: string; text: string; cc?: string[]; kind?: string; attachments?: MailAttachment[] };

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

export function maskEmail(email: string): string {
  const trimmed = email.trim().toLowerCase();
  const at = trimmed.lastIndexOf("@");
  if (at <= 0 || at === trimmed.length - 1) return "***";
  return `${trimmed[0]}***${trimmed.slice(at)}`;
}

export function scrubMailDetail(detail: string): string {
  const secret = process.env.SMTP_PASS ?? "";
  let text = detail.replace(/\s+/g, " ").trim();
  if (secret.length >= 3) text = text.split(secret).join("[redacted]");
  return text.slice(0, 300);
}

export function mailAttemptLine(input: { kind: string; recipient: string; result: "sent" | "failed" | "unknown"; detail?: string }): string {
  const who = maskEmail(input.recipient);
  if (input.result === "unknown") return `${input.kind} ${who} reset requested for unknown email`;
  const detail = input.result === "failed" && input.detail ? ` ${scrubMailDetail(input.detail)}` : "";
  return `${input.kind} ${who} ${input.result}${detail}`;
}

export async function recordMailAttempt(input: { kind: string; recipient: string; result: "sent" | "failed" | "unknown"; detail?: string }) {
  const line = mailAttemptLine(input);
  if (input.result === "sent") console.info(line);
  else console.warn(line);
  try {
    const { prisma } = await import("@/lib/prisma");
    if (prisma.mailLog?.create) {
      await prisma.mailLog.create({
        data: {
          kind: input.kind.slice(0, 40),
          recipient: maskEmail(input.recipient),
          result: input.result,
          detail: input.result === "unknown" ? "reset requested for unknown email" : input.detail ? scrubMailDetail(input.detail) : "",
        },
      });
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : "store failed";
    console.warn(`mail log store failed ${scrubMailDetail(message)}`);
  }
}

export async function sendMail(message: OutboundMail): Promise<{ sent: boolean }> {
  const kind = (message.kind || "mail").replace(/\s+/g, "_");
  const smtp = smtpConfig();
  if (!smtp) {
    if (!warned) {
      console.warn("SMTP is not configured. Set SMTP_HOST, SMTP_USER and SMTP_PASS to send mail. The request was not failed.");
      warned = true;
    }
    await recordMailAttempt({ kind, recipient: message.to, result: "failed", detail: "SMTP is not configured" });
    return { sent: false };
  }
  const transport = nodemailer.createTransport({
    host: smtp.host,
    port: smtp.port,
    secure: smtp.secure,
    auth: { user: smtp.user, pass: smtp.pass },
  });
  const cc = (message.cc || []).filter((email) => email.toLowerCase() !== message.to.toLowerCase());
  try {
    await transport.sendMail({
      from: mailFrom(),
      to: message.to,
      cc: cc.length ? cc : undefined,
      subject: message.subject,
      text: message.text,
      html: message.html,
      attachments: message.attachments?.map((file) => ({
        filename: file.filename,
        content: file.content,
        contentType: file.contentType,
      })),
    });
  } catch (error) {
    const detail = error instanceof Error ? error.message : "SMTP send failed";
    await recordMailAttempt({ kind, recipient: message.to, result: "failed", detail });
    return { sent: false };
  }
  await recordMailAttempt({ kind, recipient: message.to, result: "sent" });
  return { sent: true };
}
