"use server";

import { headers } from "next/headers";
import { normalizeEmail } from "@/lib/email-policy";
import { RESET_NOTICE, clientIp, requestPasswordReset } from "@/lib/password-reset";

export type ForgotState = { message: string; email: string };

export async function forgotAction(_prev: ForgotState, formData: FormData): Promise<ForgotState> {
  const email = normalizeEmail(String(formData.get("email") || ""));
  const header = await headers();
  const message = await requestPasswordReset(email, clientIp(header.get("x-forwarded-for")));
  return { message: message || RESET_NOTICE, email };
}
