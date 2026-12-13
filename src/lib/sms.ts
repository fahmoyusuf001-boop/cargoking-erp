export type OutboundSms = { to: string; body: string };

export type SmsSendResult = { status: "SENT" | "LOGGED" | "FAILED"; detail: string };

/** Africa's Talking is the first adapter. Credentials stay in the environment. */
export async function sendSms(message: OutboundSms): Promise<SmsSendResult> {
  const username = process.env.AFRICASTALKING_USERNAME || "";
  const apiKey = process.env.AFRICASTALKING_API_KEY || "";
  if (!username || !apiKey) {
    return { status: "LOGGED", detail: "Africa's Talking credentials are not set. The message is in the SMS outbox." };
  }
  const from = process.env.AFRICASTALKING_FROM || "";
  const body = new URLSearchParams({ username, to: message.to, message: message.body });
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
