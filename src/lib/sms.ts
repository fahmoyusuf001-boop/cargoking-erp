export type OutboundSms = { to: string; body: string };

export type SmsSendResult = { status: "SENT" | "LOGGED" | "FAILED"; detail: string };

export const SMS_HEADER = "CARGOKING HQ ALERTS:";

/** Every detention and alert text starts with this header. The sender ID stays on AFRICASTALKING_FROM. */
export function smsText(body: string): string {
  const text = body.trim();
  if (text.startsWith(SMS_HEADER)) return text;
  return `${SMS_HEADER} ${text}`;
}

/** Africa's Talking is the first adapter. Credentials stay in the environment. */
export async function sendSms(message: OutboundSms): Promise<SmsSendResult> {
  const username = process.env.AFRICASTALKING_USERNAME || "";
  const apiKey = process.env.AFRICASTALKING_API_KEY || "";
  const text = smsText(message.body);
  if (!username || !apiKey) {
    return { status: "LOGGED", detail: "Africa's Talking credentials are not set. The message is in the SMS outbox." };
  }
  const from = process.env.AFRICASTALKING_FROM || "";
  const body = new URLSearchParams({ username, to: message.to, message: text });
  if (from) body.set("from", from);
  try {
    const response = await fetch("https://api.africastalking.com/version1/messaging", {
      method: "POST",
      headers: { apiKey, Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" },
      body,
    });
    const text = await response.text();
    if (!response.ok) return { status: "FAILED", detail: text.slice(0, 240) || `HTTP ${response.status}` };
    return { status: "SENT", detail: text.slice(0, 240) };
  } catch (error) {
    return { status: "FAILED", detail: error instanceof Error ? error.message : "SMS send failed" };
  }
}
