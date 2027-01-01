export const FORM_TOKEN_FIELD = "formToken";
export const FORM_SUBMIT_WINDOW_MS = 10_000;
export const FORM_SAVING_LABEL = "Saving…";

export function formSubmitBucket(now = Date.now(), windowMs = FORM_SUBMIT_WINDOW_MS): number {
  return Math.floor(now / windowMs);
}

export function payloadDedupeKey(userKey: string, payloadHash: string, now = Date.now()): string {
  return `payload:${userKey}:${payloadHash}:${formSubmitBucket(now)}`;
}

export function tokenDedupeKey(token: string): string {
  return `token:${token}`;
}

export function isReplayableStatus(status: number): boolean {
  return status >= 200 && status < 400;
}

/** Form posts in this ERP redirect with ?error= on failure and ?ok= on success. */
export function isSuccessfulFormReply(status: number, location?: string | null): boolean {
  if (!isReplayableStatus(status)) return false;
  if (location && /[?&]error=/.test(location)) return false;
  return true;
}

export function normalizeFormToken(value: string | null | undefined): string {
  const token = (value || "").trim();
  if (!token || token.length > 80) return "";
  if (!/^[A-Za-z0-9._:-]+$/.test(token)) return "";
  return token;
}
