"use server";

import { resetPassword } from "@/lib/password-reset";

export type ResetState = { error: string; done: boolean };

export async function resetAction(_prev: ResetState, formData: FormData): Promise<ResetState> {
  const result = await resetPassword(String(formData.get("token") || ""), String(formData.get("password") || ""));
  return { error: result.error, done: result.error === "" };
}
